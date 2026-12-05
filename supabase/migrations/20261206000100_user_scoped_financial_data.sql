create table if not exists public.money_transactions (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  date date not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists money_transactions_user_date_idx
  on public.money_transactions (user_id, date desc);

create table if not exists public.money_accounts (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (user_id, id)
);

create table if not exists public.money_budget_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object')
);

create table if not exists public.money_monthly_snapshots (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  month text not null check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists money_snapshots_user_month_idx
  on public.money_monthly_snapshots (user_id, month desc);

do $$
declare
  v_legacy_table text;
begin
  foreach v_legacy_table in array array[
    'transactions',
    'accounts',
    'budget_settings',
    'monthly_snapshots'
  ] loop
    if to_regclass(format('public.%I', v_legacy_table)) is not null then
      execute format(
        'revoke all privileges on table public.%I from public, anon, authenticated',
        v_legacy_table
      );
    end if;
  end loop;
end;
$$;

alter table public.money_transactions enable row level security;
alter table public.money_accounts enable row level security;
alter table public.money_budget_settings enable row level security;
alter table public.money_monthly_snapshots enable row level security;

create policy "Users manage own transactions"
  on public.money_transactions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage own accounts"
  on public.money_accounts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage own budget settings"
  on public.money_budget_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage own snapshots"
  on public.money_monthly_snapshots for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on
  public.money_transactions,
  public.money_accounts,
  public.money_budget_settings,
  public.money_monthly_snapshots
to authenticated;

create or replace function public.save_money_transaction_bundle(
  p_transaction jsonb,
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
  v_existing_payload jsonb;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_transaction) <> 'object'
     or jsonb_typeof(p_accounts) <> 'array'
     or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Invalid transaction bundle' using errcode = '22023';
  end if;

  v_id := p_transaction->>'id';
  v_type := p_transaction->>'type';
  v_currency := p_transaction->>'currency';
  v_category := p_transaction->>'category';
  v_account_id := p_transaction->>'accountId';
  v_destination_id := p_transaction->>'destinationAccountId';
  v_amount := (p_transaction->>'amount')::numeric;
  if v_id is null or v_id = '' or v_type is null
     or v_type not in ('income', 'expense', 'transfer')
     or v_currency is null or v_currency not in ('PHP', 'USD')
     or v_amount is null or v_amount <= 0 then
    raise exception 'Invalid transaction fields' using errcode = '22023';
  end if;
  v_amount_usd := case when v_currency = 'PHP' then v_amount / 56 else v_amount end;
  v_principal := coalesce((p_transaction->>'liabilityPrincipal')::numeric, 0);
  if v_principal < 0 or v_principal > v_amount then
    raise exception 'Invalid debt principal' using errcode = '22023';
  end if;
  v_principal_usd := case when v_currency = 'PHP' then v_principal / 56 else v_principal end;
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

create or replace function public.save_money_snapshot_bundle(
  p_snapshot jsonb,
  p_accounts jsonb,
  p_settings jsonb
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_id text;
  v_month text;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_snapshot) <> 'object'
     or jsonb_typeof(p_accounts) <> 'array'
     or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Invalid snapshot bundle' using errcode = '22023';
  end if;
  v_id := p_snapshot->>'id';
  v_month := p_snapshot->>'month';
  if nullif(v_id, '') is null or v_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid snapshot identity or month' using errcode = '22023';
  end if;

  insert into public.money_monthly_snapshots (user_id, id, month, payload)
  values (v_user_id, v_id, v_month, p_snapshot)
  on conflict (user_id, id) do update
    set month = excluded.month, payload = excluded.payload;

  insert into public.money_accounts (user_id, id, payload)
  select v_user_id, a->>'id', a
  from jsonb_array_elements(p_accounts) a
  where jsonb_typeof(a) = 'object' and nullif(a->>'id', '') is not null
  on conflict (user_id, id) do update set payload = excluded.payload;

  insert into public.money_budget_settings (user_id, payload)
  values (v_user_id, p_settings)
  on conflict (user_id) do update set payload = excluded.payload;
end;
$$;

revoke all on function public.save_money_transaction_bundle(jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.save_money_snapshot_bundle(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_money_transaction_bundle(jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.save_money_snapshot_bundle(jsonb, jsonb, jsonb) to authenticated;
