-- AI assistants (ChatGPT / Claude) reading the app's data through MCP, with
-- OAuth 2.1 (authorization code + PKCE). Read-only access to the owner's data.
-- These tables are server-only: RLS is on and there are NO policies, so only
-- the service role (API routes) can touch them.

create table public.oauth_clients (
  client_id      text primary key,          -- random id (dynamic registration) or an https URL (client metadata document)
  client_name    text not null,
  redirect_uris  text[] not null,
  created_at     timestamptz not null default now()
);

create table public.oauth_codes (
  code_hash       text primary key,          -- sha-256 of the one-time code
  client_id       text not null references public.oauth_clients (client_id) on delete cascade,
  owner_id        uuid not null references auth.users (id) on delete cascade,
  redirect_uri    text not null,
  code_challenge  text not null,             -- PKCE S256
  scope           text not null default 'read',
  resource        text,
  expires_at      timestamptz not null,
  used            boolean not null default false
);

create table public.oauth_tokens (
  id               uuid primary key default gen_random_uuid(),
  client_id        text not null references public.oauth_clients (client_id) on delete cascade,
  owner_id         uuid not null references auth.users (id) on delete cascade,
  access_hash      text not null unique,
  refresh_hash     text not null unique,
  scope            text not null default 'read',
  access_expires   timestamptz not null,
  refresh_expires  timestamptz not null,
  created_at       timestamptz not null default now(),
  last_used_at     timestamptz,
  revoked          boolean not null default false
);
create index oauth_tokens_owner_idx on public.oauth_tokens (owner_id, revoked);

alter table public.oauth_clients enable row level security;
alter table public.oauth_codes   enable row level security;
alter table public.oauth_tokens  enable row level security;
grant all on public.oauth_clients, public.oauth_codes, public.oauth_tokens to service_role;
