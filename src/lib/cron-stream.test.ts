import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

/**
 * A cron scheduled only in the legacy stream is a job that never runs.
 *
 * The Visitors dashboard showed 1 session with 0 identified companies and 0
 * Unknown. Zero of both is the tell: a resolved visitor is one or the other,
 * so that session was never looked at. Both edge functions were deployed and
 * events were landing; what was missing was the schedule that calls one from
 * the other. trigger_visitor_resolve and its every-two-minutes cron live in
 * 20261115180000_visitor_intelligence.sql, and only the Drizzle journal
 * reaches the database.
 *
 * Nothing caught it. The health check counts FAILED cron runs in the last 24
 * hours, and a job that was never scheduled cannot fail, so it passes.
 */
const JOURNAL = JSON.parse(
  readFileSync("drizzle/migrations/meta/_journal.json", "utf8"),
) as { entries: { tag: string }[] };
const TAGS = new Set(JOURNAL.entries.map((e) => e.tag));

const scheduledIn = (dir: string): Map<string, string> => {
  const found = new Map<string, string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(`${dir}/${file}`, "utf8");
    for (const m of sql.matchAll(/cron\.schedule\(\s*'([^']+)'/g)) {
      if (!found.has(m[1])) found.set(m[1], file);
    }
  }
  return found;
};

const legacy = scheduledIn("supabase/migrations");
const drizzle = scheduledIn("drizzle/migrations");
const live = new Set(
  [...drizzle].filter(([, file]) => TAGS.has(file.replace(/\.sql$/, ""))).map(([name]) => name),
);

/**
 * The jobs declared only in the legacy stream when this guard was written.
 *
 * Deliberately NOT asserted as broken. This database is years old and these
 * files were applied by whatever tooling was current at the time, so some of
 * these are certainly installed -- sequences dispatch and agent jobs run
 * today. I cannot read cron.job from here, so listing them as failures would
 * be a claim I cannot support.
 *
 * They are recorded so that the list cannot GROW. A new scheduled job must go
 * into the stream that is known to run.
 */
const UNVERIFIED_LEGACY = new Set([
  "audit-free-tier-emails-daily", "billing-expire-grace-periods", "blacklist-sweep-daily",
  "cleanup-rl-buckets", "compute-reputation-daily", "deliverability-alerts-scan-daily",
  "detect-suspicious-activity-15min", "dispatch-sequence-steps", "import-tech-accounts-daily",
  "lead-stage-no-response-sweep", "lock-expired-trials-daily", "process-agent-jobs",
  "process-rescore-queue", "process-rescore-queue-backfill", "process-scheduled-emails",
  "refresh-hiring-signals", "reset-daily-email-counters", "retire-rescore-backfill",
  "run-scheduled-imports-hourly", "send-trial-warnings-daily", "seo-audit-crawl-weekly",
  "seo-audit-perf-daily", "seo-digest-weekly", "sync-inboxes",
  "sync-internal-trigger-secret-daily", "system-health-daily", "warmup-orchestrator-hourly",
]);

describe("a scheduled job has to be in the stream that runs", () => {
  it("finds the schedules at all", () => {
    // If this reads zero the detection has drifted and everything below
    // would pass by finding nothing.
    expect(legacy.size).toBeGreaterThan(5);
    expect(live.size).toBeGreaterThan(0);
  });

  it("adds no new cron that only exists in the legacy stream", () => {
    const orphans = [...legacy.keys()].filter((n) => !live.has(n) && !UNVERIFIED_LEGACY.has(n));
    expect(
      orphans,
      `scheduled only in supabase/migrations, which does not reach the database: ${orphans.join(", ")}`,
    ).toEqual([]);
  });

  it("keeps the unverified list honest", () => {
    // An entry that is now installed properly, or deleted, should leave the
    // list rather than sit there hiding a real orphan.
    const stale = [...UNVERIFIED_LEGACY].filter((n) => live.has(n) || !legacy.has(n));
    expect(stale, `no longer legacy-only, remove from UNVERIFIED_LEGACY: ${stale.join(", ")}`).toEqual([]);
  });

  it("installs visitor-resolve in the live stream", () => {
    // The job this was written for.
    expect(live.has("visitor-resolve")).toBe(true);
  });
});

/**
 * The health check carries the same list, so it has to stay in step.
 *
 * A job added to the code but not to that array would be missing from the
 * database and silent on the panel at the same time, which is the exact pair
 * of failures this is all here to break.
 */
describe("the health check knows every job the code schedules", () => {
  const CHECK = readFileSync("drizzle/migrations/0100_health_reports_missing_crons.sql", "utf8");
  const listed = new Set(
    [...(CHECK.match(/ARRAY\[([^\]]+)\]/)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]),
  );
  /*
   * Measured against the live scheduler on 2026-12-03, because the migrations
   * and the database had drifted in two harmless ways and one that matters.
   *
   * RETIRED: one-shots that removed themselves. retire-rescore-backfill
   * exists to unschedule process-rescore-queue-backfill and then itself, so
   * both being absent is them having worked. Watching either would warn
   * forever about a job nobody wants back.
   *
   * RENAMED: the migration schedules sync-inboxes and the job runs as
   * sync-inboxes-every-10min. The work is happening; only the name in the
   * code is not what it ended up as.
   *
   * A check that cries wolf is a check people stop reading, which is how the
   * cron_failures check earned its silence.
   */
  const RETIRED = new Set(["process-rescore-queue-backfill", "retire-rescore-backfill"]);
  const RENAMED: Record<string, string> = { "sync-inboxes": "sync-inboxes-every-10min" };

  const declared = new Set(
    [...legacy.keys(), ...drizzle.keys()]
      .filter((n) => !RETIRED.has(n))
      .map((n) => RENAMED[n] ?? n),
  );

  it("lists them all", () => {
    expect(listed.size).toBeGreaterThan(20);
    const absent = [...declared].filter((n) => !listed.has(n));
    expect(
      absent,
      `scheduled by a migration but not watched by the health check: ${absent.join(", ")}`,
    ).toEqual([]);
  });

  it("keeps the retired and renamed lists honest", () => {
    // A name that comes back, or a rename that gets fixed in the migration,
    // should leave these lists rather than sit there hiding real drift.
    const everything = new Set([...legacy.keys(), ...drizzle.keys()]);
    for (const n of RETIRED) expect(everything, `${n} is not scheduled anywhere any more`).toContain(n);
    for (const from of Object.keys(RENAMED)) {
      expect(everything, `${from} is no longer scheduled, drop the rename`).toContain(from);
    }
  });

  it("lists nothing the code no longer schedules", () => {
    // A name left behind would warn forever about a job nobody wants.
    const stale = [...listed].filter((n) => !declared.has(n));
    expect(stale, `watched but no longer scheduled anywhere: ${stale.join(", ")}`).toEqual([]);
  });
});

describe("the corrected watch list reaches databases that ran 0100 first", () => {
  const listOf = (sql: string) => sql.match(/unnest\(ARRAY\[[^\]]*\]\)/)?.[0];
  const FIRST = readFileSync("drizzle/migrations/0100_health_reports_missing_crons.sql", "utf8");
  const REAPPLY = readFileSync("drizzle/migrations/0108_reapply_watched_cron_list.sql", "utf8");
  const MIRROR = readFileSync("supabase/migrations/20261204210000_reapply_watched_cron_list.sql", "utf8");

  it("re-applies exactly the list 0100 now holds", () => {
    expect(listOf(REAPPLY)).toBeTruthy();
    expect(listOf(REAPPLY)).toBe(listOf(FIRST));
  });

  it("is mirrored to the legacy stream", () => {
    const body = (s: string) => s.slice(s.indexOf("DO $cron_list$"));
    expect(body(MIRROR)).toBe(body(REAPPLY));
  });
});
