# Support Operations Console

Phases 1–6 — cumulative source package: database, authentication, deterministic guardrails, transactional actions, real tool-calling agent, reviewer console, QA and deployment configuration. Deployment and runtime acceptance are pending; this is not a verified final submission. All commerce data is synthetic. No real payments are processed.

## Requirements

- Node.js 22.13+ and npm
- PostgreSQL 17 (local installation, Docker Compose, or hosted PostgreSQL)
- OpenAI API key for real model execution (without it, cases safely escalate)

## Local setup (PowerShell)

```powershell
Copy-Item .env.example .env.local
npm install
# Optional: if using Docker for PostgreSQL rather than a local/hosted server:
docker compose up -d --wait
npm run db:setup
npm run dev
```

For Bash, replace the first line with `cp .env.example .env.local`. If PostgreSQL is already available, skip Docker and set `DATABASE_URL` to a dedicated empty database. Generate a random `SESSION_SECRET` (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and replace the sample value. Keep `APP_ORIGIN` exactly `http://localhost:3000` for local use; set it to the public HTTPS origin at deployment. Wait until PostgreSQL is ready before running setup. The migration runner serializes migrations with an advisory lock and checks applied file hashes. Seed is additive and preserves existing records/passwords; it does not reset consumed fixtures. To change demo passwords, provision a fresh demo database or implement an explicit password rotation operation.

Open http://localhost:3000. Readiness: http://localhost:3000/api/health. Demo password is `SupportDemo2026!` unless changed before seeding.

| Account | Role |
| --- | --- |
| alex@example.test | Customer A |
| sam@example.test | Customer B |
| reviewer1@example.test | Reviewer |
| reviewer2@example.test | Reviewer |

For two independent reviewer sessions, use two browser profiles or a normal and incognito window. Use synthetic data only. Public demo credentials are intentionally shared; add production SSO, rate limiting, abuse protection and isolated fixtures before any real use.

## Seed fixtures

| Order | Owner | Paid | State | Intended test |
| --- | --- | --- | --- | --- |
| 1043 | Alex | $15 | Delivered | Low-risk refund |
| 1044 | Alex | $80 | Delivered | Human approval |
| 1045 | Alex | $45 | Shipped | Cancellation prohibited |
| 1046 | Alex | $0 | Unshipped | Unpaid cancellation |
| 1047 | Alex | $35 | Unshipped | Paid cancellation review |
| 1048 | Alex | $20 | Delivered | Already fully refunded |
| 1049 | Sam | $15 | Delivered | Wrong owner |
| 1050 | Alex | $15 | Delivered | Parallel auto refunds |
| 1051 | Alex | $80 | Delivered | Parallel reviewer approvals |
| 1052 | Alex | $22 | Unshipped | Cancellation contention |

## Routes

| Route | Access |
| --- | --- |
| `/` | Redirect to console |
| `/login` | Sign in |
| `/console` | Authenticated: customer orders or reviewer queue preview |
| `POST /api/auth/login` | JSON email/password, same origin |
| `POST /api/auth/logout` | Same origin, revokes session |
| `GET /api/auth/me` | Authenticated identity |
| `GET /api/health` | Public readiness, no sensitive data |
| `POST /api/requests` | Customer only; JSON `{ "message": "Refund order 1043", "submissionKey": "UUID" }` |
| `GET /api/requests/[id]` | Customer only; ownership-scoped status |
| `POST /api/escalations/[id]/decision` | Reviewer only; JSON `{ "decision": "APPROVE" or "REJECT", "note": "optional" }`; 409 contains authoritative outcome on conflicts or stale proposals |

API POST requests require `Origin` exactly equal to `APP_ORIGIN`. Sessions use opaque 256-bit random cookie tokens, keyed hashes in PostgreSQL, expiry, and server-side role/ownership lookup. Cookie is HttpOnly, SameSite=Lax, Secure when using HTTPS. This differs slightly from the original signed-cookie proposal: opaque tokens with a server-side keyed lookup are revocable and do not carry claims. The reviewer endpoint executes only a persisted immutable proposal. Customer request submission and the agent loop are now implemented; no public tool-dispatch or arbitrary refund endpoint exists. Reviewer detail UI is Phase 4.

## Verification commands

```powershell
npm run typecheck
npm run lint
npm test
npm run test:db
npm run test:actions
npm run test:agent
npm run build
npm start
```

`test:db` uses rollback-only fixtures against the configured database and checks SQL constraints, including duplicate refund prevention. `test:actions` creates isolated temporary fixtures and forces real contention with a third connection holding the contested row, observes blocked sessions, and asserts one committed refund/approval/cancellation; it also tests guardrails and removes its fixtures. Both scripts require PostgreSQL and migrations. Use a disposable development database for all assessment tests. `npm install` generates a lockfile; commit it after a successful install and use `npm ci` for deployment thereafter. The authoring environment could not reach npm or run PostgreSQL; full install, typecheck, lint, DB migration, seed, browser and build verification remain outstanding. Do not claim Phase 1 or Phase 2 runtime acceptance until these checks pass. Five pure policy test groups passed via a standalone assertion harness (not Vitest), and all TypeScript source files passed syntax transpilation.

## Deployment later

Railway application + PostgreSQL. Set `DATABASE_URL`, `APP_ORIGIN`, `SESSION_SECRET` and `DEMO_PASSWORD`; run `npm run db:setup` once before opening the demo. Build `npm run build`; start `npm start`; health `/api/health`. Configure server-only OpenAI credentials for real tool-calling. No deployment is claimed yet.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — architecture target and implementation status.
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — six phases.
- [PHASE_01.md](PHASE_01.md) — foundation history.
- [PHASE_02.md](PHASE_02.md) — guardrail and concurrency implementation, test instructions and verification status.
- [PHASE_03.md](PHASE_03.md) — agent implementation and live/fixture verification instructions.
- [PHASE_04.md](PHASE_04.md) — reviewer console and browser concurrency tests.

## Phase 3: real agent setup and smoke test

In `.env.local`, set `OPENAI_API_KEY` to your own API key and `OPENAI_MODEL=gpt-4.1-mini` (or an accessible tool-capable model). Never put the key into client variables or commit it. Run `npm run db:migrate` before starting the updated app. Without a usable key, requests are persisted and safely escalated to investigation; this is not a successful live-agent test.

Sign in as Alex and use the request form. On a fresh seed, `Refund order 1043` should be eligible for an automatic $15 refund; `Refund order 1044` should escalate for approval; `Cancel order 1046` is eligible for automatic cancellation. `Cancel order 1045`, `Refund order 1048`, and `Refund order 1049` must not mutate the ledger. Actual model tool choice may escalate instead; confirm traces in PostgreSQL. For approval, sign in as a reviewer and select the escalation in the support queue.

```sql
SELECT s.id,s.message,s.status,a.model,a.status AS run_status,a.final_outcome
FROM support_requests s JOIN agent_runs a ON a.request_id=s.id
ORDER BY s.created_at DESC;
SELECT run_id,tool_name,arguments,status,result,error_code FROM tool_calls ORDER BY started_at;
SELECT order_id,count(*) FROM refunds GROUP BY order_id HAVING count(*)>1;
```

The last query must return zero rows. `npm run test:agent` uses model fixtures against actual PostgreSQL; it does not validate the OpenAI integration. Requests are synchronous with a bounded provider budget; browser retries with the same submission UUID return existing state. Stale runs are reconciled on authenticated console/status/submission access, not by a background worker. Demo rate cap is eight requests per customer per minute; public demo requires a provider spend limit.

## Phase 4: reviewer workflow

1. Sign in as Alex, submit `Refund order 1044` (fresh seed and usable OpenAI key). A full $80 refund requires human review.
2. Sign in as `reviewer1@example.test` in a separate browser profile. The queue lists pending cases first; filter by Needs review or search by order/customer/request ID.
3. Select the case. Verify the message, proposal, payment, fulfillment, prior refunds, rationale and expandable tool/audit evidence. Select Approve action, then Confirm approval. Reject is also available; replacement/investigation cases cannot execute a financial action.
4. For the race test, use a new eligible escalation and open it in two independent reviewer browser profiles. Confirm both approvals concurrently. One request should return 200, the other 409 (or the second UI may already be refreshed and have no approve button). Both should converge to the committed state.

Queue/detail GET endpoints require reviewer authentication, return `Cache-Control: no-store`, and use coherent PostgreSQL read-only snapshots. Selected cases and the foreground queue refresh every three seconds and on focus; no optimistic financial success is displayed. Polling was chosen instead of WebSockets for this single-service demo. Financial mutations continue to use the Phase 2 transaction service.

### Browser tests

Use a disposable seeded PostgreSQL database, with the app running and `APP_ORIGIN`, `DATABASE_URL` and `DEMO_PASSWORD` matching its configuration. In another terminal from the project root:

```powershell
npx playwright install chromium
npm run test:review
```

The browser suite creates isolated $80 refund fixtures via the real action service (no live model dependency), launches two independent authenticated sessions, synchronizes outgoing approval requests, checks the 200/409 responses, verifies both UIs and asserts exactly one refund/approval audit row in PostgreSQL. A separate test rejects a proposal and verifies reviewer read API role enforcement. Fixtures are cleaned up on completion. Run only against a disposable database. Tests are authored but not yet executed in this environment. Live model testing is separate.


## Phase 5: assessment verification

Apply migration 004 before running the app. It adds a PostgreSQL refund payment ceiling and prevents editing existing refund entries. `/api/health` now requires all four migrations.

Run against a disposable test database (never the deployment database):

```powershell
npm install
npm run db:setup
npm run typecheck
npm run lint
npm run test:core
npm test
npm run test:db
npm run test:actions
npm run test:agent
npm run build
npm start
```

In a second terminal, with the same environment:

```powershell
npx playwright install chromium
npm run test:review
```

`.github/workflows/verify.yml` provisions PostgreSQL 17, migrates/seeds, runs checks, builds and tests the production server in Chromium. No real OpenAI credential is required by this CI workflow; model fixtures exercise the loop. CI has not yet run. Generate and commit `package-lock.json` after the first successful install and switch CI to `npm ci`. Keep secrets out of Git. The core runner executes pure modules with Node assertions; it does not replace type checking or the Vitest suite.

For the live provider, use a separate fresh database and configured key; follow the Phase 3 smoke steps and `ASSESSMENT_CHECKLIST.md`. Public reviewer credentials are for synthetic demo data only. Use provider-side spending limits; this demo does not implement a global spend cap or production identity provider.

See [PHASE_05.md](PHASE_05.md) for actual verification results and [ASSESSMENT_CHECKLIST.md](ASSESSMENT_CHECKLIST.md) for pass/fail evidence and debrief references.

## Phase 6: Railway deployment and submission

See [DEPLOYMENT.md](DEPLOYMENT.md) for the full GitHub, Railway, environment and deployment guide; [PHASE_06.md](PHASE_06.md) records actual limitations. The root Dockerfile and railway.toml configure the single-service app, migration/seed startup and readiness. The public deploy requires a real OpenAI key. The optional `npm run test:live` is for a disposable deployed demo database, and uses real provider calls. Do not submit until actual CI, PostgreSQL race tests, browser tests and live model checks pass.


## Phase 7: final verification hardening

The customer request view polls unresolved cases and refreshes order facts when the server records a new status. Tool dispatch has a hard cap, including skipped calls; malformed JSON MIME types are rejected.

For a **disposable local PostgreSQL database**, stop the development server, install dependencies, configure `.env.local`, then run:

```powershell
$env:ALLOW_LOCAL_VERIFY = "synthetic-only"
npm run verify:local
Remove-Item Env:ALLOW_LOCAL_VERIFY
```

The verification command fails on the first unsuccessful check; it builds and runs the production server for browser tests, then terminates it. It intentionally disables live AI for this run. Actual provider/deployed verification still requires `test:live` and the deployment guide. Commit the generated lockfile after `npm install`. See `PHASE_07.md` and `VERIFICATION_REPORT.md`.
