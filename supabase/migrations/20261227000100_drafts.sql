-- Drafts from photos and statements, refunds, payments split between budgets, uneven shares and one-off bills.
-- Nothing in a draft counts anywhere until its owner approves it.

-- Reading photos sends them to an outside service, so it is off until the person turns it on.
alter table public.settings add column smart_since timestamptz;

-- A bill that comes only once ---------------------------------------------------

alter table public.bills
  drop constraint bills_cadence_check,
  drop constraint shared_bill,
  add constraint bills_cadence_check check (cadence in ('weekly', 'monthly', 'yearly', 'once')),
  -- A shared cost without a number of people is one where the person typed their own share.
  add constraint shared_bill check (
    (people is null or total_cents is not null) and (total_cents is null or total_cents >= amount_cents) and (total_cents is not null or not pays_all)
  );

-- Payments ------------------------------------------------------------------------

/* The pieces of a split payment: at least two, each more than zero, adding up to the payment. */
create function private.parts_fit(parts jsonb, whole bigint) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_typeof(parts) = 'array' and jsonb_array_length(parts) between 2 and 20
    and (select bool_and((p ->> 'cents')::bigint > 0) and sum((p ->> 'cents')::bigint) = whole from jsonb_array_elements(parts) p), false)
$$;
revoke all on function private.parts_fit(jsonb, bigint) from public, anon;
grant execute on function private.parts_fit(jsonb, bigint) to authenticated, service_role;

alter table public.transactions
  add column parts jsonb,                               -- [{category_id, cents}], when one payment belongs to several budgets
  add column items jsonb,                               -- [{name, cents}], the lines read from its receipt
  add column dismissed text[] not null default '{}',    -- warnings the person said are fine
  -- For finding a payment by any budget it belongs to.
  add column filed_under text generated always as (coalesce(parts::text, category_id::text)) stored,
  drop constraint transactions_kind_check,
  drop constraint sign_matches_kind,
  drop constraint only_spending_has_category,
  drop constraint shared_payment,
  drop constraint own_receipt,
  add constraint transactions_kind_check check (kind in (
    'opening', 'spending', 'refund', 'income', 'adjustment', 'bill', 'goal', 'debt', 'savings', 'lent', 'repaid')),
  add constraint sign_matches_kind check (
    case kind
      when 'spending' then delta_cents < 0
      when 'refund' then delta_cents > 0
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
  add constraint only_spending_has_category check (category_id is null or kind in ('spending', 'refund')),
  add constraint parts_add_up check (parts is null or (kind = 'spending' and category_id is null and private.parts_fit(parts, -delta_cents))),
  add constraint shared_payment check (
    (people is null or total_cents is not null)
    and (total_cents is null or (kind in ('spending', 'bill') and (people is null or people between 2 and 50) and total_cents between -delta_cents and 10000000000))
  ),
  add constraint own_receipt check (receipt_path is null or (kind in ('spending', 'refund', 'bill', 'income') and receipt_path like user_id::text || '/%'));

-- The one place that decides what counts as spending: a split payment counts in each of its budgets,
-- and a refund comes off the budget it belongs to.
create or replace view public.monthly_totals with (security_invoker = true) as
  select t.user_id, date_trunc('month', t.occurred_on)::date as month,
    case t.kind when 'refund' then 'spending' else t.kind end as kind, p.category_id, sum(p.cents)::bigint as total_cents
  from public.transactions t cross join lateral (
    select t.category_id, t.delta_cents as cents where t.parts is null
    union all
    select c.id, -(x ->> 'cents')::bigint from jsonb_array_elements(t.parts) x
      left join public.categories c on c.user_id = t.user_id and c.id = (x ->> 'category_id')::uuid
  ) p
  where t.kind in ('income', 'spending', 'refund', 'bill', 'debt', 'adjustment')
  group by t.user_id, date_trunc('month', t.occurred_on), case t.kind when 'refund' then 'spending' else t.kind end, p.category_id;

-- As before, and a payment may now be split between budgets.
drop function public.save_spending(uuid, text, bigint, uuid, date, bigint, smallint, boolean, text);
create function public.save_spending(
  payment uuid, title text, share bigint, budget uuid, on_day date,
  whole bigint default null, split smallint default null, paid_all boolean default false, receipt text default null, pieces jsonb default null
) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  saved uuid;
  lent bigint := case when paid_all and whole is not null then whole - share else 0 end;
begin
  if payment is null then
    insert into public.transactions (kind, delta_cents, label, category_id, occurred_on, total_cents, people, receipt_path, parts)
      values ('spending', -share, title, budget, on_day, whole, split, receipt, pieces) returning id into saved;
  else
    update public.transactions set delta_cents = -share, label = title, category_id = budget, occurred_on = on_day,
      total_cents = whole, people = split, receipt_path = coalesce(receipt, receipt_path), parts = pieces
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
revoke all on function public.save_spending(uuid, text, bigint, uuid, date, bigint, smallint, boolean, text, jsonb) from public, anon;
grant execute on function public.save_spending(uuid, text, bigint, uuid, date, bigint, smallint, boolean, text, jsonb) to authenticated;

-- Uploads and drafts --------------------------------------------------------------

-- A photo or PDF waiting to be read. Its file is deleted once no draft needs it.
create table public.uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  path text check (path like user_id::text || '/%'),
  hash text not null check (hash ~ '^[0-9a-f]{64}$'), -- the same file twice is noticed before it is read
  status text not null default 'waiting' check (status in ('waiting', 'reading', 'read', 'failed')),
  problem text check (char_length(problem) <= 300),
  tries smallint not null default 0,
  tried_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, hash)
);

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  upload_id uuid,
  source text not null check (source in ('photo', 'pdf', 'statement', 'typed')),
  ref text check (char_length(ref) between 1 and 200),  -- the bank's own ID, or a fingerprint of the row or photo
  status text not null default 'pending' check (status in ('pending', 'added', 'linked', 'dismissed')),
  seen jsonb not null,    -- what was read, never changed
  guess jsonb,            -- what was suggested, never changed once made
  entry jsonb not null,   -- what the person sees and edits, and in the end what they confirmed
  asking boolean not null default false, -- still to be sent for a suggestion
  dismissed text[] not null default '{}',
  payment_id uuid,        -- the payment it became, or was linked to
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (user_id, ref),
  check ((decided_at is null) = (status = 'pending')),
  foreign key (user_id, upload_id) references public.uploads (user_id, id) on delete set null (upload_id),
  foreign key (user_id, payment_id) references public.transactions (user_id, id) on delete set null (payment_id)
);
create index drafts_to_review on public.drafts (user_id, status, created_at);
create index drafts_by_payment on public.drafts (payment_id) where payment_id is not null;
create index drafts_by_upload on public.drafts (upload_id) where upload_id is not null;

revoke all on public.uploads, public.drafts from public, anon, authenticated;
grant select, insert, update, delete on public.uploads, public.drafts to authenticated;
do $$
declare t text;
begin
  foreach t in array array['uploads', 'drafts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format(
      'create policy "cleared only" on public.%I as restrictive for all to authenticated
         using ((select private.is_cleared())) with check ((select private.is_cleared()))', t);
  end loop;
end $$;

-- Turns approved drafts into records, all or nothing. Changing the draft first locks it, so pressing twice,
-- or on two devices at once, can't add a payment twice. Runs as the person, so every rule above still applies.
-- Each entry holds: draft, entry, rows (the payment first), and bill for one to add or change.
create function public.record_drafts(new_budgets jsonb, entries jsonb) returns void
language plpgsql security invoker set search_path = ''
as $$
declare e jsonb;
begin
  insert into public.categories (id, name, icon, color, position)
    select id, name, icon, color, position from jsonb_to_recordset(new_budgets) as b (id uuid, name text, icon text, color text, position integer);
  for e in select value from jsonb_array_elements(entries) loop
    update public.drafts set status = 'added', decided_at = now(), entry = e -> 'entry', asking = false
      where id = (e ->> 'draft')::uuid and status = 'pending';
    if not found then raise exception 'already decided' using errcode = 'P0002'; end if;
    insert into public.transactions (id, kind, delta_cents, label, category_id, parts, items, receipt_path, occurred_on, total_cents, people,
        shared_id, savings_id, to_savings_id, bill_id, due_on, payday_on)
      select id, kind, delta_cents, label, category_id, parts, items, receipt_path, occurred_on, total_cents, people,
        shared_id, savings_id, to_savings_id, bill_id, due_on, payday_on
      from jsonb_to_recordset(e -> 'rows') as r (id uuid, kind text, delta_cents bigint, label text, category_id uuid, parts jsonb, items jsonb, receipt_path text,
        occurred_on date, total_cents bigint, people smallint, shared_id uuid, savings_id uuid, to_savings_id uuid, bill_id uuid, due_on date, payday_on date);
    update public.drafts set payment_id = (e -> 'rows' -> 0 ->> 'id')::uuid where id = (e ->> 'draft')::uuid;
    insert into public.bills (id, name, icon, color, amount_cents, total_cents, people, pays_all, cadence, first_due)
      select id, name, icon, color, amount_cents, total_cents, people, pays_all, cadence, first_due
      from jsonb_to_record(e -> 'bill') as b (id uuid, name text, icon text, color text, amount_cents bigint, total_cents bigint, people smallint, pays_all boolean, cadence text, first_due date)
      where id is not null
      on conflict (id) do update set amount_cents = excluded.amount_cents, total_cents = excluded.total_cents, people = excluded.people, pays_all = excluded.pays_all;
  end loop;
end $$;

-- Ties a draft to a payment that is already recorded. The amount, day and kind of that payment never change:
-- it only gains a receipt or item list it didn't have, and a split if the person asked for one.
create function public.link_draft(draft uuid, payment uuid, receipt text, lines jsonb, pieces jsonb) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.drafts set status = 'linked', decided_at = now(), payment_id = payment, asking = false where id = draft and status = 'pending';
  if not found then raise exception 'already decided' using errcode = 'P0002'; end if;
  update public.transactions set receipt_path = coalesce(receipt_path, receipt), items = coalesce(items, lines),
    parts = coalesce(pieces, parts), category_id = case when pieces is null then category_id end
    where id = payment;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end $$;

revoke all on function public.record_drafts(jsonb, jsonb), public.link_draft(uuid, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.record_drafts(jsonb, jsonb), public.link_draft(uuid, uuid, text, jsonb, jsonb) to authenticated;
