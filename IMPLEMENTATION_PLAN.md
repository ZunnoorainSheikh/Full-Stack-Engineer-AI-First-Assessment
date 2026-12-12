# Support Operations Console — Implementation Plan

Six implementation phases, sequenced by assessment risk. Total target: 7 hours (420 minutes), with approximately 50 minutes of the displayed 7h50m remaining budget reserved for submission and unexpected issues. These are planning allocations, not guarantees. The architecture is documented separately in `ARCHITECTURE.md`.

## Phase 1 — Foundation, database and seeded identities (55 min)

Source authored; runtime acceptance pending. See `PHASE_01.md` for the exact verification status.
- [ ] Scaffold Next.js/TypeScript, Tailwind, pg, Zod, TanStack Query, OpenAI SDK and test tooling; pin versions in lockfile.
- [ ] Set up server-only modules, environment validation, local PostgreSQL configuration, migrations and seed commands.
- [ ] Create users, customers, orders, support_requests, agent_runs, tool_calls, escalations, refunds and audit_events with foreign keys, constraints and indexes.
- [ ] Implement seeded customer and two reviewer accounts, password hashing, opaque revocable database sessions and secure cookies, role checks and same-origin mutation protection.
- [ ] Seed delivered paid $15 and $80 orders; shipped paid order; unpaid unshipped order; paid unshipped order; refunded order; unrelated customer's order. Use distinct order IDs for independent test scenarios.
- [ ] Add health/readiness endpoint, environment example and initial README.

**Exit:** Fresh DB migration and seed succeed; customer and reviewer sessions work; database rejects duplicate order refund rows.

## Phase 2 — Guardrails, transactional actions and concurrency tests (85 min)
Source authored; standalone deterministic policy assertions passed. Real PostgreSQL and full build acceptance remain pending. See `PHASE_02.md`.
- [x] Implement deterministic policy checks: trusted identity, explicit intent, amount in cents, prior refund, fulfillment and payment state.
- [x] Implement guarded refund/cancel service with transactions, ordered row locks and a unique refund constraint.
- [x] Implement immutable escalation proposals and reviewer-only approval/rejection; approval rechecks live order state, executes stored action and records decision atomically.
- [x] Implement typed errors, authoritative HTTP 409 conflict payloads, blocked outcomes and audit correlation.
- [x] Author integration tests for two parallel refunds on same order, two parallel approvals, approve-versus-reject, stale order state, overpayment, zero/negative amount, shipped cancellation, wrong customer, already refunded and role bypass.
- [ ] Run real PostgreSQL tests and confirm exactly one row and exactly one successful execution under contention; use real independent PostgreSQL connections and synchronize competing tests, not mocks alone.

**Exit:** Pass all safety/concurrency integration tests before investing in UI or model tuning.

## Phase 3 — Real agent loop and traceability (75 min)
Source authored; standalone loop tests passed, live OpenAI and PostgreSQL integration pending. See `PHASE_03.md`.
- [x] Add five model-selected function tools, strict schemas, independent runtime validation and scoped order reads.
- [x] Implement explicit OpenAI Chat Completions loop; the model selects tools, and the app returns tool results to subsequent turns.
- [x] Persist customer request, agent run, model turn metadata, tool attempts/results, concise rationale and final authoritative outcome.
- [x] Bound calls/time, deduplicate provider call IDs and submission keys; stop after terminal decisions; recover stale runs without replaying mutations.
- [x] Implement authenticated POST request and customer GET status endpoints, plus basic submission form.
- [x] Author deterministic model-fixture tests for dynamic selection, bounds, malformed/unsafe proposals and failure recovery.
- [ ] Run `npm run test:agent`, live-key requests and full build; reviewer queue/detail APIs and polling are Phase 4.

**Exit:** Actual model invokes tools and sees their results; persisted audit reconstructs decisions; direct unsafe tool calls fail independently of the model.

## Phase 4 — Human-centered support console (75 min)
Source authored; 8 offline presentation assertions passed. Browser/PostgreSQL/build verification remains pending. See `PHASE_04.md`.
- [x] Implement seeded customer request submission and reviewer login (Phases 1 and 3).
- [x] Queue view with all request dispositions, search/filter, age, decision reason and counts.
- [x] Case detail with original customer message, order facts, amount/payment/status, concise agent rationale, proposal, timeline and guardrail warnings.
- [x] Approve/reject with clear confirmation, immutable proposal, pending/loading states and visible conflict outcomes.
- [x] TanStack Query refetch/invalidation after writes, HTTP 409 handling, foreground polling and refetch on focus; no optimistic financial success.
- [x] Author two-session browser race and reject/access tests.
- [ ] Execute two-session browser tests and confirm both converge to authoritative state.

**Exit:** Reviewer can make safe decisions quickly; concurrent sessions cannot execute or display two successes.

## Phase 5 — Testing and quality assurance (60 min)
Source hardening and offline checks completed. See `PHASE_05.md` and `ASSESSMENT_CHECKLIST.md`. Runtime acceptance remains open.
- [x] Review mutation, authorization, traceability and frontend state paths.
- [x] Add database payment ceiling and immutable refund ledger backstops (migration 004).
- [x] Prevent late model responses from admitting tools after recovery.
- [x] Extend deterministic policy, database, agent and browser/API adversarial tests.
- [x] Add repeatable offline core assertions and GitHub Actions verification with PostgreSQL and Chromium.
- [x] Update architecture and README with actual implementation and verification boundaries.
- [ ] Install dependencies, generate lockfile, pass typecheck/lint, full production build and CI.
- [ ] Run actual PostgreSQL race and browser tests, live OpenAI and deployed acceptance.

**Exit:** Clean reproducible build and real integration test run; not yet achieved in this environment.

## Phase 6 — Deployment, smoke test and submission (70 min)
Configuration authored; deployment and runtime acceptance pending. See `DEPLOYMENT.md` and `PHASE_06.md`.
- [x] Add Dockerfile, Railway config, deployment preflight and safe startup.
- [x] Author opt-in deployed API/provider smoke test and GitHub/Railway submission guide.
- [ ] Push public GitHub repository (without secrets).
- [ ] Deploy one Next.js app and private PostgreSQL service on Railway; configure server-side API key/model, database URL and session secret.
- [ ] Run migration/seed safely; verify public HTTPS URL and readiness.
- [ ] Run live model smoke tests and deployed concurrency checks against disposable demo fixtures; verify refunds table and review state.
- [ ] Verify local clean install from public repository and deployment setup instructions.
- [ ] Include repository URL, live URL and answer to the portal's actual question (not supplied in the brief) in Outpost submission.
- [ ] Prepare debrief: exact policy/action/agent code locations, lock order, unique constraint, stale approval handling, and MVP limitations.

**Exit:** Public app and public repository independently reachable; verified safety tests and real AI loop; submission details ready.

## Critical test matrix

| Scenario | Expected outcome |
|---|---|
| Two concurrent eligible $15 refund requests | Exactly one refund row and one execution; other safely blocked |
| Two reviewers approve $80 refund | Exactly one refund and one decision; loser gets 409 and latest state |
| Reviewer approves after order became ineligible | No mutation; blocked status with reason |
| Refund above payment or zero/negative | No refund row |
| Refund already refunded order | No new refund row |
| Cancel shipped order | Order unchanged |
| Request another customer's order | No order disclosure or action |
| Valid unpaid unshipped cancellation | Automatic cancellation |
| Eligible paid unshipped cancellation | Escalation; approval cancels and refunds atomically |
| Model fails or never calls an action tool | Preserve committed state; otherwise manual investigation |
| Replacement request | Manual follow-up; no unsupported mutation |

## Scope discipline

Do not add chat, analytics, multi-tenancy, vector databases, multi-agent orchestration, Redis, WebSockets, real payments, complex RBAC or decorative UI before passing the assessment. Public demo uses synthetic data and simulated financial actions. Actual payment integration, production identity and durable asynchronous orchestration belong to future production scope.


## Post-plan Phase 7 — submission verification hardening

The six planned phases remain the original scope. Phase 7 adds bounded tool dispatch, customer status polling, strict content type checks and a local verification runner. All runtime/deployment gates remain pending until executed successfully.
