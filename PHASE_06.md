# Phase 6 — Deployment and submission preparation

## Added

- Root `Dockerfile` with Node 22, dependency installation (npm ci when lockfile exists), production build, non-root runtime and migration/seed startup.
- `.dockerignore`, `railway.toml`, `/api/health` phase update, `scripts/start-deploy.sh`, deployment preflight and `npm run test:live`.
- Explicit deployment validation for PostgreSQL URL, HTTPS origin, session secret, demo password, provider key and port. Preflight validates format/presence only; actual connectivity is separate.
- `DEPLOYMENT.md`: local verification, public GitHub push, Railway configuration, manual and live HTTP acceptance, Outpost checklist.
- Updated architecture, README and roadmap. Prior phases remain in the cumulative source package.

## Decisions and limitations

Single Railway application service + managed PostgreSQL. Dockerfile keeps dev dependencies at runtime because migrations/seeding use tsx; production should use a smaller compiled release and dedicated migration job. Startup migration/seed are serialized and idempotent. Deployment requires a configured provider key; local dev may use fail-safe fallback. Synthetic fixtures and shared demo accounts are deliberate. No real payment gateway, background queue, production authentication provider or global hard budget cap.

## Actual verification

- Offline pure core assertions and TypeScript syntax diagnostics were rerun (see final package verification report).
- Registry probe still fails with EAI_AGAIN. No complete npm dependency install, generated lockfile, full typecheck, lint, production build, live PostgreSQL, Chromium or actual model run is verified here.
- Docker, Railway CLI and GitHub CLI were unavailable in the authoring runtime. No public repository or live deployment URL was created. The supplied assessment did not include the exact portal question.
- Deployment files and live smoke tests are authored, not executed against a real deployment. The assessment remains incomplete until runtime checks pass and repository/live URLs are verified.
