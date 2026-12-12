# Support Operations Console

A full-stack TypeScript assessment for an e-commerce support team. An OpenAI tool-calling agent retrieves order facts and proposes refunds, cancellations or escalation. Deterministic backend policy and PostgreSQL transactions govern every financial action. Reviewers inspect proposals and approve or reject them. All data and financial effects are synthetic; no payment provider is connected.

## Stack

Next.js, React, TypeScript, PostgreSQL (`pg`), OpenAI SDK, Zod, TanStack Query, Vitest and Playwright. See [ARCHITECTURE.md](ARCHITECTURE.md) for the agent boundary, concurrency model and trade-offs.

## Local setup

Requires Node.js 22.13+ and a running PostgreSQL instance. Create an empty database called `support_ops` (e.g. from `psql`: `CREATE DATABASE support_ops;`). Docker is optional; the app also runs with native PostgreSQL.

From the project root, in PowerShell:

```powershell
Copy-Item .env.example .env.local
npm ci
```

Edit `.env.local`: set your database URL, `APP_ORIGIN=http://localhost:3000`, a new session secret, demo password, and a valid OpenAI key with access to the configured tool-capable model. Generate a session secret:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Do not commit real environment files. The current agent configuration uses `gpt-6-luna` with `reasoning_effort: 'none'`. A different model may require compatible API parameters in `src/server/agent-model.ts`. Without a usable key, requests safely escalate rather than simulate a successful AI execution.

```powershell
npm run db:setup
npm run dev
```

Open http://localhost:3000. Migrations and seeding preserve existing records and passwords. To obtain fresh demo fixtures, create a new dedicated database and run setup against it.

## Demo access

The following synthetic accounts use `DEMO_PASSWORD` (default example: `SupportDemo2026!`).

| Account | Role |
|---|---|
| alex@example.test | Customer |
| sam@example.test | Second customer |
| reviewer1@example.test | Reviewer |
| reviewer2@example.test | Reviewer |

Use separate browser profiles or an incognito window for concurrent reviewer testing.

| Order | Scenario | Expected outcome for eligible matching request |
|---|---|---|
| 1043 | Delivered, $15 paid | Automatic refund, once only |
| 1044 | Delivered, $80 paid | Human review |
| 1045 | Shipped | Cancellation denied |
| 1046 | Unshipped, unpaid | Automatic cancellation |
| 1047 | Unshipped, $35 paid | Human review; cancellation and refund commit together |
| 1048 | Already refunded | No second refund |
| 1049 | Owned by Sam | Unavailable to Alex |
| 1050 / 1051 | $15 / $80 delivered | Concurrent refund / approval fixtures |
| 1052 | Unshipped, $22 paid | Paid cancellation review |

Examples: `I want a refund for order 1043.`, `Refund order 1044 for $80.`, `Cancel order 1045.`. Unclear requests and replacements are escalated for investigation. The actual outcome depends on current order state, the model proposal and server validation; human approval cannot override hard invariants.

## Verification

Run on a disposable local database, not on the evaluator-facing deployment. Stop the dev server before the combined verification command.

```powershell
npx next typegen
npm run typecheck
npm run lint
npm run test:core
npm test
npm run test:db
npm run test:actions
npm run test:agent
npm run build
```

`test:db` tests database constraints. `test:actions` forces real PostgreSQL lock contention and checks exactly one committed refund and approval. `test:agent` uses fixture model responses with PostgreSQL. Start the app with `npm start`, then in another terminal:

```powershell
npx playwright install chromium
npm run test:review
```

The browser test exercises two independent reviewers and checks one HTTP 200, one 409, one refund row and converged UI state. `npm run verify:local` runs the combined suite with live AI disabled (requires `ALLOW_LOCAL_VERIFY=synthetic-only` and a disposable local database). See [DEPLOYMENT.md](DEPLOYMENT.md) for live provider and deployment checks.

## Implementation map

- `src/server/agent-model.ts`, `agent-loop.ts`, `agent-store.ts`: provider tools, loop and persistent evidence.
- `src/server/policy.ts`, `actions.ts`: deterministic guardrails, atomic mutations and review decisions.
- `db/migrations/`: schema, constraints, immutable proposals and refund ceiling trigger.
- `src/components/review-console.tsx`: reviewer queue, evidence and conflict refresh.
- `tests/`, `e2e/`, `scripts/check-*.ts`: unit, database, agent, browser and deployed acceptance tests.

## Verification status

Local database migration/seed, customer access, tool-call traces, escalation creation and an automatic simulated refund were demonstrated during development. The latest supplied source passed 76 offline core assertions. Full typecheck, lint, production build, database race tests, browser tests and live public deployment still require recorded results; the presence of test scripts alone is not a pass.

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for Railway configuration, environment variables and public submission checks. The app service uses the included Dockerfile on Railway; Docker is not required on a local workstation. Use only synthetic data and demo credentials on the public instance.
