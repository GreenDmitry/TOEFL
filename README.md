# TOEFL iBT 2026 Prep (personal PWA)

Single-owner prep app for the **new TOEFL iBT format (since 21 Jan 2026)**, 1–6 band scale.
Next.js 16 (App Router, Cache Components) · Tailwind 4 · Supabase · OpenAI · Azure Speech · Serwist SW.

Build plan: see the hand-off spec. **Status: Phases 1–2 complete; Phase 3 (Listening) complete — iPhone audio check pending.**

## Layout

| Path | What |
|---|---|
| `config/exam.ts` | §2 exam spec: sections, 12 task types, module layouts, timing (configurable) |
| `config/scoring.ts` | band rounding, overall band, R/L band tables (provisional), writing double-run, speaking weights, Elo constants |
| `config/pricing.ts` | per-model prices for `usage_log.cost_usd` — **verify before relying on the budget** |
| `supabase/migrations/` | schema (§3) + RLS + `api_guard()` + `audio` storage bucket |
| `src/proxy.ts` | session refresh, owner-only page access, early 401/403 on `/api` |
| `src/lib/api/guard.ts` | `guarded()` wrapper every `/api/*` route uses: session → owner → rate limit → budget cap |
| `src/sw/sw.ts` → `public/sw.js` | service worker (built by `scripts/build-sw.mjs` before `next build`) |
| `prompts/` | versioned prompts: `_shared/*`, `<task>/{generate,validate,score}.md`, original `exemplar.json` |
| `src/lib/bank/` | task schemas + format checks, generation → checks → dedup → blind validation pipeline |
| `src/lib/writing/` | rubric scoring (double run, median of 3 on disagreement), corrected-version diff |
| `scripts/gen.ts` | `npm run gen -- --task=all --level=all --target=20` fills the bank from the CLI |
| `scripts/score-consistency.ts` | `npm run score:check` — writing scores must agree within ±0.5 |

## Local development

```bash
npm install
npx supabase start                          # Docker required; applies migrations
cp .env.example .env.local                  # fill with the values `supabase status` prints
OWNER_PASSWORD='choose-a-password' npm run owner:create
npm run dev                                 # http://127.0.0.1:3000
```

## Tests

```bash
npm test            # unit (Vitest): band maths, pricing, time zones, owner checks
npm run db:test     # RLS / privilege checks against local Supabase
npm run build && npm run e2e   # Playwright: desktop + iPhone viewport (Chromium)
```

## Deploy (Supabase cloud + Vercel)

1. **Supabase**: create a project. Under *Data access*: keep **Enable Data API** on, tick **Enable RLS on new tables automatically**;
   "Grant API access to new tables automatically" can stay off (`20261207000001_explicit_grants.sql` grants exactly what is needed).
   Apply the migrations **in filename order** (`npx supabase link --project-ref <ref> && npx supabase db push`, or paste each
   file into the SQL Editor). In *Authentication → Providers → Email*: keep email+password on, **turn off "Allow new users to sign up"**.
   Set *Site URL* to your Vercel URL.
2. Create the owner: `node --env-file=.env.production scripts/create-owner.mjs` with `OWNER_PASSWORD` set.
3. **Vercel**: import the repo; add every variable from `.env.example` (keys only in Vercel env, never in code).
   `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `AZURE_SPEECH_KEY` must **not** have the `NEXT_PUBLIC_` prefix.
4. iPhone: open the Vercel URL in Safari → Share → *Add to Home Screen*.

## Security model

- Sign-ups disabled; `OWNER_EMAIL` enforced in the proxy **and** in every route handler.
- RLS on every table: `owner_id = auth.uid()`. `usage_log` is read-only for the owner; only the server writes it.
- `api_guard()` (Postgres, advisory-locked) does rate limiting + daily budget atomically; fails closed.
- Azure: `/api/azure/token` issues 10-minute tokens; the key never reaches the browser.

## Requirements log
Changes agreed with the owner after the original spec are tracked in [`docs/requirements-log.md`](docs/requirements-log.md).
