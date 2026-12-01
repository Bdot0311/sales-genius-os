# Shipped

Dates for the rerun to compare against. The audit baseline is 2026-12-01: OutReign named in 0 of 47
discovery answers, own site cited in 0, comparison pages cited in 0.

| Date | Fix | What shipped |
|---|---|---|
| 2026-12-01 | 1 | `/prospect-research`, the page for the question neither engine answered |
| 2026-12-01 | 5 | Comparison box on 12 articles; all five `/vs-` pages answer the question in their first two sentences; `relatedPosts` widened from 16 articles to all 69, so 63 articles stopped being dead ends |
| 2026-12-01 | 4 | **Done.** The owner renamed the slug to `outreign`; `sameAs` follows it in both files |
| 2026-12-01 | 1, 7 (follow-up) | Both new pages linked from the footer's product group and cross-linked from `/cold-email-software` and `/ai-sdr-agent`. They shipped as orphans: one inbound link between them, nothing else. Now 8 and 9 in-body inbound links in the prerendered HTML |
| 2026-12-01 | 2 (part) | Listing requests emailed to softwarecompare.net and makesuccessonline.com, the two of the five that publish an address. outreachcompare.com and rankite.com are `/contact` forms; getcleed.com has no contact route |
| 2026-12-01 | 7 (first item) | `/stop-emails-going-to-spam`, the second prompt neither engine answered. Does not target "email warmup": that term stays with `/blog/email-warmup`, which ranks for it |

Not shipped, and needing the owner's own accounts: fixes 2, 3, 6, the slug rename in 4, and the
rest of 7. Each has a draft in this folder.

Also shipped the same day, found while acting on the audit rather than listed in it:
`/privacy` and `/terms` are prerendered now (they served no readable body to a non-JS
crawler), and both pricing FAQs stopped telling a free-plan reader that searching is free
when the free plan is the one tier metered per search.

Rerun in two to four weeks: same prompts, same way of asking, into `aeo/answers-<date>/`.
