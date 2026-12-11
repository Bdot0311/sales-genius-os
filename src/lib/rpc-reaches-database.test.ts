import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * An edge function calling a database function that was never installed.
 *
 * The Drizzle journal became the stream that runs around 2026-10-17. Anything
 * written to supabase/migrations/ before that was applied by the mechanism of
 * the day and is live; anything written there afterwards and nowhere else was
 * applied by nothing at all. The repository looks identical in both cases, so
 * the only signal is the date on the file.
 *
 * visitor-resolve is what this cost. claim_visitor_resolve_jobs was added on
 * 2026-11-15 to supabase/migrations/ alone, the tables it reads came back
 * through the Drizzle stream in 0059, and the scheduled job installed in 0099
 * then called an edge function that failed on its first line, every two
 * minutes, with cron.job_run_details recording each run as succeeded.
 *
 * PENDING is the rest of that set, found the same way on 2026-12-03 and left
 * here deliberately rather than fixed in one sweep: each needs its own reading
 * of which revision is current and what else must come with it. The list is
 * asserted exactly, so adding a sixteenth fails, and so does fixing one
 * without striking it off.
 */
const CUTOVER = "20261017";

/** Post-cutover RPCs the journalled stream still does not create. */
const PENDING = [
  "agent_mission_leads_used_today",
  "apply_reply_to_sequence",
  // cancel_queued_sequence_mail is installed by 0145, which also cancels
  // queued channel actions.
  "claim_agent_mission_lead",
  "claim_agent_mission_send",
  "claim_warmup_sends",
  "complete_agent_mission_send",
  "credit_bounced_send",
  // get_daily_email_count is installed by 0131, with captured Gmail mail
  // excluded from the history side. get_monthly_email_count was already
  // journalled and that same migration replaces it.
  "grant_topup_credits",
  "leads_due_for_hiring_refresh",
  "release_agent_mission_lead",
  "resume_due_enrollments",
];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".ts") ? [`${dir}/${e.name}`] : [],
  );
}

/** Every database function the edge functions call by name. */
const called = new Set<string>();
for (const file of walk("supabase/functions")) {
  for (const m of readFileSync(file, "utf8").matchAll(/\.rpc\(\s*["']([a-z0-9_]+)["']/g)) {
    called.add(m[1]);
  }
}

/** Every function the journalled stream creates. Only these reach the database. */
const journalled = new Set<string>();
const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as {
  entries: { tag: string }[];
};
for (const entry of journal.entries) {
  const sql = readFileSync(`drizzle/migrations/${entry.tag}.sql`, "utf8");
  for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?"?([a-z0-9_]+)/gi)) {
    journalled.add(m[1]);
  }
}

const legacy = readdirSync("supabase/migrations")
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => ({ date: f.slice(0, 8), body: readFileSync(`supabase/migrations/${f}`, "utf8") }));

/** The date of the first legacy migration that creates this function. */
function firstDeclared(name: string): string | null {
  const hit = legacy.find((f) => new RegExp(`FUNCTION\\s+public\\.${name}\\b`).test(f.body));
  return hit ? hit.date : null;
}

const orphans = [...called]
  .filter((name) => !journalled.has(name))
  .filter((name) => {
    const date = firstDeclared(name);
    return date !== null && date >= CUTOVER;
  })
  .sort();

describe("every RPC an edge function calls can actually reach the database", () => {
  it("reads both sides, so the comparison is not vacuous", () => {
    expect(called.size).toBeGreaterThan(50);
    expect(journalled.size).toBeGreaterThan(100);
    expect(legacy.length).toBeGreaterThan(50);
  });

  it("knows the visitor claim functions are installed now", () => {
    // The two this guard was written for. If a later change drops 0104 from
    // the journal, these come back as orphans and the list below fails too,
    // but naming them makes the reason obvious.
    expect(journalled.has("claim_visitor_resolve_jobs")).toBe(true);
    expect(journalled.has("claim_visitor_rule_run")).toBe(true);
  });

  it("has no post-cutover orphan beyond the ones already recorded", () => {
    const unexpected = orphans.filter((name) => !PENDING.includes(name));
    expect(
      unexpected,
      `these are called by an edge function and created only in a legacy migration dated on or after ${CUTOVER}, so nothing installs them: ${unexpected.join(", ")}`,
    ).toEqual([]);
  });

  it("fails when a recorded one is fixed but left on the list", () => {
    const stale = PENDING.filter((name) => !orphans.includes(name));
    expect(stale, `no longer orphaned, strike these off PENDING: ${stale.join(", ")}`).toEqual([]);
  });
});
