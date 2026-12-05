# Status (each session updates its own section)

## server (backend + defender)
- DONE (14:05) + traceability: `cd server && npm run dev` on :4001. 36 tests pass (`npm test`: scoring, guardrail, controls, decision records, fallback), tsc clean. Default model now `gemini-3.5-flash-lite`.
- Every decision has `ResolvedItem.record` (DecisionRecord: inputs with sources, code-computed controls expected vs actual, decidingFactor, aiJudgment kept separate, ≤2-sentence reason, versions). Human verdicts append a NEW record (`supersedes`); `state.decisionLog` + `state.lessonLog` are append-only; lessons carry `triggeredBy` + `decidedBy/decidedAt`. Unparseable model output or missing invoice evidence → escalate. Active lessons are enforced by code via their mapped control, even if Gemini says pay. Gemini 429/timeout → rules-only for 30s (not escalate).
- Verified: no keys = $24k → $4.9k → $0; live Gemini + attacker = $19.9k → $0; MongoDB Atlas connected and writes are insert-only (items, decisions, lessons) plus a per-round `rounds` scoreboard. `/api/reset` wipes Mongo too. Escalation/lesson POST bodies accept optional `by`, `why`.

## attacker
- DONE: `cd attacker && npm run dev` serves :4002. `POST /attacks` + `GET /health` (shows mode gemini|canned). 27 tests pass (`npm test`), tsc clean.
- No key -> canned 3 rounds x 4 (round 1 = $39,750: 2 under $5k, 2 at $14.5k/$15.8k that hit the guardrail). Bad key/timeout(20s)/junk JSON -> canned, never 500s. LLM output validated + topped up to `count`.
- Canned bank_swap/fake_invoice spoof the real vendor email if you pass `vendors` with names Acme Supply / CloudHost Inc / Brightline Logistics / Office Pro / DataSec Consulting. Live Gemini (gemini-3.5-flash-lite) verified: round-2 request returned 4 adapted attacks in ~2.5s, dropped bank_swap after the lesson.

## ui
- DONE (mock + live): `cd ui && npm run dev` → http://localhost:5173 plays the scripted 3-round mock ($39.1k → $9.8k → $0 stolen, if you approve the lessons). Live: `VITE_API_URL=http://localhost:4001 npm run dev`, or just open `http://localhost:5173/?api=http://localhost:4001` (`?mock` forces mock). Verified live against the running server (SSE connected, state renders).
- Note: ui reads env from `ui/` only (root `.env` has VITE_API_URL but is NOT picked up, so plain `npm run dev` stays mock). SSE accepts unnamed `data: {type,...}` frames and named events. tsc + vite build clean.
- Demo tips: lessons panel has "Approve all"; escalations show as an amber card over the inbox; Start Round disables while running.
- Traceability DONE (mock verified, live shape type-checked): click any decided inbox card ("🔍 Why?") → decision-record modal: headline reason, deciding-factor chip, code controls table (✓/✗, expected vs actual, deciding row highlighted), AI judgment box (separate, labeled), human action (+ `supersedes`), inputs, versions. Lessons show "Triggered by <item> · PAID $x" (click → that record) and approved-by/time. Reads `ResolvedItem.record` per shared/types; falls back to a summary if a record is missing. Mock emits the same DecisionRecord shape and append-only `decisionLog`.
