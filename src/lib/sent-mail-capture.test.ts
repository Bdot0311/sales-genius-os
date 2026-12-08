import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  companyFromDomain,
  contactNameFor,
  judgeSentMessage,
  parseAddressList,
  type CaptureContext,
} from "../../supabase/functions/_shared/sent-mail-capture-rules";

const SYNC = readFileSync("supabase/functions/inbox-sync/index.ts", "utf8");
const CAPTURE = readFileSync("supabase/functions/_shared/capture-sent-mail.ts", "utf8");

const ctx: CaptureContext = {
  ownAddresses: new Set(["brandon@bdotindustries.com", "outreign.seed@gmail.com"]),
  ownDomains: new Set(["bdotindustries.com"]),
  warmupAddresses: new Set(["warm.pool1@gmail.com"]),
};
const send = (to: string, extra: Partial<{ cc: string; subject: string; startedByUser: boolean }> = {}) =>
  judgeSentMessage({ to, subject: "Atlia's founding SDR", startedByUser: true, ...extra }, ctx);

/**
 * Brandon's outreach went out from Gmail, Claude and other tools, and OutReign
 * only knew about what it sent itself. A reply to the rest was never seen.
 */
describe("outreach sent outside OutReign is logged", () => {
  it("logs a first touch to one person at a company", () => {
    const v = send("Edmond Niu <edmond@atlia.com>");
    expect(v.log).toBe(true);
    if (v.log) expect(v.prospects).toEqual([{ email: "edmond@atlia.com", name: "Edmond Niu" }]);
  });

  it("leaves out mail to yourself, your team, personal inboxes and warm-up accounts", () => {
    expect(send("sales@bdotindustries.com").log).toBe(false);
    expect(send("simone@gmail.com").log).toBe(false);
    expect(send("warm.pool1@gmail.com").log).toBe(false);
  });

  it("leaves out robots, help desks and billing", () => {
    expect(send("support@lovable.dev").log).toBe(false);
    expect(send("no-reply@stripe.com").log).toBe(false);
    expect(send("invoices@vendor.io").log).toBe(false);
  });

  it("leaves out replies in a conversation someone else started", () => {
    expect(send("adam@gemell.io", { startedByUser: false }).log).toBe(false);
  });

  it("leaves out group sends and calendar notices", () => {
    expect(send("a@x.io, b@x.io, c@x.io, d@x.io, e@x.io, f@x.io").log).toBe(false);
    expect(send("jo@acme.com", { subject: "Invitation: Demo @ Fri" }).log).toBe(false);
  });

  it("reads quoted names with commas", () => {
    expect(parseAddressList('"Niu, Edmond" <edmond@atlia.com>, jo@acme.com')).toEqual([
      { email: "edmond@atlia.com", name: "Niu, Edmond" },
      { email: "jo@acme.com", name: "" },
    ]);
  });

  it("names a new lead from the address when there is no display name", () => {
    expect(contactNameFor({ email: "jane.smith@acme.com", name: "" })).toBe("Jane Smith");
    expect(companyFromDomain("atlia.com")).toBe("Atlia");
    expect(companyFromDomain("mail.acme.co.uk")).toBe("Acme");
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
