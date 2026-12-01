# Fix 4 — Correct the LinkedIn slug  ✅ DONE 2026-12-01

**Action:** rename the LinkedIn company page slug to `outreign`.
**Evidence:** report §9. Two of the ten branded answers cited `linkedin.com/company/outregin-io`, the pre-rename URL. The page was renamed on 2026-12-01 from `outregin-io` to `outregin`, which dropped the `-io` and left the `g` and `i` transposed.
**Prompts it should move:** b01 on both engines, which is where the LinkedIn page is cited.
**Where it goes:** LinkedIn company page admin. Only the owner can do this.

**Done.** The owner renamed it on 2026-12-01. Verified the same day: `/company/outreign` returns
200 and is canonical, and both `/company/outregin` and `/company/outregin-io` 301 to it.
`/company/outreign-io` is a 404 that never existed.

`sameAs` in `index.html` and `src/components/seo/StructuredData.tsx` now points at
`/company/outreign`. It carried the misspelling only while that was the URL that resolved.

**Profile text to paste, so the one-line description matches the site and the Scout Forge listing:**

> OutReign is a B2B outbound platform for solo founders and small teams: ranked prospects, SMTP-verified emails, AI-drafted first touches you approve, and reply handling in one place.
