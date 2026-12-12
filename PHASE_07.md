# Phase 7 — Final hardening and verification runner

An optional follow-up to the original six-phase implementation; not a new assessment requirement.

## Changes

- Customer status: React Query polls the owned request API for processing and escalated cases, stops at terminal states, refreshes order history on server status transitions, and prevents a new submission while a known request is processing. The last displayed request is tracked only within the current mounted session, not a full customer request history.
- Agent limits: stop dispatch entirely when the 12-call limit or deadline is reached. Full attempted batch names/IDs remain in the model-turn audit; skipped calls inside the limit are logged. No claim that an in-flight database transaction is cancelled at the deadline.
- API input: accept exact `application/json` MIME type with optional parameters, reject lookalike types. Browser regression test added.
- Local verification: `npm run verify:local` runs migrations, seed, typecheck, lint, unit/core tests, real DB/agent fixture tests, build and production browser tests against a disposable local database. Opt-in is mandatory. Live AI is disabled in this runner; live provider and deployment tests remain separate.

## Verified here

61 dependency-light Node assertions passed using global TypeScript. Syntax transpilation and archive integrity checked. Full dependency-backed checks remain unavailable: npm registry DNS fails, and PostgreSQL and credentials are absent. No GitHub repository or public deployment created. The new runner and browser regression are authored, not executed end-to-end.
