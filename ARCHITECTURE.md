# Support Operations Console — Architecture

**Scope:** Single-store synthetic demo. One Next.js TypeScript application serves customer and reviewer interfaces and API routes. PostgreSQL stores order state, agent evidence and simulated refunds. No real payment processor is connected.

## 1. Agent boundary

The model proposes actions; it does not own authorization. `auth.ts` derives identity from an opaque, expiring database session. The customer ID never comes from model arguments. Reviewer decisions use a separate authenticated API and the same transaction service as automatic actions.

| Action | Automatic | Requires review |
|---|---|---|
| Read | Owned orders and policy | Reviewer evidence access |
| Refund | Explicit matching intent, delivered, no prior refund, positive amount up to paid and $25 | Eligible larger or ambiguous refund |
| Cancel | Explicit matching intent, unpaid and unshipped | Paid unshipped order; cancel and refund atomically |
| Replacement / unclear | Escalate | Manual follow-up |
| Unsafe | Deny | Hard invariants cannot be overridden |

`src/server/policy.ts` validates order ownership, fulfillment state, integer cents, payment ceiling and prior refunds. An anchored grammar compares the original request with the proposed action, order and amount before allowing automatic execution. `actions.ts` rechecks the same hard rules inside a transaction. Agent authority requires a persisted running agent run and started tool call. The reviewer endpoint accepts a decision and note, not a new amount or order. Proposals are immutable. The $25 threshold and delivered-only standalone refund rule are conservative product choices, not assessment mandates.

## 2. Tool design

`agent-model.ts` uses OpenAI Chat Completions function calling with strict tool schemas. `agent-loop.ts` passes tool results back to the model on subsequent turns. The model selects the sequence; the application bounds the loop and stops after a terminal decision. `agent-store.ts` independently validates tool arguments and dispatches them.

| Tool | Input / output and authority |
|---|---|
| `get_order` | Exact order ID; minimal owned order/payment facts |
| `get_policy` | No arguments; deterministic policy |
| `request_refund` | Order ID, cents, short rationale; execute, escalate or deny |
| `request_cancellation` | Order ID and rationale; execute, escalate or deny |
| `escalate_case` | Reason, optional order reference; no financial mutation |

No raw SQL, reviewer approval or unrestricted mutation tool is exposed. Structured results distinguish executed, escalated and denied outcomes. The loop allows six turns, twelve calls and a bounded provider deadline (55 seconds target, 12 seconds per call); the current model configuration permits 1,500 completion tokens per turn and disables parallel tool calls. Database locks are never held while waiting on a model.

## 3. Concurrency, failure handling and traceability

**Refund race:** `actions.ts` uses READ COMMITTED and `SELECT ... FOR UPDATE` on the case and order. After acquiring the order lock it reads the refund ledger using a fresh statement. A competing request sees the committed refund. `001_foundation.sql` enforces `UNIQUE(order_id)` on refunds, ownership foreign keys and positive amounts. Migration 004 adds a payment-ceiling trigger and prevents refund updates. The database constraint is a second backstop even if an application check is missed.

**Approval race:** Lock request and escalation, require PENDING, recheck order/payment, then commit the action, final decision and audit together. Migration 002 prevents changes to immutable proposals and terminal decisions. A losing approval returns HTTP 409 with current state. The reviewer interface polls every three seconds, refetches on focus and after decisions, and never optimistically claims financial success. Stale or unavailable evidence disables approval controls.

| Failure | Response |
|---|---|
| Hallucinated/foreign order ID | Scoped lookup returns generic unavailable; no foreign facts or mutation |
| Excess or duplicate refund | Hard denial; DB ceiling/uniqueness backstop |
| Shipped cancellation / changed payment | Deny even during approval |
| Invalid tool, provider failure or no decision | Preserve committed outcome; otherwise manual investigation |
| Interrupted agent | Reconcile stale runs on authenticated access; never replay financial actions |

Migration 003 deduplicates submissions; one agent run per request and unique provider call IDs support replay protection. A short customer lock limits request frequency. Persist `support_requests`, `agent_runs`, `tool_calls`, `escalations`, `refunds`, and `audit_events`, with IDs correlating requests, runs, tool arguments/results, decisions and reviewer identity. Audit and action commit together. The UI presents original customer text, short model-provided decision rationale, order facts, proposed action and tool evidence, not private chain of thought.

## 4. Design decisions and build vs buy

| Decision | Alternatives and rationale |
|---|---|
| One Next.js app and direct `pg` SQL | Separate services/ORM abstractions introduce deployment and transaction complexity. Explicit SQL makes the critical lock order and constraints inspectable. |
| Thin SDK loop | An agent framework such as LangGraph offers richer workflows but adds abstraction for five tools. The SDK handles the provider protocol; the application owns policy and authorization. |
| Bounded synchronous execution and polling | Redis/BullMQ, SSE or WebSockets add operational dependencies. Polling is sufficient for this demo; DB transactions, not UI freshness, enforce safety. |

At production scale, adopt managed PostgreSQL with backups/HA and least-privilege roles, OIDC/SSO, a durable queue (e.g. SQS or BullMQ) with idempotent workers, scheduled recovery, payment-provider idempotency keys and outbox/reconciliation. Use OpenTelemetry and centralized structured logs, PII redaction/retention, alerts and provider spend controls. These are production recommendations, not integrations implemented in this demo.

**Verification:** `scripts/check-db.ts` tests constraints; `scripts/check-actions.ts` forces real lock contention; `scripts/check-agent.ts` tests fixture model responses against PostgreSQL; `e2e/reviewer.spec.ts` tests independent browser sessions. `scripts/check-live.ts` exercises real provider and concurrent HTTP requests against a disposable instance. See README for observed development results and checks still to run.
