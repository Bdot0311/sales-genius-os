import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  judgeSentMessage,
  parseAddressList,
  recipientEmails,
} from "../../supabase/functions/_shared/sent-mail-capture-rules";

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
  });
});
