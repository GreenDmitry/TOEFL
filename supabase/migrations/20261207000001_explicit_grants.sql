-- Explicit, least-privilege table grants.
-- New Supabase projects can be created with "Grant API access to new tables
-- automatically" turned OFF, so we never rely on default privileges.
-- Idempotent: safe to run on projects that already have the defaults.

-- Start from zero for the API roles on our tables.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;

grant usage on schema public to authenticated, service_role;

-- Signed-in owner (RLS still restricts every row to owner_id = auth.uid()).
grant select, update                 on public.profiles        to authenticated;
grant select, insert, update, delete on public.items           to authenticated;
grant select, insert, update, delete on public.exams           to authenticated;
grant select, insert, update, delete on public.attempts        to authenticated;
grant select, insert, update, delete on public.responses       to authenticated;
grant select, insert, update, delete on public.skill_estimates to authenticated;
grant select, insert, update, delete on public.error_log       to authenticated;
grant select, insert, update, delete on public.vocab           to authenticated;
grant select                         on public.usage_log       to authenticated;
-- api_requests: no grant (server only).

-- Server (service role bypasses RLS but still needs table privileges).
grant select, insert, update, delete on all tables    in schema public to service_role;
grant usage, select                  on all sequences in schema public to service_role;
grant execute on function public.api_guard(uuid,text,integer,integer,numeric,numeric,timestamptz) to service_role;

-- anon gets nothing at all.
