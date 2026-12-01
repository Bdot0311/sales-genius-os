# Fix 2 — Get on the pages the engines actually cite

**Action:** ask to be included on the five third-party comparison pages that appear as sources in the discovery answers.
**Evidence:** report §10. Cited across the 47 answers: rankite.com 6, makesuccessonline.com 5, softwarecompare.net 5, outreachcompare.com 5, getcleed.com 4. OutReign's whole third-party footprint is four pages.
**Prompts it should move:** the 34 answers labelled "Not in the running", heaviest on p01, p02, p03, p11 and p12.
**Where it goes:** one message each.

**Status, 2026-12-01.** The two sites that publish an address have been emailed, on the owner's
explicit instruction, from brandon@bdotindustries.com:

| Site | To | Gmail message id |
|---|---|---|
| softwarecompare.net | `contact@softwarecompare.net` | `1a22fea605fb1417` |
| makesuccessonline.com | `team@makesuccessonline.com` | `1a22fea958516d2b` |

The paragraphs were reflowed before sending: the drafts below are wrapped for reading in Markdown,
and sending them as written would have put hard line breaks mid-sentence. The wording is otherwise
exactly what is below.

The other three cannot be emailed. outreachcompare.com and rankite.com have `/contact` forms and no
published address, and getcleed.com has no contact surface at all. A form needs a person, or
explicit instruction to drive a browser at someone else's site; neither has happened, so they are
unsent.

## What was checked, 2026-12-01

Each page below was fetched and read. All five are live and substantial, every one lists seven to
ten competitors, and **not one of them mentions OutReign**. The target page per site is the one the
engines actually cited, not a guess.

| Site | Page the engines cited | Words | Competitors it lists | Route in |
|---|---|---|---|---|
| makesuccessonline.com | "Best Cold Email Software for B2B (2026): 9 Compared" — `/best-tools/cold-email-software-for-b2b/` | 7,183 | Apollo, Instantly, Smartlead, Lemlist, Woodpecker, Reply.io, Salesloft | **`/submit-your-tool/` — "get a free review"**, or `team@makesuccessonline.com` |
| softwarecompare.net | "Best Cold Email Software in 2026: 7 Tools Compared" — `/comparison/best-cold-email-software` | 6,063 | Apollo, Instantly, Smartlead, Clay, Hunter, Lemlist, Saleshandy, Woodpecker, Lusha, ZoomInfo | `contact@softwarecompare.net` |
| outreachcompare.com | "Best Cold Email Tools for Startups 2026" — `/best-cold-email-tools-for-startups-2026/` | 9,917 | Apollo, Instantly, Smartlead, Hunter, Lemlist, Saleshandy, Snov, Reply.io, Mailshake | `/contact/` form |
| rankite.com | "Best Cold Email Outreach Tools B2B in 2026: 8 Tools Compared" — `/blog/best-cold-email-outreach-tools-b2b` | 2,458 | Apollo, Instantly, Smartlead, Lemlist, Saleshandy, Woodpecker, Snov, Reply.io | `/contact` form |
| getcleed.com | "Best Sales Prospecting Tools in 2026: 15 Tools by Job" — `/blog/sales-prospecting-tools` | 4,994 | Apollo, Instantly, Smartlead, Clay, Hunter, Lemlist, Lusha, ZoomInfo, Salesloft | **none found.** `/contact` and `/about` both 404 |

Two things worth knowing before sending:

- **Start with makesuccessonline.** It has a submission route that says "get a free review", which
  beats a cold email to an inbox. It also sells advertising on the same site, so expect the free
  review to be offered alongside a paid placement; the free one is the ask.
- **Expect most of the rest to be ignored, and some to quote a price.** That is normal for this kind
  of list and it is why this is five separate asks rather than one.

Every message is under 100 words and names the specific page, because "please add us to your list"
from a stranger reads as spam and gets deleted.

None of them asserts anything about a competitor beyond naming it. That is the rule
`src/data/competitors.ts` sets for the alternatives pages and it applies more strongly here: a
claim about someone else's product, in a cold email to a reviewer who covers that product, is the
fastest way to be dismissed and the easiest thing to get wrong.

---

## makesuccessonline.com — submit form, or team@makesuccessonline.com

> Subject: OutReign for your B2B cold email comparison
>
> Hi — I build OutReign (outreign.io). Your "Best Cold Email Software for B2B (2026)" covers
> Apollo, Instantly, Smartlead and Lemlist.
>
> OutReign is worth a row for a different reason: it starts a step earlier. It ranks prospects by
> fit, SMTP-verifies the address, then
> drafts the first email from what it actually read about the company, quoting the source rather
> than paraphrasing it. Built for one-person outbound.
>
> Free plan, paid from $39/month. Happy to set you up with an account to try.
>
> Brandon

## softwarecompare.net — contact@softwarecompare.net

> Subject: OutReign for "Best Cold Email Software in 2026"
>
> Hi — I build OutReign (outreign.io). Your comparison runs seven tools across Apollo, Instantly,
> Smartlead, Clay and Hunter.
>
> OutReign covers finding and sending in one place, aimed at solo founders rather than teams:
> ranked prospects,
> SMTP-verified addresses, and a first email drafted from researched facts you approve before
> anything sends.
>
> Free plan, paid from $39/month. Glad to answer anything or give you an account.
>
> Brandon

## outreachcompare.com — /contact/ form

> Subject: OutReign for your startups cold email list
>
> Hi — I build OutReign (outreign.io). "Best Cold Email Tools for Startups 2026" is the closest
> list to who we actually serve, and we are not on it.
>
> What OutReign adds to that set is the whole sequence in one place: it finds and ranks the
> prospects, verifies the address, and drafts each first email from what it read about that
> company, for you to approve before anything sends.
>
> Free plan, paid from $39/month. Account available if useful.
>
> Brandon

## rankite.com — /contact form

> Subject: OutReign for your B2B cold email tools comparison
>
> Hi — I build OutReign (outreign.io). Your eight-tool comparison runs from Apollo and Instantly
> through Saleshandy and Woodpecker.
>
> OutReign would sit in that list on the research side of it: it ranks prospects by fit before you
> see them, SMTP-verifies the address, and writes each first email from facts it gathered about the
> company rather than from a merge tag. Built for people doing their own outbound.
>
> Free plan, paid from $39/month.
>
> Brandon

## getcleed.com — no contact route found

`/contact` and `/about` both return 404, and the homepage shows no address. Options, in order:

1. Check whether an author byline on `/blog/sales-prospecting-tools` links to a profile with a
   contact route.
2. Look up the domain's registrant contact.
3. Leave it. It is the least-cited of the five (4 answers), and the other four are reachable.

Do not guess at an address. A bounce from a made-up contact is worse than not writing.
