# Support Operations Console — Architecture

**Scope:** Single-store synthetic demo; one Next.js TypeScript application and PostgreSQL. Refunds are simulated ledger entries, not real payment-provider transfers. Phases 1–6 source and Railway deployment configuration are authored; actual DB, full build, live model, browser and public deployment verification remain pending.

## 1. Agent boundary

Authenticated customer and reviewer identities come from opaque, expiring database sessions (`src/server/auth.ts`), never the model or request body. A Node.js route starts the agent, which calls validated tools and records a decision. The reviewer console accesses a separate reviewer-only API. Both paths use the same guarded domain service (`src/server/actions.ts`).

| Action | Automatic | Human approval |
|---|---|---|
| Read | Owned order facts, store policy | Review evidence |
| Refund | Explicit matching request, delivered, paid, no prior refund, up to $25 | Eligible larger or ambiguous refund |
| Cancel | Explicit matching request, unpaid and unshipped | Paid unshipped order; cancel and refund full payment atomically |
| Replacement / unclear | Escalate | Manual follow-up only |
| Unsafe | Deny | Cannot override hard invariants |

`policy.ts` enforces ownership, integer cents, payment ceiling, prior refund and fulfillment state. Its anchored intent grammar checks original customer text against the proposed order, action and amount before allowing automatic mutation. Model confidence is irrelevant. `actions.ts` revalidates inside transactions. Agent authority requires a persisted running run and started tool call. The model has no SQL, payment or approval tool. The reviewer POST accepts only decision and note, never a replacement amount or order. Stored proposals are immutable; approval rechecks current facts. The $25 limit, delivered-only standalone refunds, USD and one refund per order are conservative demo decisions, not mandates.

## 2. Tools and agent loop

`agent-model.ts` uses the official OpenAI Node SDK, Chat Completions with automatic strict function selection; `agent-loop.ts` returns tool results to the next model turn. No fixed tool sequence. `agent-store.ts` independently validates arguments and dispatches:

| Tool | Data and authority |
|---|---|
| `get_order` | Exact order ID; minimal owned order/payment facts |
| `get_policy` | No input; current store rules |
| `request_refund` | Order ID, cents, short rationale; execute, escalate or deny |
| `request_cancellation` | Order ID, rationale; execute, escalate or deny |
| `escalate_case` | Reason, optional owned reference; no financial effect |

Structured results distinguish a safe denial from success and provide model/reviewer evidence without leaking unrelated orders. Zod validates HTTP input; tool dispatch checks exact keys and types. The loop limits turns (6), dispatched calls (12), completion tokens (700/turn) and provider time (55s total target, 12s per call). Parallel tool calls are disabled; extra calls after a terminal decision are logged/skipped. Locks are never held during model calls. Text alone cannot claim a committed action.

## 3. Concurrency, failures and traceability

**Refund race:** `actions.ts` uses READ COMMITTED transactions and `SELECT ... FOR UPDATE`. Lock request, then run/tool or escalation, then order; query existing refunds after obtaining the order lock. The losing request sees the committed refund. `001_foundation.sql` has `UNIQUE(order_id)` on refunds, ownership FKs and positive amount checks. Migration 004 adds a payment-ceiling trigger locking the order and prevents updates to ledger entries. The uniqueness constraint is the final duplicate backstop, not timing or an in-memory mutex.

**Approval race:** Lock request and escalation, require PENDING, revalidate order/payment and atomically commit action, terminal decision and audit. Migration 002 prevents proposal edits/terminal updates and duplicates of cancellation audit events. A losing approval returns 409 and current state. UI uses TanStack Query polling every three seconds and refetches after mutations/conflicts or focus; no optimistic financial success. Approval buttons disable if evidence is stale or refresh fails. Queue/detail use coherent read-only snapshots.

| Failure | Handling |
|---|---|
| Hallucinated / foreign order | Scoped lookup returns generic unavailable; no mutation or foreign details |
| Excess/invalid or duplicate refund | Deterministic denial; DB constraints/trigger as backstop |
| Shipped cancellation or changed payment | Block before execution, including approval |
| Timeout / malformed tool / no decision | Preserve committed state; otherwise manual investigation |
| Interrupted agent | Reconcile after three minutes on authenticated access; never replay actions |

Migration 003 deduplicates customer submission keys and allows one run per request. Provider call IDs are unique per run. Tool admission is synchronized with finalization; the loop stops dispatching after 12 calls or its deadline. Full model-turn metadata records omitted calls. Customer status polling stops on terminal outcomes. A short customer-row lock limits new requests to eight/minute. No provider calls occur in a transaction. Unexpected DB errors roll back; UI refetches before retry.

Persist original customer message, `agent_runs`, `tool_calls` (arguments, result, errors, timestamps), model-turn metadata, `escalations`, `refunds` and `audit_events`. Foreign keys correlate requests/runs/actions and reviewer identity. Successful action, outcome, case and audit commit together. Reviewer sees original message, model rationale, verified order, proposal, live warnings and tool/audit timeline. Rationale is a concise decision summary, not private chain of thought.

## 4. Build vs buy and decisions

| Decision | Alternatives and rationale |
|---|---|
| One Next.js app, `pg` and PostgreSQL | Separate NestJS services/ORM abstractions add deployment overhead; explicit SQL makes lock ordering and constraints inspectable. |
| Thin explicit SDK loop | LangGraph or agent frameworks offer richer workflow abstractions but are excessive for five tools; provider SDK handles protocol, our service owns authorization. |
| Synchronous agent and polling | Redis/BullMQ, SSE or WebSockets increase infrastructure; bounded synchronous demo and three-second refresh satisfy scope without trusting UI state for safety. |

Production: adopt managed PostgreSQL with backups/HA and least-privilege roles, OIDC/SSO, durable queue (SQS or BullMQ) with idempotent workers and scheduled recovery, payment-provider idempotency keys plus outbox/reconciliation, OpenTelemetry traces and centralized structured logs, PII redaction/retention, provider spend caps and alerting. Framework adoption depends on workflow complexity. Demo contains none of those external integrations; public seeded accounts and ledger are synthetic only.

**Verification:** `scripts/check-db.ts` tests constraints; `check-actions.ts` uses independent real connections and observed lock contention; `check-agent.ts` uses fixture model responses with PostgreSQL; `e2e/reviewer.spec.ts` uses independent browser sessions. GitHub Actions workflow is authored, not yet run. Actual offline core assertions and syntax results, unresolved checks and debrief paths are in `VERIFICATION_REPORT.md` and `ASSESSMENT_CHECKLIST.md`.
