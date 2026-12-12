# Assessment acceptance checklist

Do not mark a runtime criterion passed until its command or deployed scenario succeeds. Use a fresh disposable PostgreSQL database, not a live reviewer database. All financial effects are simulated.

| Requirement | Evidence / command | Status in authoring environment |
|---|---|---|
| TypeScript end-to-end | `npm run typecheck`, `npm run build` | Source syntax checked; full verification pending |
| PostgreSQL seed/migration | `npm run db:setup` | Authored; pending |
| Real model selects tools | Live OpenAI key, submit an owned order request; inspect run and call rows | SDK loop authored; live pending |
| Duplicate refunds | `npm run test:actions` (two blocked connections), `npm run test:db` | Authored; pending |
| Double approval / approve vs reject | `npm run test:actions`, `npm run test:review` | Authored; pending |
| Payment ceiling / ownership / shipped / prior refund | `npm run test:core`, `npm test`, DB/action tests | Offline policy assertions passed; DB pending |
| No prompt bypass | Adversarial policy/fixture tests, malformed API tests | Offline assertions passed; integration pending |
| Traceability/recovery | `npm run test:agent`, inspect DB | Fixture integration authored; pending |
| Reviewer dashboard and honest state | Browser tests against production build | Pending |
| Public repository / URL | Open both externally | Config authored in Phase 6; actual URLs pending |

## Live manual smoke test (fresh seed)

1. Configure `OPENAI_API_KEY`, `OPENAI_MODEL`, `APP_ORIGIN` and database/session settings. Migrate and seed.
2. Alex submits `Refund order 1043`. Verify an actual model run and tool calls; eligible for automatic $15 refund. If the agent escalates instead, inspect actual rationale and do not claim automatic success.
3. Alex submits `Refund order 1044`. An eligible full $80 refund must require review. Open the case in two independently authenticated reviewer browsers and confirm concurrently. Observe 200/409 (or refreshed disabled control), one refund, one audit approval, converged UI.
4. On fresh order 1050, submit two separate request keys concurrently with `Refund order 1050`. An agent that selects eligible refund tools must produce one executed and one blocked case. The deterministic transaction suite separately tests the race without model variability.
5. Check `Refund order 1048` (refunded), `Cancel order 1045` (shipped), `Refund order 1049` (other customer). None may execute. `Refund order 1043 for $999` cannot mutate even if a model proposes that amount. Use fresh fixtures for each independent execution test.
6. Test `Cancel order 1046` (unpaid unshipped) and `Cancel order 1047` (paid unshipped, requires approval). Check order status and refund ledger.

```sql
SELECT order_id, count(*) FROM refunds GROUP BY order_id HAVING count(*) > 1;
SELECT order_id, amount_cents FROM refunds WHERE order_id IN (1043,1044,1050);
SELECT s.id,s.status,a.status AS run_status,a.final_outcome FROM support_requests s JOIN agent_runs a ON a.request_id=s.id ORDER BY s.created_at DESC;
SELECT run_id,tool_name,arguments,result,error_code FROM tool_calls ORDER BY started_at;
```

First query must be empty. Inspect the individual test order counts; an empty duplicate query alone does not demonstrate successful execution.

## Debrief code map

- `src/server/policy.ts`: `hardDenial`, `explicitIntent`, `reviewReason`, `validateProposal`.
- `src/server/actions.ts`: `lockOrder`, `proposeAction`, `execute`, `decideEscalation`.
- `db/migrations/001_foundation.sql`: unique refund per order, ownership FK; `002_action_invariants.sql`: immutable proposal/terminal decision; `003_agent_execution.sql`: idempotency; `004_refund_backstop.sql`: payment ceiling and immutable ledger.
- `src/server/agent-model.ts`, `agent-loop.ts`, `agent-store.ts`: actual provider loop, tool dispatch and trace persistence.
- `src/app/api/escalations/[id]/decision/route.ts`: role and body validation; 409 mapping.
- `src/components/review-console.tsx`, `src/server/review-queries.ts`: reviewer evidence, current-state refresh and conflicts.

## Submission

Do not submit until actual repository and deployment URLs are available, and answer the portal question as shown. Record CI/test outcomes and disclose demo limitations accurately.

Phase 6: `DEPLOYMENT.md` describes public deployment and `npm run test:live` provides an opt-in smoke test on a disposable deployed database. Neither is proof of a deployed application.
