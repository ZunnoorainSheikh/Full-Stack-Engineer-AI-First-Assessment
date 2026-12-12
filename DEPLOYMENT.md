# Deployment and submission — Phase 6

The package includes all source files from Phases 1–6. It is prepared for deployment, not proof of a successful deployment. A public GitHub repository, Railway URL, real OpenAI key, successful build and runtime test evidence are still required. All records and financial effects are synthetic.

## 1. Verify locally and push

Install Node.js 22.13+ and create a dedicated PostgreSQL database. From the extracted `support-ops-console` directory in PowerShell:

```powershell
Copy-Item .env.example .env.local
# Edit .env.local: database URL, random SESSION_SECRET, OpenAI API key.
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

Use only a disposable local database for integration checks. In another terminal install Chromium and run `npm run test:review`. Use the same environment and origin. Resolve all failures before submission. Commit the generated `package-lock.json`; the Dockerfile uses npm ci when a lock exists (otherwise npm install). CI currently uses npm install; change to npm ci after committing a verified lockfile.

Create an empty **public** repository in GitHub (no generated README). Run from the project root:

```powershell
git init
git add .
git status --short
git commit -m "Build AI-first support operations console"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

Inspect staged files first; `.env.local`, credentials, dependencies, output and browser traces must not be committed. Enable GitHub Actions and confirm the `Assessment verification` workflow passes. The ZIP does not contain a generated lockfile because npm registry access was unavailable during authoring.

## 2. Railway

1. Create a Railway project, add PostgreSQL, and add an application service from the GitHub repository. Keep the database private; use a dedicated demo database, never a real store.
2. Generate the application's public domain in Networking. Set the environment variables below in the **app service**, not in GitHub source. Set `APP_ORIGIN` to the exact HTTPS origin without a trailing slash. If the initial deployment fails before configuration is complete, redeploy after setting variables.

| Name | Value |
|---|---|
| `DATABASE_URL` | Reference to PostgreSQL service's `DATABASE_URL`, e.g. `${{Postgres.DATABASE_URL}}` when the service is named Postgres |
| `APP_ORIGIN` | `https://YOUR-APP.up.railway.app` (replace with actual domain) |
| `SESSION_SECRET` | Generate a new random 32-byte hex string with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DEMO_PASSWORD` | Demo-only password (default documented in README: `SupportDemo2026!`) |
| `OPENAI_API_KEY` | Real server-side key with access to the selected model; never use `NEXT_PUBLIC_` |
| `OPENAI_MODEL` | `gpt-4.1-mini`, or another verified tool-calling model accessible to the key |

3. Railway detects the root `Dockerfile`; `railway.toml` configures `/api/health` readiness. Keep start command unset so the Docker CMD runs. The startup script checks configuration, migrates, seeds and starts Next.js on `0.0.0.0:$PORT`. Railway provides PORT; default is 3000 if absent. Migration and seed locks protect concurrent startups, and seeds preserve existing order state. Missing API key deliberately fails the deployment preflight rather than presenting fallback escalation as a working live agent. Local `npm run dev` still permits safe fallback.
4. Verify deployment logs: configuration passed, migrations/seed finished, server started. Open `/api/health` (HTTP 200 with `status: ready`, phase 6), then `/login` in a fresh browser. Readiness verifies migrations, not live AI credentials. Verify actual model use separately.
5. Share the demo password with evaluators, not real credentials. Default accounts are shown in README. Keep the database populated for reviewers, isolate test fixtures, monitor API usage and set provider-side spend controls (alerts alone may not be hard limits). This is a public synthetic assessment, not production commerce.

Official references: https://docs.railway.com/config-as-code/reference and https://railway.com/guides/docker-compose.

## 3. Deployed acceptance

Follow `ASSESSMENT_CHECKLIST.md`. For repeatable HTTP and live model checks, an opt-in script creates new synthetic order fixtures and submits concurrent real HTTP requests. Use a **disposable staging deployment/database**, not a reviewer-facing database during evaluation. From your local project, set `APP_ORIGIN` to that deployment's HTTPS URL, `DATABASE_URL` to a secure connection/tunnel to the **same** staging DB, and `DEMO_PASSWORD` to its seeded password. Keep the DB private after tests; do not open it publicly just for this script. The script requires an actual provider on the remote service, not a local key, and retains fixture evidence rather than deleting it. It may fail if the model chooses conservative escalation rather than eligible action; inspect traces and do not treat it as a passed test. Each run makes five customer submissions and can incur API usage. Run when no other demo traffic is active to avoid rate limits.

```powershell
$env:ALLOW_LIVE_SMOKE = 'synthetic-only'
npm run test:live
Remove-Item Env:ALLOW_LIVE_SMOKE
```

The script checks actual provider response IDs and tool traces, one refund on simultaneous eligible requests, one approval response (200) and one conflict (409), single approval audit, and no unsafe mutation for shipped cancellation or overpayment. It does not replace deterministic PostgreSQL integration tests or browser tests. For the two-session browser test, run `npm run test:review` with staging origin and database configured. Run local tests with local environment; do not mix database/origin environments. Keep a fresh evaluator demo database with seed orders 1043–1052 available.

## 4. Outpost submission

Only submit after the actual links work in an unauthenticated external browser (application may require demo login) and critical tests are green.

- Repository URL: actual public GitHub repository URL
- Live application URL: actual Railway HTTPS URL
- Demo access: customer `alex@example.test`, second customer `sam@example.test`, reviewers `reviewer1@example.test` and `reviewer2@example.test`, configured demo-only password
- Portal question: answer the actual question shown by Outpost; it was not included in the supplied brief.

Record verification results and limitations accurately. Do not paste placeholder URLs or claim deployment from the presence of configuration files alone.
