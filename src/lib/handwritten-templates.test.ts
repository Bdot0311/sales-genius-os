import { describe, expect, it } from "vitest";
import { fillHandwrittenTemplate, isHandwrittenTemplate } from "./handwritten-templates";

describe("cost per lead template", () => {
  it("fills only the first name and keeps the copy word for word", () => {
    const { subject, body } = fillHandwrittenTemplate({ contact_name: "Dana Smith" });
    expect(subject).toBe("Is your cost per lead below $100?");
    expect(body).toBe("Hey Dana, don't respond if your cost per lead is below $100. But if it's above, let me know and I can show you how we're doing it for ~$70.");
  });
  it("falls back to 'there' without a name", () => {
    expect(fillHandwrittenTemplate({ contact_name: "" }).body.startsWith("Hey there,")).toBe(true);
  });
  it("is recognised as hand-written", () => {
    expect(isHandwrittenTemplate("cost_per_lead")).toBe(true);
    expect(isHandwrittenTemplate("three_ideas")).toBe(false);
  });
});
