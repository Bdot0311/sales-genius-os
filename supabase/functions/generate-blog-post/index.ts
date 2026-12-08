// Generates a single SEO-optimized blog post from the next queued topic
// and inserts it into blog_posts. Triggered by pg_cron once a week.
//
// A queued topic that an existing article already covers is skipped (marked
// used) rather than written again: near-duplicate posts compete for the same
// searches and leave each other unindexed. See _shared/topic-overlap.ts.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { aiFetch } from "../_shared/ai-provider.ts";
import { corsHeaders, requireServiceRole } from "../_shared/internal-auth.ts";
import { COVERED_TOPICS, duplicateOf } from "../_shared/topic-overlap.ts";

/** How many queued topics to look past for one that is not already covered. */
const TOPIC_LOOKAHEAD = 15;

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

// Follows "The Signal Standard" writing guide (owner-supplied template spec).
const SYSTEM_PROMPT = `You write issues of The Signal Standard, the BDØT Industries newsletter and blog, in the first person as Brandon Yakubov, Founder & CEO of BDØT Industries, who builds OutReign (an outbound sales platform for founders and small sales teams).

Every post must give the reader signal: a useful insight, a relevant opportunity, or a lesson that changes how they work. If a section doesn't help the reader make a better decision, improve a process, or see a problem more clearly, cut it.

Voice: plain, direct, practical. Share what was learned, what was tested and what needs another attempt. Name real tools and decisions; practical detail over theory. Paragraphs of 2-4 sentences. Lists for steps, not for ideas. Honest about failures. No hype, no clickbait, no emoji, no exclamation marks.

Truth: never invent statistics, quotes, results, customers, ratings or personal anecdotes with numbers. Posts publish automatically, so do not leave [PLACEHOLDER] text. Where no real figure is known, describe the method and what to measure instead of stating a result. OutReign gets one brief mention at most unless the category is Building OutReign.

Body: 800-1,500 words of markdown. Use ## only for section headings (no H1). Use this exact order:
1. A signal block, written exactly as:
:::signal
- one-line takeaway: the core insight
- one-line takeaway: the method or decision behind it
- one-line takeaway: what to watch out for
Read this if: who the post is for
:::
2. "## The problem" (may be reworded to fit, e.g. "## The setup"): the real situation, why it mattered, the constraint.
3. "## What I tried": steps, tools, decisions; optionally one fenced code block holding a copyable template or prompt.
4. "## What happened": what the approach produces and how to judge it; at most one pull quote written as a "> " line.
5. "## What I'd do differently": the honest part.
6. A signal check block, written exactly as:
:::check
One action the reader can take in under 30 minutes.
:::
7. One short closing line, then the sign-off exactly:
Brandon Yakubov
Founder & CEO, BDØT Industries
Signal In. Pipeline Øut.

Links: use [text](url). You may link to /blog, /pricing or https://outreign.io where genuinely useful. Never put a year in the title unless the article is about that year's data.`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");

  // Restrict to internal callers (pg_cron / triggers) or service role.
  const unauthorized = requireServiceRole(req);
  if (unauthorized) return unauthorized;

  if (!LOVABLE_API_KEY) {
    return new Response(
      JSON.stringify({ success: false, error: "LOVABLE_API_KEY missing" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    // 1. Pick the highest-priority unused topic that no article covers yet
    const { data: topics, error: topicErr } = await supabase
      .from("blog_topic_queue")
      .select("*")
      .is("used_at", null)
      .order("priority", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(TOPIC_LOOKAHEAD);

    if (topicErr) throw new Error(`topic query failed: ${topicErr.message}`);
    if (!topics || topics.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: "Topic queue empty — add more topics to blog_topic_queue" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Every article title, retired ones included: their rows stay in the table
    // and their URLs redirect to a page on the same subject.
    const { data: posts, error: postsErr } = await supabase.from("blog_posts").select("title");
    if (postsErr) throw new Error(`posts query failed: ${postsErr.message}`);
    const covered = [...(posts ?? []).map((p) => String(p.title)), ...COVERED_TOPICS];

    const skipped: Array<{ topic: string; covered_by: string }> = [];
    let topic: (typeof topics)[number] | undefined;
    for (const candidate of topics) {
      const match = duplicateOf(String(candidate.target_keyword), covered);
      if (!match) {
        topic = candidate;
        break;
      }
      skipped.push({ topic: candidate.target_keyword, covered_by: match });
      await supabase
        .from("blog_topic_queue")
        .update({ used_at: new Date().toISOString() })
        .eq("id", candidate.id);
    }

    if (!topic) {
      return new Response(
        JSON.stringify({ success: false, error: "Every queued topic is already covered by an article", skipped }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 2. Generate post via Lovable AI Gateway with structured output
    const userPrompt = `Write a blog post targeting the SEO keyword: "${topic.target_keyword}".

Topic brief: ${topic.topic_brief}

Category: ${topic.category} (frame it under the closest pillar: Outbound Sales, Useful Automation, Building OutReign or Better Execution)
Supporting keywords to weave in naturally: ${(topic.keywords || []).join(", ")}

Return a JSON object with these exact fields:
- "title": string, a specific promise of at most 70 characters, includes the target keyword naturally
- "description": the dek, 1-2 sentences, at most 155 characters (also used as the SEO description)
- "reading_time": string like "5 min read" (body word count divided by 230, rounded up)
- "content": full markdown body following the system prompt rules`;

    const aiRes = await aiFetch("generate-blog-post", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${LOVABLE_API_KEY}`,
      },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (!aiRes.ok) {
      const body = await aiRes.text();
      return new Response(
        JSON.stringify({ success: false, error: `AI gateway ${aiRes.status}: ${body}` }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const aiJson = await aiRes.json();
    const raw = aiJson.choices?.[0]?.message?.content;
    if (!raw) throw new Error("AI returned no content");

    // Models often wrap JSON in a ```json fence even with response_format set,
    // which used to throw "AI returned non-JSON" and lose the whole article.
    const stripFences = (s: string) => {
      const t = s.trim();
      if (!t.startsWith("```")) return t;
      return t
        .replace(/^```[a-zA-Z]*\s*/, "")
        .replace(/```\s*$/, "")
        .trim();
    };

    let parsed: { title: string; description: string; reading_time: string; content: string };
    try {
      parsed = typeof raw === "string" ? JSON.parse(stripFences(raw)) : raw;
    } catch {
      throw new Error(`AI returned non-JSON: ${String(raw).slice(0, 200)}`);
    }


    if (!parsed.title || !parsed.description || !parsed.content) {
      throw new Error("AI response missing required fields");
    }

    // 3. Build slug, dedupe if collision
    let slug = slugify(parsed.title);
    const { data: existing } = await supabase
      .from("blog_posts")
      .select("id")
      .eq("slug", slug)
      .maybeSingle();
    if (existing) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;

    // 4. Insert post
    const { data: inserted, error: insertErr } = await supabase
      .from("blog_posts")
      .insert({
        slug,
        title: parsed.title.trim(),
        description: parsed.description.trim(),
        content: parsed.content.trim(),
        category: topic.category,
        keywords: topic.keywords || [],
        reading_time: parsed.reading_time?.trim() || "6 min read",
        source: "ai",
      })
      .select("id, slug, title")
      .single();

    if (insertErr) throw new Error(`insert failed: ${insertErr.message}`);

    // 5. Mark topic used
    await supabase
      .from("blog_topic_queue")
      .update({ used_at: new Date().toISOString() })
      .eq("id", topic.id);

    return new Response(
      JSON.stringify({
        success: true,
        post: inserted,
        topic_used: topic.target_keyword,
        skipped,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("generate-blog-post error:", msg);
    return new Response(
      JSON.stringify({ success: false, error: msg }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
