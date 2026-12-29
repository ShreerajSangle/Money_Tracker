-- Admin for one email address only, and limits on guessing, downloads, files and AI requests.

-- Who the owner is ----------------------------------------------------------------

-- One row at most. The address is kept here and in the OWNER_EMAIL setting, and must never be written in the code.
create table private.owner (
  only_one boolean primary key default true check (only_one),
  email text not null check (email = lower(email) and email like '%_@_%')
);
alter table private.owner enable row level security;
revoke all on private.owner from public, anon, authenticated;

-- Whoever already is the owner. A new site has nobody yet: scripts/owner-link.mjs fills it in.
insert into private.owner (email)
  select lower(u.email) from public.members m join auth.users u on u.id = m.user_id where m.role = 'owner' and u.email is not null;

-- The role, the address and a passed code. Without an address set, nobody is let in.
create or replace function private.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_cleared() and exists (
    select 1 from public.members m
      join auth.users u on u.id = m.user_id
      join private.owner o on o.email = lower(u.email)
    where m.user_id = auth.uid() and m.role = 'owner'
  )
$$;

create function public.set_owner_email(address text) returns void
language sql security definer set search_path = ''
as $$
  insert into private.owner (email) values (lower(address)) on conflict (only_one) do update set email = excluded.email
$$;

-- Limits ----------------------------------------------------------------------------

-- How often something was tried. `key` is a scrambled form of an email, person or connection, made in
-- src/lib/limits.ts, so nothing here says who it was. Rows go after a day, whenever the next one is counted.
create table private.tries (
  kind text not null check (kind in ('password', 'code', 'link', 'download', 'file', 'ai')),
  key text not null check (key ~ '^[0-9a-f]{64}$'),
  used integer not null default 0,
  started_at timestamptz not null default now(),
  stopped integer not null default 0,  -- how often it was refused, for the owner to see
  stopped_at timestamptz,
  primary key (kind, key)
);
create index tries_by_age on private.tries (started_at);
alter table private.tries enable row level security;
revoke all on private.tries from public, anon, authenticated;

-- Counts one try against every key, each with its own most. Returns 0 to go ahead, or the seconds to wait.
-- Locking each row first means many tries at the same moment can't slip past.
create function public.take_turn(what text, keys text[], most integer[], seconds integer) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  t private.tries;
  wait integer;
begin
  if cardinality(keys) = 0 or cardinality(keys) is distinct from cardinality(most) then raise exception 'one limit for each key'; end if;
  delete from private.tries where started_at < now() - interval '1 day' and coalesce(stopped_at, '-infinity') < now() - interval '1 day';
  for i in 1 .. cardinality(keys) loop
    insert into private.tries as old (kind, key) values (what, keys[i])
      on conflict (kind, key) do update set
        used = case when old.started_at <= now() - make_interval(secs => seconds) then 0 else old.used end,
        started_at = case when old.started_at <= now() - make_interval(secs => seconds) then now() else old.started_at end
      returning * into t;
    if t.used >= most[i] then
      update private.tries set stopped = stopped + 1, stopped_at = now() where kind = what and key = keys[i];
      wait := ceil(extract(epoch from t.started_at + make_interval(secs => seconds) - now()));
      return greatest(1, wait);
    end if;
  end loop;
  update private.tries set used = used + 1 where kind = what and key = any (keys);
  return 0;
end $$;

-- For a try that wasn't a wrong guess after all.
create function public.give_back(what text, keys text[]) returns void
language sql security definer set search_path = ''
as $$
  update private.tries set used = greatest(0, used - 1) where kind = what and key = any (keys)
$$;

-- For Admin: how often signing in was stopped in the last day. Says how many, never who.
create function public.stopped_tries() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'times', times, 'last_at', last_at) order by last_at desc), '[]')
  from (
    select kind, sum(stopped) as times, max(stopped_at) as last_at from private.tries
    where kind in ('password', 'code', 'link') and stopped_at > now() - interval '1 day' and private.is_owner()
    group by kind
  ) s
$$;

-- How much room someone's files take up. Runs as them, so only their own folder is counted.
create function public.stored_bytes() returns bigint
language sql stable security invoker set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o
  where o.bucket_id = 'receipts' and (storage.foldername(o.name))[1] = (select auth.uid())::text
$$;

revoke all on function public.set_owner_email(text), public.take_turn(text, text[], integer[], integer), public.give_back(text, text[]),
  public.stopped_tries(), public.stored_bytes() from public, anon, authenticated;
grant execute on function public.set_owner_email(text), public.take_turn(text, text[], integer[], integer), public.give_back(text, text[]) to service_role;
grant execute on function public.stopped_tries(), public.stored_bytes() to authenticated;
