# Shipped

Dates for the rerun to compare against. The audit baseline is 2026-12-01: OutReign named in 0 of 47
discovery answers, own site cited in 0, comparison pages cited in 0.

| Date | Fix | What shipped |
|---|---|---|
| 2026-12-01 | 1 | `/prospect-research`, the page for the question neither engine answered |
| 2026-12-01 | 5 | Comparison box on 12 articles; all five `/vs-` pages answer the question in their first two sentences; `relatedPosts` widened from 16 articles to all 69, so 63 articles stopped being dead ends |
| 2026-12-01 | 4 (partial) | `sameAs` points at the canonical LinkedIn URL instead of a 301. The slug itself still needs the owner |

Not shipped, and needing the owner's own accounts: fixes 2, 3, 6, the slug rename in 4, and the
rest of 7. Each has a draft in this folder.

Rerun in two to four weeks: same prompts, same way of asking, into `aeo/answers-<date>/`.
