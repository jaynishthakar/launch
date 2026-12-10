# Launch

An independent internship discovery and application workspace on Cloudflare. The original React interface, public collectors, personal tracker, notes, inbox and daily digest are preserved. Workers, D1, Workflows and Cron own the runtime; ChatGPT Sites and scheduled tasks are not production dependencies.

Live deployment: [Open Launch](https://launch.jaynishthakar.tech/). Public discovery is available without sign-in. The custom domain is active with HTTPS through the existing DNS provider. Private-workspace setup and the old-data import are still pending.

## Run locally

Requires Node 22.13+. From the independent repository root:

```powershell
npm ci
npm test
npm run db:local
npm run dev
```

Open the localhost URL printed by Wrangler. The local runtime uses a loopback-only development identity and persistent local D1. It has no automatic cron and no production secrets. `npm run preview` offers a lightweight persistent SQLite UI preview without Workflow execution.

## Product

- Wellfound discovery: eight fixed public technical searches with resumable pagination, source coverage and explicit recency/location/internship filters.
- GitHub discovery: six configured repositories with attribution, source dates, eligibility notes, ETags and cache preservation on failure.
- Separate saved leads and submitted applications; evidence before marking applied and explicit timezone before a confirmed interview.
- Verified profile-based application notes, manual submission on original employer sites, JSON import/export and private inbox review.
- Email application tracker: six-month Gmail history scan (adjustable), receipt-based application creation, thread/job-link/company-and-role matching, status updates, manual corrections and an unmatched-message review queue.
- Background source checks, hourly connected-Gmail checks, saved daily briefings and a scoped Automation history.
- Gemini, OpenAI and Anthropic adapters behind restricted tool selection. A source-state planner works without model fees; selecting an API model requires its own key and explicit prices.

Public job listings work without sign-in. Private applications, profile and email summaries use an owner access key entered once per device, with a secure session lasting up to 90 days. No Google sign-in or Cloudflare Access setup is required. Google consent is needed only if you enable optional Gmail syncing.

Cloudflare Pages is the public entrypoint, connected privately to the Worker. An application subdomain can use your existing DNS provider through a CNAME; changing nameservers is unnecessary. After building, `npm run dev:pages` runs this complete connection locally on port 8767.

## Documentation

- [Project audit](PROJECT_AUDIT.md): original features, dependencies and weaknesses.
- [Migration plan](MIGRATION_PLAN.md): milestones and cutover strategy.
- [Architecture](ARCHITECTURE.md): components, decisions, tools and security.
- [Deployment](DEPLOYMENT.md): Cloudflare account, domain, device access, migrations, OAuth, CI and recovery.
- [Environment variables](ENVIRONMENT_VARIABLES.md): secrets, provider changes and budgets.
- [Validation](VALIDATION.md): checks performed and remaining production gates.
- [Connect Gmail](GMAIL_SETUP.md): Google setup and a local helper that keeps credentials out of chat and Git.

Production account/database/Pages/domain values come from ignored deployment settings. Never put keys, mail exports, browser sessions or data snapshots in Git. `npm run configure:production` validates settings; public deployment remains a separate approved action.

## Limits

Discovery may be incomplete, stale, blocked by robots/terms, or affected by changed source formats. The original employer listing is authoritative. Remote eligibility and summer/graduation requirements often need verification. LinkedIn tracking and application submission remain manual. Calendar and résumé extraction are not connected. Gmail summaries are conservative and unmatched messages require review; direct OAuth must be configured and verified. No email is sent by Launch.

The old Site's private database is not contained in source. Migrate it through a fresh authenticated export/import into an empty independent workspace; keep the old Site until production checks succeed. Local tests do not establish production readiness.
