import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  judgeSentMessage,
  parseAddressList,
  recipientEmails,
} from "../../supabase/functions/_shared/sent-mail-capture-rules";
import {
  CAPTURE_LIST_MAX_IDS,
  CAPTURE_MAX_MESSAGES_PER_PASS,
  CAPTURE_SETTLE_MS,
  CAPTURED_SENT_BY,
  type CaptureCursorStep,
  cursorAfterSteps,
  escapeIlikeLiteral,
  firstLeadIdByEmail,
  ilikeExactOr,
  isUniqueViolation,
  messageInSentQuery,
  planSentBatch,
  sentSearchQuery,
  shouldDeferToNextPass,
} from "../../supabase/functions/_shared/sent-mail-capture-plan";

const SYNC = readFileSync("supabase/functions/inbox-sync/index.ts", "utf8");
const CAPTURE = readFileSync("supabase/functions/_shared/capture-sent-mail.ts", "utf8");

const own = new Set(["brandon@bdotindustries.com"]);
const saved = new Set(["edmond@atlia.com", "jo@gmail.com"]);
const judge = (to: string, extra: Partial<{ cc: string; subject: string }> = {}) =>
  judgeSentMessage({ to, subject: "Atlia's founding SDR", ...extra }, saved, own);

/**
 * Brandon's outreach went out from Gmail, Claude and other tools, and OutReign
 * only knew about what it sent itself, so replies to the rest went unseen.
 * His rule: log mail sent from anywhere, but only to the user's saved leads.
 */
describe("mail sent outside OutReign to a saved lead is logged", () => {
  it("logs mail to a saved lead, whatever the domain", () => {
    expect(judge("Edmond Niu <edmond@atlia.com>")).toEqual({ log: true, leadEmails: ["edmond@atlia.com"] });
    expect(judge("jo@gmail.com")).toEqual({ log: true, leadEmails: ["jo@gmail.com"] });
  });

  it("finds a saved lead on Cc too", () => {
    expect(judge("someone@else.com", { cc: "EDMOND@atlia.com" })).toEqual({
      log: true,
      leadEmails: ["edmond@atlia.com"],
    });
  });

  it("logs nothing for anyone who is not a saved lead", () => {
    expect(judge("simone@gmail.com").log).toBe(false);
    expect(judge("vendor@acme.com").log).toBe(false);
  });

  it("leaves out calendar notices, even to a lead", () => {
    expect(judge("edmond@atlia.com", { subject: "Invitation: Demo @ Fri" }).log).toBe(false);
  });

  it("reads quoted names with commas", () => {
    expect(parseAddressList('"Niu, Edmond" <edmond@atlia.com>, jo@acme.com')).toEqual([
      { email: "edmond@atlia.com", name: "Niu, Edmond" },
      { email: "jo@acme.com", name: "" },
    ]);
    expect(recipientEmails("a@x.io", "A@x.io, b@y.io")).toEqual(["a@x.io", "b@y.io"]);
  });

  it("never creates a lead from sent mail", () => {
    expect(CAPTURE).not.toMatch(/from\("leads"\)\s*\.insert/);
  });

  it("runs inside inbox-sync before the reply check, and never blocks it", () => {
    expect(SYNC).toContain("captureSentMail(adminClient, user.id, Object.values(mailboxes))");
    expect(SYNC.indexOf("captureSentMail(adminClient")).toBeLessThan(SYNC.indexOf('.from("sent_emails")'));
  });

  it("skips threads OutReign already logged and warm-up threads", () => {
    expect(CAPTURE).toContain('.eq("gmail_thread_id", threadId)');
    expect(CAPTURE).toContain('.from("warmup_messages")');
    // A null sent_by is an OutReign send. `<>` would not see it.
    expect(CAPTURE).toContain("sent_by.is.null,sent_by.neq.${CAPTURED_SENT_BY}");
  });
});

/**
 * Postgres LIKE, default escape `\`. Independent of escapeIlikeLiteral so a
 * helper that only doubled the wrong character cannot satisfy both sides.
 */
function likeMatches(text: string, pattern: string): boolean {
  let re = "^";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") {
      const n = pattern[i + 1];
      if (n === undefined) return false;
      re += n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      i++;
    } else if (c === "%") re += "[\\s\\S]*";
    else if (c === "_") re += "[\\s\\S]";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`${re}$`, "i").test(text);
}

describe("an address is not a LIKE pattern", () => {
  it("does not let _ or % in the address match a different one", () => {
    const raw = "jo_n@acme.com";
    expect(likeMatches("john@acme.com", raw)).toBe(true);
    expect(likeMatches("jo_n@acme.com", escapeIlikeLiteral(raw))).toBe(true);
    expect(likeMatches("JO_N@acme.com", escapeIlikeLiteral(raw))).toBe(true);
    expect(likeMatches("john@acme.com", escapeIlikeLiteral(raw))).toBe(false);
    expect(likeMatches("joXn@acme.com", escapeIlikeLiteral(raw))).toBe(false);

    const percent = "100%_off@acme.com";
    expect(likeMatches("100%_off@acme.com", escapeIlikeLiteral(percent))).toBe(true);
    expect(likeMatches("100ABCoff@acme.com", escapeIlikeLiteral(percent))).toBe(false);
  });

  it("does not attach a wildcard hit to the address that was written", () => {
    const rows = [
      { id: "john", contact_email: "john@acme.com" },
      { id: "jon", contact_email: "jo_n@acme.com" },
    ];
    expect(firstLeadIdByEmail(rows, "jo_n@acme.com")).toBe("jon");
    expect(firstLeadIdByEmail(rows, "john@acme.com")).toBe("john");
    // The query returned only the over-match. That row is not this address.
    expect(firstLeadIdByEmail([{ id: "john", contact_email: "john@acme.com" }], "jo_n@acme.com")).toBeNull();
    expect(ilikeExactOr("contact_email", ["jo_n@acme.com"])).toBe('contact_email.ilike."jo\\_n@acme.com"');
    expect(CAPTURE).toContain('ilikeExactOr("contact_email", recipients)');
    expect(CAPTURE).toContain("firstLeadIdByEmail(leadRows, email)");
  });
});

describe("a second capture of the same mail conflicts instead of inserting", () => {
  it("treats only the unique-violation code as already stored", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
    expect(isUniqueViolation({ code: "23502" })).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(CAPTURE).toContain("isUniqueViolation(sentErr)");
  });
});

type SentRef = { id: string; internalDate: number };

function gmailList(messages: SentRef[]) {
  return async (afterMs: number, beforeMs: number) => {
    const inWindow = messages
      .filter((m) => messageInSentQuery(m.internalDate, afterMs, beforeMs))
      .sort((a, b) => b.internalDate - a.internalDate || (a.id < b.id ? 1 : -1));
    const truncated = inWindow.length > CAPTURE_LIST_MAX_IDS;
    return {
      idsNewestFirst: (truncated ? inWindow.slice(0, CAPTURE_LIST_MAX_IDS) : inWindow).map((m) => m.id),
      truncated,
    };
  };
}

/** The pass inbox-sync runs, with the network replaced by the messages. */
async function runPasses(
  messages: SentRef[],
  now: number,
  opts: { cursor?: number; failAt?: string } = {},
): Promise<{ handled: string[]; cursor: number }> {
  const byId = new Map(messages.map((m) => [m.id, m]));
  let cursor = opts.cursor ?? now - 14 * 24 * 60 * 60 * 1000;
  const handled: string[] = [];
  let stalled = 0;
  for (let pass = 0; pass < 500; pass++) {
    const plan = await planSentBatch(gmailList(messages), {
      cursorMs: cursor,
      nowMs: now,
      settleMs: CAPTURE_SETTLE_MS,
    });
    if (plan.action === "stop") {
      cursor = plan.cursorMs;
      break;
    }
    const steps: CaptureCursorStep[] = [];
    let count = 0;
    let lastHandledMs = plan.cursorMs;
    let stoppedEarly = false;
    for (const id of plan.idsOldestFirst) {
      const msg = byId.get(id);
      if (!msg || id === opts.failAt) {
        steps.push({ kind: "retry" });
        stoppedEarly = true;
        break;
      }
      if (msg.internalDate > now - CAPTURE_SETTLE_MS) {
        steps.push({ kind: "fresh" });
        stoppedEarly = true;
        break;
      }
      if (shouldDeferToNextPass({
        handled: count,
        maxPerPass: CAPTURE_MAX_MESSAGES_PER_PASS,
        lastHandledMs,
        nextMs: msg.internalDate,
      })) {
        steps.push({ kind: "defer", internalDate: msg.internalDate });
        stoppedEarly = true;
        break;
      }
      steps.push({ kind: "done", internalDate: msg.internalDate });
      handled.push(id);
      lastHandledMs = msg.internalDate;
      count += 1;
    }
    const next = cursorAfterSteps(plan.cursorMs, steps, {
      processedAllListed: !stoppedEarly,
      windowBeforeMs: plan.windowBeforeMs,
    });
    if (next === cursor) stalled += 1;
    else stalled = 0;
    cursor = next;
    if (stalled > 1) break;
  }
  return { handled, cursor };
}

describe("the cursor does not skip mail it has not read", () => {
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);

  it("reads the oldest sent mail when more than 500 ids are in the lookback", async () => {
    const start = now - 20 * 60 * 60 * 1000;
    const messages: SentRef[] = Array.from({ length: 800 }, (_, i) => ({
      id: `m${i}`,
      internalDate: start + i * 60_000,
    }));
    const { handled } = await runPasses(messages, now, { cursor: start - 60_000 });
    expect(handled).toEqual(messages.map((m) => m.id));
  });

  it("still reaches an older message that sits days behind a dense recent run", async () => {
    const old = { id: "old", internalDate: now - 13 * 24 * 60 * 60 * 1000 + 3 * 60 * 60 * 1000 };
    const recentStart = now - 26 * 60 * 60 * 1000;
    const recent: SentRef[] = Array.from({ length: 600 }, (_, i) => ({
      id: `r${i}`,
      internalDate: recentStart + i * 60_000,
    }));
    const { handled } = await runPasses([old, ...recent], now);
    expect(handled[0]).toBe("old");
    expect(handled).toEqual(["old", ...recent.map((m) => m.id)]);
  });

  it("does not move the cursor through a slice that never fits in the page budget", async () => {
    const start = now - 2 * 60 * 60 * 1000;
    const messages: SentRef[] = Array.from({ length: 600 }, (_, i) => ({
      id: `d${i}`,
      internalDate: start + i,
    }));
    const cursor0 = start - 60_000;
    const { handled, cursor } = await runPasses(messages, now, { cursor: cursor0 });
    expect(handled).toEqual([]);
    expect(cursor).toBe(cursor0);
  });

  it("stops before a message whose fetch failed and does not pass it", async () => {
    const start = now - 2 * 60 * 60 * 1000;
    const messages: SentRef[] = Array.from({ length: 30 }, (_, i) => ({
      id: `m${i}`,
      internalDate: start + i * 60_000,
    }));
    const { handled, cursor } = await runPasses(messages, now, { cursor: start - 60_000, failAt: "m10" });
    const firsts = handled.filter((id, i) => handled.indexOf(id) === i);
    expect(firsts).toEqual(messages.slice(0, 10).map((m) => m.id));
    expect(handled).not.toContain("m10");
    expect(handled).not.toContain("m11");
    expect(messageInSentQuery(messages[10].internalDate, cursor, now)).toBe(true);
    expect(messageInSentQuery(messages[11].internalDate, cursor, now)).toBe(true);
  });

  it("leaves mail inside the settle delay unread", async () => {
    const settled = { id: "settled", internalDate: now - CAPTURE_SETTLE_MS - 60_000 };
    const fresh = { id: "fresh", internalDate: now - 60_000 };
    const { handled, cursor } = await runPasses([settled, fresh], now, {
      cursor: settled.internalDate - 60_000,
    });
    expect(handled).toEqual(["settled"]);
    expect(messageInSentQuery(fresh.internalDate, cursor, now + 60_000)).toBe(true);
  });

  it("a failed fetch does not keep later successes", () => {
    const cursor = cursorAfterSteps(1_000, [
      { kind: "done", internalDate: 2_500 },
      { kind: "retry" },
      { kind: "done", internalDate: 9_000 },
    ], { processedAllListed: true, windowBeforeMs: 50_000 });
    expect(cursor).toBe(2_500);
  });

  it("does not treat a missing thread as the message in hand", () => {
    expect(CAPTURE).not.toContain("?? msg");
    expect(CAPTURE.match(/kind: "retry"/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe("Gmail's second window is what the cursor resumes on", () => {
  it("after: is inclusive of its second and before: is exclusive of its", () => {
    expect(sentSearchQuery(1_500, 10_000)).toBe("in:sent after:1 before:10");
    expect(sentSearchQuery(10_000, 10_500)).toBeNull();
    expect(messageInSentQuery(1_500, 1_500, 10_000)).toBe(true);
    expect(messageInSentQuery(999, 1_500, 10_000)).toBe(false);
    expect(messageInSentQuery(10_000, 1_500, 10_000)).toBe(false);
  });

  it("the cap resumes at the next second instead of splitting it", () => {
    expect(shouldDeferToNextPass({
      handled: CAPTURE_MAX_MESSAGES_PER_PASS,
      maxPerPass: CAPTURE_MAX_MESSAGES_PER_PASS,
      lastHandledMs: 4_000_800,
      nextMs: 4_000_900,
    })).toBe(false);
    expect(shouldDeferToNextPass({
      handled: CAPTURE_MAX_MESSAGES_PER_PASS,
      maxPerPass: CAPTURE_MAX_MESSAGES_PER_PASS,
      lastHandledMs: 4_000_800,
      nextMs: 5_000_100,
    })).toBe(true);
    const cursor = cursorAfterSteps(0, [
      { kind: "done", internalDate: 4_000_800 },
      { kind: "defer", internalDate: 5_000_100 },
    ], { processedAllListed: false, windowBeforeMs: 9_000_000 });
    expect(cursor).toBe(5_000_000);
    expect(messageInSentQuery(5_000_100, cursor, cursor + 86_400_000)).toBe(true);
    expect(messageInSentQuery(4_000_800, cursor, cursor + 86_400_000)).toBe(false);
  });

  it("a finished window resumes on the boundary second it excluded", () => {
    const cursor = cursorAfterSteps(0, [{ kind: "done", internalDate: 1_500 }], {
      processedAllListed: true,
      windowBeforeMs: 10_000,
    });
    expect(cursor).toBe(10_000);
    expect(messageInSentQuery(10_100, cursor, cursor + 100_000)).toBe(true);
    expect(messageInSentQuery(1_500, cursor, cursor + 100_000)).toBe(false);
  });
});

const MIGRATIONS = "supabase/migrations";
const stripSql = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*--.*$/gm, "");

function liveDefinition(name: string): { file: string; sql: string; whole: string } {
  const create = `CREATE OR REPLACE FUNCTION public.${name}(`;
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .filter((f) => readFileSync(`${MIGRATIONS}/${f}`, "utf8").includes(create));
  expect(files.length, `nothing defines ${name}`).toBeGreaterThan(0);
  const file = files[files.length - 1];
  const whole = readFileSync(`${MIGRATIONS}/${file}`, "utf8");
  const from = whole.lastIndexOf(create);
  const end = whole.indexOf("\n$$;", from);
  expect(end, `${name} in ${file} has no closing $$;`).toBeGreaterThan(from);
  return { file, sql: stripSql(whole.slice(from, end)), whole: stripSql(whole) };
}

describe("captured mail does not spend the send allowance", () => {
  const migration = "20261208210000_captured_mail_allowance_and_identity.sql";

  it("excludes gmail_auto_capture from the history side of both counts only", () => {
    for (const [name, boundary] of [
      ["get_daily_email_count", "date_trunc('day', now())"],
      ["get_monthly_email_count", "date_trunc('month', now())"],
    ] as const) {
      const { file, sql, whole } = liveDefinition(name);
      expect(file, name).toBe(migration);
      const historyAt = sql.indexOf("FROM public.sent_emails");
      expect(historyAt, name).toBeGreaterThan(0);
      const ledger = sql.slice(0, historyAt);
      const history = sql.slice(historyAt);
      expect(ledger, name).toContain("FROM public.send_allowance_usage u");
      expect(ledger, name).toContain("u.credited_at IS NULL");
      expect(ledger, name).not.toContain("gmail_auto_capture");
      expect(history, name).toContain("s.sent_by IS DISTINCT FROM 'gmail_auto_capture'");
      expect(history, name).toContain("s.status IN ('sent','delivered','opened','clicked','replied')");
      expect(sql, name).toContain(boundary);
      expect(sql, name).toMatch(/auth\.role\(\) IS DISTINCT FROM 'service_role'/);
      expect(sql, name).toMatch(/auth\.uid\(\) IS DISTINCT FROM p_user_id/);
      expect(whole, name).toMatch(
        new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\(UUID\\) FROM PUBLIC, anon;`),
      );
    }
    expect(liveDefinition("increment_daily_emails_sent").file).toBe(
      "20261017040000_send_allowance_credits_bounces.sql",
    );
  });

  it("is the same exclusion in the migration drizzle will run", () => {
    const supabase = readFileSync(`${MIGRATIONS}/${migration}`, "utf8");
    const drizzle = readFileSync(
      "drizzle/migrations/0131_captured_mail_allowance_and_identity.sql",
      "utf8",
    );
    expect(drizzle).toContain(`supabase/migrations/${migration}`);
    for (const sql of [supabase, drizzle]) {
      const index = sql.slice(sql.indexOf("CREATE UNIQUE INDEX IF NOT EXISTS sent_emails_gmail_auto_capture_key"));
      const stmt = index.slice(0, index.indexOf(";"));
      expect(stmt).toContain("WHERE sent_by = 'gmail_auto_capture'");
      expect(stmt).toContain("AND gmail_thread_id IS NOT NULL");
      expect(sql).toContain("s.sent_by IS DISTINCT FROM 'gmail_auto_capture'");
      expect(sql).not.toContain("leads_gmail_auto_capture_email_key");
    }
  });

  it("send-email and the scheduler count through those functions", () => {
    const send = readFileSync("supabase/functions/send-email/index.ts", "utf8");
    const cron = readFileSync("supabase/functions/process-scheduled-emails/index.ts", "utf8");
    expect(send).toContain(".rpc('get_daily_email_count'");
    expect(send).toContain(".rpc('get_monthly_email_count'");
    expect(cron).toContain(".rpc('get_daily_email_count'");
    expect(cron).toContain(".rpc('get_monthly_email_count'");
    expect(CAPTURE).not.toContain("increment_daily_emails_sent");
  });

  it("agent-chat and the job worker do not count sent rows toward the allowance", () => {
    const chat = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
    const capacity = chat.slice(chat.indexOf("const sendCapacity = async"), chat.indexOf("const toMailbox"));
    expect(capacity).toContain("daily_emails_sent");
    expect(capacity).not.toContain("sent_emails");

    const jobs = readFileSync("supabase/functions/process-agent-jobs/index.ts", "utf8");
    const outbox = jobs.slice(jobs.indexOf('.from("sent_emails")'), jobs.indexOf('.from("sent_emails")') + 350);
    expect(outbox).toContain('.eq("status", "scheduled")');
    expect(jobs).not.toContain("get_daily_email_count");
    expect(jobs).not.toContain("get_monthly_email_count");
  });
});
