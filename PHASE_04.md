# Phase 4 — Human-centered support console

## Scope and status

Source implementation complete; runtime acceptance pending. This cumulative release preserves Phases 1–3 and their documentation. No database migration is required for Phase 4. It uses the existing migration 001–003 schema and Phase 2 action service. No real money moves.

## Delivered

- Reviewer queue with status summaries, pending-first ordering, server-side search/filter/pagination and case age. Automatic execution, reviewer-approved execution and historical execution are distinguished from escalation, rejection and blocked states.
- Case detail with original customer message, concise model-supplied rationale (explicitly untrusted), authoritative current decision, verified order details, paid amount, prior refund, immutable proposal, reviewer and decision timestamp.
- Expanded evidence: agent runs, model metadata, individual tool arguments/results/errors, and audit events. No private chain-of-thought is requested or presented.
- Approve/reject with confirmation and optional note. Approve unavailable for stale/ineligible proposals and non-financial manual cases. The UI never sends editable order, amount or customer fields to the approval API.
- Foreground polling every 3 seconds, refetch on focus, explicit refresh, and revalidation after mutation. HTTP 409 displays the actual server message. Failed/ambiguous mutations disable actions until a fresh state is retrieved. Terminal proposals cannot be approved again.
- Reviewer-only read endpoints and coherent read-only PostgreSQL snapshots. Order evidence is resolved through verified order associations and the case's customer, not raw model arguments.

## Key code paths

| File | Responsibility |
|---|---|
| `src/components/review-console.tsx` | Queue, case detail, polling, decision state and confirmation |
| `src/lib/review.ts` | Shared response types, presentation status and approval eligibility |
| `src/server/review-queries.ts` | Snapshot queries, scoped order data and eligibility warning |
| `src/app/api/reviewer/cases/route.ts` | Authenticated queue endpoint, validated query parameters |
| `src/app/api/reviewer/cases/[id]/route.ts` | Authenticated case detail endpoint |
| `src/app/api/escalations/[id]/decision/route.ts` | Existing reviewer-only mutation endpoint |
| `src/server/actions.ts` | Actual atomic decision and financial guardrails |
| `e2e/reviewer.spec.ts` | Two browser sessions, conflict, rejection, role isolation |
| `tests/review.test.ts` | Pure display/eligibility assertions |

## Decision and trade-offs

Polling with TanStack Query was selected instead of WebSockets/SSE: low volume single-store demo, simple deployment and reliable refetch after actions. The second browser normally converges on its next foreground poll (3 seconds plus network/processing time) or immediate conflict response. Background tabs refetch on focus. UI controls and warnings are advisory; the database transaction is the source of correctness. A repeatable-read snapshot keeps related display rows coherent but is not an authorization token, so all execution must revalidate live facts under locks. Non-financial investigation/replacement proposals cannot be approved to execute unsupported actions; leave them pending for manual handling or reject to close.

## Verification

Passed locally in the authoring environment:

- TypeScript syntax transpilation for all 46 non-declaration TS/TSX files (not full type checking).
- Eight isolated Node assertions for pending/terminal eligibility, manual proposals, blocked eligibility, and accurate execution labels (not Vitest runner).
- Static local import resolution and preservation of all previous archive file paths.
- Archive integrity check after packaging.

Not run: npm install/lockfile, full typecheck/lint/build, live PostgreSQL, live OpenAI, Playwright/browser rendering and concurrent-session acceptance. npm DNS resolution fails and PostgreSQL is unavailable in the authoring environment. No claim of browser verification or deployment is made.

## Run and verify

Preserve `.env.local` when replacing the previous project. `npm install`, `npm run db:migrate`, `npm run db:seed`, `npm run dev`. In another terminal, `npx playwright install chromium` and `npm run test:review` against the running app and disposable seeded DB. The test suite creates a real high-value proposal via the domain service, synchronizes both outgoing browser POSTs, expects 200/409, verifies both UIs converge, and inspects refund and audit row counts. See README for full setup. Phase 5 must execute and repair all runtime/build/test blockers before public submission.
