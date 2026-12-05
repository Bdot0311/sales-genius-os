/**
 * Head guard for the built site.
 *
 * The live homepage shipped two of every robots, googlebot, description,
 * og:* and twitter:* tag, and a crawler reading both descriptions returned
 * them joined. Nothing caught it because the duplication only appeared after
 * hydration, and nothing checked the built HTML at all.
 *
 * This walks every prerendered route and asserts the things that were wrong:
 * one of each head tag, a canonical that points at the route itself, an
 * og:url that agrees with it, and JSON-LD that parses.
 *
 * Run after `npm run build`. Exits non-zero on any failure.
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const DIST = path.resolve("dist");
const ORIGIN = "https://outreign.io";

/** Exactly one of each of these must appear in a route's <head>. */
const SINGLETONS = [
  ["title", /<title\b[^>]*>[\s\S]*?<\/title>/g],
  ["meta description", /<meta[^>]+name=["']description["'][^>]*>/gi],
  ["meta robots", /<meta[^>]+name=["']robots["'][^>]*>/gi],
  ["meta googlebot", /<meta[^>]+name=["']googlebot["'][^>]*>/gi],
  ["link canonical", /<link[^>]+rel=["']canonical["'][^>]*>/gi],
  ["og:title", /<meta[^>]+property=["']og:title["'][^>]*>/gi],
  ["og:description", /<meta[^>]+property=["']og:description["'][^>]*>/gi],
  ["og:url", /<meta[^>]+property=["']og:url["'][^>]*>/gi],
  ["og:image", /<meta[^>]+property=["']og:image["'][^>]*>/gi],
  ["twitter:card", /<meta[^>]+name=["']twitter:card["'][^>]*>/gi],
  ["twitter:title", /<meta[^>]+name=["']twitter:title["'][^>]*>/gi],
  ["twitter:description", /<meta[^>]+name=["']twitter:description["'][^>]*>/gi],
  ["twitter:image", /<meta[^>]+name=["']twitter:image["'][^>]*>/gi],
];

/** Every index.html under dist/, as the route it serves. */
function routes(dir = DIST, prefix = "") {
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "assets") continue;
      found.push(...routes(full, `${prefix}/${entry}`));
    } else if (entry === "index.html") {
      found.push({ route: prefix === "" ? "/" : `${prefix}/`, file: full });
    }
  }
  return found;
}

const attr = (tag, name) => tag?.match(new RegExp(`${name}=["']([^"']*)["']`))?.[1] ?? null;
const head = (html) => html.slice(0, html.indexOf("</head>") + 7);

let failed = 0;
const rows = [];

if (!existsSync(DIST)) {
  console.error("dist/ not found — run the build first.");
  process.exit(1);
}

for (const { route, file } of routes().sort((a, b) => a.route.localeCompare(b.route))) {
  const html = readFileSync(file, "utf8");
  const h = head(html);
  const reasons = [];

  for (const [label, re] of SINGLETONS) {
    const n = (h.match(re) ?? []).length;
    if (n !== 1) reasons.push(`${label}: ${n}`);
  }

  const canonical = attr(h.match(/<link[^>]+rel=["']canonical["'][^>]*>/i)?.[0], "href");
  const ogUrl = attr(h.match(/<meta[^>]+property=["']og:url["'][^>]*>/i)?.[0], "content");
  // The route's own URL. "/" keeps its slash; every other route is a directory.
  /*
   * A redirect stub (/apollo-alternative, and every retired article in
   * src/data/retired-posts.ts) points its canonical at the page it forwards to
   * and ships a meta refresh to that same path. Asserting it points at itself
   * would be asserting the opposite of what the page is for, so its expected
   * canonical is the refresh target instead.
   */
  const refresh = h.match(/<meta[^>]+http-equiv=["']refresh["'][^>]*content=["']0;url=([^"']+)["']/i)?.[1];
  const target = refresh ?? route;
  const expected = `${ORIGIN}${target}`.replace(/(.+)\/$/, "$1");
  const norm = (u) => (u ?? "").replace(/(.+)\/$/, "$1");
  if (norm(canonical) !== norm(expected)) reasons.push(`canonical is ${canonical}, expected ${expected}`);
  if (norm(ogUrl) !== norm(canonical)) reasons.push(`og:url ${ogUrl} != canonical ${canonical}`);

  for (const block of html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) ?? []) {
    const json = block.replace(/^[\s\S]*?>/, "").replace(/<\/script>$/i, "");
    try {
      JSON.parse(json.replace(/\\u003c/g, "<"));
    } catch (e) {
      reasons.push(`JSON-LD did not parse: ${e.message.slice(0, 60)}`);
    }
  }

  if (reasons.length) failed++;
  rows.push({ route, ok: reasons.length === 0, reasons });
}

const width = Math.max(5, ...rows.map((r) => r.route.length));
console.log(`${"route".padEnd(width)}  result`);
console.log(`${"-".repeat(width)}  ------`);
for (const r of rows) {
  console.log(`${r.route.padEnd(width)}  ${r.ok ? "pass" : "FAIL — " + r.reasons.join("; ")}`);
}
console.log(`\n${rows.length - failed}/${rows.length} routes pass.`);
process.exit(failed ? 1 : 0);
