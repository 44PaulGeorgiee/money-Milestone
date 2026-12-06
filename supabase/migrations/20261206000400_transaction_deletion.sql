create or replace function public.delete_money_transaction_bundle(
  p_transaction_id text
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_transaction jsonb;
  v_transaction_type text;
  v_currency text;
  v_account_id text;
  v_destination_account_id text;
  v_amount numeric;
  v_applied_fx_rate numeric;
  v_amount_usd numeric;
  v_principal numeric := 0;
  v_principal_usd numeric := 0;
  v_source_delta numeric;
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_transaction_id is null or p_transaction_id = '' then
    raise exception 'A transaction ID is required' using errcode = '22023';
  end if;

  select payload into v_transaction
  from public.money_transactions
  where user_id = v_user_id and id = p_transaction_id
  for update;

  if not found then
    if not exists (
      select 1
      from public.money_budget_settings
      where user_id = v_user_id
    ) then
      raise exception 'Budget settings are missing' using errcode = '22023';
    end if;

    select jsonb_build_object(
      'deleted', false,
      'accounts',
      coalesce(
        (select jsonb_agg(payload)
         from public.money_accounts
         where user_id = v_user_id),
        '[]'::jsonb
      ),
      'settings',
      (select payload
       from public.money_budget_settings
       where user_id = v_user_id)
    ) into v_result;
    return v_result;
  end if;

  if jsonb_typeof(v_transaction->'amount') is distinct from 'number'
     or jsonb_typeof(v_transaction->'appliedFxRate') is distinct from 'number' then
    raise exception 'Transaction amount or exchange rate is invalid'
      using errcode = '22023';
  end if;

  v_transaction_type := v_transaction->>'type';
  v_currency := v_transaction->>'currency';
  v_account_id := v_transaction->>'accountId';
  v_destination_account_id := v_transaction->>'destinationAccountId';
  v_amount := (v_transaction->>'amount')::numeric;
  v_applied_fx_rate := (v_transaction->>'appliedFxRate')::numeric;

  if v_transaction_type is null
     or v_transaction_type not in ('income', 'expense', 'transfer')
     or v_currency is null or v_currency !~ '^[A-Z]{3}$'
     or v_amount is null or v_amount <= 0
     or v_applied_fx_rate is null
     or v_applied_fx_rate <= 0 or v_applied_fx_rate > 1000000
     or nullif(v_account_id, '') is null then
    raise exception 'Transaction details are invalid' using errcode = '22023';
  end if;

  if v_transaction_type = 'transfer'
     and (nullif(v_destination_account_id, '') is null
       or v_destination_account_id = v_account_id) then
    raise exception 'Transfer account details are invalid' using errcode = '22023';
  end if;

  v_amount_usd := case
    when v_currency = 'USD' then v_amount
    else v_amount / v_applied_fx_rate
  end;
  if v_transaction ? 'liabilityPrincipal'
     and jsonb_typeof(v_transaction->'liabilityPrincipal') not in ('number', 'null') then
    raise exception 'Debt principal is invalid' using errcode = '22023';
  end if;
  v_principal := coalesce(
    (v_transaction->>'liabilityPrincipal')::numeric,
    0
  );
  if v_principal < 0 or v_principal > v_amount then
    raise exception 'Debt principal is invalid' using errcode = '22023';
  end if;
  v_principal_usd := case
    when v_currency = 'USD' then v_principal
    else v_principal / v_applied_fx_rate
  end;

  v_source_delta := case
    when v_transaction_type = 'income' then -v_amount_usd
    else v_amount_usd
  end;
  update public.money_accounts
  set payload = jsonb_set(
    payload,
    '{balance}',
    to_jsonb((payload->>'balance')::numeric + v_source_delta),
    true
  )
  where user_id = v_user_id and id = v_account_id
    and jsonb_typeof(payload->'balance') = 'number';
  if not found then
    raise exception 'Source account is missing or invalid' using errcode = '22023';
  end if;

  if v_transaction_type = 'transfer' then
    update public.money_accounts
    set payload = jsonb_set(
      payload,
      '{balance}',
      to_jsonb((payload->>'balance')::numeric - v_amount_usd),
      true
    )
    where user_id = v_user_id and id = v_destination_account_id
      and jsonb_typeof(payload->'balance') = 'number';
    if not found then
      raise exception 'Destination account is missing or invalid'
        using errcode = '22023';
    end if;
  end if;

  if v_transaction_type = 'expense'
     and v_transaction->>'category' = 'Debt Payoff'
     and v_principal_usd > 0 then
    update public.money_budget_settings
    set payload = jsonb_set(
      payload,
      '{liabilities}',
      to_jsonb(
        coalesce((payload->>'liabilities')::numeric, 0) + v_principal_usd
      ),
      true
    )
    where user_id = v_user_id;
    if not found then
      raise exception 'Budget settings are missing' using errcode = '22023';
    end if;
  end if;

  if not exists (
    select 1
    from public.money_budget_settings
    where user_id = v_user_id
  ) then
    raise exception 'Budget settings are missing' using errcode = '22023';
  end if;

  delete from public.money_transactions
  where user_id = v_user_id and id = p_transaction_id;
  if not found then
    raise exception 'Transaction could not be deleted' using errcode = 'P0002';
  end if;

  select jsonb_build_object(
    'deleted', true,
    'accounts',
    coalesce(
      (select jsonb_agg(payload)
       from public.money_accounts
       where user_id = v_user_id),
      '[]'::jsonb
    ),
    'settings',
    (select payload
     from public.money_budget_settings
     where user_id = v_user_id)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.delete_money_transaction_bundle(text)
  from public, anon;
grant execute on function public.delete_money_transaction_bundle(text)
  to authenticated;
