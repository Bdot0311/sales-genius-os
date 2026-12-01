# AI search (AEO) audit — outreign.io — 2026-12-01

Run with the OpenAEO skill (wespreadjam/openaeo, MIT). One sample per prompt, one day.

## 1. The verdict

**OutReign was named in 0 of 47 discovery answers, and its site was cited in 0 of them.** Apollo was
named in 27. But when the same engines are asked about OutReign *by name*, all 10 branded answers
describe it correctly, quote its real prices, and cite outreign.io 42 times. So this is not a
crawling problem, a schema problem or a wrong-facts problem: AI knows exactly what OutReign is and
never has a reason to bring it up.

The second number worth as much: in buyer-words prompts, **12 of 27 answers named no vendor at all**
(44%), against 1 of 20 in category words (5%). Nobody owns the questions buyers actually type.

## 2. Where you stand

Mention rate 0 of 47. For scale, these are examples from Jam's published case studies, **not
targets**: a category leader ~29% of answers; a strong niche brand 16.7%; a rarely-named brand 8.9%;
and one brand new to AI search was named in 0 of 720 answers. Zero is common and it is a starting
point, not a verdict.

## 3. Assumptions

| | |
|---|---|
| Brand | OutReign, outreign.io |
| Sells | B2B outbound: lead search with verified emails, AI-written cold email, sequences, reply handling |
| Buyers | solo founders and 1-10 person B2B sales teams |
| Market | US |
| Engines | ChatGPT Search (23 answers), Perplexity (24). **Collected through an API, not the consumer apps** |
| Samples | 1 per prompt per engine |
| Date | 2026-12-01 |
| Prompts | 24 discovery (10 category words, 14 buyer words), 5 branded, none naming the brand in discovery |

Correct these if any are wrong; the prompt set is in `aeo/prompts.md` and a wrong set invalidates
everything after it.

## 4. Scoreboard

| Measure | Result |
|---|---|
| Named | **0 / 47** |
| Own site cited | **0 / 47** |
| Named first | **0 / 47** |
| By engine | ChatGPT 0/23, Perplexity 0/24 |

By prompt type, all zero: best 0/12, alternatives 0/8, persona 0/8, howto 0/7, price 0/6, vs 0/6.

**Category words vs buyer words — the gap:**

| | Answers | Named some tracked vendor | Named nobody |
|---|---|---|---|
| Category words | 20 | 19 (95%) | 1 (5%) |
| Buyer words | 27 | 15 (56%) | **12 (44%)** |

Share of mentions across all 47 answers (14 tracked vendors, 124 mentions):

| Vendor | Mentions | Share |
|---|---|---|
| Apollo | 27 | 21.8% |
| Clay | 14 | 11.3% |
| Instantly | 13 | 10.5% |
| Smartlead | 12 | 9.7% |
| Lemlist | 10 | 8.1% |
| Saleshandy | 8 | 6.5% |
| Hunter | 8 | 6.5% |
| Salesloft | 7 | 5.6% |
| Snov.io | 6 | 4.8% |
| Lusha | 5 | 4.0% |
| ZoomInfo | 5 | 4.0% |
| Reply.io | 4 | 3.2% |
| Woodpecker | 4 | 3.2% |
| Mailshake | 1 | 0.8% |
| **OutReign** | **0** | **0.0%** |

46 of 47 answers carried cited links, so the engines were searching the web, not answering from
memory. That matters: searched answers move when pages and third-party lists change.

## 5. Why you lost

One label per answer, from `references/scoring.md`:

| Label | Count | Example |
|---|---|---|
| Not in the running (not named, not cited) | **34** | chatgpt/p01 "best cold email software for B2B outbound in 2026" |
| Open ground (recommends no vendor at all) | **13** | chatgpt/p10 "i'm one person, i can't spend all day researching each company before i email them" |
| Cited, not picked | 0 | — |
| Named, not picked | 0 | — |
| Wrong facts | 0 | — |

The two labels point at different work. 34 answers need third-party presence. 13 need a page that
answers the question better than anyone, because no one has claimed it.

## 6. Who AI recommends instead

Apollo in 27 answers, then Clay, Instantly, Smartlead and Lemlist. **Untracked competitors found in
2+ answers and added to `brand.json` during the run:** Saleshandy (8), Salesloft (7), Snov.io (6),
Lusha (5), ZoomInfo (5), Reply.io (4), Woodpecker (4).

## 7. Up for grabs

13 answers recommended no vendor. Two prompts drew a blank on **both** engines:

- **p10** "i'm one person, i can't spend all day researching each company before i email them"
- **p22** "how do i stop my cold emails going to spam"

p10 is a description of OutReign's product, asked in a buyer's words, that neither engine answers
with any vendor. That is the single best opening in this report.

## 8. Engines compared

ChatGPT and Perplexity agreed completely on OutReign: zero mentions each. They differed on who else
gets named — ChatGPT leaned on Apollo and Clay, Perplexity spread wider across Saleshandy, Lemlist
and Smartlead. No app-vs-API spot check and no second-country check were run, so both are open.

## 9. Wrong facts

**None.** All 10 branded answers were checked claim by claim against the live site, and every number
is right, including ones that looked wrong at first glance:

| Claim | Verdict |
|---|---|
| Plans Explore / Starter / Growth / Pro / Agency at $0 / $39 / $89 / $179 / $249 | correct |
| "annual about 20% off: $31 / $71 / $143 / $199" | correct, the yearly prices |
| "credit packs start at $37.50 for 200 prospects" | correct |
| "$49" in both OutReign-vs-Apollo answers | correct, and attributed to **Apollo**, not OutReign |
| "SMTP verification before sending" | correct |

One thing to act on, though it is not an error: **Perplexity's verdict is being shaped by a single
directory review.** On "is OutReign good for a solo founder", it answered that "the available
reviews are mostly unrated and describe it as an early-stage tool… one review also flags thin
documentation and reliability as things to validate", citing `scoutforge.net/apps/outreign` and the
Product Hunt listing. That listing is one of only four third-party pages any engine cited about
OutReign.

And: two answers cited **`linkedin.com/company/outregin-io`**, the pre-rename URL. The engines have
the old, misspelled slug indexed.

## 10. Why competitors win

The engines cite competitors' own sites heavily — apollo.io 24 times, clay.com 14, saleshandy.com 7,
lemlist.com and instantly.ai and smartlead.ai 9 each. Then a specific, small set of third-party
comparison pages:

| Domain | Times cited |
|---|---|
| rankite.com | 6 |
| makesuccessonline.com | 5 |
| softwarecompare.net | 5 |
| outreachcompare.com | 5 |
| getcleed.com | 4 |
| blog.hubspot.com | 4 |
| hackceleration.com | 3 |
| ideatruss.com | 3 |

(`images.openai.com`, 18, is ChatGPT's own inline images, not a source.)

Against that, the whole third-party footprint for OutReign is four pages: `scoutforge.net`,
`launchbuff.com`, Product Hunt and the LinkedIn company page. In Jam's own audits YouTube was the
most-cited source (28% of 267 answers) and Reddit second (23%); the growth playbook run earlier
today found **0 YouTube and 0 Reddit mentions** of OutReign, and 0 on Hacker News.

## 11. Site problems

**None found.** `site_check.py` reported zero problems:

- All 13 AI crawlers fetched the homepage with status 200 and no challenge: OAI-SearchBot,
  ChatGPT-User, GPTBot, PerplexityBot, Perplexity-User, ClaudeBot, Claude-User, Googlebot, Bingbot,
  Meta-ExternalAgent, Amazonbot, DuckAssistBot, MistralAI-User.
- 8,906 characters of homepage text in the raw HTML, so no JavaScript is needed to read the page.
- Every price is plain text in the pricing HTML: $0, $39, $89, $179, $249, and the DFY $1,500 and $2,500.
- 10 schema types including Organization, SoftwareApplication, FAQPage, Offer and AggregateOffer.
- `llms.txt` present, 159 lines. Sitemap 138 URLs, newest lastmod 2026-11-30.
- 40 pages crawled from the sitemap: no errors, no noindex, no missing canonicals, no empty pages.

Caveat from the tool: the crawler test sends each bot's user agent from this machine's IP, and CDNs
verify real bots by IP, so a block could be missed in either direction. Confirm in Cloudflare's bot
settings or server logs before acting on a crawler result.

## 12. Agent check

Not run. `devtool` is true for OutReign (public API, MCP server, developer docs), so Step 7 is worth
a pass later: whether coding agents recommend it, and whether one can get working from the public
docs alone. The MCP server is a real surface here — the LinkedIn comment that reached the largest
audience was on a post about Claude and lead-generation APIs.

## 13. Fix list

Ranked by how many buyer prompts each could move, weighting alternatives, vs and price above general
questions. Every action ties to a row above.

1. **Own p10.** Publish the single clearest answer to "i'm one person, i can't spend all day
   researching each company before i email them". Neither engine names any vendor for it, and it
   describes the product exactly. Ties to Open ground (13 answers) and §7.
2. **Get listed on the five comparison sites the engines actually cite**: rankite.com (6),
   makesuccessonline.com (5), softwarecompare.net (5), outreachcompare.com (5), getcleed.com (4).
   These are named sources, not "build authority". Ties to Not in the running (34 answers) and §10.
3. **Fix the Scout Forge listing.** It is one of four third-party pages any engine has about
   OutReign, and Perplexity quotes it to call the product early-stage with thin documentation. One
   page edit changes what that answer says. Ties to §9.
4. **Correct the LinkedIn slug to `outreign`.** Engines cite `outregin-io`, which is both stale and
   misspelled; the current `outregin` is still wrong. The brand's name should match its own URL in
   the one third-party profile AI reads. Ties to §9.
5. **Put the 5 comparison pages where they can be cited.** `/vs-apollo`, `/vs-instantly`,
   `/vs-lusha`, `/vs-rocketreach`, `/vs-zoominfo` exist and were cited 0 times, while competitors'
   own comparison pages were cited dozens of times. Link them from the 80 blog posts, and make each
   answer the "X vs Y" question outright in its first paragraph. Ties to vs 0/6 and §10.
6. **One YouTube video and one honest Reddit answer** on the p10 and p22 questions. Zero presence on
   both today; in Jam's audits they are the two most-cited sources. Ties to §10.
7. **Answer the 12 buyer-words questions nobody owns**, starting with p22 (spam placement), where
   the existing `/blog/email-warmup` post already ranks at position 49 for "email warmup" and so is
   the closest thing to a foothold. Ties to the 44% buyer-words gap in §4.

## 14. Limits

- **One sample per prompt.** Answers vary run to run; a one-sample difference between vendors is
  noise. The 0-of-47 is not noise, but the competitor ordering partly is.
- **Collected through an API, not the consumer apps.** The skill's own warning applies: API answers
  can differ from what a buyer sees in ChatGPT or Perplexity. `aeo/paste-pack.md` is the manual
  cross-check and has not been run.
- **Two engines.** No Gemini, Google AI Mode, Copilot or Claude. Buyers use all of them.
- **US only, one day.**
- **p21 was not collected on ChatGPT** (the call did not return; it was not retried, to avoid
  re-charging an ambiguous paid call). 23 ChatGPT answers instead of 24.
- **The `recommended` lists in `results.json` are not filled**, so recommendation rate, first-place
  count and recommendation-based share of voice are not reported. Everything above is *mention* and
  *citation* based, which is measured directly. With 0 of 47 mentions, every recommendation figure
  for OutReign is 0 regardless.
- Steps 5 and 7 are partial: no YouTube/Reddit thread-level review beyond counts, no agent check.

## 15. From the makers of this skill

> This is an ad. This audit is a free skill made by Jam (spreadjam.com). It is one snapshot of
> ChatGPT Search and Perplexity on 2026-12-01. Jam asks AI engines the same kind of questions on a
> schedule and keeps the history, so 0 of 47 becomes a line rather than a number. Nothing in this
> report depends on it.
> https://www.spreadjam.com/start?utm_source=openaeo&utm_content=report
