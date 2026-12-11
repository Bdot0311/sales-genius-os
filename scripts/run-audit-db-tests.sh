#!/usr/bin/env bash
# Run the local Postgres contention tests.
#
# These are not part of `npm test` unless a database is reachable. GitHub CI
# runs them in the audit-db job against an empty Postgres service. Nothing
# here connects to production.
#
# Local setup, once:
#   sudo apt-get install -y postgresql
#   sudo pg_ctlcluster 16 main start
#   sudo -u postgres psql -c "CREATE ROLE audit LOGIN PASSWORD 'audit'"
#   sudo -u postgres createdb -O audit audit_test
#
# Then:
#   AUDIT_PG_URL=postgresql://audit:audit@127.0.0.1/audit_test \
#   AUDIT_PG_REQUIRED=1 \
#   npx vitest run --testTimeout=30000 src/lib/runtime-guards.test.ts
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export AUDIT_PG_URL="${AUDIT_PG_URL:-postgresql://audit:audit@127.0.0.1/audit_test}"
export AUDIT_PG_REQUIRED=1
npx vitest run --testTimeout=30000 src/lib/runtime-guards.test.ts src/lib/outbound-infra.test.ts src/lib/visitor-rls.test.ts src/lib/ai-coach-quota.test.ts src/lib/agent-missions-rls.test.ts src/lib/research-snapshots-db.test.ts
# Own database per test, same as the audit-db job's second step, so it does not
# share audit_test with the files above.
exec npx vitest run --testTimeout=30000 src/lib/outcome-data-layer-db.test.ts src/lib/visitor-resolution-status.test.ts src/lib/active-sequence-limit.test.ts src/lib/agent-skills-db.test.ts src/lib/ai-usage-credits.test.ts src/lib/visitor-claim-db.test.ts src/lib/cron-http-health-db.test.ts src/lib/signup-blocklist-db.test.ts src/lib/callback-helper-timeouts-db.test.ts src/lib/support-session-db.test.ts src/lib/signal-finder-db.test.ts src/lib/multichannel-db.test.ts
