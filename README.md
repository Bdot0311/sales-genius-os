# Welcome to your Lovable project

## Project info

**URL**: https://lovable.dev/projects/d46b94fb-98cd-43e3-be33-08aef09ece94

## How can I edit this code?

There are several ways of editing your application.

**Use Lovable**

Simply visit the [Lovable Project](https://lovable.dev/projects/d46b94fb-98cd-43e3-be33-08aef09ece94) and start prompting.

Changes made via Lovable will be committed automatically to this repo.

**Use your preferred IDE**

If you want to work locally using your own IDE, you can clone this repo and push changes. Pushed changes will also be reflected in Lovable.

The only requirement is having Node.js & npm installed - [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating)

Follow these steps:

```sh
# Step 1: Clone the repository using the project's Git URL.
git clone <YOUR_GIT_URL>

# Step 2: Navigate to the project directory.
cd <YOUR_PROJECT_NAME>

# Step 3: Install the necessary dependencies.
npm i

# Step 4: Start the development server with auto-reloading and an instant preview.
npm run dev
```

**Edit a file directly in GitHub**

- Navigate to the desired file(s).
- Click the "Edit" button (pencil icon) at the top right of the file view.
- Make your changes and commit the changes.

**Use GitHub Codespaces**

- Navigate to the main page of your repository.
- Click on the "Code" button (green button) near the top right.
- Select the "Codespaces" tab.
- Click on "New codespace" to launch a new Codespace environment.
- Edit files directly within the Codespace and commit and push your changes once you're done.

## What technologies are used for this project?

This project is built with:

- Vite
- TypeScript
- React
- shadcn-ui
- Tailwind CSS

## How can I deploy this project?

Simply open [Lovable](https://lovable.dev/projects/d46b94fb-98cd-43e3-be33-08aef09ece94) and click on Share -> Publish.

## Can I connect a custom domain to my Lovable project?

Yes, you can!

To connect a domain, navigate to Project > Settings > Domains and click Connect Domain.

Read more here: [Setting up a custom domain](https://docs.lovable.dev/features/custom-domain#custom-domain)

## Project documentation

These live in [`docs/`](docs/) and were not linked from anywhere until now.

| Page | What it covers |
|---|---|
| [ENVIRONMENT.md](docs/ENVIRONMENT.md) | Every secret the product reads, what reads it, and what silently degrades when it is missing |
| [DATA_USE_WORDING.md](docs/DATA_USE_WORDING.md) | Draft terms, privacy and consent text for the scoring model, with the code that enforces each promise |
| [VISITOR_INTELLIGENCE.md](docs/VISITOR_INTELLIGENCE.md) | Company-level website visitor identification: install, retention, endpoints and coverage |
| [DELIVERABILITY.md](docs/DELIVERABILITY.md) | Sender reputation, warmup, placement, and the thresholds behind the scores |
| [BACKGROUND_WORK.md](docs/BACKGROUND_WORK.md) | How long-running jobs survive navigation |
| [AGENT_BATCH_QUEUE.md](docs/AGENT_BATCH_QUEUE.md) | The job queue behind bulk drafting, enrichment and scoring |
| [AGENT_MISSIONS.md](docs/AGENT_MISSIONS.md) | Standing agent missions: schedule, caps, approval versus autopilot, and what is not verified live |
| [AGENT_DISCOVERY_EDGE.md](docs/AGENT_DISCOVERY_EDGE.md) | How the agent finds leads |
| [PLAYBOOK_SELECTION.md](docs/PLAYBOOK_SELECTION.md) | Which outreach playbook the agent picks, and why |
| [INBOX_SYNC_SCHEDULE.md](docs/INBOX_SYNC_SCHEDULE.md) | Reply detection and when it runs |
| [SAVED_LEADS_BRIEF.md](docs/SAVED_LEADS_BRIEF.md) | The design brief behind the Saved Leads list |
| [INBOXKIT_INTEGRATION_SCOPE.md](docs/INBOXKIT_INTEGRATION_SCOPE.md) | Proposed in-house domain and mailbox provisioning: costs, guards and phases. Not built |
| [DFY_OFFER_SCOPE.md](docs/DFY_OFFER_SCOPE.md) | The done-for-you offer: rungs, pricing, unit economics and guardrails |
| [DFY_DELIVERY_RUNBOOK.md](docs/DFY_DELIVERY_RUNBOOK.md) | How a Managed engagement actually runs, day 0 to day 90, and the agreement clauses |
| [AGENT_RELIABILITY_SCOPE.md](docs/AGENT_RELIABILITY_SCOPE.md) | Why the agent hallucinates, what actually fixes it, and what not to buy. Not built |
| [E2E_AUDIT_2026-11-06.md](docs/E2E_AUDIT_2026-11-06.md) | November 2026 end-to-end audit: findings, fixes, test evidence, and what is still untested |
| [AGENT_QUALITY_AND_INFRA.md](docs/AGENT_QUALITY_AND_INFRA.md) | Why the quality card stays red, what this branch enforces, and the agent infrastructure that is proposed and not built |
| [RESEARCH_PROVIDERS.md](docs/RESEARCH_PROVIDERS.md) | Which research providers exist in the app, what calls them, and what this repo cannot verify about live use |
| [search-distribution.md](docs/search-distribution.md) | Directory and MCP listing copy, and the submissions that still need the owner |
| [seo-foundations-audit.md](docs/seo-foundations-audit.md) | Review of the site's search foundations against the SEO guide, and the manual Bing setup |
| [appsumo-licensing.md](docs/appsumo-licensing.md) | AppSumo subscription licensing: the three endpoints, tier mapping, and the durable state behind redemption |
| [black-friday-reengagement-2026.md](docs/black-friday-reengagement-2026.md) | The Black Friday re-engagement offer and the signup drop-off audit behind it. Not sent |
| [mailchimp-blog-newsletter.md](docs/mailchimp-blog-newsletter.md) | Owner-review record of the full-article Mailchimp newsletter: the BDØT layout, the article, and which tests were sent |
| [mailchimp-welcome-email.md](docs/mailchimp-welcome-email.md) | The November 21 welcome email: the revised body, the owner test, and the audience send |
| [mailchimp-black-friday-email.md](docs/mailchimp-black-friday-email.md) | The November 28 Black Friday Mailchimp draft: first month free, the owner test, and the audience send still waiting approval |
| [mailchimp-black-friday-reminder.md](docs/mailchimp-black-friday-reminder.md) | The November 30 last-call draft: the same free month, the December 1 deadline the site shows, and the send still waiting approval |
