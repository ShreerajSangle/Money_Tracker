-- A code keeps someone signed in for 30 days. SESSION_DAYS in src/lib/session-rules.ts is the same limit,
-- and tests/db/privacy.test.ts checks that the two agree.
create or replace function private.passed_mfa_since(reset_at timestamptz) returns boolean
language sql stable set search_path = ''
as $$
  -- Token times are whole seconds, so compare against the start of the second.
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false)
     and coalesce(private.mfa_at() >= date_trunc('second', reset_at), false)
     and coalesce(private.mfa_at() > now() - interval '30 days', false)
$$;
