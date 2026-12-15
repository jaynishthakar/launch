# Migration validation

Updated 7 December 2026: the application Worker is live on its standard Workers hostname. Public/private-route checks and real cloud source collection pass. The custom domain is active with HTTPS. Private-owner setup and old-data transfer remain pending.

| Check | Result | Scope |
| --- | --- | --- |
| Audit before rewrite | Completed | All existing UI/backend/schema/configuration/assets/documentation areas inventoried |
| Regression/security tests | 121 tests passed | Original 59 plus device unlock/expiry/rotation/logout, Pages request forwarding and production config isolation, free-tier continuation/replay/shared-budget coverage, independent auth, migration, scoping, budgets, retry/checkpoint, cron/event idempotency, network policy, providers, OAuth and Gmail pagination |
| Bundle | Passed | React UI, standalone HTTP test bundle, native Workflow Worker and Pages advanced-mode entrypoint |
| Wrangler dry run | Passed | Worker bindings and native Workflow class accepted; no deployment performed |
| Local D1 migrations | Passed | All five migrations executed in Cloudflare's local runtime |
| Local background Workflow | Passed | Briefing and real GitHub discovery initiated through API and persisted as succeeded; GitHub: six sources, 224 deduplicated roles, seven API calls |
| Local scheduled handler | Passed | Daily cron handler initiated a durable briefing with cron trigger metadata |
| Persistence across restart | Passed | Local profile, two completed run records and saved briefing survived runtime restart |
| Real source smoke check | Passed | Six GitHub formats and one Wellfound search page, nine requests including robots policies |
| Dependency advisories | Clean | Patched esbuild; lockfile installation reported zero vulnerabilities |
| Browser UI/responsive checks | Passed for public discovery | Live navigation and search reduced 223 collected roles to the expected match; desktop/mobile DOM widths had no horizontal overflow. Private views remain pending owner setup |
| Cloudflare authentication | Verified 5 December | Correct intended account; Access setup no longer required |
| Independent cloud D1 | Initialized 5 December | Separate production/development databases; five migrations applied to each; production has zero personal workspaces |
| Public Worker/Workflow | Deployed | Existing `launch` Worker serves UI/API at the standard Workers URL; `launch-agent` and three cron schedules deployed. Pages frontend is also deployed; custom hostname awaits external DNS |
| Real cloud GitHub discovery | Passed | Workflow succeeded; six sources, seven requests, 223 deduplicated roles visible in live UI |
| Live anonymous privacy | Passed | Public UI/assets/feeds/state return 200; exports, connections, automation, run history and saved reports return 401 without a device session |
| Natural cloud cron execution | Not yet observed | Configuration is deployed; initial source collection was started manually in the cloud |
| Pages local service binding | Passed | Real Pages → Worker → D1 requests, profile persistence and successful briefing Workflow with saved report; all three survived runtime restart |
| Production owner access key | Not configured | Public listings work without a key; private records remain locked |
| Custom-domain DNS and HTTPS | Passed | External CNAME confirmed by two public resolvers; Cloudflare verification/certificate Active; HTTP redirects to HTTPS; UI/assets/feeds load on the custom hostname and private routes deny anonymous access |
| Pages production gateway | Passed | Deployed to the confirmed Pages hostname; public endpoints return 200 and private endpoints return 401 anonymously |
| Free-plan request recovery | Passed in the cloud | Original run succeeded across continuation instances: 20 steps, 116 charged API requests; all 112 Wellfound pages scanned, eight sources complete, 2,240 listings and no remaining source errors. Original budgets and cache were preserved |
| Live Gemini request | Not run | No user API key configured; adapters tested with deterministic responses |
| Live Gmail OAuth/mailbox | Not connected | OAuth client/secrets/consent needed; read-only OAuth, 180-day resumable scan, HTML/plain receipt analysis, conservative matching, status chronology, manual corrections, owner isolation and backup round-trip tested with mocks; real mailbox consent still required |
| Private production data transfer | Not performed | Requires fresh old-Site export and independent authenticated workspace |
| GitHub review branch | Published | `cloudflare-migration` pushed to the requested repository; main and the old Site unchanged; independent Worker deployment is live |

## Real source results

The opt-in `scripts/check-sources.mjs` used the same allowlist/robots/spacing/byte-cap transport as the agent. Parser matches before cross-repository deduplication: Simplify 12, Vansh 56, India tracker 31, Internscan 16, FresherFlow 35, Nextknock 79. The first India software-engineering Wellfound page returned 33 listings and pagination indicating 21 pages. This is a bounded integration smoke check, not a full refresh or an employer availability guarantee.

## Remaining acceptance gates

Complete the production checklist in `DEPLOYMENT.md`: owner device key; Gemini secret/model request or explicit rules planner; Google OAuth and verified intended mailbox if enabled; authenticated export/import; mobile/browser inspection; and at least one scheduled cloud instance verified while all local processes are stopped. Keep the original Site and schedules until those gates pass. Public deployment was explicitly authorized on 7 December. The full custom-domain/private-data migration is not declared complete.

## Pages CLI observations

The initial project-create command unexpectedly delegated to a Worker deployment; Cloudflare rejected the local-only database ID and reported nothing deployed. The explicit Pages-only creation command (`--force`) then returned API error 8000000. Read-only API inspection confirmed no Pages projects or Workers exist. No public endpoint or DNS record was created. The confirmed Pages hostname is still unknown; do not add a guessed CNAME.

Wrangler local multi-config development required an ignored prebuilt backend configuration to avoid running the backend build from the Pages directory. The checked-in runner creates that config and shares the normal local D1 persistence directory. Native local APIs, profile readback and a durable saved-briefing Workflow all passed through the actual Pages service binding.

## Deployment updates on 7 December

The GitHub-connected Cloudflare build completed as 100% Ready from `cloudflare-migration`. A minimal Pages project-create payload succeeded after the CLI payload failed. Pages required account selection through the process environment rather than an `account_id` configuration field; the deployment runner now supplies that correctly. Both the standard Worker URL and Pages URL pass read-only public/private-boundary checks. The custom hostname is associated in Pages; the owner added the external CNAME and the custom domain passed HTTPS and API verification.

## Email analyzer — 10 December 2026

Added conservative plain/HTML receipt analysis, automatic application creation, mailbox-bound thread and job-link matching, unique company/role matching, ambiguous-message review, manual corrections, and Email tracker. The default backfill is 180 days with owner-scoped history settings and hourly incremental checks. Each Gmail batch now uses its own bounded Workflow instance, so retry attempts stay below the platform subrequest limit. Scan coverage and last full completion appear in Accounts. Google credentials and real mailbox consent remain pending; mailbox operation is not declared active.

Validation: 105 tests passed, production Worker dry-run passed, Pages bundle check passed, and Windows setup-helper syntax checked. The browser could not reach the isolated local preview; private-screen visual inspection remains pending. Public deployment/reachability is verified separately after publishing.

Deployed 10 December 2026: Worker version `f162082f-266b-4845-ac88-552d6350258e`, source commit `e20f2e3`. [GitHub validation](https://github.com/jaynishthakar/launch/actions/runs/48543966303) passed. The custom-domain bundle contains Email tracker and Scan emails now. Public routes returned 200; personal exports, connections, Gmail controls, automation/history and saved reports denied anonymous requests with 401. Existing discovery, hourly Gmail and daily briefing triggers remain deployed. No Google/owner/encryption secrets were installed during feature deployment, so real email collection is still pending setup and consent.

## Gmail connection diagnostics — 14 December 2026

The owner/device key and all three Google/encryption secrets are installed. A connection attempt failed behind the original catch-all message; no saved Gmail connection was present. The OAuth handler now returns fixed actionable messages and owner-scoped diagnostics for missing cookies, expired state, incorrect origin, invalid encryption configuration, rejected Google credentials, disabled Gmail API, missing scope, and Personal-mode account mismatch. Provider response bodies, authorization codes, cookies, account details and keys are excluded from diagnostic storage/logs. State validation, PKCE, single-use requests, read-only permission and encrypted owner-bound refresh tokens are retained. The encryption key and origin are validated before redirecting to Google. 111 tests pass, including new callback and diagnostic privacy regressions. A fresh user-consented connection is needed to identify the original Google-side failure and verify live mailbox operation.

## Confirmed Gmail transport fix — 14 December 2026

Reproduced the connection failure in workerd using the deployed 2026-12-04 compatibility date: `redirect: error` throws an immediate TypeError because `fetch_redirect_error` was not enabled; no Google request is sent. Added that explicit flag to the base Worker config, inherited by production generation. The original strict redirect rejection remains enabled. With the flag, the same runtime reaches Google's real token service and receives the expected HTTP 400 for dummy credentials. Three network-isolated workerd regressions verify token POST/profile GET success, refusal to forward credentials to a redirect target, and reproduction of the original pre-network failure without the flag. Full suite: 114 tests. The existing Node callback tests still verify state, PKCE, privacy and token encryption. Real mailbox connection still requires a fresh user consent flow; refreshing the consumed callback correctly yields oauth_expired.

## Inbox dismissal — 15 December 2026

Inbox now offers Dismiss from tracker and a Dismissed folder with Restore to inbox. Dismissed provider IDs remain known to Gmail sync, so a history rescan does not fetch/re-import them. Dismissed messages are excluded from matching/status reconciliation, unmatched counts, linked-email counts and the digest reply section. Existing application records and original Gmail messages are retained. Export/import preserves the dismissal timestamp. No schema migration or mailbox-write scope is needed. Validation: 121 tests passed, including dismissal/restore persistence, duplicate suppression, discarded thread anchors, Gmail GET-only scanning, owner/CSRF controls, backup round-trip and rendered default-inbox visibility.
