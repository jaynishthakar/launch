# Independent Launch migration plan

## Milestones

1. Audit complete: `PROJECT_AUDIT.md` captures the original product and risks before implementation.
2. Independent runtime: retain React/Worker/D1 contracts; replace platform-header authentication with owner device sessions; introduce reproducible bundling, persistent local preview and safe owner-scoped export import.
3. Cloud agent: status-aware tool selection, optional model adapters, bounded egress, robots policy, persistent runs/steps/usage, recoverable Workflows, Cron initiation and an execution-history UI.
4. Account autonomy: direct optional Gmail read-only OAuth/API, encrypted credentials, conservative evidence-backed inbox import and scheduled saved briefings.
5. Verification and handoff: original regression tests, new security/recovery/budget/scheduling tests, Wrangler dry-run/local runtime and browser checks; operational documentation and CI.
6. Production cutover (requires user configuration and approval): create independent resources, configure identity/OAuth/secrets, import authenticated export, run real source checks, publish to chosen domain, verify HTTPS/background persistence, then separately retire old tasks if authorized.

## Decisions

- Pages forwards the original same-origin UI/API requests to a private Worker through a service binding. Pages permits a custom application subdomain with the existing DNS provider.
- D1 retains public catalogs and private application documents, with additive migration tables for operations and account connections.
- Workflows provides durable retry/checkpoint/sleep boundaries. Cron handlers initiate instances; they do not scrape inside the scheduling event.
- No new R2/KV/Queues/Durable Objects are justified by current features. R2 can be added for future actual file uploads or archived backups.
- Public listings work without sign-in. Private owner records and administrative operations use one-time device unlock with a backend secret, hashed revocable sessions and a secure cookie. Google consent is optional for Gmail access only.
- Default agent planning is deterministic, selecting currently eligible source tools and continuing incomplete scans. API model planning is optional, constrained to the same registry, and uses explicit token/cost configuration.
- Direct Gmail uses Google OAuth with `gmail.readonly`; no send/label/delete scopes. OAuth credentials live in Worker secrets and encrypted D1 connection records.
- Preserve source/UI identity and manual submission safeguards. New operational controls belong in a focused Automation view.

## Cutover and rollback

Keep the old Site untouched until the independent deployment is validated. Download a fresh private tracker export from the old signed-in dashboard and import into an empty independent workspace. Existing private D1 is neither accessible from source nor silently migrated. Public catalogs can be recollected. Validate record counts, source links, application timestamps and inbox chronology.

Use separate development and production D1 databases. Apply additive migrations before deployment. Save D1 exports and use Time Travel before changes to production. Roll back Worker code using Wrangler deployments/rollback; never assume code rollback reverses SQL. Database restoration and retiring old schedules require explicit approval. Track any remaining production gates in `DEPLOYMENT.md`.

## Current milestone status

Audit, independent runtime, agent/automation and optional direct account integration code are implemented. Local tests, Cloudflare packaging, local D1/Workflow/Cron execution and real public source checks pass. Browser/mobile visual QA is blocked by the browser tool. Independent cloud databases are initialized. Pages project creation failed with Cloudflare error 8000000; no Pages project or Worker was published. Gemini/owner secrets, optional live Gmail OAuth, data transfer and public domain deployment remain pending. The migration is published to a separate GitHub review branch. See VALIDATION.md for exact evidence and limits.
