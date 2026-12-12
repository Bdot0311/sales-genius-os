# Agency gateway secret and GitHub updates — December 12, 2026

- [x] Saved CHANNEL_GATEWAY_URL_AGENCY securely and confirmed it is configured; existing gateway settings unchanged.
- [x] Reviewed merges #544–#546 through de4f5d50. Applied committed 0157/0158 through managed checkpoint 0159; live hashes/timestamps match, pool RLS and service-only access verified, and mission availability helper updated.
- [x] Redeployed 12 affected services: generate-email, process-scheduled-emails, send-email, agent-chat, channel-admin, channel-connect, channel-connections, channel-events-ingest, channel-gateway-db, channel-send, process-agent-jobs and workspace-action. All 12 Deno checks and 133 focused regressions passed; send-email and channel-admin refuse invalid credentials. Updated the journal test to allow later migrations while still enforcing adjacency. Preview build OK. No messages, missions, key rotations or channel connections triggered; real Agency sign-in remains unverified.
- [ ] Deploy/verify the companion Railway gateway service update; blocked on Railway deployment access (no accessible Railway connection). Lovable Cloud changes are deployed, but Railway worker pool/configuration and matching credentials were not inspected or changed.

# GitHub update deployment — December 11, 2026

- [x] Reviewed merges #540–#543 through 7c5def04 since c1320ac3. No new migrations: live 0153–0156 hashes and timestamps match the journal.
- [x] Redeployed agent-chat, channel-connect, channel-events-ingest, channel-send, dispatch-agent-events, find-signal-leads, process-agent-jobs, process-sequence-step and workspace-action for mission, shared channel and mixed-sequence changes.
- [x] Regenerated the MCP service with list_channel_accounts and list_channel_messages; it deploys automatically with publication. All nine directly/transitively affected services reject invalid credentials as expected, 74 focused regressions and nine Deno 2.9.8 checks passed. No missions, agent turns, searches, messages or emails were triggered; authenticated MCP tool calls and real mission/channel activity remain unexercised.

# Channel gateway settings and GitHub updates — December 11, 2026

- [x] Saved CHANNEL_GATEWAY_URL and securely collected CHANNEL_GATEWAY_SECRET, CHANNEL_KEK and CHANNEL_KEK_VERSION.
- [x] Applied pending 0155 from merged #538 through managed checkpoint 0156; both live hashes/timestamps match the journal. Verified the text-size dataset helper, zero sent lead emails without snapshots, and updated health coverage for signup_human_passes.
- [x] Redeployed channel-connect, channel-connections, channel-send, channel-events-ingest, channel-gateway-db, generate-sequence and process-sequence-step (including #537 shared follow-up changes). All seven targeted Deno checks and 97 focused regressions passed. Railway /healthz returned 200 with ok=true; the live channel-connections endpoint correctly refused an unsigned request with 401. No signed-in preview session was available, so matching Railway private values and a real connected-channel flow remain unverified; no customer messages sent. Preview build OK.

# GitHub update deployment — December 11, 2026

- [x] Reviewed merged #536 through 08220c01 since 286dfadf. Applied pending 0153 through managed 0154, adding the human-check table, its service-only grants and the account-creation guard, plus two schema-contract fields. Live table, guard body and history rows verified. Redeployed verify-turnstile, the only changed service. Negative tests pass: a fake token earns no pass and writes no row, and an account cannot be opened without one. Positive test passes: with a live pass the account opens, then the test account and its pass were removed (0 accounts, 0 pass rows left). Preview build OK. The pass-writing path inside the service itself was exercised only through the database-side equivalent, not a real browser human check. No unrelated application or Cloudflare changes.

# GitHub update deployment — December 11, 2026

- [x] Reviewed merged #524 through a10b0d51 (checkout 9c5d47c1) since 3bc2df3d. Applied committed 0147 through managed checkpoint 0148; live hash/timestamp match, idempotency column, both unique indexes, schema-contract entry and RLS verified. Redeployed all 12 direct/transitive services: agent-run, calendly-webhook, channel-connect, channel-connections, channel-events-ingest, channel-send, deliverability-alerts-scan, dispatch-agent-events, inbox-sync, process-agent-jobs, process-sequence-step, sync-inboxes. All invalid-token POSTs return 401; eleven OPTIONS return 200 and signature-only ingest returns expected 405. All twelve targeted Deno checks and 73 regressions pass; 17 isolated-Postgres checks skip without their local database. No connected-channel requests, messages, agent runs or emails initiated. Authenticated read verification was unavailable (no preview session); real channel connection/send/receive remains unexercised. Preview build OK. No unrelated application or Cloudflare changes.

# GitHub update deployment — December 10, 2026

- [x] Reviewed merges #509–#513 through 315dd02c since 2d685e5f. Applied pending 0139/0140 through managed 0141, adding backend CRUD grants and 25 schema-contract fields. Live migration hashes/timestamps match; all three finder tables have RLS and no anonymous reads, and all four helpers are service-only with fixed search paths. Redeployed agent-chat, agent-run, build-agent, detect-hiring-signals, dispatch-agent-events, fetch-external-leads, find-signal-leads, process-agent-jobs and workspace-action. All nine live OPTIONS return 200 and invalid-token POSTs return 401; all nine targeted Deno checks and 152 regressions pass. Nine isolated-Postgres tests skipped because their local database is unavailable. Preview build OK. The committed ten-minute cron creation applied, but Cloud tools refused direct cron.job inspection, so its live command/schedule was not independently read back. No accounts enabled, prospect searches, model plan generation, agent runs or emails initiated; authenticated business behavior remains unexercised. No unrelated historical migration edits or application changes made.

# GitHub update deployment — December 9, 2026

- [x] Reviewed merges #498/#500 through 3e76d98a since d0b09a06. No pending migrations: live 0129–0133 hashes/timestamps match the journal. Redeployed apply-rubric-suggestion, the only changed service and shared rubric-rewrite dependent. Live OPTIONS returns 200 and invalid-token POST returns 401. All 27 rubric/plain-text regressions and targeted Deno 2.8.3 check pass. No real email rewrite or send initiated; authenticated Gmail-thread behavior remains unexercised. Request publication of the accompanying Outreach/signature/first-touch UI updates; hosted completion is reported separately.
- [x] Reviewed merged #492 through d9040aab since 1bcdf87a: frontend-only email quality/rubric fixes; no changed edge functions or migration files. Live 0129–0133 timestamps and SHA-256 hashes match the repository. All 12 quality-fix regressions pass. Requested publication of the current app; pricing and the existing Outreach asset return 200, but the newest grammar guard was not confirmed in the hosted assets before publication. No real email edits, drafts or sends initiated; publication completion and authenticated editor behavior remain unverified.
- [x] Reviewed merged #489/#490 through 2ddffe72 since the previous deployment. No new journalled migrations: live 0129–0133 timestamps and SHA-256 hashes match the repository, latest 0133. Historical unmatched rows, missing snapshots and superseded unlisted 0078 remain unchanged; inspection offers no safe automatic repair.
- [x] Redeployed agent-chat, analyze-reply and transitive claim-check dependent agent-run. All three live preflights return 200 and invalid-token POSTs return 401. All 119 focused regressions pass; individual Deno checks pass for all three entrypoints. The broad Deno report exceeded its memory limit, so it is not reported as passing. No real agent execution, reply analysis, drafts or customer emails triggered; authenticated business flows remain unexercised.

# GitHub update deployment — December 8, 2026

- [x] Checked merged #487 (5ac47d55, including #488): applied pending 0131/0132 through managed 0133, adding missing service-only cursor grants and four schema-contract fields. Verified all three live hashes, RLS/customer denial, duplicate index and daily/monthly capture exclusions. Redeployed inbox-sync; 52 focused tests and Deno check passed. Invalid-token POST returns 401; no mailbox sync or email initiated, so real Gmail capture remains unexercised.
- [x] Checked updates through #486 (86388bad). Applied pending 0128/0129 through managed 0130, registering profiles.job_title in schema_contract; verified exact live migration hashes, signup helper, new column and corrected article. Regenerated types cleared the Settings error; preview build OK. Redeployed inbox-sync; preflight 200 and invalid-token POST 401. All 23 focused regressions and inbox-sync Deno check passed. No signup, mailbox sync or customer email triggered; real mailbox reply ingestion was not exercised.
- [x] Redeployed agent-chat from merged update #479; live OPTIONS returns 200 and unsigned POST returns 401. Managed database history matches repository through 0127, with no pending migrations. All 21 team regressions and Deno checks passed; no agent jobs or customer emails triggered. Authenticated model/team execution was not exercised.
- [x] Applied pending custom-team leadership migration 0126 through managed checkpoint 0127; verified no eligible custom team leaders remain without delegation.
- [x] Redeployed request-campaign-setup-access from merged updates #477/#478; live preflight returns 200 and unsigned POST returns 401. Deno check passed; no access requests or customer emails triggered.

# GitHub update deployment — December 4, 2026

- [x] Applied the exact two requested SQL files through managed migrations 0111/0112, which also ran pending registered updates 0103–0110. Verified creator-only skill policy, YouTube table/RLS/admin and owner policies, consent helper and sequence build column live. Earlier unrelated migration-history anomalies left unchanged.
- [x] Redeployed all 15 direct/transitive functions affected since 8baba5f7; all return successful preflights. Signed-in YouTube admin read returns configured=true/grants=[]; no access granted or search run. Forty-one focused tests pass; twelve isolated-database checks skip without their test database. Deno across 375 files passed in preceding verification; preview build OK.
- [x] Saved the standing requirement to apply associated pending migrations and redeploy affected functions whenever a merged GitHub update is observed during project work; no unattended GitHub watcher or CI deployment added.

# Scheduled-task incident — December 4, 2026

- [x] Repair scheduled-import gateway authentication: deployed with handler-level verification; real internal callback returns 200/processed=0, invalid credential returns handler 401, no due imports. Nine focused regressions and Deno checks across 375 files pass; preview build OK.
- [x] December 4 follow-up: redeployed scheduled imports again and verified its real 21:35 scheduled callback returned 200/processed=0, rather than the previous hourly gateway 401. Applied managed migration 0113 to give all seven existing public callback helpers explicit 120000ms timeouts (deliverability/warmup, signup notification, agent/bulk queues, hiring refresh, rescore and visitor resolution); verified every live definition. No extra schedules, credentials, customer permissions or sends changed.
- [x] Banner cleared Dec 4 22:0x UTC: after migration 0113 and the import fix, 86/86 background calls since 21:26 succeeded (no 401s, no timeouts). Resolved only today's system_health alert row (kept, not deleted); no other open outage alerts in the 12h banner window. Legacy direct-HTTP cron commands still cannot be edited by tools; the daily health check will re-raise if failures return. Redeployed youtube-creators after merged #451.
- [x] Rule: scheduled work must authenticate and finish reliably; the banner must reflect unresolved failures rather than conceal them. Read shared internal/managed guards, import handler/config, dashboard banner/hook/copy, live service-status and health-alert functions, admin Health (also checked signed in), and deliverability callback helper. Dashboard/RPC/banner and admin Health correctly expose the open incident; daily alert handler does not auto-resolve recovery. The deliverability helper leaves the HTTP timeout at five seconds. These unchanged monitoring/timeout paths remain covered by the blocked task rather than being reported fixed.
- [x] Read related scheduled callback authentication in trial locks/warnings, suspicious-activity detection, scheduled emails, free-tier audit, blog generation/refill, SEO audit/digest, reengagement/activation emails, reputation/alerts, rescore, warmup, blacklist, tech-account imports, webhook/sequence dispatch, billing reconciliation/retries, inbox/Opinly sync, agent jobs, interview emails, hiring refresh, blog newsletters and visitor resolution. No additional matching gateway rejection observed in current response history; none of these side-effecting flows was manually run. Preserved settled records, customer permissions, settings and example data.

# GitHub deployment verification — December 3, 2026

- [x] Deploy all 169 eligible edge functions; requested publication to deploy the generated MCP revision.
- [x] Applied pending registered visitor cron and missing-cron health updates through managed verification migration 0101; verified both helpers and the live health-check definition. Preserved unrelated older unmatched history rows, missing snapshots and superseded unlisted retry SQL.
- [x] All 170 endpoints respond without 404/5xx (166 successful preflights, four expected method/auth/input rejections); 14 migration/cron tests pass and preview build OK. Publication requested for MCP; newest hosted MCP revision is not independently verified. No test searches, drafts or sends initiated.

# Black Friday / Cyber Monday public offer — November 30, 2026

- [x] Mobile header now keeps text behind it hidden, with a clear Start free button and readable menu; theme switch remains in the menu. Preview/live originally matched at equal scroll positions; live will need publication for this refinement. Verified 360/440/768/1280 widths, both themes, Escape, pricing navigation and Features return; no overflow or browser errors, 36 tests passed. Recovered stale preview transforms before normal-browser checks.
- [x] Rule coverage: public navigation must remain readable and consistent while scrolling. Read shared Navbar plus header placement/spacing in Index, PricingPage, Connect, Partners, Blog, BlogPost, HelpCenter, AiSdrAgent, ColdEmailSoftware, SalesOperationsSoftware, AlternativeTo, VsApollo, VsInstantly, VsLusha, VsRocketReach, VsZoomInfo, Terms, Privacy, Security, Accessibility, ApiStatus and RequestIntegration; all inherit the shared fix and retain sufficient header clearance. Dashboard navigation, breadcrumbs and pagination are distinct controls outside this public-header rule; no background jobs or database functions render this header.
- [x] Moved homepage offer into an animated full-width header announcement bar with reduced-motion support; pricing showcase unchanged. Phone/desktop current-source checks confirm header placement, no horizontal overflow and working pricing link; three offer tests passed. Default preview modules remain stale, so verification bypassed cached source copies.
- [x] Refined homepage to a compact branded banner and pricing to an unframed editorial offer showcase with landing-page typography, purple shimmer and pill controls. Verified phone/desktop actions and both themes; 36 tests pass, preview build OK. Recovered stale preview transformation before normal-browser verification.
- [x] Fixed stale transformed page responses by enabling file-watcher polling for mounted preview files. Normal preview (no cache bypass) now shows both banners at 440px and 1280px; copy-code and plan links work, no browser errors/overflow, 36 tests pass and preview build OK.
- [x] Showcase first month free on any plan with checkout code BF26 on the homepage and pricing page; deadline Tuesday, December 1, 2026 at 11:59 PM ET.
- [x] Verified both pages at desktop/390px phone widths, light/dark offer contrast, copy-code and plan links, and expired-offer removal; 36 tests passed and preview build OK. Default preview module URLs were stale, so browser verification used cache-bypassed current source. Checkout billing unchanged; Stripe code redemption and live publication were not performed.

# Functional verification — November 25, 2026

- [x] Full suite: 4,313 passed; three long file-scanning tests timed out only under the full-suite five-second limit, then all 32 checks in those files passed with a longer limit. All 10 live system-health checks pass.
- [x] Real lead research found Parallel returning 401 while Context.dev worked. Routed Parallel through its linked connection, removed only the duplicate conflicting secret, and deployed lead and account research. 35 research regressions and Deno checks over 364 edge-function files passed.
- [x] Signed-in Overview, Saved Leads, Outreach, Settings and Admin Health loaded without browser errors. Final SaaS Armour.ai research returned 8 Parallel and 8 Context.dev results, with one stored source from each. No drafts were generated and no emails were sent.

# GitHub update deployment — November 25, 2026

- [x] Verified checkout includes PR #375 (d0e0f6d6); redeployed 33 changed functions and shared dependencies from 20688e20..HEAD. Passed 204 focused regressions; preview build OK. Live probes: 32 endpoints return 200, private process-bulk-runs returns expected 401 through its service-role guard. No research, drafts, or sends triggered. No recent migration files changed or registered migrations pending: live history reaches 0085, and the current saved-draft queue, 14-day duplicate window, backend permission and customer denial are installed. Existing older unmatched history rows, missing 0052 snapshot and superseded unlisted 0078 retry file were left unchanged; automatic history repair has no unique verified match. Frontend publication was not performed.

# Azure Claude replacement — November 24, 2026

- [ ] Replace Bedrock generation with Azure Claude after Azure quota approval and secure setup of AZURE_CLAUDE_ENDPOINT and AZURE_CLAUDE_API_KEY. Neither Azure setting is saved; the secure-form request was canceled before execution. Keep the current Bedrock routing active until Azure can be configured and verified; no provider code, deployments, or credentials changed.

# Individual Studio regeneration — November 23, 2026

- [x] Added per-recipient regeneration in multi-lead previews through the existing single-email generator. Signed-in Navwise regeneration returned HTTP 200 and updated only its preview while Skyvern's edit and both selections stayed intact; lead context retained even when switching review during generation. Desktop/390px phone controls checked, 20 regressions passed and preview build OK. No drafts saved or emails sent; frontend publication remains required.

# Outreach subject lines — November 23, 2026

- [x] Removed the six-word research truncation; subject-only drafting now writes a complete topic and validates it with unchanged send-grounding predicates. Shared fallbacks use complete research topics or the owned company, not unrelated congratulations or dangling clauses. 74 regressions, generator Deno check and preview build passed; deployed generate-email, send-email and agent-run. Signed-in live Navwise/Skyvern generation returned complete subjects; Studio generation updated Navwise's input and right-hand preview. No drafts saved or emails sent; existing saved subjects remain unchanged and can be regenerated.

# Multi-lead Outreach Studio previews — November 23, 2026

- [x] Show separate triggers, subjects and editable previews for every selected recipient; read owner-scoped background drafts into Studio every ten seconds without replacing local edits. Signed-in five-lead editing, recipient switching and refresh preservation verified; desktop/390px phone screenshots checked with no overflow or browser errors. 136 focused regressions passed; preview build OK. No drafts saved, emails sent, or sending rules changed. Frontend publication still required.

# Bounce visibility — November 23, 2026

- [x] Live scan recorded two new hard bounces (5.1.1), marked their original sends bounced and current lead addresses invalid. Batch read-back: 48 sent, 2 bounced. Deployed sync-bounces and sync-inboxes with independent bounce scanning in the existing leased sweep; added current-address badges and page-open scans. Signed-in Saved Leads badges and Deliverability's 2 of 61 / 3.3% bounce rate verified. 80 tests and both Deno checks passed; preview build OK. No emails sent. First subsequent scheduled sweep remains unverified; new page changes require publishing.

# Failed outreach research checks — November 23, 2026

- [x] Owner approved correcting and sending the remaining 11: replaced unsupported assumptions with individualized research-topic questions, refreshed TF research and corrected its source attribution, and used a verified Westgate supplier statement. All 11 passed unchanged local checks and the live sender; final batch read-back is 50 sent, zero failed/queued. Signed-in Sent view shows all 11 as Sent. Updated only unattempted failed originals; no previously sent email resent. Inbox receipt is not independently confirmed.
- [x] Owner approved retrying the 30 failed emails. Confirmed all 30 had no send attempt/message id; requeued originals through the existing sender without touching the 20 already sent. Final read-back: 19 additional sent, 11 still failed (8 body-research checks, 3 older template checks), no queued items. No checks bypassed, no automatic rewriting or further retries; the 11 need corrected copy before another send.
- [x] Latest 50-email batch: 20 sent, 30 failed (15 lacked accepted facts, 13 body checks, 2 older template checks). Read-only replay restored accepted facts for all 15 by resolving the company domain instead of a LinkedIn profile; no sends or status resets.
- [x] Consistent site resolution deployed for immediate/scheduled sends and agent cached research. 127 regressions and three function checks passed; preview build OK. Real-batch no-send replay restores all 15 missing-fact cases; other copy still needs the unchanged quality/research checks. Failed records were not reset or resent; actual delivery after this correction is unverified.

# Muse MCP host verification — November 23, 2026

- [x] Added Muse's exact challenge file under the public well-known path and verified its response locally. Confirmed mcp.outreign.io is intercepted by the existing Cloudflare outreign-api forwarding worker; website publication alone cannot serve the challenge there.
- [x] Owner approved adding a response only for the exact Muse challenge address while preserving all other forwarding and DNS.
- [ ] Blocked on Cloudflare update permission: both the initial version upload and the single retry after successful reconnection returned HTTP 403 “No access to the specified resource.” The required operation needs Workers Scripts Edit on the account containing outreign-api; reconnecting did not supply that access. Exact-address GET/HEAD and unchanged forwarding were tested against the proposed source locally. Live challenge remains HTTP 404; no worker, DNS or MCP OAuth change was made. Do not retry or reconnect again until the owner changes the provider-side access or chooses a manual update.

# Agent batch sends and manual draft actions — November 23, 2026

- [x] Confirmed 11 agent sends over 131 seconds, followed by 50 untouched drafts and no completed chat reply. The sequential send loop ignored the chat lifetime; confirmed multi-draft sends now atomically queue the full approved set through the existing claimed sender. Preview confirmation counts no longer report all 61 as failed, and “yes send them” is recognized without weakening conditional-consent checks.
- [x] Added owner-scoped per-row and selected Send/Schedule actions, active mailbox selection/rotation, local future-date confirmation, retained individual copy, partial-failure reasons and live outgoing-state read-back. Existing research, checker, rubric, unsubscribe, plan and mailbox caps remain enforced; no duplicate send of the existing 11.
- [x] 181 focused regressions and nine rollback-only queue checks passed, including all 61 items, ownership, atomic moves, retry/duplicate safety and changed-copy holds. Three functions deployed and Deno checks passed; preview build OK. Real signed-in future scheduling and outgoing-list read-back passed, temporary record removed. Desktop/current-source 351px phone dialogs verified; stale default preview module responses required cache-bypassed verification. No prospect emails sent during this change; real post-fix delivery remains unverified and the existing 50 drafts remain unsent. Frontend changes need publishing.

# Recent GitHub update deployment — November 22, 2026

- [x] Confirm recent merged drafting/research updates and opted-in Mailchimp imports are present in this checkout through ba29598f.
- [x] Latest four registered migrations already applied; all ten signup-import fields contracted. Found the unregistered GitHub retry migration missing from the live database and installed its additive changes through managed migration 0083. Verified retry column, contract, claim/scheduler delay predicates and service-only claim permission. Historical inspection also reports older unmatched rows and a missing 0052 snapshot; left unrelated history unchanged.
- [x] Redeployed 36 functions covering shared-module dependents across recent merges since 32f137d1. 414 focused regressions passed; preview build OK. Signed-in AI Agent page loads without missing-table messages or browser errors; hosted subscription read returns Agency/admin and all ten live health checks pass. No emails sent, agents started or charges initiated for verification.
- [x] Requested publication; https://outreign.io responds HTTP 200. Reachability does not independently prove that the newly scheduled frontend publication completed. Current local and origin/main revisions matched at the start; provider-side commits not yet synced cannot be inspected from this environment.

# Mailchimp automation follow-up — November 22, 2026

- [x] Today's manually sent campaign is the November 20 article, before the November 22 automation cutoff; Mailchimp reports sent/emails_sent=57. No missed new publication and no resend. Generation remains Tuesday/Friday; hosted scheduled credentials return 200 with no queued articles.
- [x] Onboarding records an authenticated explicit preference in a private import queue; confirmed opt-ins import idempotently without changing existing unsubscribed/cleaned/pending statuses. Declines never import; enqueue wakes the shared worker and existing hourly recovery handles interrupted imports without a second schedule. Existing users untouched.
- [x] 15 focused tests and nine rollback-only consent/claim/permission checks passed; deployed worker returns HTTP 200 with imports synced=0/failed=0. Preview build OK; no emails sent or contacts imported during this change.
- [x] Requested publication including the onboarding change on November 22; hosted site responds HTTP 200.
- [ ] Verify the first real opted-in signup import: temporary test-user creation failed in the earlier task, so that live flow remains unverified.

# Stripe-required paid access — November 22, 2026

- [x] Audit signup, AppSumo licensing, subscription checks, webhook/invoice handlers, administrator creation and reconciliation for paid access without Stripe.
- [x] Enforce Stripe linkage for non-admin paid plans and stop AppSumo-only grants/renewals; require recognized active/trialing Stripe plans, reject mismatched customers and preserve admin exemption/payment grace.
- [x] 61 focused/isolated-database regressions and live rollback-only plan, AppSumo claim, customer-write and administrator checks passed. Six billing functions deployed; signed-in hosted check returns Agency/is_admin and the credits page shows 15,000. No unlinked customer paid plans, charges, emails or retained test licenses. Preview build and six-function Deno check passed.
- [ ] Real customer checkout-to-paid activation remains unverified: temporary customer creation failed, and no real charge was initiated.

# Selected automatic-reply security fix — November 22, 2026

- [x] Cap agent reply preferences on database insert/update using the current subscription; cap processing again against that server-owned allowance for existing rows and downgrades. Failed allowance or sent-count reads permit no automatic replies.
- [x] 82 focused agent regressions and seven rollback-only direct-customer write/permission checks passed; agent-run deployment and preview build succeeded. No agents enabled or run and no emails sent during verification. Only the requested security finding was changed.

# Automatic full-article Mailchimp blogs — November 22, 2026

- [x] Newly published AI/Opinly articles queue once; historical imports and edits do not resend. Immutable full-article snapshot, service-only atomic claim and immediate publication wake plus hourly recovery are installed.
- [x] Deployed worker renders the saved article in the approved BDØT layout, crown/GPT artwork, relevant quoted tip and complete footer. Audience and sender are configured from the approved Mailchimp settings; regular campaigns send only to subscribed contacts.
- [x] Six delivery regressions and rollback-only queue/permission checks passed. Hosted worker preview and real Mailchimp draft save/read-back/checklist passed; every article paragraph retained, five images loaded, no desktop/440px overflow. No test or subscriber send during setup; verification draft remains unsent. First automatic publication/delivery has not yet occurred.

# Mailchimp welcome email — November 21, 2026

- [x] Create separate welcome draft using the BDØT design; saved HTML checked at desktop/phone, five images loaded, no overflow. Mailchimp accepted owner-only test to info@bdotindustries.org (HTTP 204); post-test copy retained. Inbox rendering awaits confirmation.
- [x] Owner approved design; improved welcome body and reliable paragraph spacing, verified outgoing content at desktop/phone and ready checklist for 65 opted-in BDØT Industries subscribers. Send accepted (HTTP 204); follow-up reports sending with emails_sent=65 at 08:16:45 UTC. Individual delivery unverified; no repeat send.

# BDØT footer correction — November 21, 2026

- [x] Replace sample Tip of the week quote with practical featured-blog research/review advice. Mailchimp read-back and desktop/phone rendering verified; no emails sent.
- [x] Restore the original tip bubble, promotional banner, View Blog In Browser button and social/preferences/unsubscribe footer. Separate Mailchimp read-back and desktop/phone checks passed: banner loaded, no overflow, article unchanged. No new test or subscriber send; inbox rendering unverified.

# Edited BDØT template — November 21, 2026

- [x] Use the newly edited November 21 BDØT export: updated crown logo, title band, frame, social footer and full reviewed article/GPT graphics. Actual Mailchimp HTML checked at desktop/phone: eight headings, five loaded images, no overflow. Owner-only test accepted (HTTP 204); separate post-test read retains content. Inbox rendering unconfirmed; no subscribers emailed.

# BDØT saved-template selection — November 21, 2026

- [x] Repair blank BDØT test: old post-test content read is empty and checklist reports missing content. Created standalone exported HTML draft without template binding; repeated pre/post-test checklist confirms custom HTML success and post-test content retains the full article. Desktop/phone checks passed; replacement owner-only test accepted (HTTP 204). Inbox rendering awaits owner confirmation; no subscriber send.
- [x] Locate the owner's BDØT saved template and create a review-only draft with it; old campaign is absent. Separate content read and Mailchimp checklist confirm no content was loaded. No blank test sent; no audience attached.
- [x] Use uploaded BDØT HTML: preserve its logo, black/purple editorial layout and footer; insert the full article and GPT graphics. Separate outgoing content read and desktop/phone checks passed: seven article sections, all three images loaded, no overflow. Mailchimp accepted owner-only test to info@bdotindustries.org (HTTP 204); receipt/IONOS rendering unverified, no audience attached or subscriber send.

# Mailchimp blank-test correction — November 21, 2026

- [x] Confirm outgoing Mailchimp content was an empty template, restore the full illustrated article, then read back the outgoing HTML/plain text rather than relying on a prior preview.
- [x] Returned outgoing HTML checked at desktop/phone widths: seven sections, all three images loaded, no overflow. Replacement owner-only test accepted (HTTP 204); IONOS receipt/rendering remains unverified, no audience send.

# Mailchimp sell-services blog design — November 21, 2026

- [x] Inspect Mailchimp templates: Sell Services is not exposed; adapt actual Sell Products email template 146, preserving the full article, crown logo and highlighted paragraphs.
- [x] Generate two matching OpenAI GPT Image 2 graphics; actual saved Mailchimp email verified at 1280px/390px, all three images load, seven sections and no overflow. Owner-only test to info@bdotindustries.org accepted (HTTP 204); receipt unconfirmed, no audience send.

# Account deletion event repair — November 21, 2026

- [x] Trace the failed deletion to mailbox-removal history attempting to reference a deleted auth owner; add a targeted guard preserving ordinary mailbox events and permissions.
- [x] Five isolated database regressions passed: original foreign-key failure reproduced, full owner/mailbox/event cascade succeeds, normal removal history retained without a profile, pause events and demo exclusion preserved. Hosted guard/security-definer/search-path verified; signed-in Admin Users renders and self-deletion remains refused. No real account deleted during verification; owner may retry the previously failed deletion. No account data restoration attempted.

# Full-article Mailchimp newsletter — November 21, 2026

- [x] Add a beehiiv-style generated editorial graphic, four lavender/mint paragraph bubbles and numbered visual section breaks while retaining the complete article. Actual Mailchimp saved HTML verified at phone/desktop widths: both images load, seven sections, no overflow. Revised owner-only test accepted (HTTP 204); inbox receipt unconfirmed, no audience send.

- [x] Replace the tested newsletter's teaser with the complete seven-section featured article, actual crown logo and OutReign blog styling; remove the read-the-guide button. Email copy excludes unsupported reply-rate figures and keeps human approval explicit; published blog unchanged.
- [x] Desktop/mobile preview has no overflow and logo loads; Mailchimp content saved/read back including full plain-text alternative. Owner-only test to info@bdotindustries.org accepted (HTTP 204); inbox delivery awaits owner confirmation. No subscriber campaign send.

# Leads-used plan display — November 21, 2026

- [x] Resolve the saved lead counter against the current tier's canonical allowance, including Agency; counts, billing and enforcement unchanged.
- [x] Eight display regressions plus 26 canonical tier tests passed; What's New updated. Signed-in Agency credits screen shows 176 of 15,000 (1.2%) without the incorrect upgrade warning; preview build OK.

# Consent-setting reader repair — November 21, 2026

- [x] Restore the missing consent reader, atomic writer and private immutable history; register seven required fields in schema monitoring. Existing choices preserved; training/export prerequisites remain outside this repair.
- [x] Privileged rollback-only read/write/withdrawal/rejected-answer/permission regressions passed (restricted shell connection correctly denied helper access); 92 focused tests passed. Signed-in dashboard consent read returned HTTP 200, page rendered, and preview build OK. No consent answers retained.

# Selected security remediation — November 21, 2026

- [x] Bind placement-test mailbox credentials and refresh writes to the verified owner; require sign-in before blacklist lookups.
- [x] Revoke customer access to integration-secret mutation; require trusted internal credentials for shared webhook dispatch, preserving its existing schedule and configured service address.
- [x] Neutralize spreadsheet formulas in Activity and training exports using one safe CSV serializer.
- [x] 87 focused regressions passed and all four affected handlers deployed; preview build clean. Only the six requested findings reviewed; other findings unchanged.

# Black Friday re-engagement

- [x] Explain that existing inactivity messages are also reengagement, not an exception to the managed account-email restriction; no send attempted or existing automation changed.

- [ ] Blog newsletters use Mailchimp only for opted-in subscribers; awaiting a selected blog and owner approval, no blog published or sent in this request.
- [x] Declined using Lovable account emails for the promotional 67-user campaign; no workaround or send attempted.
- [x] Add optional, unchecked marketing consent on the final onboarding screen; existing users remain not opted in. Explicit choices save in account metadata, separate from authorization and Mailchimp enrollment; 3 consent tests passed.
- [ ] Owner test remains unsent: user clarified Mailchimp is for blogs only. A Mailchimp review-only Black Friday draft was saved before that clarification; no test, audience send or import performed.
- [x] Audit confirms 67 non-admin accounts, all currently Free: 64 verified, 32 onboarded, 18 searched, 14 saved leads, 7 connected mailboxes, 1 sent. Reasons remain hypotheses; draft and safe personalization saved in docs/black-friday-reengagement-2026.md.
- [x] Confirm offer: free personal campaign setup + first month free on any plan, claimed by Black Friday November 27, 2026; payment card required, then regular monthly renewal unless canceled. Draft clearly states terms.
- [ ] Provision and verify the offer's redemption/payment path before delivery; no trial, coupon or customer billing changes made.
- [ ] Campaign sending blocked: Mailchimp is connected, but owner confirms the 67 users did not consent to promotional emails. Do not import them as subscribed; an unsubscribe footer does not establish permission. Nothing sent or granted.

# Admin Settings stability and Agent Missions

- [x] Preserve Settings tabs/editors across timed, focus and realtime refreshes; nested sections use a separate URL key from grouped admin tabs. Signed-in unsaved popup survived 65 seconds and focus; API section restored on reload. 30 related tests passed and preview build OK.
- [x] Explain the November 17 Missions addition and restore its missing setup: four protected tables, six scheduling helpers, 56 monitored fields and the existing five-minute schedule (288 checks/day). Enabled access only for the requesting owner's workspace.
- [x] Signed-in mission create/read-back, pause/reload and edit/read-back passed; temporary mission removed, zero retained missions/runs/sends. Existing worker and tool coverage tests passed. Real scheduled prospecting/drafting/sending was not triggered; customer access unchanged. Public UI changes require publishing.

# Personalized Studio and sequence bulk outreach

- [x] Add 5/10/15/all filtered lead selection and remove Studio preview reuse for bulk sends.
- [x] Generate each sequence touch from its own lead research through the shared generator; retain send gates and retry failures without advancing.
- [x] 71 related tests passed; signed-in Studio and Sequences verified 5/10/15/all selection (172 reachable leads). Two real generation attempts were safely refused by research/quality gates; no mail sent or test drafts saved. Sequence handler deployed and preview build OK. Successful live bulk delivery remains unverified and UI changes require publishing.

# Lead intelligence strategy action

# Admin health warnings

# Repeated billing audit events

- [x] Scheduled downgrades lock the subscription and record only paid-to-Free transitions; settled Free accounts skip repeated writes. Three executable SQL regressions and two import checks passed; signed-in audit returned 82 records with zero no-op reconciliation downgrades. All 2,041 historical no-op rows retained in storage; deployed reconciliation function. No shared customer reconciliation was manually triggered.

- [x] Exempt existing and future protected admin roles from billing; preserve regular customer billing. Existing admins updated; promotion, insert/update, demotion and regular customer rules verified in isolated database tests.
- [x] Correct intentional-private-table policy warnings without widening access. Six executable database regressions passed; signed-in Health refreshed to 10 healthy, zero warnings and zero failures; private-table protections unchanged.

- [x] Add Draft using strategy to evaluated lead profiles, preserving research/quality gates and existing agent draft support. Signed-in Bluejay draft saved/read back with strategy_applied=true and quality_status=clear; dark/light preview checked. No mail sent; temporary draft removed. Backend deployed; public UI requires publishing.

# Research-led use-case campaigns

- [x] Added Three Ideas and One Sentence to shared drafting guidance, explicit Outreach selection and agent-feedback routing. Signed-in selectors both verified; 72 campaign/skill/quality tests passed, preview build OK. Deployed generate-email and agent-run. No email generated or sent; actual model output and draft yield remain unverified.

# Scheduled reply detection

- [x] Restored both sweep tables and all five service-only helpers in managed migration 0061; registered seven fields with schema monitoring and preserved the single existing ten-minute job. Rollback-only live database checks passed for lease locking, rotation, failure recovery and customer denial; 44 related tests passed (restricted local database test skipped, equivalent checks executed through privileged database tools). Invoked the existing cron command: HTTP 200, users=0, newReplies=0, errors=0, deferred=0. No eligible active outreach threads existed, so actual Gmail reply capture was not exercised; no emails sent or test data retained.

# Search traffic implementation — November 16, 2026

- [x] Refresh Apollo alternatives with official vendor sources, dated prices, seven distinct tools, limitations and FAQ; old brand/links removed from this guide.
- [x] Prerender 69 public article bodies from published snapshots; Apollo legacy path redirects to primary guide, excluded from sitemap. Two-product comparison retained with distinct intent.
- [x] Add small-team AI SDR, free AI SDR, lead-generation MCP and human/software cost guides; blog links, static heads, Article metadata and AI discovery updated.
- [x] Verify five guides at desktop/phone widths, blog navigation and redirect without runtime errors; 15 tests pass; server HTML contains H1/article bodies for all 69 articles. Registry manifest passes official JSON schema.
- [ ] Publish and verify live first-response article HTML and submit updated sitemap in Search Console (requires app publishing; no live publishing performed).
- [ ] External listings: SaaSHub/Product Hunt blocked by access challenges and owner sign-in; FutureTools requires CAPTCHA; mcp.so requires sign-in and $39 payment approval; official Registry requires publisher authentication/domain ownership proof. Prepared exact copy and valid server.json in docs/search-distribution.md; nothing submitted or charged.
- [ ] Send honest G2 review invitations (owner must confirm actual customer recipients and sending account; draft prepared, no customer messages sent).

# Agent reply content preservation

# Dashboard service alert

- [x] Restored missing visitor-page tables and gated access definitions; refreshed generated types and registered 106 fields in schema_contract. Preview build OK; 21 visitor tests passed (local PostgreSQL isolation test skipped without its database). Signed-in Visitors stays disabled, health reports zero failures and service-status is empty. No tracking, automation or provider jobs enabled.

- [x] Corrected the private outbound safety-switch predicate without customer grants; live SQL regressions prove lost backend access still fails. Signed-in health reports zero broken checks, matching alert resolved, service-status returns no incidents and dashboard banner is absent. Existing runtime guards: 12 passed. Pre-existing Visitors schema/type errors also cleared.

# Dashboard design refresh

- [x] Populated sequence, deal, team and brief editors checked in both themes with temporary records (removed afterwards); team invite fault fixed.
- [x] Exhaustive visual coverage and safe action tests in both themes; remaining unsafe actions listed in dashboard-design-audit.md.
- [x] Verified branding preview colors and all four ICP editor tabs in both themes, including scrolling Targeting and expanding sections; 135 dashboard/ICP and 21 admin regressions passed. Shared menu keyboard focus restored; current preview build is clean.

- [x] Extend the glow design to all 17 admin page/tab views; verified signed-in dark/light desktop views, mobile Users/Billing and navigation, with no page overflow or runtime errors. All 21 admin regressions pass and preview builds cleanly; admin-only changes excluded from customer What's New. Publishing remains required.
- [x] Adapt the uploaded glow design to shared OutReign navigation, headings, panels and overview without changing data flows.
- [x] Verified signed-in Overview, Saved Leads, Inbox, Pipeline and Settings; desktop/mobile themes, sidebar and metric navigation work, 106 regressions pass and preview builds cleanly. Public publishing remains unchanged.

- [x] Preserve research findings and line boundaries while replacing only batch-status claims; 108 related regressions passed, the reported example retains both bullets and its finding, and agent-chat is deployed. No real research/drafting turn was triggered.

# Agent chat lead lookup accuracy

- [x] Reproduced mixed-filter repeats, seventh lookups and empty batches in the actual dispatcher; refreshed repeat results and cleared implicit batches, passed 18 regressions, and deployed agent-chat. No real research/drafting run was triggered.

# Credit-ledger health alert

- [x] Correct the missing-grant false alarm without giving customers access to the internal credit ledger; migration regression checks passed, signed-in health reports zero broken checks, and dashboard banner is absent. Resolve only the matching alert; the internal-ledger no-policy warning is informational and remains.

# Unified Inbox coverage

- [x] Trace email creation and sending across Outreach Studio, agents, API and MCP; include drafts and all outbound states without adding duplicate send records.
- [x] Add regressions, verify a temporary unsent draft in signed-in Inbox and clean it up, deploy generate-email/rest-api and add What's New.
- [ ] Publish the Inbox and MCP generator changes (requires app publishing); API draft saving is deployed, no real outbound email was sent.

# Documentation completeness review

- [x] Compare published docs with Context.dev's reference and audit API/MCP/webhook contracts; existing introduction works but root still serves older autogenerated reference.
- [x] Add seven detailed feature/client/agent/production/delivery guides (29 total), richer response examples and explicit Mintlify root/introduction redirects.
- [x] Validate Mintlify's official schema, all MDX/navigation links, local OpenAPI references and 30 related contract regressions; reference contains 30 API operations.
- [ ] Verify new guide content and root redirect after Mintlify rebuilds from GitHub (external deployment; app publishing does not rebuild Mintlify).

# API and MCP app-access parity

- [x] Expose real app prospect search and email verification with the same owner, plan and credit checks.
- [x] Extend matching API/MCP enrichment, research and bounded workspace-action access; document exact capabilities and remaining gaps without claiming full parity.
- [x] Run 112 authorization/contract regressions; verify API search, save, score and Saved Leads read-back, MCP authenticated handlers, confirmation previews and temporary-record cleanup; deploy eligible functions.
- [ ] Publish the new MCP revision and verify hosted tool discovery (requires app publishing; local catalog has 24 tools).

# Retire built-in API documentation

- [x] Remove the duplicate API reference and developer help category/articles; keep external documentation links and legacy redirects.
- [x] Verify help navigation and retired-page redirects; both regression tests pass and preview builds cleanly.

# Mintlify repository setup

- [x] Add root Mintlify configuration using the existing public API specification.
- [x] Validate against Mintlify's official schema and discover all 21 API operations.
- [x] Complete Mintlify repository connection at https://docs.outreign.io.

# Developer documentation

- [x] Add 15 readable getting-started, authentication, API, MCP, webhook and integration guides; correct the specification to cover all 24 implemented operations.
- [x] Point documentation entry points and AI discovery to https://docs.outreign.io, preserve old links with a redirect, and deploy the AI-readable documentation update.
- [x] Validate Mintlify's schema, MDX compilation, links, API contracts and app navigation at desktop/mobile widths.
- [x] Verify hosted Guides/API/MCP/Webhooks navigation at the introduction URL; root still serves older reference and is addressed in the documentation completeness task.

# DFY sales-model questions

- [x] Add subscription/high-ticket paths with exact customer values, buying and onboarding timelines; deploy submission support.
- [x] Verify normalization and legacy summaries with 36 tests and all four form paths on desktop/mobile; build clean.
- [ ] Complete a real application submission and read-back (requires human CAPTCHA; not bypassed during automated checks).

# Integration connection repair

- [x] Fix manual integration saving without restoring the single-account Google constraint.
- [x] Check sibling OAuth persistence failures and verify Google, Calendly, HubSpot and Salesforce authorization initiation.
- [x] Run 34 regressions and verify signed-in Zapier/Slack save, reload and disconnect; remove temporary settings.
- [ ] Complete provider authorization and real delivery/sync checks (requires each provider's consent and a real workflow; no messages or workflows triggered).

# What's New editorial control

- [x] Add confirmed deletion for draft, published and archived entries.
- [x] Exclude admin diagnostics and security monitoring from automatic customer drafts.
- [x] Verify cancellation, persistent deletion of the three internal entries shown, and 53 regression checks.

# Context.dev research

- [x] Connect and verify Context.dev securely.
- [x] Supplement existing lead and account web research with deduplicated Context.dev sources.
- [x] Run 56 research regression checks, deploy both research functions, and verify signed-in account research with source links.

# Failed-payment recovery

- [x] Recognize an expired failure episode during enabled automatic payment recovery, after status and count resets.
- [x] Test payment recovery followed by a later failed renewal, reject stale recovery events, and deploy all three affected functions (26 regression tests passed; build green).

# Landing and pricing refresh

- [x] Update homepage feature descriptions for lead intelligence, research, and automatic reply alerts.
- [x] Correct pricing availability for lead evaluation, why-now research, and committee mapping.
- [x] Align AI Sales Coach limits with live enforcement.
- [x] Add regression coverage for plan limits and public allowance terminology.
- [x] Verify homepage and pricing at desktop and phone widths.

# Account profile editing

- [x] Add editable display name and private profile photo under Settings → Profile.
- [x] Show saved name and photo in the bottom-corner account menu.
- [x] Verify saved profile changes and publish a What's New entry.

# Accessible purple themes

- [x] Restore original dark-purple video treatment and effects.
- [x] Swap light mode to pale-purple surfaces and dark, readable text without removing visuals.
- [x] Verify switching themes and preserved visuals in the browser (video tested with a temporary browser-compatible transcode; app keeps original source).

# Generic greeting send block

- [x] Let general greetings, nicknames and titles pass the name check; keep a wrong person's name blocked.
- [x] Match company names whole-word so "ramping" is not read as a miscased "Ramp".
- [x] Stop a content block from counting as a Gmail delivery failure in bulk send.
- [x] Add regression tests at both layers (shared rule, browser send gate).
- [x] Publish a What's New entry.
- [ ] Live end-to-end bulk send with a generic greeting (needs a real campaign to real prospects; not run).

# Search and outreach growth

- [x] Rework RocketReach comparison page around "RocketReach alternatives" (title, heading, why-switch section, new FAQ, links to other comparisons).
- [x] Add related-reading links to the four blog posts sitting on pages 3–6 of Google.
- [x] Comparison pages for Apollo, Lusha, ZoomInfo, Instantly already exist; no new ones needed.
- [x] Draft four weeks of LinkedIn posts (Files).
- [x] First 10 prospects with drafted messages (Files).
- [x] Second batch: 1 confirmed social-post prospect (Caden Boatright); 2 unconfirmed leads.
- [ ] Agency prospects and directory listing rules (first research pass ran out of time; needs another pass).
- [ ] Send messages / publish posts / submit directory listings (needs the owner's go-ahead and accounts).
- [ ] Paid ads (after first users stick around).
- [x] Add logo image to top of account emails and check them.

# Google connection failure

- [x] Reproduce the Google connect failure (auth-code step) and capture the exact error.
- [x] Surface real Google errors + block duplicate code exchange; full connect not verifiable without Google sign-in.

# Treg integration

- [x] Fixed Treg key verification and linked the connection; gateway reaches the account.
- [x] Lead search falls back to Treg when other sources are empty; customer-tagged, capped at $0.50/call, credits held then settled, call IDs and costs logged. 4 billing tests pass; deployed.
- [ ] Run a real Treg-backed search and reconcile it with Treg's usage report (not run yet, to avoid spending your balance).

- [x] ICP editor: buttons, dropdowns, chips match dashboard design
- [x] Dashboard background a little more transparent

# Email worker and full action audit

- [x] Trace the synthetic DMARC email: Cloudflare received all 8 sends; the email Worker cancels before forwarding, and the same catch-all Worker also drops support@outreign.io mail. Prepared a fixed Worker (Cloudflare access is read-only).
- [ ] Owner pastes fixed Worker, verifies a support forwarding inbox, resends test; confirm stored report.
- [x] Real email send to the owner's own address: research, draft and send now succeed (test email delivered to brandon@bdotindustries.com and logged as sent).
- [x] Sequence step sent to owner's own address; bulk drafting+send path reached the same-day duplicate guard (expected). Fixed bulk drafts missing sender name and bulk subjects refused at send.
- [x] Reply test: reply detected; Inbox reply now sends from the thread's own mailbox (fixed send-email); temp records removed.
- [ ] Integration connect flows reach each provider's consent screen (owner completes sign-in).
- [ ] Small paid lead search and enrichment.
- [x] Admin Run Heartbeat (monitoring timestamp only).
- [ ] Admin Run Sweep (emails real inactive customers, no preview mode) and Resolve alert (changes shared alert history) - need owner approval.
- [x] Background job "runMicrotasks" error: caused by the esm.sh build of the database library; all functions moved to the npm build, guarded by a test.

# Bulk research and drafting runs

- [x] Owner-approved bulk runs: estimate, lead cap, background keyset feed, lease, retries/backoff, rate-limit cool-off, credit pause, pause/resume/cancel, live counts, Bulk Runs page, agent tools. Live 2-lead test ran end to end (feed, research, settle, complete).
- [ ] Draft yield depends on lead data quality: the test lead "TF Business Solutions" points at 2btechinc.com, so the evidence check correctly refused it.

# AI Agent background-work integration

- [x] Embedded existing approvals/progress in AI Agent → Bulk runs; removed standalone navigation and redirected old links. Updated and deployed agent directions. Signed-in estimate returned 63 matching leads, tab selection survived reload, both themes checked, no runtime errors; 10 regressions passed and preview build OK. No run approved or paid work started.
- [x] Background drafts: rubric accepts worker calls; research crash on old receipts; progress label counts steps

# AppSumo submission 236273 licensing

- [x] AppSumo connected; authenticated access to draft submission 236273 and its five licensing plans verified.
- [x] Saved subscription deal type in AppSumo and monthly tier configuration; Done-for-you maps to Agency with 15,000 credits. Existing Starter reset and higher-tier rollover preserved; customers never get administrator billing exemption.
- [x] Deployed three licensing functions and billing integration; registered both public HTTPS endpoints through AppSumo and stored returned private key and OAuth credentials only in encrypted server config. Added admin license lookup and account redemption page.
- [x] test_licensing is valid with no warnings; conformance's ten synchronous checks pass, OAuth callback answers 200 and get_oauth_test passes with current credentials. Every final expected test license status/tier matches storage; test licenses remain unlinked. 17 local security/database regressions, Deno checks and app typecheck passed. Signed-in admin lookup and unknown-key state verified in both themes; phone redemption fits without errors.
- [ ] Confirm publishing reaches https://outreign.io/appsumo: publishing requested, first live check still served old 404. Public webhook/OAuth endpoints are already live. Full ordinary-customer browser redemption remains unverified because temporary auth-user creation failed; entitlement/claim flows passed isolated database tests.
- [ ] Owner confirms monthly sale/payment collection on AppSumo’s Redemption page before submission: storing subscription deal type and passing licensing tests do not prove AppSumo will collect recurring payments. Listing not submitted; no real account plans, charges or customer licenses changed.

- Black Friday Mailchimp email: first month free on any plan, valid until Monday Nov 30 11:59pm ET; customers reply to get the code the owner creates; checkout accepts promo codes; owner test sent (draft 7894a9b302); audience send awaits approval.

