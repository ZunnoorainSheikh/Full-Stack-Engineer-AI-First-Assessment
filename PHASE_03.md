# Phase 3 — Agentic AI and traceability

**Status:** source implemented; 7/7 offline loop assertions passed using a lightweight Node assertion shim for the test definitions; TypeScript syntax transpilation passed. Vitest itself was not installed or run. Live provider, real PostgreSQL integration and production build are unverified.

## Implemented

- `src/server/agent-model.ts`: official OpenAI SDK, strict five-function definitions, automatic tool selection, `parallel_tool_calls:false`, server-only key, no automatic provider retry.
- `src/server/agent-loop.ts`: provider-neutral iterative orchestrator; sends previous tool outputs to the next model turn, six turns / twelve dispatches, terminal action stop. Extra calls are logged but skipped. No predetermined business sequence.
- `src/server/agent-store.ts`: authenticated customer context supplied by server, exact runtime tool argument checks, scoped reads, dispatch to Phase 2 services, persisted request/run/tool results, model turn IDs, final outcomes, safe investigation fallback and stale-run reconciliation.
- Migration `003_agent_execution.sql`: unique run per request and unique per-customer submission UUID. Retrying a submission cannot start another run. Separate legitimate requests may still compete at database level.
- `POST /api/requests` and `GET /api/requests/[id]`: authenticated customer submission/status, strict body, same-origin mutation protection, ownership-scoped status. Basic customer submission form included.
- `tests/agent-loop.test.ts` and `scripts/check-agent.ts`: isolated loop and real-DB/model-fixture tests, respectively. Prior Phase 1 and 2 scripts retained.

## Exact boundary

Model tools cannot choose customer identity, call reviewer approval, write SQL, or override policy. `request_refund` and `request_cancellation` dispatch through `proposeAction` in `actions.ts`; transaction-level locking and unique refund constraint remain unchanged. Human decision uses `decideEscalation`. `get_order` filters by trusted customer ID; unavailable and foreign orders return identical errors. The terminal case state comes from PostgreSQL, never model prose.

## Failure recovery

A no-tool response, limit, API failure or missing API key escalates unresolved cases without mutation. Existing committed decisions are preserved, including a decision committed just before an error. STARTED tool rows are closed when a run is finalized. Recovery of stale runs older than three minutes is triggered by authenticated console or request access; no scheduler or durable queue is claimed. Store model turn IDs, tool arguments/results, concise rationale and final outcome, not private reasoning. Use synthetic data only.

## Decisions / tradeoffs

Use Chat Completions function calling instead of the previously planned Responses API: explicit assistant/tool-message history is small and auditable. The SDK is real; fixture-based tests exercise orchestration independently and are not an API substitute. Keep bounded synchronous execution rather than adding queues. One run per submitted case; interrupted cases require human investigation, not blind retries. No provider credentials are bundled. Rate limit eight requests/customer/minute is a demo guard, not a comprehensive abuse-prevention system. Refunds remain simulated, not payment-provider actions.

## Local verification

```powershell
npm install
npm run db:migrate
npm test
npm run test:db
npm run test:actions
npm run test:agent
npm run typecheck
npm run lint
npm run build
npm run dev
```

Set `OPENAI_API_KEY` and `OPENAI_MODEL=gpt-4.1-mini` in `.env.local`; sign in as Alex and submit real requests. Inspect `agent_runs`, `tool_calls`, `audit_events` and `refunds`. Run concurrency tests on fresh fixtures. Model selection is nondeterministic; escalating too much is allowed, unsafe mutations are not.

**Verification blocker:** npm registry DNS is unavailable and no local PostgreSQL binary or configured OpenAI key is present. Full dependency resolution, typecheck, runtime, database and live provider tests are pending. Reviewer queue/detail and concurrent browser synchronization remain Phase 4.
