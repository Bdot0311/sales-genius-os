# Fix 3 — Scout Forge

**Action:** fix the one finding that is still true, then ask for a re-scan.
**Evidence:** report §9. `scoutforge.net/apps/outreign` is one of four third-party pages any engine cited about OutReign, and Perplexity quoted it on the branded question: "the available reviews are mostly unrated and describe it as an early-stage tool… one review also flags thin documentation and reliability as things to validate."
**Prompts it should move:** b05, and the general impression behind p04, p06 and p08.
**Where it goes:** mostly Cloudflare, then a re-scan request to Scout Forge.

## What the listing actually says

Read on 2026-12-01. An earlier version of this file guessed at the content from Perplexity's
quote and was wrong about what to do; this is the page itself.

**Scout score 734, measured 2026-08-31.** Three months before Part A and before anything else done
in the 2026-12-01 session. Sub-scores: Usability 68, Design 72, Speed 58, Security 62,
Accessibility 78, Growth 62. Tester ratings: "Nobody has tested this one yet."

Its review, which is the text the AI engines quote:

> OutReign is a promising AI-powered cold email platform with a polished design, strong
> accessibility, and a clear value proposition for SMBs. Its AI SDR agent and plain-English lead
> search are genuine differentiators, and pricing undercuts many competitors. However, mobile
> performance is sluggish, security lacks key headers, and the docs are thin. In a crowded market,
> it needs to prove reliability and build trust to compete with established players. A solid
> early-stage tool with room to grow.

The description and feature list are accurate. The scores are measured from the live site, not
opinions, which is the important thing: this listing is not fixed by asking them to reword it. It
is fixed by changing what they measure and asking them to measure again.

## Finding by finding

| Their finding | Score | True on 2026-12-01 |
|---|---|---|
| "Missing CSP, frame protection, Permissions-Policy" | Security 62 | **Still true, and the only one that is.** See below |
| "No security page found" | Security 62 | **No longer true.** `/security` serves 2,195 words with no JavaScript and is in the prerendered site index. It was a client-rendered stub when they scanned; Part A fixed exactly that |
| "No SOC 2" | Security 62 | True. Not something to work around |
| "docs minimal" | Usability 68 | Stale. 23 help articles plus the Mintlify developer docs |
| "Mobile LCP 4.5s; no CDN hints" | Speed 58 | Re-measure. The webfont was made non-blocking and preconnects added in Part A, and the site is behind Cloudflare, which is a CDN |
| "repetitive maker cards, tiny hero text" | Design 72 | Their judgement, cosmetic |
| "Nobody has tested this one yet" | — | Ask a few real users for a rating. It sits at the top of the page |

## The one real fix: three response headers

`X-Frame-Options`, `Content-Security-Policy` and `Permissions-Policy` are all declared for `/*` in
`netlify.toml` and `public/_headers`, and **none of them is served**. Checked on `/`, `/pricing`, a
hashed asset, `/robots.txt` and `/openapi.json`: zero of five. The site is served by Cloudflare over
a non-Netlify origin, so neither file is read, and the `Link:` agent-discovery chain is missing for
the same reason. See the AGENTS.md rule.

So this is a Cloudflare change, not a repository change. Editing either file again will not help.

Order of work, easiest and safest first:

1. **`X-Frame-Options: DENY`** and **`Permissions-Policy: camera=(), microphone=(), geolocation=()`**
   as response-header transforms. No risk of breaking anything, and they are two of the three
   headers named.
2. **CSP last, and on a preview first.** The policy to start from is already written, in
   `public/_headers` line 7. It is long because it has to allow Stripe, Calendly, Google, PostHog,
   Supabase and the analytics tags, and `netlify.toml`'s own comment is the warning worth heeding:
   an over-tight CSP silently breaks analytics and payments. Verify in report-only mode before
   enforcing.

## Then ask for a re-scan

Most of what drags the score is three months old. `/security` alone should move Security, and the
docs point should move Usability, with no further work.

**Draft, under 100 words:**

> Subject: Re-scan request for OutReign
>
> Hi — OutReign (outreign.io) was scored on 31 August. Two of the findings are now out of date:
> the security page exists and renders server-side at outreign.io/security, and there are 23 help
> articles plus developer documentation, where the scan found "docs minimal".
>
> The missing security headers were a fair call and are being fixed.
>
> Could you re-scan when convenient? Happy to wait until the headers are in place if that is
> simpler.
>
> Brandon
