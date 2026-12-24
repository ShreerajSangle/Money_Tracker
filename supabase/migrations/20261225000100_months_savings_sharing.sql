-- Pay schedules, monthly and yearly budgets, savings accounts, shared expenses and receipts.

-- Pay schedules ---------------------------------------------------------------

alter table public.settings
  add column pay_cadence text not null default 'weekly'
    check (pay_cadence in ('weekly', 'fortnightly', 'four-weekly', 'monthly', 'irregular')),
  add column pay_anchor date,                          -- any one payday; the others are counted from it
  add column pay_since date not null default current_date; -- paydays before this schedule began aren't asked about
update public.settings set pay_anchor = date '2026-01-05' + (payday_weekday - 1), pay_since = created_at::date;
alter table public.settings
  alter column pay_anchor set not null,
  -- payday_weekday is the day a spending week starts. It is payday itself when pay comes in whole weeks.
  add constraint week_matches_payday check (pay_cadence in ('monthly', 'irregular') or payday_weekday = extract(isodow from pay_anchor));

-- Budgets by month or year ----------------------------------------------------

alter table public.categories rename column weekly_limit_cents to limit_cents;
alter table public.categories add column period text not null default 'monthly' check (period in ('monthly', 'yearly'));
update public.categories set limit_cents = least(100000000, round(limit_cents * 52 / 12.0));

alter table public.budget_moves rename column week_start to period_start;
alter index public.budget_moves_by_week rename to budget_moves_by_period;
update public.budget_moves set period_start = date_trunc('month', period_start)::date;
alter table public.budget_moves add constraint starts_a_month check (extract(day from period_start) = 1);

-- Savings accounts ------------------------------------------------------------

create table public.savings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- What it holds now is start_cents plus every transfer recorded here.
  start_cents bigint not null default 0 check (abs(start_cents) <= 1000000000),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

revoke all on public.savings from public, anon, authenticated;
grant select, insert, update, delete on public.savings to authenticated;
alter table public.savings enable row level security;
create policy "own rows" on public.savings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "cleared only" on public.savings as restrictive for all to authenticated
  using ((select private.is_cleared())) with check ((select private.is_cleared()));

-- Shared bills, and bills paid from savings -----------------------------------

alter table public.bills
  add column savings_id uuid,
  -- amount_cents stays this person's own share. These hold the whole bill, for a shared one.
  add column total_cents bigint check (total_cents <= 100000000),
  add column people smallint check (people between 2 and 50),
  add column pays_all boolean not null default false,
  add constraint shared_bill check (
    (total_cents is null) = (people is null) and (total_cents is null or total_cents >= amount_cents) and (total_cents is not null or not pays_all)
  ),
  add foreign key (user_id, savings_id) references public.savings (user_id, id) on delete set null (savings_id);

-- Transfers, and money lent when paying for others ----------------------------
-- 'savings' moves money between a person's own accounts. 'lent' is the part of a shared
-- payment that was for other people, and 'repaid' is that money coming back.
-- None of the three is income or spending, so monthly_totals leaves them out.

alter table public.transactions
  add constraint transactions_per_person unique (user_id, id),
  add column savings_id uuid,
  add column shared_id uuid,      -- the shared payment this was lent for, or paid back on
  add column total_cents bigint,  -- the whole amount of a shared payment; delta_cents is this person's share
  add column people smallint,
  add column receipt_path text,
  drop constraint transactions_kind_check,
  drop constraint sign_matches_kind,
  drop constraint links_match_kind,
  add constraint transactions_kind_check check (kind in (
    'opening', 'spending', 'income', 'adjustment', 'bill', 'goal', 'debt', 'savings', 'lent', 'repaid')),
  add constraint sign_matches_kind check (
    case kind
      when 'spending' then delta_cents < 0
      when 'bill' then delta_cents < 0
      when 'debt' then delta_cents < 0
      when 'lent' then delta_cents < 0
      when 'repaid' then delta_cents > 0
      when 'goal' then delta_cents <> 0
      when 'savings' then delta_cents <> 0
      when 'income' then delta_cents > 0 or (delta_cents = 0 and payday_on is not null)
      else true
    end
  ),
  add constraint links_match_kind check (
    (bill_id is null or kind = 'bill') and (debt_id is null or kind = 'debt')
    and (goal_id is not null) = (kind = 'goal')
    and (savings_id is not null) = (kind = 'savings')
    and (shared_id is not null) = (kind in ('lent', 'repaid'))
    and (due_on is null or kind in ('bill', 'debt')) and (payday_on is null or kind = 'income')
  ),
  add constraint shared_payment check (
    (total_cents is null) = (people is null)
    and (total_cents is null or (kind in ('spending', 'bill') and people between 2 and 50 and total_cents between -delta_cents and 100000000))
  ),
  -- A receipt can only sit in its owner's own folder.
  add constraint own_receipt check (receipt_path is null or (kind = 'spending' and receipt_path like user_id::text || '/%')),
  -- Deleting the account from the app returns its transfers to the balance, as with a goal.
  add foreign key (user_id, savings_id) references public.savings (user_id, id) on delete cascade,
  -- Undoing a shared payment undoes what was lent and paid back on it.
  add foreign key (user_id, shared_id) references public.transactions (user_id, id) on delete cascade;

create unique index transactions_lent_once on public.transactions (shared_id) where kind = 'lent';
create index transactions_by_shared on public.transactions (shared_id) where shared_id is not null;
create index transactions_by_savings on public.transactions (savings_id) where savings_id is not null;

create view public.savings_totals with (security_invoker = true) as
  select user_id, savings_id, date_trunc('month', occurred_on)::date as month,
    coalesce(sum(-delta_cents) filter (where delta_cents < 0), 0)::bigint as in_cents,
    coalesce(sum(delta_cents) filter (where delta_cents > 0), 0)::bigint as out_cents
  from public.transactions where kind = 'savings'
  group by user_id, savings_id, date_trunc('month', occurred_on);

create view public.owed_to_me with (security_invoker = true) as
  select p.user_id, p.id as shared_id, p.label, p.occurred_on, p.total_cents, p.people, sum(-t.delta_cents)::bigint as owed_cents
  from public.transactions t join public.transactions p on p.user_id = t.user_id and p.id = t.shared_id
  group by p.user_id, p.id, p.label, p.occurred_on, p.total_cents, p.people
  having sum(-t.delta_cents) <> 0;

revoke all on public.savings_totals, public.owed_to_me from public, anon, authenticated;
grant select on public.savings_totals, public.owed_to_me to authenticated;

-- Adds or changes a payment together with what it lent, all or nothing.
-- Runs as the person, so the rules above still apply.
create function public.save_spending(
  payment uuid, title text, share bigint, budget uuid, on_day date,
  whole bigint default null, split smallint default null, paid_all boolean default false, receipt text default null
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  saved uuid;
  lent bigint := case when paid_all and whole is not null then whole - share else 0 end;
begin
  if payment is null then
    insert into public.transactions (kind, delta_cents, label, category_id, occurred_on, total_cents, people, receipt_path)
      values ('spending', -share, title, budget, on_day, whole, split, receipt) returning id into saved;
  else
    update public.transactions set delta_cents = -share, label = title, category_id = budget, occurred_on = on_day,
      total_cents = whole, people = split, receipt_path = coalesce(receipt, receipt_path)
      where id = payment and kind = 'spending' returning id into saved;
    if saved is null then raise exception 'not found' using errcode = 'P0002'; end if;
    if lent < (select coalesce(sum(delta_cents), 0) from public.transactions where shared_id = saved and kind = 'repaid') then
      raise exception 'more has been paid back than this lends' using errcode = 'P0001';
    end if;
    delete from public.transactions where shared_id = saved and kind = 'lent';
  end if;
  if lent > 0 then
    insert into public.transactions (kind, delta_cents, label, shared_id, occurred_on) values ('lent', -lent, title, saved, on_day);
  end if;
end $$;
revoke all on function public.save_spending(uuid, text, bigint, uuid, date, bigint, smallint, boolean, text) from public, anon;
grant execute on function public.save_spending(uuid, text, bigint, uuid, date, bigint, smallint, boolean, text) to authenticated;

-- First-time setup, now with a pay schedule and time zone -----------------------

drop function public.set_up_money(smallint, bigint, bigint, bigint, date, jsonb);
create function public.set_up_money(
  payday smallint, cadence text, anchor date, typical_pay bigint, cushion bigint, balance bigint, start_on date, zone text, budgets jsonb
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.settings (payday_weekday, pay_cadence, pay_anchor, pay_since, typical_pay_cents, cushion_cents, time_zone)
    values (payday, cadence, anchor, start_on, typical_pay, cushion, zone);
  insert into public.transactions (kind, delta_cents, label, occurred_on)
    values ('opening', balance, 'Starting balance', start_on);
  insert into public.categories (name, icon, color, limit_cents, position)
    select b ->> 'name', b ->> 'icon', b ->> 'color', (b ->> 'limit')::bigint, n
    from jsonb_array_elements(budgets) with ordinality as list (b, n);
end $$;
revoke all on function public.set_up_money(smallint, text, date, bigint, bigint, bigint, date, text, jsonb) from public, anon;
grant execute on function public.set_up_money(smallint, text, date, bigint, bigint, bigint, date, text, jsonb) to authenticated;

-- Receipts: private files, each in a folder named after its owner ---------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('receipts', 'receipts', false, 4194304, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
create policy "own receipts, cleared only" on storage.objects for all to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_cleared()))
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_cleared()));
