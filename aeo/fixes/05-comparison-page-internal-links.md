# Fix 5 — Point the site at its own comparison pages

**Action:** link the articles to the comparison page for each tool they discuss, and make every comparison page answer "which should I use" in its first two sentences.
**Evidence:** report §4 (vs 0/6) and §10. The comparison pages were cited 0 times in 47 answers while rivals' own comparison pages were cited dozens of times: apollo.io 24, clay.com 14.
**Prompts it should move:** p15, p16, p17 directly; p11 to p14 indirectly.
**Where it goes:** `src/lib/comparison-links.ts`, `src/pages/BlogPost.tsx`, the five `src/pages/Vs*.tsx`.

**Status: shipped in this branch.**

- 12 articles now carry a comparison box in their static HTML, pointing at the `/vs-` or
  `/alternatives` page for a tool they actually name. Narrow on purpose: an article that names
  nobody gets no box, because a site-wide "compare us to Apollo" link is discounted as boilerplate.
- All five `/vs-` pages now open with the answer, in the form "Pick `<rival>` if…. Pick OutReign if…",
  instead of deferring to "it depends on where your bottleneck is".
- A second finding fixed along the way: `relatedPosts` looked articles up in the 16-post static
  index while the site serves 69, so 63 articles rendered no "keep reading" at all. All 79
  prerendered blog pages now carry one.
