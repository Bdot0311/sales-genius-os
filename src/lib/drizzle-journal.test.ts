import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

/**
 * Every migration file has to be in the Drizzle journal, or it never runs.
 *
 * drizzle-kit executes the entries in meta/_journal.json, not the directory
 * listing. A .sql file with no entry is skipped in silence: nothing fails,
 * nothing warns, and the objects it declares simply never exist.
 *
 * This is the stream that reaches the live database. Measured, not assumed:
 * on 2026-12-01 `public.agent_skills` answered PGRST205 ("could not find the
 * table") on the live project while `agent_missions` answered 42501
 * ("permission denied"), which is what a table that exists behind RLS
 * answers. agent_skills had both a supabase/migrations file and a
 * drizzle/migrations file, and was missing from the journal. Every table that
 * IS live has a journal entry, several under names beginning `restore_`:
 * those are the earlier rounds of this same bug, repaired one table at a time
 * without the cause being found.
 *
 * Four files were orphaned when this was written, up to thirteen days old.
 * Two of them had collided on a number another change had already used, so
 * the journal kept one of each pair and the other was invisible.
 */
const DIR = "drizzle/migrations";
const journal = JSON.parse(readFileSync(`${DIR}/meta/_journal.json`, "utf8")) as {
  entries: { idx: number; tag: string; when: number }[];
};

/**
 * Superseded, deliberately not journalled.
 *
 * 0078 was replaced by 0083_install_agent_job_retry_backoff, which is in the
 * journal and has run. Adding 0078 now would re-apply an older definition
 * over the newer one. It stays on disk as history; it must never be enabled.
 */
const SUPERSEDED = new Set(["0078_agent_job_retry_backoff"]);

const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => f.slice(0, -4))
  .sort();

describe("the Drizzle journal is what actually runs", () => {
  it("has an entry for every migration file", () => {
    const tags = new Set(journal.entries.map((e) => e.tag));
    const orphans = files.filter((f) => !tags.has(f) && !SUPERSEDED.has(f));
    expect(
      orphans,
      `these .sql files are not in meta/_journal.json, so drizzle-kit will never run them: ${orphans.join(", ")}`,
    ).toEqual([]);
  });

  it("has a file for every entry", () => {
    const names = new Set(files);
    const missing = journal.entries.map((e) => e.tag).filter((t) => !names.has(t));
    expect(missing, `journal entries with no .sql file: ${missing.join(", ")}`).toEqual([]);
  });

  it("numbers entries contiguously from zero", () => {
    // drizzle-kit applies entries in idx order. A gap or a repeat is how two
    // changes end up claiming one slot, which is what orphaned 0086 and 0087.
    const idxs = journal.entries.map((e) => e.idx);
    expect(idxs).toEqual(idxs.map((_, i) => i));
  });

  it("gives each file a number no other file uses", () => {
    // This happened three times. 0078_agent_job_retry_backoff lost its slot to
    // 0078_blog_mailchimp_delivery and had to be reinstalled by hand as 0083;
    // 0086 and 0087 each lost a file the same way and were never noticed.
    // A superseded file keeps the number it was written under -- 0078 is the
    // clash that caused this in the first place -- but it never runs, so it
    // cannot be the one that gets dropped. Live files are what must be unique.
    const byNumber = new Map<string, string[]>();
    for (const f of files.filter((n) => !SUPERSEDED.has(n))) {
      const n = f.slice(0, 4);
      byNumber.set(n, [...(byNumber.get(n) ?? []), f]);
    }
    const clashes = [...byNumber.entries()].filter(([, v]) => v.length > 1);
    expect(
      clashes.map(([n, v]) => `${n}: ${v.join(" + ")}`),
      "two migrations sharing a number is how one of them gets silently dropped",
    ).toEqual([]);
  });

  it("orders entries by time, so a later migration never runs first", () => {
    const whens = journal.entries.map((e) => e.when);
    for (let i = 1; i < whens.length; i++) {
      expect(whens[i], `entry ${i} (${journal.entries[i].tag}) is older than the one before it`).toBeGreaterThan(
        whens[i - 1],
      );
    }
  });

  it("keeps the superseded list honest", () => {
    // If a superseded file is deleted or re-journalled, this list is stale and
    // would start hiding a real orphan.
    for (const s of SUPERSEDED) {
      expect(files, `${s} is listed as superseded but no longer exists`).toContain(s);
      expect(
        journal.entries.map((e) => e.tag),
        `${s} is in the journal now, so remove it from SUPERSEDED`,
      ).not.toContain(s);
    }
  });
});

/**
 * The two streams have to agree, because only one of them runs.
 *
 * supabase/migrations is the legacy stream. A change written only there does
 * not reach the database -- that is how agent_reply_cutoff, ai_coach_quota and
 * the outcome-data-layer tables came to be declared in the repository and
 * absent from the project.
 */
describe("every journalled migration has its supabase mirror", () => {
  it("names a real mirror where it claims one", () => {
    const missing: string[] = [];
    for (const f of files) {
      const sql = readFileSync(`${DIR}/${f}.sql`, "utf8");
      for (const m of sql.matchAll(/supabase\/migrations\/([0-9]{14}_[a-z0-9_]+\.sql)/g)) {
        try {
          readFileSync(`supabase/migrations/${m[1]}`, "utf8");
        } catch {
          missing.push(`${f} -> ${m[1]}`);
        }
      }
    }
    expect(missing, `a migration points at a mirror that does not exist: ${missing.join(", ")}`).toEqual([]);
  });
});
