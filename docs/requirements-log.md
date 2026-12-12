# Requirements log (changes and additions to the hand-off spec)

Decisions made with the owner during the build. Newest first.

## 2026-12-14 — Phase 5: adaptive practice and exams

- Practice "Auto" level (Elo): skill estimate per task type, ~70 % expected success, items calibrate
  themselves; "How Auto works" note under the level picker.
- Exams in two modes, both with a "How it works" note generated from config numbers:
  - Adaptive: Reading/Listening module 1 at C1; ≥ 60 % → harder module 2 (C2, can reach 6),
    otherwise easier (B2, capped at 4.5); Writing/Speaking at C1.
  - Manual B2 / C1 / C2: every task at that level; B2 reports at most 4.5 (easier table),
    C1 the standard table, C2 the harder table.
- Scope: full test, one section, or one task type (×N); timed (section clocks) or untimed.
- Missing untouched tasks: always ask — generate the missing ones (cost/time shown), use seen
  ones, or generate up to N and fill the rest with seen ones.
- Exam mode: no feedback, audio once, no dictionary; Writing and Interview rated in the
  background; progress saved after every answer (Save & exit / Continue); report with section
  bands, the route taken, results by task; Retake; library with rename/archive.
- Diagnostic: a short all-sections exam (adaptive, ~42 min: R/L clocks ×0.4, W ×0.45, S full)
  that seeds the skill estimates; offered on the Dashboard while sections have no prediction.
- Fresh copy: same setup as an existing exam, new tasks (the missing-tasks rule applies).
- Report compares every attempt at the same exam (section bands, overall, change vs previous).
- History lists exam attempts with Report / Continue.
- Dashboard: predicted band per section (practice estimate from task types with ≥ 3 responses;
  latest exam within 30 days; both → 60 % exam + 40 % practice), overall when all 4 exist.
- Today's plan within the daily minutes: due words → an exam when due (every 7 days; 4 when
  ≤ 30 days left; 2 when ≤ 10) → weak-spot drill → practice on the weakest task type of the
  section furthest below target; items tick off as they are done today.

## 2026-12-14 — AI assistants (ChatGPT / Claude) via MCP

- Read-only MCP server at `/api/mcp` (mcp-handler 2, MCP spec 2026-07-28 + 2025 clients).
  Tools: get_overview, list_sessions, get_session, get_weak_spots, get_progress, get_vocabulary,
  get_recent_feedback. Every query is filtered by the owner id from the verified token.
- Sign-in: our own OAuth 2.1 server (authorization code + PKCE S256, public clients). Clients register
  dynamically (RFC 7591) or by Client ID Metadata Document; discovery at `/.well-known/…` (RFC 8414 / 9728).
  The owner logs in with the app's email + password and presses "Allow access". Access tokens last 1 h,
  refresh tokens 90 days with rotation; tokens are stored only as SHA-256 hashes.
- Settings → AI assistants: server address, setup steps, connected assistants with Disconnect (revokes at once).

## 2026-12-10 — Phase 4 (Speaking)

- Task types as in §2: **Listen and Repeat** (7 sentences from one scene, increasing length, each played
  once) and **Take an Interview** (4 questions, personal → abstract, 45 s each, no preparation).
  Generated with the cheap generator, reviewed like writing prompts, recorded with TTS (≈ $0.025 per item).
- Recording in the browser (MediaRecorder; iOS audio session "play-and-record"); recordings are saved
  privately (`audio/<owner>/responses/…`) for replay in History.
- Assessment: Azure Pronunciation Assessment via the Speech SDK in the browser with a 10-minute token from
  `/api/azure/token` (the key stays on the server). Listen and Repeat is scored against the sentence
  (accuracy, completeness, fluency, prosody → `LISTEN_REPEAT` table); the reference sentence is shown word
  by word with omitted / mispronounced words marked. The browser reports audio seconds to
  `/api/speaking/usage` so Azure usage appears in the budget (price is a conservative estimate;
  the F0 tier is free up to its monthly limit).
- Interview: Azure (unscripted) measures delivery; the scoring model rates content & language from the
  transcript in ONE call for all 4 answers (≈ $0.055), with corrections and a band-6 answer per question.
  Final band = `INTERVIEW` weights; capped at content + 1.5 so fluent but off-topic answers cannot score well.
- Speaking grammar errors feed Weak spots (`speaking_*`) and are drilled like the same writing errors.

## 2026-12-07 — Phase 3 (Listening)

- Four task types as in §2; scripts are validated (blind solve from the transcript) BEFORE any audio
  is recorded, so rejected items cost no TTS.
- Voices: gpt-4o-mini-tts; distinct voices per speaker in conversations; premium voices (marin/cedar)
  for lecturers/announcers; pace by level. Exact cost from the Speech API's SSE usage
  (measured ≈ $0.021 per audio minute). Listeners are told the voices are AI-generated (OpenAI policy).
- Playback: Web Audio from a tap (iOS), play once by default; practice replay toggle (session panel +
  Settings) with Space to pause; questions appear after the audio; transcript in feedback/History;
  clips cached in IndexedDB for offline use; iOS silent switch handled via the Audio Session API.
- "Listen and Choose a Response" shows no scene caption (real format): the line carries the context.

## 2026-12-07 — On-demand generation, used items, exam assembly

1. **Generate on demand (all sections).** Every practice section has a "Generate new exercise"
   action: task type or *Auto* (the section's task type with most recent mistakes), level
   (B2/C1/C2) and an optional topic. The item goes through the full pipeline (format checks →
   duplicate check → blind validation → one repair) before it is shown, is saved to the bank,
   and opens immediately. Listening (Phase 3) and Speaking (Phase 4) switch on with their phases.
   *Status: done for Reading and Writing.*
2. **No untouched items left (practice).** When every item of a type/level has been used, the app
   asks: "Should I generate a new one?" or "Use a previous one (random)". It never silently repeats
   items. Focused (weak-spot) drills also offer items answered wrongly last time.
   *Status: done.*
3. **Exam assembly with too few untouched items (Phase 5 — Exam Generator / full mock).**
   When building a test form, the app counts untouched validated items per required slot
   (task type × level × module). If some are missing, it shows how many and offers:
   - **Generate the missing items** (with the estimated cost and time) and use untouched items for
     the rest; or
   - **Mix in used items at random** for the missing slots (marked as "seen before" in the report); or
   - a combination: generate up to N, fill the remainder with used items.
   The choice is stored on the `exams` record so a retake uses the same items.
   *Status: to be built in Phase 5.*
4. **Bank fill per level.** Settings → Item bank lets the owner choose which levels to fill
   and the target per level (1–100). The server enforces the target, so several tabs or devices
   cannot overfill a bucket. *Status: done.*

## 2026-12-07 — Targeted weak-spot drills

Weak spots link to a focused drill: items chosen by relevance to the error category
(config/focus.ts), new ones first, then previously wrong ones; when none are left, an item is
generated around the weak spot. *Status: done.*

## 2026-12-07 — Models, budgets and validation

- Generators: gpt-6.1-terra (default), gpt-6.2-sol (multiple-choice reading), gpt-6.2-astra (C2).
- Validator: gpt-6.2-sol by default; Settings can switch to the strongest model or both.
- Writing scoring: gpt-6.2-astra, two runs (third + median on disagreement).
- Budgets: daily (practice/scoring) and monthly (bank) caps editable in Settings, clamped by
  MAX_* env ceilings.
- Item levels are the generation target level; the validator's CEFR estimate only adjusts the
  internal difficulty (it proved systematically low). Phase 5 recalibrates from real responses.
