-- TOEFL iBT 2026 Prep — initial schema (plan §3)
-- Every table carries owner_id (defaults to auth.uid()) so RLS is a uniform
-- "owner_id = auth.uid()" check. Sign-ups are disabled; the app additionally
-- enforces OWNER_EMAIL on every request.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- enums-ish
-- Kept as text + check constraints (plan §3) so values stay easy to extend.

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null,
  exam_date     date,
  target_band   numeric(2,1) not null default 5.5 check (target_band between 1 and 6),
  feedback_lang text not null default 'en' check (feedback_lang in ('en','ru')),
  onboarded     boolean not null default false,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- items
create table public.items (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  section          text not null check (section in ('reading','listening','writing','speaking')),
  task_type        text not null,
  cefr_level       text not null check (cefr_level in ('B1','B2','C1','C2')),
  difficulty       numeric not null default 0,           -- internal (Elo-like) scale
  content          jsonb not null,
  answer_key       jsonb,
  explanation      jsonb,
  audio_paths      text[] not null default '{}',
  status           text not null default 'draft'
                   check (status in ('draft','validated','rejected','retired')),
  validator_report jsonb,
  source           text not null default 'ai',
  prompt_version   text,                                  -- which /prompts version produced it
  created_at       timestamptz not null default now()
);
create index items_bank_idx on public.items (owner_id, task_type, cefr_level, status);

-- ---------------------------------------------------------------- exams
create table public.exams (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null,
  scope       text not null check (scope in ('full','section','task_type','custom')),
  sections    text[] not null default '{}',
  task_types  text[] not null default '{}',
  difficulty  text not null default 'adaptive' check (difficulty in ('adaptive','B2','C1','C2')),
  structure   jsonb not null default '{}'::jsonb,
  timed       boolean not null default true,
  options     jsonb not null default '{}'::jsonb,         -- play_once, weak_spots, theme…
  created_at  timestamptz not null default now(),
  archived    boolean not null default false
);

-- ---------------------------------------------------------------- attempts
create table public.attempts (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exam_id      uuid references public.exams (id) on delete set null,
  mode         text not null check (mode in ('diagnostic','drill','mock','section','review')),
  section      text check (section in ('reading','listening','writing','speaking')),
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  status       text not null default 'in_progress'
               check (status in ('in_progress','completed','abandoned')),
  progress     jsonb not null default '{}'::jsonb,
  est_band     numeric(2,1),
  section_bands jsonb,
  meta         jsonb not null default '{}'::jsonb
);
create index attempts_owner_idx on public.attempts (owner_id, started_at desc);

-- ---------------------------------------------------------------- responses
create table public.responses (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  attempt_id  uuid not null references public.attempts (id) on delete cascade,
  item_id     uuid not null references public.items (id) on delete restrict,
  user_answer jsonb,
  is_correct  boolean,
  time_ms     integer,
  audio_path  text,
  transcript  text,
  scores      jsonb,
  feedback    jsonb,
  created_at  timestamptz not null default now()
);
create index responses_attempt_idx on public.responses (attempt_id);
create index responses_item_idx on public.responses (owner_id, item_id);

-- ---------------------------------------------------------------- skill_estimates
create table public.skill_estimates (
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_type   text not null,
  ability     numeric not null default 0,
  uncertainty numeric not null default 350,
  n           integer not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (owner_id, task_type)
);

-- ---------------------------------------------------------------- error_log
create table public.error_log (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  response_id    uuid references public.responses (id) on delete cascade,
  task_type      text not null,
  error_category text not null,
  detail         jsonb,
  resolved       boolean not null default false,
  created_at     timestamptz not null default now()
);
create index error_log_cat_idx on public.error_log (owner_id, error_category, created_at desc);

-- ---------------------------------------------------------------- vocab (SM-2)
create table public.vocab (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  term               text not null,
  definition         text,
  example            text,
  source_response_id uuid references public.responses (id) on delete set null,
  srs_due            date not null default current_date,
  srs_interval       integer not null default 0,
  srs_ease           numeric not null default 2.5,
  reps               integer not null default 0,
  created_at         timestamptz not null default now(),
  unique (owner_id, term)
);

-- ---------------------------------------------------------------- usage_log
-- Written only by the server (service role). The owner may read it.
create table public.usage_log (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid references auth.users (id) on delete cascade,
  route         text not null,
  model         text,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  audio_seconds numeric not null default 0,
  cost_usd      numeric(10,6) not null default 0,
  created_at    timestamptz not null default now()
);
create index usage_log_day_idx on public.usage_log (created_at);

-- Raw request log for rate limiting (server only, never exposed to clients).
create table public.api_requests (
  id         bigint generated always as identity primary key,
  owner_id   uuid,
  route      text not null,
  created_at timestamptz not null default now()
);
create index api_requests_window_idx on public.api_requests (route, created_at);

-- ---------------------------------------------------------------- RLS
alter table public.profiles        enable row level security;
alter table public.items           enable row level security;
alter table public.exams           enable row level security;
alter table public.attempts        enable row level security;
alter table public.responses       enable row level security;
alter table public.skill_estimates enable row level security;
alter table public.error_log       enable row level security;
alter table public.vocab           enable row level security;
alter table public.usage_log       enable row level security;
alter table public.api_requests    enable row level security;

create policy profiles_owner on public.profiles
  for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['items','exams','attempts','responses','skill_estimates','error_log','vocab']
  loop
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (owner_id = auth.uid()) with check (owner_id = auth.uid())',
      t || '_owner', t);
  end loop;
end $$;

-- usage_log: owner can read, nobody but the service role can write.
create policy usage_log_read on public.usage_log
  for select to authenticated using (owner_id = auth.uid());
-- api_requests: no policies → only the service role (bypasses RLS) can touch it.

revoke all on public.api_requests from anon, authenticated;
revoke insert, update, delete on public.usage_log from anon, authenticated;
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------- profile bootstrap
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- API guard
-- Atomic rate-limit + daily-budget check, called by the server with the
-- service role before any paid call. Returns allowed=false with a reason.
create function public.api_guard(
  p_owner          uuid,
  p_route          text,
  p_limit          integer,       -- max requests per window for this route
  p_window_seconds integer,
  p_budget_usd     numeric,       -- daily cap; null = route is free (no budget check)
  p_estimate_usd   numeric default 0,
  p_day_start      timestamptz default date_trunc('day', now())
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_spent numeric;
begin
  -- Serialise concurrent guard checks so two requests can't both slip under the cap.
  perform pg_advisory_xact_lock(hashtext('api_guard'));

  select count(*) into v_count
  from public.api_requests
  where route = p_route and created_at > now() - make_interval(secs => p_window_seconds);

  if v_count >= p_limit then
    return jsonb_build_object('allowed', false, 'reason', 'rate_limited', 'count', v_count);
  end if;

  select coalesce(sum(cost_usd), 0) into v_spent
  from public.usage_log where created_at >= p_day_start;

  if p_budget_usd is not null and v_spent + coalesce(p_estimate_usd, 0) > p_budget_usd then
    return jsonb_build_object('allowed', false, 'reason', 'budget_exceeded',
                              'spent_usd', v_spent, 'budget_usd', p_budget_usd);
  end if;

  insert into public.api_requests (owner_id, route) values (p_owner, p_route);
  delete from public.api_requests where created_at < now() - interval '1 day';

  return jsonb_build_object('allowed', true, 'spent_usd', v_spent, 'budget_usd', p_budget_usd);
end $$;

revoke execute on function public.api_guard(uuid,text,integer,integer,numeric,numeric,timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public)
values ('audio', 'audio', false)
on conflict (id) do nothing;

-- Objects live under "<owner uid>/..."
create policy audio_owner_rw on storage.objects
  for all to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);
