#!/bin/sh
set -eu
node scripts/deploy-preflight.cjs
# Safe on redeploy: migrations and seed each use PostgreSQL advisory locks.
# Existing synthetic fixture state and password hashes are preserved.
npm run db:setup
exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port "${PORT:-3000}"
