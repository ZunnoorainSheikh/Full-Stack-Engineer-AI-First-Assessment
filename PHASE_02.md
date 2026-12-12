# Phase 2 — Guardrails and Concurrency

**Source implementation:** complete for this phase. **Acceptance:** pending real PostgreSQL and full dependency/build verification. This archive is cumulative; all Phase 1 files and documentation are preserved, with shared documents updated.

## Implementation

| File | Responsibility |
| --- | --- |
| `src/server/policy.ts` | Validate strict action inputs; ownership, amount, payment/refund/fulfillment checks; conservative explicit-intent grammar; $25 automatic refund threshold; paid cancellation always requires review. |
| `src/server/actions.ts` | Real SQL transactions; request, run/tool or escalation and order row locks; immutable escalation creation; single refund insert; atomic cancellation and refund; reviewer authority check; action audit and tool outcome committed together. |
| `db/migrations/002_action_invariants.sql` | Payment snapshot, immutable escalation fields, terminal review protection, unique successful cancellation event per order. |
| `src/app/api/escalations/[id]/decision/route.ts` | Reviewer-only POST endpoint, origin validation, strict payload validation and HTTP 409 with current status for conflicts or blocked stale approvals. |
| `tests/policy.test.ts` | Five deterministic policy test groups. |
| `scripts/check-actions.ts` | Real PostgreSQL concurrency and adversarial integration scenarios, isolated fixtures and cleanup. |

## Exact concurrency mechanism

`proposeAction()` and `decideEscalation()` open READ COMMITTED transactions. Request rows serialize decisions for a case. Reviewer transactions lock the same escalation; financial actions lock the same owned order even across different cases. The refund lookup runs as a separate statement after the order lock, so the loser sees the committed winner. The Phase 1 `refunds.order_id UNIQUE` constraint is the final database backstop; `INSERT ... ON CONFLICT(order_id) DO NOTHING RETURNING id` cannot create a second refund. Approval checks the locked PENDING state, revalidates the immutable proposal against live facts and commits execution, review and audit in one transaction. A stale payment snapshot or shipped state blocks approval; it cannot authorize a different amount. Neither browser flags nor in-memory mutexes enforce correctness.

## Run after extracting

```powershell
# Preserve existing .env.local; configure it if missing.
npm install
npm run db:migrate
npm run db:seed
npm test
npm run test:db
npm run test:actions
npm run typecheck
npm run lint
npm run build
npm run dev
```

No OpenAI key required for Phase 2. Use a disposable/demo PostgreSQL database. `test:actions` uses independent connections and a held contested row; it checks actual blocked sessions via `pg_blocking_pids`, then releases the lock and verifies committed results. The script includes automatic refund contention, approval contention, approve/reject contention, cancellation contention, idempotent tool replay, role bypass, immutable amount, unsafe amounts, foreign/unknown order, shipped cancellation, paid cancellation, changed order/payment state, explicit negative intent (review only), and manual replacement. Its synthetic fixtures are deleted in `finally`; interrupted runs may leave test fixtures. Do not run against live customer data.

## Verification and limitations

- Passed: syntax transpilation of 28 TS/TSX files with installed TypeScript; five policy test groups through a standalone Node assertion harness; isolated strict TypeScript check of `policy.ts` and `actions.ts` against a minimal pg interface (not actual package typings).
- Not run: actual Vitest, npm dependency installation/lockfile, full typecheck, lint, Next.js build, migrations and real PostgreSQL tests. npm registry DNS fails (`EAI_AGAIN`); PostgreSQL server/CLI and Docker unavailable in authoring environment. The database pass/fail criteria remain unverified until `npm run test:actions` succeeds.
- Domain decisions retained: single refund even if partial, delivered-only standalone refunds, exact-intent allowlist and USD integer cents. Ambiguity requires human review; invalid financial actions are blocked rather than overrideable. Paid cancellation stores the payment amount at proposal and blocks approval on amount changes. Replacement is manual follow-up, not a commerce mutation.
- Phase 3 must implement actual model tools, start/finish run orchestration, request creation and authenticated customer endpoints. Phase 2 only exposes reviewer decision API; no artificial AI execution or public refund endpoint. Phase 4 must implement review UI including 409 handling and polling. No live deployment or real payment integration claimed.

## Next phase

Real OpenAI Responses API tool loop, server-bound trusted context, persisted tool attempts/results, authoritative final outcome and fail-closed fallback to investigation. Use `proposeAction` / `escalateCase` with persisted agent authority and never duplicate financial policy in prompt or UI.
