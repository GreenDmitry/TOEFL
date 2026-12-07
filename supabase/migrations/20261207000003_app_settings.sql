-- In-app settings (Settings screen). The server enforces hard ceilings from
-- env vars (MAX_DAILY_BUDGET_USD, MAX_BANK_BUDGET_USD), so a value written
-- here can lower spending freely but never raise it above the ceiling.
alter table public.profiles
  add column daily_budget_usd numeric(8,2) check (daily_budget_usd is null or daily_budget_usd >= 0),
  add column bank_budget_usd  numeric(8,2) check (bank_budget_usd  is null or bank_budget_usd  >= 0),
  add column validator_mode   text not null default 'primary'
    check (validator_mode in ('primary', 'strong', 'both'));

comment on column public.profiles.validator_mode is
  'Item validation: primary = OPENAI_MODEL_VALIDATE, strong = OPENAI_MODEL_SCORE, both = must pass both';
