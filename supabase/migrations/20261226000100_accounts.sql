-- Opening balances for every account, salary into any account, transfers between any two, and a currency per person.

-- Changes the sign shown beside amounts. Nothing is converted.
alter table public.settings add column currency text not null default 'EUR'
  check (currency in ('EUR', 'GBP', 'USD', 'CAD', 'AUD', 'NZD', 'INR'));

-- A million is an ordinary balance in rupees, so every amount may now be a hundred times larger.
do $$
declare c record;
begin
  for c in
    select conrelid::regclass as tbl, conname, pg_get_constraintdef(oid) as rule from pg_constraint
    where contype = 'c' and connamespace = 'public'::regnamespace and pg_get_constraintdef(oid) ~ '\m1000000000?\M'
  loop
    execute format('alter table %s drop constraint %I, add constraint %I %s', c.tbl, c.conname, c.conname, regexp_replace(c.rule, '\m1000000000?\M', '10000000000', 'g'));
  end loop;
end $$;

-- The savings account money went into without passing through the main account:
-- salary paid straight into savings, a transfer from one savings account to another, or a correction.
alter table public.transactions
  add column to_savings_id uuid,
  -- What this did to the main account. The one place that decides it.
  add column bank_cents bigint not null generated always as (case when to_savings_id is null then delta_cents else 0 end) stored,
  add constraint savings_destination check (
    to_savings_id is null or kind in ('income', 'adjustment')
    or (kind = 'savings' and delta_cents > 0 and to_savings_id <> savings_id)
  ),
  add foreign key (user_id, to_savings_id) references public.savings (user_id, id) on delete cascade;
create index transactions_by_destination on public.transactions (to_savings_id) where to_savings_id is not null;

create or replace view public.bank_balance with (security_invoker = true) as
  select user_id, sum(bank_cents)::bigint as balance_cents
  from public.transactions group by user_id;

-- An account holds start_cents, plus what moved in and was earned, less what moved out, plus corrections.
create or replace view public.savings_totals with (security_invoker = true) as
  select user_id, savings_id, date_trunc('month', occurred_on)::date as month,
    coalesce(sum(cents) filter (where kind = 'savings' and cents > 0), 0)::bigint as in_cents,
    coalesce(sum(-cents) filter (where kind = 'savings' and cents < 0), 0)::bigint as out_cents,
    coalesce(sum(cents) filter (where kind = 'income'), 0)::bigint as earned_cents,
    coalesce(sum(cents) filter (where kind = 'adjustment'), 0)::bigint as corrected_cents
  from (
    select user_id, savings_id, occurred_on, kind, -delta_cents as cents from public.transactions where savings_id is not null
    union all
    select user_id, to_savings_id, occurred_on, kind, delta_cents from public.transactions where to_savings_id is not null
  ) as moves
  group by user_id, savings_id, date_trunc('month', occurred_on);

-- First-time setup, now with a currency and an opening balance for each account.
drop function public.set_up_money(smallint, text, date, bigint, bigint, bigint, date, text, jsonb);
create function public.set_up_money(
  payday smallint, cadence text, anchor date, typical_pay bigint, cushion bigint, balance bigint, start_on date, zone text, sign text, accounts jsonb, budgets jsonb
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.settings (payday_weekday, pay_cadence, pay_anchor, pay_since, typical_pay_cents, cushion_cents, time_zone, currency)
    values (payday, cadence, anchor, start_on, typical_pay, cushion, zone, sign);
  insert into public.transactions (kind, delta_cents, label, occurred_on)
    values ('opening', balance, 'Opening balance', start_on);
  insert into public.savings (name, start_cents, created_at)
    select a ->> 'name', (a ->> 'balance')::bigint, now() + n * interval '1 millisecond'
    from jsonb_array_elements(accounts) with ordinality as list (a, n);
  insert into public.categories (name, icon, color, limit_cents, position)
    select b ->> 'name', b ->> 'icon', b ->> 'color', (b ->> 'limit')::bigint, n
    from jsonb_array_elements(budgets) with ordinality as list (b, n);
end $$;
revoke all on function public.set_up_money(smallint, text, date, bigint, bigint, bigint, date, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.set_up_money(smallint, text, date, bigint, bigint, bigint, date, text, text, jsonb, jsonb) to authenticated;
