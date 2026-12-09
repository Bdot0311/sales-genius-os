// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyManualFirstTouch,
  applyReplyLookup,
  beginLeadFirstTouch,
  classifyReplyLookup,
  stripHtmlToText,
  useLeadFirstTouch,
} from "./outreach-plain-text";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SIGNATURE = [
  "<div>Brandon Yakubov</div>",
  "<div>Founder &amp; CEO</div>",
  "<table><tr><td>brandon@outreign.io</td><td>outreign.io</td></tr></table>",
].join("");

describe("stripHtmlToText", () => {
  it("breaks a div and table signature into lines and decodes &amp; once", () => {
    expect(stripHtmlToText(SIGNATURE)).toBe(
      ["Brandon Yakubov", "Founder & CEO", "brandon@outreign.io outreign.io"].join("\n"),
    );
  });

  it("drops style and script blocks and keeps br and paragraph breaks", () => {
    const html = "<style>p { color: red }</style><p>Hello<br>there</p><script>alert(1)</script><div>Bye</div>";
    expect(stripHtmlToText(html)).toBe(["Hello", "there", "Bye"].join("\n"));
  });

  it("decodes &amp; last so &amp;lt; is not turned into a bracket", () => {
    expect(stripHtmlToText("&amp;lt;")).toBe("&lt;");
    expect(stripHtmlToText("&amp;amp;")).toBe("&amp;");
    expect(stripHtmlToText("&lt;tag&gt;")).toBe("<tag>");
    expect(stripHtmlToText("Tom &amp; Jerry")).toBe("Tom & Jerry");
    expect(stripHtmlToText("A&nbsp;B")).toBe("A B");
  });

  it("decodes decimal and hex entities with fromCodePoint and leaves invalid codes", () => {
    expect(stripHtmlToText("it&#39;s")).toBe("it's");
    expect(stripHtmlToText("it&#x27;s")).toBe("it's");
    expect(stripHtmlToText("&#x3C;note&#x3E;")).toBe("<note>");
    expect(stripHtmlToText("&#x1F600;")).toBe("\u{1F600}");
    expect(stripHtmlToText("&#X1F600;")).toBe("\u{1F600}");
    expect(stripHtmlToText("&#128512;")).toBe("\u{1F600}");
    // A hex ampersand must not be decoded a second time into the following text.
    expect(stripHtmlToText("&#x26;lt;")).toBe("&lt;");
    expect(stripHtmlToText("&#x110000;")).toBe("&#x110000;");
    expect(stripHtmlToText("&#xD800;")).toBe("&#xD800;");
    expect(stripHtmlToText("&#1114112;")).toBe("&#1114112;");
    expect(() => stripHtmlToText("&#x110000;&#xD800;&#999999999999;")).not.toThrow();
  });
});

describe("reply lookup", () => {
  it("treats a reply as warm and everything else as a first touch", () => {
    const cold = beginLeadFirstTouch("lead-a");
    expect(applyReplyLookup(cold, "lead-a", classifyReplyLookup({ data: [{ id: "1" }], error: null })).isFirstTouch).toBe(false);
    expect(applyReplyLookup(cold, "lead-a", classifyReplyLookup({ data: [], error: null })).isFirstTouch).toBe(true);
    expect(applyReplyLookup(cold, "lead-a", classifyReplyLookup({ data: null, error: { message: "db down" } })).isFirstTouch).toBe(true);
    expect(applyReplyLookup(cold, "lead-a", classifyReplyLookup(null)).isFirstTouch).toBe(true);
  });

  it("ignores a result for another lead and a result after a manual toggle", () => {
    const warm = applyReplyLookup(beginLeadFirstTouch("replied"), "replied", "replied");
    const switched = beginLeadFirstTouch("cold");
    expect(applyReplyLookup(switched, "replied", "replied")).toEqual(switched);

    const locked = applyManualFirstTouch(beginLeadFirstTouch("replied"), "replied", true);
    expect(applyReplyLookup(locked, "replied", "replied")).toEqual(locked);

    const forcedWarm = applyManualFirstTouch(warm, "replied", false);
    expect(applyReplyLookup(forcedWarm, "replied", "unavailable").isFirstTouch).toBe(false);
  });
});

type ReplyQuery = { data: unknown; error: unknown };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function Probe({
  leadId,
  lookup,
  onSet,
}: {
  leadId: string;
  lookup: (leadId: string) => PromiseLike<ReplyQuery>;
  onSet: (setIsFirstTouch: (value: boolean) => void) => void;
}) {
  const [isFirstTouch, setIsFirstTouch] = useLeadFirstTouch(leadId, lookup);
  onSet(setIsFirstTouch);
  return <span>{isFirstTouch ? "first" : "warm"}</span>;
}

describe("first touch follows the lead on screen", () => {
  let root: Root;
  let host: HTMLDivElement;
  const pending = new Map<string, ReturnType<typeof deferred<ReplyQuery>>>();
  let setMode: (value: boolean) => void = () => {};

  const lookup = (leadId: string) => {
    const gate = deferred<ReplyQuery>();
    pending.set(leadId, gate);
    return gate.promise;
  };

  const mode = () => host.textContent;

  async function show(leadId: string) {
    await act(async () => {
      root.render(<Probe leadId={leadId} lookup={lookup} onSet={(set) => { setMode = set; }} />);
    });
  }

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    pending.clear();
  });

  it("starts warm for a replied lead, then returns to first touch for a cold one", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await show("replied");
    expect(mode()).toBe("first");
    await act(async () => {
      pending.get("replied")!.resolve({ data: [{ id: "row" }], error: null });
    });
    expect(mode()).toBe("warm");

    await show("cold");
    expect(mode()).toBe("first");
    await act(async () => {
      pending.get("cold")!.resolve({ data: [], error: null });
    });
    expect(mode()).toBe("first");
  });

  it("keeps a manual toggle when the lookup resolves afterwards", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await show("replied");
    await act(async () => {
      setMode(true);
    });
    await act(async () => {
      pending.get("replied")!.resolve({ data: [{ id: "row" }], error: null });
    });
    expect(mode()).toBe("first");

    await show("cold");
    await act(async () => {
      setMode(false);
    });
    expect(mode()).toBe("warm");
    await act(async () => {
      pending.get("cold")!.resolve({ data: [], error: null });
    });
    expect(mode()).toBe("warm");
  });

  it("ignores a reply that arrives after the lead has changed", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await show("replied");
    await show("cold");
    expect(mode()).toBe("first");
    await act(async () => {
      pending.get("replied")!.resolve({ data: [{ id: "row" }], error: null });
    });
    expect(mode()).toBe("first");
  });

  it("stays on first touch when the lookup errors or rejects", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await show("broken");
    await act(async () => {
      pending.get("broken")!.resolve({ data: null, error: { message: "permission denied" } });
    });
    expect(mode()).toBe("first");

    await show("offline");
    await act(async () => {
      pending.get("offline")!.reject(new Error("network"));
      await pending.get("offline")!.promise.catch(() => undefined);
    });
    expect(mode()).toBe("first");
  });
});

describe("studio wiring", () => {
  const source = readFileSync("src/pages/Outreach.tsx", "utf8");

  it("asks the lead helper instead of forcing warm mode in place", () => {
    expect(source).toContain("useLeadFirstTouch(selectedLead");
    expect(source).not.toContain("setIsFirstTouch(false)");
    expect(source).toContain("onCheckedChange={(v) => setIsFirstTouch(!v)}");
  });
});
