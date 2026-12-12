-- Phase 5 · Vocabulary: AI word lookups (cached), richer vocab cards, mastery,
-- and study settings (minutes per day, preferred vocabulary practice mode).

alter table public.profiles
  add column daily_minutes integer not null default 30 check (daily_minutes between 5 and 240),
  add column vocab_mode    text    not null default 'mixed'
    check (vocab_mode in ('en_ru', 'ru_en', 'definition', 'mixed'));

-- One AI lookup per (word, sentence): looking the same word up again in the same context is free.
create table public.word_lookups (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  term         text not null,
  context_hash text not null default '',
  entry        jsonb not null,
  model        text,
  created_at   timestamptz not null default now(),
  unique (owner_id, term, context_hash)
);
alter table public.word_lookups enable row level security;
create policy word_lookups_owner on public.word_lookups
  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.word_lookups to authenticated;
grant all on public.word_lookups to service_role;

alter table public.vocab
  add column part_of_speech   text,
  add column ipa              text,
  add column translation_ru   text,
  add column examples         jsonb not null default '[]'::jsonb,
  add column context          text,
  add column source           text,
  add column correct          integer not null default 0,
  add column wrong            integer not null default 0,
  add column mastery          numeric not null default 0 check (mastery between 0 and 1),
  add column last_reviewed_at timestamptz;
create index vocab_due_idx on public.vocab (owner_id, srs_due);
