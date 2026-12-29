-- Work that took one request for each row, done in one. Each function runs as the person who calls it,
-- so the "own rows" and "cleared only" rules decide what it can see and change.

-- Changes waiting drafts, each to its own values, or discards them. A field that isn't named stays as it is. Anything already
-- decided is left alone, and with `only_asking` so is anything the person has settled since it was sent off.
create function public.change_drafts(changes jsonb, only_asking boolean default false) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare changed integer;
begin
  update public.drafts d set
    entry = coalesce(c.entry, d.entry), guess = coalesce(c.guess, d.guess),
    dismissed = coalesce(c.dismissed, d.dismissed), asking = coalesce(c.asking, d.asking) and c.discard is not true,
    status = case when c.discard then 'dismissed' else d.status end, decided_at = case when c.discard then now() end
  from jsonb_to_recordset(changes) as c (id uuid, entry jsonb, guess jsonb, dismissed text[], asking boolean, discard boolean)
  where d.id = c.id and d.status = 'pending' and (d.asking or not only_asking);
  get diagnostics changed = row_count;
  return changed;
end $$;

-- Lets go of the files of these uploads, unless a draft from them still waits. Returns the ones no payment
-- keeps either: those can be deleted.
create function public.release_files(files uuid[]) returns text[]
language plpgsql security invoker set search_path = ''
as $$
declare unused text[];
begin
  with done as (
    select u.id, u.path from public.uploads u
    where u.id = any (files) and u.path is not null
      and not exists (select 1 from public.drafts d where d.upload_id = u.id and d.status = 'pending')
    for update
  ), cleared as (
    update public.uploads u set path = null from done where u.id = done.id returning done.path
  )
  select coalesce(array_agg(c.path), '{}') into unused from cleared c
    where not exists (select 1 from public.transactions t where t.receipt_path = c.path);
  return unused;
end $$;

-- How many approved suggestions were filed under something else later, without reading every payment to count them.
create function public.refiled_payments() returns integer
language sql stable security invoker set search_path = ''
as $$
  select count(*)::integer from public.drafts d join public.transactions t on t.id = d.payment_id
  where d.status = 'added' and d.source <> 'typed' and d.guess is not null and d.entry ->> 'kind' = 'spending' and d.entry ->> 'parts' is null
    and t.parts is null and (t.kind <> 'spending' or t.category_id::text is distinct from d.entry ->> 'category')
$$;

revoke all on function public.change_drafts(jsonb, boolean), public.release_files(uuid[]), public.refiled_payments() from public, anon;
grant execute on function public.change_drafts(jsonb, boolean), public.release_files(uuid[]), public.refiled_payments() to authenticated;

-- Each of these answers a question asked on every page or every approval. Measured with 80,000 payments.
create index transactions_balance on public.transactions (user_id) include (bank_cents);                                       -- the main account's balance
create index transactions_shared on public.transactions (user_id, occurred_on desc) where people >= 2;                         -- how many people shared the last cost
create index transactions_by_receipt on public.transactions (user_id, receipt_path) where receipt_path is not null;           -- whether a payment keeps a file
