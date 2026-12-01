import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

/**
 * A Postgres-backed test that CI never runs is worse than no test.
 *
 * These files skip themselves when no database is reachable, so `npm test`
 * reports them as skipped and stays green. The only job that runs them,
 * audit-db, names its files one by one -- so a new file passes locally with a
 * database up, is skipped by the tests job, and is absent from audit-db
 * entirely. Nothing anywhere goes red.
 *
 * That is what happened to src/lib/ai-usage-credits.test.ts: eleven tests
 * passing locally against PostgreSQL 16, in neither CI list, with audit-db
 * green beside it.
 */
const WORKFLOW = readFileSync(".github/workflows/schema-check.yml", "utf8");
const SCRIPT = readFileSync("scripts/run-audit-db-tests.sh", "utf8");

/**
 * This file names the two environment variables in order to search for them,
 * so it matches its own detector. It needs no database itself.
 */
const SELF = "audit-db-coverage.test.ts";

const pgTests = readdirSync("src/lib")
  .filter((f) => f.endsWith(".test.ts") && f !== SELF)
  .filter((f) => {
    const src = readFileSync(`src/lib/${f}`, "utf8");
    // The marker of a file that needs a database: it reads the connection
    // string and skips itself without one.
    return src.includes("process.env.AUDIT_PG_URL") && src.includes("process.env.AUDIT_PG_REQUIRED");
  })
  .sort();

describe("every database test is actually run by CI", () => {
  it("finds the database-backed tests at all", () => {
    // If this ever reads zero, the detection above has drifted and every
    // assertion below would pass vacuously.
    expect(pgTests.length).toBeGreaterThan(4);
  });

  it("names each of them in the audit-db job", () => {
    const missing = pgTests.filter((f) => !WORKFLOW.includes(`src/lib/${f}`));
    expect(
      missing,
      `these need a database and audit-db does not run them: ${missing.join(", ")}`,
    ).toEqual([]);
  });

  it("names each of them in the local runner too", () => {
    // So that running the script before pushing means the same thing CI does.
    const missing = pgTests.filter((f) => !SCRIPT.includes(`src/lib/${f}`));
    expect(
      missing,
      `scripts/run-audit-db-tests.sh does not run: ${missing.join(", ")}`,
    ).toEqual([]);
  });
});
