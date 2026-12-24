-- Bills, goals, debts and budget moves, guarded exactly like the first money tables.

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  icon text not null default 'receipt' check (icon ~ '^[a-z0-9-]{1,40}$'),
  color text not null default 'burgundy'
    check (color in ('burgundy', 'champagne', 'midnight', 'moss', 'clay', 'umber', 'sage', 'slate')),
  amount_cents bigint not null check (amount_cents between 1 and 100000000),
  cadence text not null default 'monthly' check (cadence in ('weekly', 'monthly', 'yearly')),
  first_due date not null,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  icon text not null default 'target' check (icon ~ '^[a-z0-9-]{1,40}$'),
  color text not null default 'champagne'
    check (color in ('burgundy', 'champagne', 'midnight', 'moss', 'clay', 'umber', 'sage', 'slate')),
  target_cents bigint not null check (target_cents between 1 and 100000000),
  -- Saved before this app, and not part of the bank balance.
  already_saved_cents bigint not null default 0 check (already_saved_cents between 0 and 100000000),
  weekly_cents bigint not null default 0 check (weekly_cents between 0 and 100000000),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  icon text not null default 'credit-card' check (icon ~ '^[a-z0-9-]{1,40}$'),
  color text not null default 'burgundy'
    check (color in ('burgundy', 'champagne', 'midnight', 'moss', 'clay', 'umber', 'sage', 'slate')),
  -- What was borrowed, for the progress bar.
  borrowed_cents bigint not null check (borrowed_cents between 1 and 100000000),
  -- What is owed now is start_cents less every payment recorded here.
  start_cents bigint not null check (start_cents between 0 and 1000000000),
  yearly_rate numeric(5, 2) not null default 0 check (yearly_rate between 0 and 200),
  payment_cents bigint not null check (payment_cents between 1 and 100000000),
  cadence text not null default 'monthly' check (cadence in ('weekly', 'monthly')),
  first_due date not null,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

-- Money lent from one budget to another, for one money week only.
create table public.budget_moves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  week_start date not null,
  from_category uuid not null,
  to_category uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 100000000),
  created_at timestamptz not null default now(),
  check (from_category <> to_category),
  foreign key (user_id, from_category) references public.categories (user_id, id) on delete cascade,
  foreign key (user_id, to_category) references public.categories (user_id, id) on delete cascade
);
create index budget_moves_by_week on public.budget_moves (user_id, week_start);

-- More kinds of money movement --------------------------------------------------

alter table public.transactions
  add column bill_id uuid,
  add column goal_id uuid,
  add column debt_id uuid,
  add column due_on date,     -- which due date a bill or debt payment settles
  add column payday_on date,  -- which payday a wage belongs to
  drop constraint transactions_kind_check,
  drop constraint sign_matches_kind,
  add constraint transactions_kind_check
    check (kind in ('opening', 'spending', 'income', 'adjustment', 'bill', 'goal', 'debt')),
  add constraint sign_matches_kind check (
    case kind
      when 'spending' then delta_cents < 0
      when 'bill' then delta_cents < 0
      when 'debt' then delta_cents < 0
      when 'goal' then delta_cents <> 0
      -- A confirmed payday with no pay is recorded as zero, so the app stops asking.
      when 'income' then delta_cents > 0 or (delta_cents = 0 and payday_on is not null)
      else true
    end
  ),
  add constraint links_match_kind check (
    (bill_id is null or kind = 'bill') and (debt_id is null or kind = 'debt')
    and (goal_id is not null) = (kind = 'goal')
    and (due_on is null or kind in ('bill', 'debt')) and (payday_on is null or kind = 'income')
  ),
  -- The money really left the bank, so these payments outlive the bill or debt.
  add foreign key (user_id, bill_id) references public.bills (user_id, id) on delete set null (bill_id),
  add foreign key (user_id, debt_id) references public.debts (user_id, id) on delete set null (debt_id),
  -- Money in a goal is still theirs, so deleting the goal returns it to the balance.
  add foreign key (user_id, goal_id) references public.goals (user_id, id) on delete cascade;

-- Pressing a button twice can't pay the same thing twice.
create unique index transactions_one_per_bill_date on public.transactions (bill_id, due_on) where bill_id is not null;
create unique index transactions_one_per_debt_date on public.transactions (debt_id, due_on) where debt_id is not null;
create unique index transactions_one_per_payday on public.transactions (user_id, payday_on) where payday_on is not null;
create index transactions_by_goal on public.transactions (goal_id) where goal_id is not null;

-- Totals, always worked out from the ledger --------------------------------------

create view public.linked_totals with (security_invoker = true) as
  select user_id, coalesce(bill_id, goal_id, debt_id) as linked_id,
    sum(-delta_cents)::bigint as total_cents, max(due_on) as last_due
  from public.transactions
  where coalesce(bill_id, goal_id, debt_id) is not null
  group by user_id, coalesce(bill_id, goal_id, debt_id);

create view public.monthly_totals with (security_invoker = true) as
  select user_id, date_trunc('month', occurred_on)::date as month, kind, category_id,
    sum(delta_cents)::bigint as total_cents
  from public.transactions
  where kind in ('income', 'spending', 'bill', 'debt', 'adjustment')
  group by user_id, date_trunc('month', occurred_on), kind, category_id;

-- Permissions -----------------------------------------------------------------

revoke all on public.bills, public.goals, public.debts, public.budget_moves,
  public.linked_totals, public.monthly_totals from public, anon, authenticated;
grant select on public.linked_totals, public.monthly_totals to authenticated;
grant select, insert, update, delete on public.bills, public.goals, public.debts, public.budget_moves to authenticated;

do $$
declare t text;
begin
  foreach t in array array['bills', 'goals', 'debts', 'budget_moves'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format(
      'create policy "cleared only" on public.%I as restrictive for all to authenticated
         using ((select private.is_cleared())) with check ((select private.is_cleared()))', t);
  end loop;
end $$;

-- First-time setup, all or nothing. Runs as the person, so the rules above still apply.
create function public.set_up_money(
  payday smallint, typical_pay bigint, cushion bigint, balance bigint, start_on date, budgets jsonb
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.settings (payday_weekday, typical_pay_cents, cushion_cents)
    values (payday, typical_pay, cushion);
  insert into public.transactions (kind, delta_cents, label, occurred_on)
    values ('opening', balance, 'Starting balance', start_on);
  insert into public.categories (name, icon, color, weekly_limit_cents, position)
    select b ->> 'name', b ->> 'icon', b ->> 'color', (b ->> 'limit')::bigint, n
    from jsonb_array_elements(budgets) with ordinality as list (b, n);
end $$;
revoke all on function public.set_up_money(smallint, bigint, bigint, bigint, date, jsonb) from public, anon;
grant execute on function public.set_up_money(smallint, bigint, bigint, bigint, date, jsonb) to authenticated;
