create table if not exists public.exchange_rate_snapshots (
  id boolean primary key default true check (id),
  base_code text not null check (base_code = 'USD'),
  conversion_rates jsonb not null
    check (jsonb_typeof(conversion_rates) = 'object'),
  updated_at timestamptz not null default now(),
  source_updated_at timestamptz
);

alter table public.exchange_rate_snapshots enable row level security;

grant select on public.exchange_rate_snapshots to anon, authenticated;
grant select, insert, update on public.exchange_rate_snapshots to service_role;

create policy "Currency rates are publicly readable"
  on public.exchange_rate_snapshots for select to anon, authenticated
  using (true);

revoke insert, update, delete, truncate
  on public.exchange_rate_snapshots from anon, authenticated;

create or replace function public.save_money_transaction_bundle(
  p_transaction jsonb,
  p_fx_rate numeric,
  p_accounts jsonb,
  p_settings jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_id text;
  v_type text;
  v_currency text;
  v_category text;
  v_account_id text;
  v_destination_id text;
  v_amount numeric;
  v_amount_usd numeric;
  v_principal numeric;
  v_principal_usd numeric;
  v_transaction_fx_rate numeric;
  v_existing_payload jsonb;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_transaction) <> 'object'
     or jsonb_typeof(p_accounts) <> 'array'
     or jsonb_typeof(p_settings) <> 'object'
     or p_fx_rate is null
     or p_fx_rate <= 0
     or p_fx_rate > 1000000 then
    raise exception 'Invalid transaction bundle' using errcode = '22023';
  end if;

  v_id := p_transaction->>'id';
  v_type := p_transaction->>'type';
  v_currency := p_transaction->>'currency';
  v_category := p_transaction->>'category';
  v_account_id := p_transaction->>'accountId';
  v_destination_id := p_transaction->>'destinationAccountId';
  if jsonb_typeof(p_transaction->'amount') <> 'number'
     or jsonb_typeof(p_transaction->'appliedFxRate') <> 'number' then
    raise exception 'Amount and applied FX rate must be numeric' using errcode = '22023';
  end if;
  v_amount := (p_transaction->>'amount')::numeric;
  v_transaction_fx_rate := (p_transaction->>'appliedFxRate')::numeric;
  if v_id is null or v_id = '' or v_type is null
     or v_type not in ('income', 'expense', 'transfer')
     or v_currency is null or v_currency !~ '^[A-Z]{3}$'
     or v_amount is null or v_amount <= 0
     or v_transaction_fx_rate is distinct from p_fx_rate
     or v_account_id is null or v_account_id = '' then
    raise exception 'Invalid transaction fields' using errcode = '22023';
  end if;

  v_amount_usd := case
    when v_currency = 'USD' then v_amount
    else v_amount / p_fx_rate
  end;
  if jsonb_typeof(p_transaction->'liabilityPrincipal') = 'number' then
    v_principal := (p_transaction->>'liabilityPrincipal')::numeric;
  else
    v_principal := 0;
  end if;
  if v_principal < 0 or v_principal > v_amount then
    raise exception 'Invalid debt principal' using errcode = '22023';
  end if;
  v_principal_usd := case
    when v_currency = 'USD' then v_principal
    else v_principal / p_fx_rate
  end;
  if v_type = 'transfer' and
     (v_destination_id is null or v_destination_id = v_account_id) then
    raise exception 'A transfer requires two different accounts' using errcode = '22023';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(p_accounts) a
    where a->>'id' = v_account_id
  ) then
    raise exception 'Source account is missing' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_accounts) a
    where jsonb_typeof(a) <> 'object'
       or nullif(a->>'id', '') is null
       or jsonb_typeof(a->'balance') is distinct from 'number'
  ) then
    raise exception 'Account balances must be numeric' using errcode = '22023';
  end if;
  if v_type = 'transfer' and not exists (
    select 1 from jsonb_array_elements(p_accounts) a
    where a->>'id' = v_destination_id
  ) then
    raise exception 'Destination account is missing' using errcode = '22023';
  end if;

  insert into public.money_accounts (user_id, id, payload)
  select v_user_id, a->>'id', a
  from jsonb_array_elements(p_accounts) a
  where jsonb_typeof(a) = 'object' and nullif(a->>'id', '') is not null
  on conflict (user_id, id) do nothing;

  insert into public.money_budget_settings (user_id, payload)
  values (v_user_id, p_settings)
  on conflict (user_id) do nothing;

  insert into public.money_transactions (user_id, id, date, payload)
  values (v_user_id, v_id, (p_transaction->>'date')::date, p_transaction)
  on conflict (user_id, id) do nothing;

  if found then
    if v_type = 'transfer' or v_type = 'expense' then
      update public.money_accounts
      set payload = jsonb_set(
        payload,
        '{balance}',
        to_jsonb((payload->>'balance')::numeric - v_amount_usd),
        true
      )
      where user_id = v_user_id and id = v_account_id;
    elsif v_type = 'income' then
      update public.money_accounts
      set payload = jsonb_set(
        payload,
        '{balance}',
        to_jsonb((payload->>'balance')::numeric + v_amount_usd),
        true
      )
      where user_id = v_user_id and id = v_account_id;
    end if;

    if v_type = 'transfer' then
      update public.money_accounts
      set payload = jsonb_set(
        payload,
        '{balance}',
        to_jsonb((payload->>'balance')::numeric + v_amount_usd),
        true
      )
      where user_id = v_user_id and id = v_destination_id;
    end if;

    if v_type = 'expense' and v_category = 'Debt Payoff' and v_principal_usd > 0 then
      update public.money_budget_settings
      set payload = jsonb_set(
        payload,
        '{liabilities}',
        to_jsonb(greatest(
          0,
          coalesce((payload->>'liabilities')::numeric, 0) - v_principal_usd
        )),
        true
      )
      where user_id = v_user_id;
    end if;
  else
    select payload into v_existing_payload
    from public.money_transactions
    where user_id = v_user_id and id = v_id;
    if v_existing_payload is distinct from p_transaction then
      raise exception 'Idempotency key was already used for a different transaction'
        using errcode = '22023';
    end if;
  end if;

  select jsonb_build_object(
    'accounts',
    coalesce((select jsonb_agg(payload) from public.money_accounts where user_id = v_user_id), '[]'::jsonb),
    'settings',
    (select payload from public.money_budget_settings where user_id = v_user_id)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.save_money_transaction_bundle(jsonb, numeric, jsonb, jsonb)
  from public, anon;
grant execute on function public.save_money_transaction_bundle(jsonb, numeric, jsonb, jsonb)
  to authenticated;
