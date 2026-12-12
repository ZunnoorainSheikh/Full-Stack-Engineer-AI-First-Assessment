# Deployment and submission

## 1. Prepare the repository

Run the README verification commands on a disposable database, and record actual results. Do not publish `.env` or `.env.local`, API keys, session secrets, browser traces, local DB credentials or generated dependencies. Rotate any exposed credential. Commit the dependency lockfile and the safe `.env.example`.

Create an empty public GitHub repository, then run in the project root:

```powershell
git init
git add .
git status --short
git diff --cached --stat
# Inspect staged paths and content for secrets before committing.
git commit -m "Build AI-first support operations console"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

If the project is already a repository, inspect `git status` and `git remote -v` instead of recreating the remote. If a secret was committed previously, rotate it and remove it from tracked content/history as appropriate; ignore rules alone do not remove tracked files.

## 2. Railway

Create a Railway project with PostgreSQL and an application service from the GitHub repository. Use a fresh synthetic database and generate the application's public HTTPS domain. Set these variables in the app service, not in GitHub:

| Name | Value |
|---|---|
| `DATABASE_URL` | Railway PostgreSQL service reference, e.g. `${{Postgres.DATABASE_URL}}` if named Postgres |
| `APP_ORIGIN` | Exact public HTTPS origin, no trailing slash |
| `SESSION_SECRET` | Newly generated 32-byte random hex string |
| `DEMO_PASSWORD` | Synthetic demo-only password (README default or communicate the actual value) |
| `OPENAI_API_KEY` | Fresh server-side key |
| `OPENAI_MODEL` | `gpt-6-luna` (current adapter configuration; ensure API access) |

The root `railway.toml` explicitly selects the included `Dockerfile`. Do not delete either while using this configuration. Railway builds the image; local Docker is not necessary. Keep the default image start command: `scripts/start-deploy.sh` validates environment, migrates/seeds, and runs Next.js on `0.0.0.0:$PORT`. The database must be reachable at startup. Seeding preserves existing records and passwords.

Check deployment logs, then open `/api/health` (HTTP 200 with `status: ready`) and `/login` from an external browser. Health verifies migration readiness, not live AI credentials. Verify the real model separately and configure provider-side spending controls. Never connect the public demo to real commerce data.

## 3. Acceptance

Use a disposable staging database and deployed application for repeatable live smoke tests. Configure local test environment with its HTTPS `APP_ORIGIN`, matching `DEMO_PASSWORD`, and an authorized connection to the same database. Keep the database private rather than exposing it solely for testing.

```powershell
$env:ALLOW_LIVE_SMOKE = 'synthetic-only'
npm run test:live
Remove-Item Env:ALLOW_LIVE_SMOKE
```

This script consumes real AI usage and creates synthetic fixtures. It verifies actual tool traces, concurrent refunds, concurrent approvals and unsafe mutation protection. Also run the Playwright reviewer test described in README against the intended test instance. Review logs if conservative model behavior leads to escalation instead of automatic execution; do not claim the test passed if it did not.

Before submission, confirm public GitHub access, public HTTPS app access, real tool calling, one row after simultaneous refund attempts, 200/409 after simultaneous approvals, and state convergence in both reviewer sessions. Provide demo logins and actual repository/deployment URLs to the reviewer. Keep evaluator fixtures fresh. Report any unresolved checks honestly.
