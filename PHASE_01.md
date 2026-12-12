# Phase 01 — Foundation and database

## Delivered

- [x] Next.js App Router project, TypeScript, CSS/Tailwind setup, TanStack Query provider and OpenAI SDK dependency (not called yet).
- [x] PostgreSQL migration, migration tracking/checksum, serialized migration execution and additive seed script.
- [x] Ten orders, two customers, two reviewers, historical synthetic refund and request.
- [x] Unique refund per order; composite ownership foreign keys, positive amount and other schema constraints.
- [x] Password hashing with scrypt, revocable opaque DB sessions, server-side role checks, origin validation and bounded JSON login input.
- [x] Customer-scoped order history and reviewer queue preview, login/logout and health endpoint.
- [x] Unit and database constraint test source, environment example, README and architecture/plan documents.
- [ ] Dependency install and generated lockfile (registry unavailable in authoring environment).
- [ ] Fresh PostgreSQL migration/seed and schema test execution (PostgreSQL unavailable in authoring environment).
- [ ] Next.js typecheck, lint, full build and browser smoke tests (require dependencies and DB).

## Executed checks

- Native Node password smoke test: passed (unique salts, correct password accepted, wrong password and malformed hash rejected).
- TypeScript/TSX parser syntax check: passed. This is not semantic typechecking.
- ZIP integrity: checked after packaging.

## Decisions / limitations

- Opaque database-backed sessions with HMAC token lookup instead of a self-contained signed session cookie, enabling revocation and no client-side role claims. Additional sessions table.
- Optional Docker is only for local PostgreSQL convenience; application runs directly with Node.
- Package ranges are declared; npm lockfile must be generated after install, not fabricated.
- Single-refund unique constraint exists in SQL. Full cross-table amount checks, shipped-cancellation protection, transaction-based concurrent execution, immutable approval actions and atomic trace persistence are Phase 2/3. No refund/cancellation API exists in this phase.
- A historical refund fixture is visibly synthetic, not an AI result.
- Public demo is synthetic, not production-ready authentication; brute-force rate limiting and durable session cleanup should be added before final public deployment.

## Phase 2

Implement `src/server/policy.ts` and `src/server/actions.ts`, transaction-based refund/cancellation and review transitions, immutable proposals, concurrency tests with independent PostgreSQL connections, and exact code-backed guardrail tests. Do not modify applied migrations; add a new numbered migration.
