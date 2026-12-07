import { describe, expect, it } from "vitest";
import { marked } from "marked";
import sanitizeHtml from "sanitize-html";
import { articleText, buildNewsletter, deliverNewsletter, ghostCardHtml, type GhostClient } from "../../supabase/functions/send-blog-newsletter/newsletter";
import { blogEmailTemplate } from "../../supabase/functions/send-blog-newsletter/template";

const post = {
  title: "Research before outreach",
  description: "A practical field guide.",
  content: "![Research](https://example.com/research.png)\n\nKeep the original source.\n\n- Verify one fact before drafting.\n\nFinal paragraph: approve only factual outreach.",
  slug: "research-before-outreach",
  published_at: "2026-11-22T00:48:00+00:00",
};
const html = sanitizeHtml(marked.parse(post.content) as string, { allowedTags: sanitizeHtml.defaults.allowedTags.concat("img"), allowedAttributes: { img: ["src", "alt"], a: ["href"] } });
const newsletter = buildNewsletter(post, blogEmailTemplate, html, "https://outreign.io");

function client(mode: "complete" | "blank" | "exists" | "send_unknown") {
  const calls: Array<{ path: string; method: string; body: unknown }> = [];
  const states: string[] = [];
  const ghost: GhostClient = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
    calls.push({ path, method, body });
    if (path.startsWith("/posts/?filter")) return { posts: mode === "exists" ? [{ id: "old" }] : [] } as T;
    if (method === "POST") return { posts: [{ id: "p1", updated_at: "u1" }] } as T;
    if (method === "GET") return { posts: [{ html: mode === "blank" ? "<p>x</p>" : ghostCardHtml(newsletter), updated_at: "u2" }] } as T;
    expect(states.at(-1)).toBe("sending");
    if (mode === "send_unknown") throw new Error("Provider response lost");
    return {} as T;
  };
  const run = () => deliverNewsletter({ post, newsletter, newsletterSlug: "default-newsletter", ghost, save: async (s) => { states.push(s); } });
  const publishes = () => calls.filter((c) => c.method === "PUT");
  return { calls, states, run, publishes };
}

describe("published blog Ghost delivery", () => {
  it("puts the full article, images and final paragraph in the Ghost post", () => {
    const card = ghostCardHtml(newsletter);
    expect(articleText(card)).toContain(articleText(html));
    expect(card).toContain("https://example.com/research.png");
  });
  it("drafts, verifies, then publishes once with the newsletter", async () => {
    const r = client("complete");
    await r.run();
    expect(r.states).toEqual(["processing", "sending", "accepted"]);
    expect(r.publishes()).toHaveLength(1);
    expect(r.publishes()[0].path).toContain("newsletter=default-newsletter");
    expect(r.publishes()[0].body).toEqual({ posts: [{ status: "published", updated_at: "u2" }] });
  });
  it("never publishes an incomplete saved article", async () => {
    const r = client("blank");
    await expect(r.run()).rejects.toThrow("missing the full article");
    expect(r.publishes()).toHaveLength(0);
  });
  it("never creates a second post for an article already in Ghost", async () => {
    const r = client("exists");
    await expect(r.run()).rejects.toThrow("already exists");
    expect(r.calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });
  it("does not replay an uncertain send", async () => {
    const r = client("send_unknown");
    await expect(r.run()).rejects.toThrow("Provider response lost");
    expect(r.publishes()).toHaveLength(1);
    expect(r.states).toEqual(["processing", "sending"]);
  });
});
