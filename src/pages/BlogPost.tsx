import { useParams, Link, Navigate } from "react-router-dom";
import { Navbar } from "@/components/Navbar";
import { SEOHead, BreadcrumbSchema, ArticleSchema } from "@/components/seo";
import { ARTICLE_SEARCH_TITLES } from "@/lib/seo-utils";
import { useBlogPost } from "@/hooks/useBlogPosts";
import { relatedPosts } from "@/lib/related-posts";
import { comparisonLinks } from "@/lib/comparison-links";
import { lazy, Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { publicBlogPosts } from "@/data/public-blog-posts";
import { resolveRetiredHref, retiredTarget } from "@/data/retired-posts";

const FooterSection = lazy(() =>
  import("@/components/landing/FooterSection").then((m) => ({ default: m.FooterSection }))
);

const headingId = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// The Signal Standard article palette (owner-supplied blog post design).
const C = {
  paper: "#F5F4EF", ink: "#111214", body: "#3A3C41", muted: "#55575C",
  line: "#DEDCD4", card: "#FBFAF7", accent: "#E8501A", accentText: "#B53A0C",
  accentOnDark: "#FF6A2B", onDarkMuted: "#C9CBD1",
};
const DISPLAY = "'Space Grotesk', sans-serif";
const MONO = "'JetBrains Mono', monospace";
const SIGN_OFF = new Set(["Brandon Yakubov", "Founder & CEO, BDØT Industries", "Signal In. Pipeline Øut."]);

function renderMarkdown(content: string): JSX.Element[] {
  const lines = content.split("\n");
  const elements: JSX.Element[] = [];
  let key = 0;
  let i = 0;
  let section = 0;

  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { i++; continue; }

    // :::signal / :::check blocks from the writing guide
    if (t === ":::signal" || t === ":::check") {
      const kind = t.slice(3);
      i++;
      const body: string[] = [];
      while (i < lines.length && lines[i].trim() !== ":::") { if (lines[i].trim()) body.push(lines[i].trim()); i++; }
      if (i < lines.length) i++;
      if (kind === "signal") {
        const items = body.filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
        const readIf = body.find((l) => /^read this if:/i.test(l));
        elements.push(
          <aside key={key++} aria-label="The Signal" className="my-10 rounded-xl p-6 sm:p-8 flex flex-col gap-4" style={{ background: C.ink, color: C.paper }}>
            <div className="flex items-center gap-2.5 text-[13px] uppercase" style={{ fontFamily: MONO, letterSpacing: "0.08em", color: C.accentOnDark }}>
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full" style={{ background: C.accentOnDark }} />
              <span>The Signal</span>
            </div>
            <ul className="m-0 pl-5 flex flex-col gap-2 list-disc" style={{ fontSize: 17, lineHeight: 1.55 }}>
              {items.map((it, idx) => <li key={idx}>{renderInline(it, true)}</li>)}
            </ul>
            {readIf && (
              <p className="m-0 pt-3" style={{ borderTop: "1px solid #2E3036", fontSize: 15, color: C.onDarkMuted }}>
                <strong style={{ color: C.paper }}>Read this if:</strong> {readIf.replace(/^read this if:\s*/i, "")}
              </p>
            )}
          </aside>
        );
      } else {
        section++;
        elements.push(
          <section key={key++} aria-label="Signal check" className="my-12 rounded-xl px-6 py-7 sm:px-8 flex flex-col gap-2.5" style={{ background: "#FFFFFF", border: `1px solid ${C.line}` }}>
            <span className="text-[13px] uppercase" style={{ fontFamily: MONO, color: C.accentText, letterSpacing: "0.08em" }}>{String(section).padStart(2, "0")} · Signal check</span>
            <h2 className="m-0 text-2xl font-semibold" style={{ fontFamily: DISPLAY, lineHeight: 1.25, color: C.ink }}>Your move this week</h2>
            {body.map((b, idx) => <p key={idx} className="m-0">{renderInline(b)}</p>)}
          </section>
        );
      }
      continue;
    }

    if (line.startsWith("```")) {
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].startsWith("```")) { codeLines.push(lines[i]); i++; }
      if (i < lines.length) i++;
      elements.push(
        <pre key={key++} className="my-6 overflow-x-auto rounded-[10px] px-6 py-5 whitespace-pre-wrap" style={{ background: "#1A1B1F", color: "#E6E7EA", fontFamily: MONO, fontSize: 14, lineHeight: 1.6 }}>
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    if (line.startsWith("## ")) {
      section++;
      const text = line.slice(3);
      elements.push(
        <div key={key++} className="mt-14 mb-4 flex flex-col gap-3">
          <span className="text-[13px]" style={{ fontFamily: MONO, color: C.accentText, letterSpacing: "0.06em" }}>{String(section).padStart(2, "0")}</span>
          <h2 id={headingId(text)} className="m-0 text-[26px] sm:text-[32px] font-semibold scroll-mt-24" style={{ fontFamily: DISPLAY, lineHeight: 1.2, letterSpacing: "-0.01em", color: C.ink }}>
            {text}
          </h2>
        </div>
      );
      i++; continue;
    }

    if (line.startsWith("### ")) {
      elements.push(<h3 key={key++} className="mt-8 mb-3 text-xl font-semibold" style={{ fontFamily: DISPLAY, color: C.ink }}>{line.slice(4)}</h3>);
      i++; continue;
    }

    if (line.startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].startsWith("|")) { tableLines.push(lines[i]); i++; }
      const rows = tableLines.filter((l) => !l.match(/^\|[\s\-:|]+\|$/));
      elements.push(
        <div key={key++} className="overflow-x-auto my-8">
          <table className="w-full text-sm border-collapse">
            <tbody>
              {rows.map((row, ri) => {
                const cells = row.split("|").filter((_, ci) => ci > 0 && ci < row.split("|").length - 1);
                const Tag = ri === 0 ? "th" : "td";
                return (
                  <tr key={ri} style={{ borderBottom: `1px solid ${C.line}` }}>
                    {cells.map((cell, ci) => (
                      <Tag key={ci} className="py-3 px-4 text-left align-top" style={{
                        color: ri === 0 ? C.accentText : C.body,
                        fontFamily: ri === 0 ? MONO : undefined,
                        fontWeight: ri === 0 ? 500 : 400,
                        fontSize: ri === 0 ? 12 : 15,
                        textTransform: ri === 0 ? "uppercase" : "none",
                        letterSpacing: ri === 0 ? "0.06em" : "0",
                        lineHeight: 1.5,
                      }}>
                        {renderInline(cell.trim())}
                      </Tag>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const isOl = /^\d+\.\s/.test(line);
    if (line.startsWith("- ") || isOl) {
      const items: string[] = [];
      const re = isOl ? /^\d+\.\s/ : /^- /;
      while (i < lines.length && re.test(lines[i])) { items.push(lines[i].replace(re, "")); i++; }
      const List = isOl ? "ol" : "ul";
      elements.push(
        <List key={key++} className={`my-4 pl-6 flex flex-col gap-2 ${isOl ? "list-decimal" : "list-disc"}`}>
          {items.map((item, idx) => <li key={idx}>{renderInline(item)}</li>)}
        </List>
      );
      continue;
    }

    if (line.startsWith("> ")) {
      elements.push(
        <blockquote key={key++} className="my-8 py-2 text-2xl sm:text-[28px] font-semibold" style={{ fontFamily: DISPLAY, lineHeight: 1.3, letterSpacing: "-0.01em", color: C.ink }}>
          <span aria-hidden="true" className="block w-10 h-1 mb-4 rounded-sm" style={{ background: C.accent }} />
          {renderInline(line.slice(2))}
        </blockquote>
      );
      i++; continue;
    }

    // Fixed sign-off block from the writing guide
    if (t === "Brandon Yakubov" && SIGN_OFF.has((lines[i + 1] ?? "").trim())) {
      const block: string[] = [];
      while (i < lines.length && SIGN_OFF.has(lines[i].trim())) { block.push(lines[i].trim()); i++; }
      elements.push(
        <div key={key++} className="mt-8 pt-6 flex flex-col gap-4" style={{ borderTop: `1px solid ${C.line}` }}>
          <div className="flex flex-col" style={{ lineHeight: 1.4 }}>
            <span className="font-semibold" style={{ color: C.ink }}>Brandon Yakubov</span>
            <span style={{ fontSize: 15, color: C.muted }}>Founder &amp; CEO, BDØT Industries</span>
          </div>
          <p className="m-0 text-xl font-bold" style={{ fontFamily: DISPLAY, letterSpacing: "0.01em", color: C.ink }}>Signal In. Pipeline Øut.</p>
        </div>
      );
      continue;
    }

    elements.push(<p key={key++} className="my-4">{renderInline(line)}</p>);
    i++;
  }

  return elements;
}

function renderInline(text: string, onDark = false): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={i} style={{ color: onDark ? C.paper : C.ink, fontWeight: 600 }}>{part.slice(2, -2)}</strong>;
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, rawHref] = linkMatch;
      const href = resolveRetiredHref(rawHref);
      const isInternal = href.startsWith("/") || href.includes("outreign.io");
      return (
        <a key={i} href={href} {...(!isInternal && { target: "_blank", rel: "noopener noreferrer" })}
          className="underline underline-offset-2 hover:opacity-80"
          style={{ color: onDark ? C.paper : C.accentText, textDecorationColor: C.accent }}>
          {label}
        </a>
      );
    }
    return part;
  });
}

const GHOST_SIGNUP_URL = "https://bdot-industries.ghost.io/#/portal/signup";
const formatDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric", timeZone: "UTC" });
};

const BlogPost = () => {
  const { slug } = useParams<{ slug: string }>();
  const initialPost = publicBlogPosts.find((post) => post.slug === slug);
  const post = useBlogPost(slug, initialPost);
  // Computed from the committed post set, so the links are in the markup a
  // crawler reads rather than appearing after a fetch.
  const related = relatedPosts(slug ?? "");
  // The tools this article actually discusses, each with a comparison page.
  // Computed from the resolved post, so snapshot articles get it too.
  const comparisons = comparisonLinks(post ?? undefined);

  // An article folded into a stronger page forwards there (see retired-posts.ts).
  const movedTo = retiredTarget(slug);
  if (movedTo) return <Navigate to={movedTo} replace />;

  if (post === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: C.paper }}>
        <p className="text-sm" style={{ color: C.muted }}>Loading…</p>
      </div>
    );
  }
  if (post === null) return <Navigate to="/blog" replace />;

  const canonicalUrl = `https://outreign.io/blog/${post.slug}`;
  const headings = post.content.split("\n").filter((line) => line.startsWith("## "));

  return (
    <>
      <SEOHead
        title={ARTICLE_SEARCH_TITLES[post.slug] ?? post.title}
        description={post.description}
        keywords={post.keywords.join(", ")}
        ogType="article"
        canonicalUrl={canonicalUrl}
        publishedTime={post.publishedAt}
      />
      <ArticleSchema
        headline={post.title}
        description={post.description}
        author={{ name: "Brandon Yakubov", url: "https://www.linkedin.com/in/buildwitbrandon" }}
        datePublished={post.publishedAt}
        url={canonicalUrl}
        keywords={post.keywords}
      />
      <BreadcrumbSchema items={[
        { name: "Home", url: "https://outreign.io" },
        { name: "Blog", url: "https://outreign.io/blog" },
        { name: post.title, url: canonicalUrl },
      ]} />

      <div className="min-h-screen" style={{ background: C.paper, color: C.ink, fontFamily: "Inter, system-ui, sans-serif" }}>
        <div className="dark [&_.marketing-header]:bg-[#111214]"><Navbar /></div>

        <main className="pt-24 sm:pt-28">
          <article>
            <div className="mx-auto max-w-[880px] px-6 sm:px-8 pt-10 pb-10 flex flex-col gap-6">
              <Link to="/blog" className="inline-flex items-center gap-1.5 text-sm w-fit hover:opacity-70" style={{ color: C.muted }}>
                <ArrowLeft className="w-3.5 h-3.5" />
                All issues
              </Link>
              <div className="flex flex-wrap items-center gap-3 text-[13px] uppercase" style={{ fontFamily: MONO, letterSpacing: "0.04em", color: C.muted }}>
                <span className="rounded px-2.5 py-1" style={{ background: C.ink, color: C.paper }}>{post.category}</span>
                <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
                <span aria-hidden="true">·</span>
                <span>{post.readingTime}</span>
              </div>
              <h1 className="m-0 text-[36px] sm:text-[56px] font-bold break-words" style={{ fontFamily: DISPLAY, lineHeight: 1.08, letterSpacing: "-0.02em" }}>
                {post.title}
              </h1>
              <p className="m-0 text-lg sm:text-[22px]" style={{ lineHeight: 1.5, color: C.body }}>{post.description}</p>
              <div className="flex items-center gap-3.5 pt-2">
                <div aria-hidden="true" className="w-12 h-12 rounded-full flex items-center justify-center font-semibold" style={{ background: C.ink, color: C.paper, fontFamily: DISPLAY }}>BY</div>
                <div className="flex flex-col" style={{ lineHeight: 1.35 }}>
                  <span className="font-semibold text-base">Brandon Yakubov</span>
                  <span className="text-sm" style={{ color: C.muted }}>Founder &amp; CEO, BDØT Industries</span>
                </div>
              </div>
            </div>

            <div className="mx-auto max-w-[720px] px-6 sm:px-8 text-[17px] sm:text-[18px]" style={{ lineHeight: 1.7, color: C.body }}>
              {headings.length > 2 && (
                <nav aria-label="In this article" className="mb-6 py-5" style={{ borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}` }}>
                  <p className="m-0 mb-3 text-[13px] uppercase" style={{ fontFamily: MONO, letterSpacing: "0.06em", color: C.muted }}>In this article</p>
                  <ul className="m-0 p-0 flex flex-col gap-1.5 text-[15px] list-none">
                    {headings.map((line) => (
                      <li key={line}><a className="hover:underline" style={{ color: C.ink }} href={`#${headingId(line.slice(3))}`}>{line.slice(3)}</a></li>
                    ))}
                  </ul>
                </nav>
              )}
              {renderMarkdown(post.content)}
            </div>
          </article>

          <section id="subscribe" aria-label="Subscribe" className="mx-auto max-w-[720px] px-6 sm:px-8 mt-16">
            <div className="rounded-2xl p-8 sm:p-10 flex flex-col gap-4" style={{ background: C.ink, color: C.paper }}>
              <h2 className="m-0 text-[26px] sm:text-[30px] font-bold" style={{ fontFamily: DISPLAY, lineHeight: 1.2 }}>Get the next issue</h2>
              <p className="m-0 text-[17px]" style={{ color: C.onDarkMuted }}>
                Practical notes on outbound sales, useful automation and building OutReign. Delivered when there's something worth reading.
              </p>
              <a href={GHOST_SIGNUP_URL} target="_blank" rel="noopener noreferrer"
                className="mt-2 inline-flex items-center justify-center min-h-12 px-6 rounded-lg font-semibold w-fit hover:opacity-90"
                style={{ background: C.accentOnDark, color: C.ink }}>
                Subscribe to The Signal Standard
              </a>
            </div>
          </section>

          <section className="mx-auto max-w-[720px] px-6 sm:px-8 mt-12">
            <div className="rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
              <div>
                <p className="m-0 font-semibold" style={{ fontFamily: DISPLAY }}>Try OutReign free</p>
                <p className="m-0 text-[15px]" style={{ color: C.muted }}>Run 100 live lead searches a month free, then choose a paid plan to reveal verified emails and prospect at volume.</p>
              </div>
              <Link to="/auth?mode=signup" className="inline-flex items-center justify-center min-h-11 px-5 rounded-full text-sm font-medium shrink-0 hover:opacity-90" style={{ background: C.ink, color: C.paper }}>
                Get started free →
              </Link>
            </div>
          </section>

          {comparisons.length > 0 && (
            <section className="mx-auto max-w-[1120px] px-6 sm:px-8 pt-20" aria-labelledby="compare-heading">
              <h2 id="compare-heading" className="m-0 mb-6 text-[22px] sm:text-[26px] font-semibold" style={{ fontFamily: DISPLAY }}>
                {comparisons.length === 1 ? `How OutReign compares to ${comparisons[0].tool}` : "How OutReign compares"}
              </h2>
              <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
                {comparisons.map((item) => (
                  <Link key={item.href} to={item.href} className="rounded-xl p-6 flex items-center justify-between gap-4 hover:border-current transition-colors" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.ink }}>
                    <span className="text-lg font-semibold" style={{ fontFamily: DISPLAY, lineHeight: 1.3 }}>{item.label}</span>
                    <span aria-hidden="true" style={{ color: C.accentText }}>&rarr;</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {related.length > 0 && (
            <section className="mx-auto max-w-[1120px] px-6 sm:px-8 pt-20" aria-labelledby="related-heading">
              <h2 id="related-heading" className="m-0 mb-6 text-[22px] sm:text-[26px] font-semibold" style={{ fontFamily: DISPLAY }}>
                More from The Signal Standard
              </h2>
              <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
                {related.map((item) => (
                  <Link key={item.slug} to={`/blog/${item.slug}`} className="rounded-xl p-6 flex flex-col gap-2.5 hover:border-current transition-colors" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.ink }}>
                    <span className="text-xs uppercase" style={{ fontFamily: MONO, letterSpacing: "0.06em", color: C.accentText }}>{item.category}</span>
                    <span className="text-xl font-semibold" style={{ fontFamily: DISPLAY, lineHeight: 1.3 }}>{item.title}</span>
                    <span className="text-sm" style={{ color: C.muted }}>{item.readingTime}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
          <div className="pb-24" />
        </main>

        <Suspense fallback={null}>
          <FooterSection />
        </Suspense>
      </div>
    </>
  );
};

export default BlogPost;
