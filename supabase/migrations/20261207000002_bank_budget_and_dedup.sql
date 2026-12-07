-- Phase 2: separate monthly budget for item-bank generation, and embedding
-- based de-duplication of generated items.

-- ---------------------------------------------------------------- budget scopes
-- 'daily' = practice/scoring (capped by DAILY_BUDGET_USD per local day)
-- 'bank'  = item-bank generation + validation (capped by BANK_BUDGET_USD per local month)
alter table public.usage_log
  add column budget_scope text not null default 'daily' check (budget_scope in ('daily', 'bank'));
create index usage_log_scope_day_idx on public.usage_log (budget_scope, created_at);

drop function if exists public.api_guard(uuid, text, integer, integer, numeric, numeric, timestamptz);

create function public.api_guard(
  p_owner          uuid,
  p_route          text,
  p_limit          integer,       -- max requests per window for this route
  p_window_seconds integer,
  p_budget_usd     numeric,       -- cap for the scope; null = free route (no budget check)
  p_estimate_usd   numeric default 0,
  p_period_start   timestamptz default date_trunc('day', now()),  -- start of the budget period
  p_scope          text default 'daily'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_spent numeric;
begin
  if p_scope not in ('daily', 'bank') then
    raise exception 'invalid budget scope %', p_scope;
  end if;

  -- Serialise concurrent guard checks so two requests can't both slip under a cap.
  perform pg_advisory_xact_lock(hashtext('api_guard'));

  select count(*) into v_count
  from public.api_requests
  where route = p_route and created_at > now() - make_interval(secs => p_window_seconds);

  if v_count >= p_limit then
    return jsonb_build_object('allowed', false, 'reason', 'rate_limited', 'count', v_count);
  end if;

  select coalesce(sum(cost_usd), 0) into v_spent
  from public.usage_log
  where budget_scope = p_scope and created_at >= p_period_start;

  if p_budget_usd is not null and v_spent + coalesce(p_estimate_usd, 0) > p_budget_usd then
    return jsonb_build_object('allowed', false, 'reason', 'budget_exceeded', 'scope', p_scope,
                              'spent_usd', v_spent, 'budget_usd', p_budget_usd);
  end if;

  insert into public.api_requests (owner_id, route) values (p_owner, p_route);
  delete from public.api_requests where created_at < now() - interval '1 day';

  return jsonb_build_object('allowed', true, 'scope', p_scope, 'spent_usd', v_spent, 'budget_usd', p_budget_usd);
end $$;

revoke execute on function public.api_guard(uuid,text,integer,integer,numeric,numeric,timestamptz,text) from public, anon, authenticated;
grant  execute on function public.api_guard(uuid,text,integer,integer,numeric,numeric,timestamptz,text) to service_role;

-- ---------------------------------------------------------------- items: dedup + metadata
create extension if not exists vector with schema extensions;

alter table public.items
  add column topic        text,
  add column content_hash text,                         -- sha256 of the normalised content
  add column embedding    extensions.vector(1536);      -- text-embedding-3-small

create unique index items_content_hash_idx on public.items (owner_id, task_type, content_hash)
  where content_hash is not null;

-- Nearest existing items of the same task type (cosine similarity, 1 = identical).
create function public.similar_items(
  p_owner     uuid,
  p_task_type text,
  p_embedding extensions.vector(1536),
  p_limit     integer default 3
) returns table (id uuid, topic text, similarity double precision)
language sql stable security definer set search_path = '' as $$
  select i.id, i.topic, 1 - (i.embedding operator(extensions.<=>) p_embedding) as similarity
  from public.items i
  where i.owner_id = p_owner and i.task_type = p_task_type
    and i.embedding is not null and i.status in ('validated', 'draft')
  order by i.embedding operator(extensions.<=>) p_embedding
  limit p_limit
$$;

revoke execute on function public.similar_items(uuid,text,extensions.vector,integer) from public, anon, authenticated;
grant  execute on function public.similar_items(uuid,text,extensions.vector,integer) to service_role;

-- Bank stock per task type × level (Settings screen and auto top-up).
create view public.item_stock with (security_invoker = true) as
  select owner_id, section, task_type, cefr_level,
         count(*) filter (where status = 'validated') as validated,
         count(*) filter (where status = 'rejected')  as rejected,
         count(*) filter (where status = 'draft')     as draft
  from public.items
  group by owner_id, section, task_type, cefr_level;

grant select on public.item_stock to authenticated, service_role;
