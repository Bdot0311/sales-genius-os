# Fix 1 — Own the question nobody answers

**Action:** publish the clearest answer to "i'm one person, i can't spend all day researching each company before i email them".
**Evidence:** report §7 "Up for grabs". p10 drew no vendor from either engine; 13 of 47 answers recommended nobody; the buyer-words half named nobody in 12 of 27 answers against 1 of 20 in category words.
**Prompts it should move:** p10 first, then p04, p08 and p24, which are the same complaint in different words.
**Where it goes:** `/prospect-research` — `src/pages/ProspectResearch.tsx`.

**Status: shipped in this branch.** The title is the problem in the buyer's words, the first two
sentences answer it, and then: how it works, where it stops, what it costs, five questions, and
links out to the comparison pages. 2,031 words of readable text in the static HTML, so an AI
crawler that never runs JavaScript reads the whole thing.

Not done here, and worth doing next: the page claims nothing that is not already true in this
repository, which also means it carries no original data. The cheapest thing OutReign could publish
that nobody else can is a pricing teardown of the category from its own comparison pages, or the
real distribution of how long research takes per lead across its own runs. Both would be citable.
Write the method, leave the numbers to a human who has the figures.
