# Fix 4 — Correct the LinkedIn slug

**Action:** rename the LinkedIn company page slug to `outreign`.
**Evidence:** report §9. Two of the ten branded answers cited `linkedin.com/company/outregin-io`, the pre-rename URL. The page was renamed on 2026-12-01 from `outregin-io` to `outregin`, which dropped the `-io` and left the `g` and `i` transposed.
**Prompts it should move:** b01 on both engines, which is where the LinkedIn page is cited.
**Where it goes:** LinkedIn company page admin. Only the owner can do this.

Verified on 2026-12-01: `/company/outreign` returns 404, `/company/outreign-io` returns 404,
`/company/outregin-io` 301s to `/company/outregin`, and `/company/outregin` is the canonical page.

`sameAs` in `index.html` and `src/components/seo/StructuredData.tsx` points at the canonical URL
rather than the 301, so it is correct today and misspelled. When the slug is fixed, both change in
one commit along with this file.

**Profile text to paste, so the one-line description matches the site and the Scout Forge listing:**

> OutReign is a B2B outbound platform for solo founders and small teams: ranked prospects, SMTP-verified emails, AI-drafted first touches you approve, and reply handling in one place.
