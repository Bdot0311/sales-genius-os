import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { pickMailbox } from "../../supabase/functions/_shared/mailbox-rotation.ts";

const WORKER = readFileSync("supabase/functions/process-agent-jobs/index.ts", "utf8");

/** Source with comments stripped, so an assertion cannot match its own explanation. */
const code = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const a = { id: "a" };
const b = { id: "b" };
const c = { id: "c" };

describe("which inbox a mission email goes out from", () => {
  it("has nothing to pick with no mailbox", () => {
    expect(pickMailbox([], [], 0)).toBeUndefined();
  });

  it("uses the only mailbox there is", () => {
    expect(pickMailbox([a], [{ sending_account_id: "a" }], 7)).toBe(a);
  });

  it("sends from the inbox with the least already waiting", () => {
    const pending = [
      { sending_account_id: "a" },
      { sending_account_id: "a" },
      { sending_account_id: "b" },
    ];
    expect(pickMailbox([a, b, c], pending, 0)).toBe(c);
    expect(pickMailbox([a, b], pending, 0)).toBe(b);
  });

  it("spreads a fresh batch across every inbox when nothing is queued", () => {
    const picks = [0, 1, 2, 3, 4, 5].map((seed) => pickMailbox([a, b, c], [], seed)?.id);
    expect(picks).toEqual(["a", "b", "c", "a", "b", "c"]);
  });

  it("ignores queued rows for mailboxes that are not connected any more", () => {
    const pending = [{ sending_account_id: "gone" }, { sending_account_id: null }, { sending_account_id: "a" }];
    expect(pickMailbox([a, b], pending, 0)).toBe(b);
  });

  it("does not break on an odd seed", () => {
    expect(pickMailbox([a, b], [], Number.NaN)).toBe(a);
    expect(pickMailbox([a, b], [], -3)).toBe(b);
  });
});

describe("the agent outbox", () => {
  it("reads every active mailbox, not just the oldest one", () => {
    const body = code(WORKER.slice(WORKER.indexOf("async function scheduleDraft"), WORKER.indexOf("serve(")));
    const query = body.slice(body.indexOf('.from("sending_accounts")'), body.indexOf("const usable"));
    expect(query).toContain('.eq("status", "active")');
    expect(query).not.toContain(".limit(1)");
    expect(body).toContain("pickMailbox(usable, waiting, alreadyScheduled)");
    expect(WORKER).toContain('from "../_shared/mailbox-rotation.ts"');
  });
});
