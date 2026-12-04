# Launch project audit

Audited 4 December 2026, before migration implementation. The application repository is `dashboard/`; its existing Git history is retained. The root contains historical deployment archives, documentation, ignored research snapshots and Python bytecode, but no runnable Python application source. No production data is available in the checkout.

## Product and architecture

Launch is a personal internship discovery and application tracker for an India-based 2028 graduate seeking SDE, ML and AI opportunities in June–July 2027. It keeps discovery, unsent leads and submitted applications separate. Applications are submitted manually on employer sites.

React 19 and React DOM render a single-page interface. esbuild bundles the UI. The old build script embeds HTML, CSS, JavaScript and four image/logo assets into a Worker using textual source substitution. A Cloudflare Worker serves same-origin assets and APIs. Three SQL migrations create a Sites-provisioned D1 database. Personal state is a revision-controlled JSON document keyed by platform visitor identity; public discovery has separate relational tables. The old preview uses Node's experimental SQLite adapter and an injected mock identity with an in-memory database.

## Feature inventory

| Area | Existing behavior | Migration treatment |
| --- | --- | --- |
| Overview | Personal greeting, saved/submitted counts, responses, upcoming confirmed interviews, activity, six recent applications | Preserve |
| Branding | Dark orbital-arrow identity, local landscape images, crossfade/pause/scene controls, reduced-motion handling | Preserve |
| Navigation | Overview, Wellfound, GitHub, LinkedIn, Inbox, Briefing, Accounts, Profile | Preserve; add execution history |
| Wellfound | Eight fixed public searches, pagination (60 pages/search), six-page resumable batches, leases, two-hour TTL, recency and internship/location/search filters, coverage/errors, checked outbound links | Reuse collector with compliant bounded network transport; move refresh out of browser reads |
| GitHub | Six fixed public files, JSON/HTML/Markdown parsers, ETags, deduplication/attribution, source failures, active/closed snapshots, technical/India/remote/degree/year/season filters | Preserve |
| Queues | Separate saved leads and submitted applications, source/status/text filters, track public listings, manual add/edit | Preserve |
| Application records | Status transitions, evidence before applied, explicit timezone before interview, original employer link | Preserve |
| Notes | Template from verified name, summary, projects, availability and portfolio; clipboard copy | Preserve; not an existing AI integration |
| Imports | Wellfound links, JSON, pasted/saved HTML/text and `.json/.eml/.txt` text files, duplicates and row errors | Preserve; add validated whole-workspace migration import |
| Profile | Name, education, graduation, roles, skills, locations, availability, stipend, projects, summary, portfolio | Preserve |
| Inbox | Source message links, factual summaries, category/search filters, review flag, manual application matching | Preserve |
| Account sync | Authenticated context/deduplication and atomic ingest, message IDs, chronology guards, explicit interview validation | Reuse contracts; replace ChatGPT Gmail reader with optional direct read-only Google OAuth/API |
| Briefing | IST daily Markdown report, counts, activity, interviews, pending leads, inbox actions, download | Preserve; generate saved daily snapshots in cloud |
| Export | Signed-in JSON export of personal state | Preserve; do not transfer records merely by identity change |
| Public preview | Public feeds and empty personal state; private reports/exports/writes require authentication | Preserve application authorization; optional Access perimeter can make whole site private |
| MCP | Six collector/account tools authenticated by Sites identity header | Retain compatible tools with independently verified Access identity; remove platform trust |
| Responsive/accessibility | Existing mobile breakpoints, semantic controls, dialogs, labels, status messages, reduced motion, strict same-origin CSP | Preserve and verify new controls |
| LinkedIn/calendar | LinkedIn manual queue; calendar integration absent | Preserve honest limits |

## Sources, assets and integrations

Wellfound public role/location searches cover software, ML, AI, frontend and backend in India and software/ML/AI remote. Data comes from public Next.js page data with source IDs, slugs, dates, locations, compensation and pagination. Blocking/layout changes are errors and retain cached records.

GitHub sources: SimplifyJobs/Summer2027-Internships, vanshb03/Summer2027-Internships, Sarthzk/internship-tracker, vishnunandan555/internscan, FresherFlow/India-Jobs-Internships, itjayesh/fresher-jobs-india. Their source/update/discovery dates are not interchangeable with employer posting dates.

`public/` contains a local HTML shell, CSS (responsive breakpoints from 430 to 1550 pixels), an SVG logo, SVG grain and two Unsplash-origin landscape JPEGs. There are no external runtime fonts or frontend service requests beyond the same-origin API and intentionally opened source links. No asset redesign is needed.

`data/` contains ignored public research snapshots and a private account-bootstrap document; it is not a production database and must not be bundled or committed. Historical tarballs are deployment snapshots, not backups of hosted D1. Configuration has no checked-in provider credentials. Package inputs contain only React/React DOM and esbuild. There is no AI model SDK, provider API, prompt runtime, Cloudflare-owned cron, queue or workflow implementation.

## Automation and platform dependencies

The handoff describes separate two-hour Wellfound/GitHub tasks, hourly Gmail sync and a 20:00 Asia/Kolkata briefing. These are ChatGPT account tasks, not application-owned schedules. Browser feeds also initiate refreshes every minute. Wellfound already persists its scan cursor and source coverage; GitHub persists ETags and leases. Gmail reads and decision-making occur externally in ChatGPT, then summaries enter through the authenticated tools.

The original site is live, and browser sign-in exposes the original personal workspace. The connected Sites management tools cannot enumerate the owner's schedules or obtain write credentials in this account. Browser access is not cloud task authorization. No old tasks, hosted records or deployments have been deleted or changed.

## Persistence requirements

Retain `application_state`, `wellfound_jobs`, `wellfound_sync`, `github_sources`, `github_source_jobs`, `github_sync`. Add agent objectives/runs/steps, resource counters, idempotency keys, runtime configuration, OAuth state/encrypted read-only connection tokens, saved briefing snapshots and rate-limit state. Existing private owner IDs cannot be guessed or reused under a different identity system: transfer through the signed-in export/import with validation and explicit user action.

## Weaknesses

- Trusting `oai-authenticated-user-id` outside Sites would allow spoofed identity; replace it before independent deployment.
- Work stops unless browser reads or ChatGPT tasks initiate it. HTTP GETs perform expensive mutations.
- Textual source concatenation is fragile; tests import generated output, so stale builds can hide defects.
- No durable agent execution history, explicit budgets, provider abstraction, direct OAuth, cron or workflow configuration.
- Fetch destinations are largely fixed and redirects rejected, but transport lacks shared robots enforcement, streaming size limits, persisted request rates and uniform logs.
- No reproducible independent deployment, domain configuration, CI, disaster recovery guide or import path for private exports.
- Historical README integration claims are stale. Gmail/LinkedIn/calendar capability labels must remain factual.
- Some source eligibility rules are fixed to this product's 2028/2027 target. Generalizing them is separate work; preserve existing behavior now.

## Proposed migration strategy

Keep one JavaScript/React Worker repository and existing feature contracts. Use Wrangler/esbuild, D1, Cloudflare Access JWT verification and Cloudflare Workflows initiated by Cron Triggers. Workflows supply durable retries/sleeps; D1 exposes run/step history. Separate the agent planner, tool registry, network policy, provider adapters and storage. Use a deterministic status-aware planner by default and optional API model planning with strict tool and spend limits; private email is not sent to a model by default.

Add direct optional Google read-only OAuth/API ingestion and saved cloud briefings. Preserve provider-independent source collection if no AI key is configured. Evaluate but do not require Pages (single Worker serves this static UI), R2 (no existing uploads), KV (D1 suffices), Queues (Workflows already provide durable job initiation/execution), or Durable Objects (existing D1 leases suffice). Add them only for a demonstrated need.

Implement and test incrementally. Prepare separate development/production bindings, generated account-specific deployment configuration and GitHub CI. Do not publish publicly, alter old schedules or delete old data without explicit approval. Actual production OAuth, data transfer, custom-domain HTTPS and cloud execution require the user's Cloudflare/domain/GitHub access and cannot be claimed verified locally.

## Baseline verification

The existing 59 Node tests passed and the old build completed in the preceding restoration work. Tests cover account scoping/ingestion, application classification, source formats, filters, caching, conflicts and failures. They do not prove production scheduling, independent identity, real email API access or domain readiness. The migration will rebuild before all test runs and add independent-runtime integration tests.
