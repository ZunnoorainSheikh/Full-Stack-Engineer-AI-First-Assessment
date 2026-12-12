# Phase 5 — Testing and quality assurance

## Implemented

- Reviewed Phase 4 mutation, agent, authorization and review-state paths.
- Added migration 004: refund inserts check the recorded payment inside an order row lock; existing refund entries cannot be updated. Existing unique and FK constraints remain. Ledger deletion is not prevented (disposable fixture cleanup); production DB roles should restrict it.
- Fixed tool admission versus interrupted-run recovery: tool inserts lock and validate the active run before dispatch. This closes late STARTED entries after finalization; already committed decisions remain authoritative.
- Readiness endpoint now checks all four migrations.
- Expanded adversarial intent, order ID and proposal tests; direct DB overpayment/edit tests; late response recovery regression; reviewer HTTP role, origin, input and request-size tests.
- Added `scripts/check-core.cjs` and GitHub Actions with actual PostgreSQL 17 service and production Chromium tests. No model mock is represented as a live provider check. CI uses fixture model tests without an API key.
- Shortened architecture and added acceptance/debrief checklist.

## Verification in this environment

| Check | Result |
|---|---|
| Pure core checks via global TypeScript transpilation and Node | 50 assertions passed |
| TS/TSX transpilation syntax diagnostics | 47 files, zero errors |
| npm registry probe | Failed: EAI_AGAIN |
| Full install, lockfile, typecheck, lint, build, Vitest | Not run |
| PostgreSQL migrations, concurrent actions, agent integration | Not run; no PostgreSQL server |
| Playwright browser/API tests | Not run |
| Live OpenAI and deployment | Not run |

The syntax check is not a full TypeScript typecheck. Core assertions run the pure policy, fixture agent loop, presentation helpers and password hashing, not SQL or browser behavior. The new SQL and CI workflow are authored, not executed. Run the complete checks in README.md and resolve any failures before submission.

## Remaining risks and decisions

- Public synthetic accounts and simulated payments are intentional demo scope. Production identity, payment provider and durable queue are not implemented.
- Per-customer request throttling is implemented, but no global provider spend cap. Set a provider limit before public deployment.
- No lockfile because dependencies could not be downloaded here. Generate it and use npm ci once installed.
- Actual concurrency is pass/fail for this assessment; do not describe it as verified until PostgreSQL and browser tests succeed.
