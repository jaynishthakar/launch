# Migration validation

Local checks performed on 4 December 2026; cloud resource preflight updated 5 December 2026. No application deployment has been published.

| Check | Result | Scope |
| --- | --- | --- |
| Audit before rewrite | Completed | All existing UI/backend/schema/configuration/assets/documentation areas inventoried |
| Regression/security tests | 88 tests passed | Original 59 plus device unlock/expiry/rotation/logout, Pages request forwarding and production config isolation, independent auth, migration, scoping, budgets, retry/checkpoint, cron/event idempotency, network policy, providers, OAuth and Gmail pagination |
| Bundle | Passed | React UI, standalone HTTP test bundle, native Workflow Worker and Pages advanced-mode entrypoint |
| Wrangler dry run | Passed | Worker bindings and native Workflow class accepted; no deployment performed |
| Local D1 migrations | Passed | All five migrations executed in Cloudflare's local runtime |
| Local background Workflow | Passed | Briefing and real GitHub discovery initiated through API and persisted as succeeded; GitHub: six sources, 224 deduplicated roles, seven API calls |
| Local scheduled handler | Passed | Daily cron handler initiated a durable briefing with cron trigger metadata |
| Persistence across restart | Passed | Local profile, two completed run records and saved briefing survived runtime restart |
| Real source smoke check | Passed | Six GitHub formats and one Wellfound search page, nine requests including robots policies |
| Dependency advisories | Clean | Patched esbuild; lockfile installation reported zero vulnerabilities |
| Browser UI/mobile visual QA | Unverified | Browser tool failed with expired continuation even after one reset; no browser installation or substitute control path used |
| Cloudflare authentication | Verified 5 December | Correct intended account; Access setup no longer required |
| Independent cloud D1 | Initialized 5 December | Separate production/development databases; five migrations applied to each; production has zero personal workspaces |
| Pages/private Worker/Workflow | Not deployed | Pages-only project creation returned Cloudflare error 8000000; API readback found zero Pages projects and zero Workers |
| Pages local service binding | Passed | Real Pages → Worker → D1 requests, profile persistence and successful briefing Workflow with saved report; all three survived runtime restart |
| Production owner access key | Not configured | Public listings work without a key; private records remain locked |
| Custom-domain DNS and HTTPS | Not configured/verified | Use existing external DNS with Pages subdomain CNAME after confirmed project and approved deployment |
| Live Gemini request | Not run | No user API key configured; adapters tested with deterministic responses |
| Live Gmail OAuth/mailbox | Not connected | OAuth client/secrets/consent needed; direct read-only protocol and dedup tested with mocks |
| Private production data transfer | Not performed | Requires fresh old-Site export and independent authenticated workspace |
| GitHub review branch | Published | `cloudflare-migration` pushed to the requested repository; main and the live website unchanged |

## Real source results

The opt-in `scripts/check-sources.mjs` used the same allowlist/robots/spacing/byte-cap transport as the agent. Parser matches before cross-repository deduplication: Simplify 12, Vansh 56, India tracker 31, Internscan 16, FresherFlow 35, Nextknock 79. The first India software-engineering Wellfound page returned 33 listings and pagination indicating 21 pages. This is a bounded integration smoke check, not a full refresh or an employer availability guarantee.

## Remaining acceptance gates

Complete the production checklist in `DEPLOYMENT.md`: resolve Pages project creation; owner device key; Gemini secret/model request or explicit rules planner; Google OAuth and verified intended mailbox if enabled; explicit public deployment approval; domain/certificate validation; authenticated export/import; mobile/browser inspection; and at least one scheduled cloud instance verified while all local processes are stopped. Keep the original Site and schedules until those gates pass. The migration is not declared production complete.

## Pages CLI observations

The initial project-create command unexpectedly delegated to a Worker deployment; Cloudflare rejected the local-only database ID and reported nothing deployed. The explicit Pages-only creation command (`--force`) then returned API error 8000000. Read-only API inspection confirmed no Pages projects or Workers exist. No public endpoint or DNS record was created. The confirmed Pages hostname is still unknown; do not add a guessed CNAME.

Wrangler local multi-config development required an ignored prebuilt backend configuration to avoid running the backend build from the Pages directory. The checked-in runner creates that config and shares the normal local D1 persistence directory. Native local APIs, profile readback and a durable saved-briefing Workflow all passed through the actual Pages service binding.
