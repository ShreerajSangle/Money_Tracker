-- Access control and the first money tables.
--
-- Every money table is guarded by the same three checks, made on every request:
--   1. the row belongs to the signed-in person
--   2. they passed MFA, after any access reset
--   3. their membership is still active
-- The app repeats these checks, but must never be the only thing making them.

create schema if not exists private;
revoke all on schema private from public;

-- Members ---------------------------------------------------------------

create table public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  role text not null default 'member' check (role in ('owner', 'member')),
  status text not null default 'invited' check (status in ('invited', 'active', 'removed')),
  -- Authenticator codes entered before this moment no longer count.
  access_reset_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint owner_keeps_access check (not (role = 'owner' and status = 'removed'))
);

create unique index members_single_owner on public.members (role) where role = 'owner';

-- Checks used by the policies ---------------------------------------------

-- When the current session last passed an authenticator check, or null.
create function private.mfa_at() returns timestamptz
language sql stable set search_path = ''
as $$
  select to_timestamp(max((entry ->> 'timestamp')::double precision))
  from jsonb_array_elements(
    case when jsonb_typeof(auth.jwt() -> 'amr') = 'array'
      then auth.jwt() -> 'amr' else '[]'::jsonb end
  ) as entry
  where jsonb_typeof(entry) = 'object' and entry ->> 'method' in ('totp', 'mfa/totp')
$$;

create function private.passed_mfa_since(reset_at timestamptz) returns boolean
language sql stable set search_path = ''
as $$
  -- Token times are whole seconds, so compare against the start of the second.
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false)
     and coalesce(private.mfa_at() >= date_trunc('second', reset_at), false)
$$;

-- True when this session began from a one-time link issued after the last reset.
-- A password alone, or a session from before the reset, must never be enough to rejoin.
create function private.opened_link_since(reset_at timestamptz) returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(
      case when jsonb_typeof(auth.jwt() -> 'amr') = 'array'
        then auth.jwt() -> 'amr' else '[]'::jsonb end
    ) as entry
    where jsonb_typeof(entry) = 'object'
      and entry ->> 'method' in ('otp', 'invite', 'recovery')
      and to_timestamp((entry ->> 'timestamp')::double precision) >= date_trunc('second', reset_at)
  )
$$;

create function private.is_cleared() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = auth.uid()
      and m.status = 'active'
      and private.passed_mfa_since(m.access_reset_at)
  )
$$;

create function private.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_cleared() and exists (
    select 1 from public.members m
    where m.user_id = auth.uid() and m.role = 'owner'
  )
$$;

revoke all on all functions in schema private from public;
grant usage on schema private to authenticated;
grant execute on function private.is_cleared(), private.is_owner() to authenticated;

-- Money tables --------------------------------------------------------------

create table public.settings (
  user_id uuid primary key default auth.uid() references public.members (user_id) on delete cascade,
  payday_weekday smallint not null check (payday_weekday between 1 and 7), -- 1 = Monday
  typical_pay_cents bigint not null default 0 check (typical_pay_cents between 0 and 100000000),
  cushion_cents bigint not null default 0 check (cushion_cents between 0 and 100000000),
  time_zone text not null default 'Europe/Dublin' check (char_length(time_zone) between 1 and 64),
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  icon text not null default 'circle' check (icon ~ '^[a-z0-9-]{1,40}$'),
  color text not null default 'burgundy'
    check (color in ('burgundy', 'champagne', 'midnight', 'moss', 'clay', 'umber', 'sage', 'slate')),
  weekly_limit_cents bigint not null default 0 check (weekly_limit_cents between 0 and 100000000),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create unique index categories_name_per_person on public.categories (user_id, lower(name));

-- Every movement of money. The balance is always the sum of these rows.
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  kind text not null check (kind in ('opening', 'spending', 'income', 'adjustment')),
  delta_cents bigint not null check (abs(delta_cents) <= 100000000),
  label text not null check (char_length(label) between 1 and 120),
  category_id uuid,
  occurred_on date not null,
  created_at timestamptz not null default now(),
  constraint sign_matches_kind check (
    case kind when 'spending' then delta_cents < 0 when 'income' then delta_cents > 0 else true end
  ),
  constraint only_spending_has_category check (category_id is null or kind = 'spending'),
  -- The pair of columns stops a payment pointing at someone else's category.
  foreign key (user_id, category_id) references public.categories (user_id, id)
    on delete set null (category_id)
);

create index transactions_by_day on public.transactions (user_id, occurred_on desc, created_at desc);
create unique index transactions_one_opening on public.transactions (user_id) where kind = 'opening';

create view public.bank_balance with (security_invoker = true) as
  select user_id, sum(delta_cents)::bigint as balance_cents
  from public.transactions group by user_id;

-- Activity log. Never holds amounts or descriptions of money. ---------------

create table public.activity_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.members (user_id) on delete cascade,
  kind text not null check (kind in (
    'signed_in', 'joined', 'downloaded', 'signed_out_everywhere', 'invited', 'removed', 'access_reset'
  )),
  created_at timestamptz not null default now()
);

create index activity_log_recent on public.activity_log (created_at desc);

-- Permissions -----------------------------------------------------------------
-- Supabase grants broad access to new tables by default. Take it all back, then
-- give signed-in people only what the app needs.

revoke all on public.members, public.settings, public.categories, public.transactions,
  public.bank_balance, public.activity_log from public, anon, authenticated;

grant select on public.members, public.activity_log, public.bank_balance to authenticated;
grant select, insert, update, delete on public.settings, public.categories, public.transactions
  to authenticated;

alter table public.members enable row level security;
alter table public.settings enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.activity_log enable row level security;

-- People can see their own membership before MFA, so the app can guide setup.
create policy "see own membership" on public.members for select to authenticated
  using (user_id = (select auth.uid()));
create policy "owner sees members" on public.members for select to authenticated
  using ((select private.is_owner()));

create policy "see own activity" on public.activity_log for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_cleared()));
create policy "owner sees activity" on public.activity_log for select to authenticated
  using ((select private.is_owner()));

-- "own rows" allows access. "cleared only" is restrictive, so it must also pass,
-- whatever other policies are added later.
do $$
declare t text;
begin
  foreach t in array array['settings', 'categories', 'transactions'] loop
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format(
      'create policy "cleared only" on public.%I as restrictive for all to authenticated
         using ((select private.is_cleared())) with check ((select private.is_cleared()))', t);
  end loop;
end $$;

-- Actions people can take on their own membership ------------------------------

-- Finishes joining. Needs both a one-time link and an authenticator code used since
-- the last reset, so neither a stolen session nor a stolen password can switch access on.
create function public.finish_joining() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.members m set status = 'active'
  where m.user_id = auth.uid() and m.status = 'invited'
    and private.opened_link_since(m.access_reset_at)
    and private.passed_mfa_since(m.access_reset_at);
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.activity_log (user_id, kind) values (auth.uid(), 'joined');
end $$;

-- Ends every session at once, this one included.
create function public.end_all_sessions() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_cleared() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- One second ahead, because token times are whole seconds.
  update public.members set access_reset_at = now() + interval '1 second'
  where user_id = auth.uid();
  insert into public.activity_log (user_id, kind) values (auth.uid(), 'signed_out_everywhere');
end $$;

create function public.log_activity(activity text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_cleared() or activity is null or activity not in ('signed_in', 'downloaded') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.activity_log (user_id, kind)
  select auth.uid(), activity
  where not exists (
    select 1 from public.activity_log l
    where l.user_id = auth.uid() and l.kind = activity and l.created_at > now() - interval '10 seconds'
  );
end $$;

revoke all on function public.finish_joining(), public.end_all_sessions(), public.log_activity(text)
  from public, anon;
grant execute on function public.finish_joining(), public.end_all_sessions(), public.log_activity(text)
  to authenticated;
