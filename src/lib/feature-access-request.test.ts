import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const CARD = readFileSync("src/components/access/FeatureAccessRequest.tsx", "utf8");

describe("the locked feature card", () => {
  it("reads only the signed-in user's own request", () => {
    const effect = CARD.slice(CARD.indexOf("useEffect(() =>"), CARD.indexOf("const request = async"));
    expect(effect).toContain('.eq("user_id", uid)');
    expect(effect).toContain(".maybeSingle()");
  });
});
