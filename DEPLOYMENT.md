# Launch deployment and recovery

Status updated 7 December 2026: Launch is deployed at its standard Cloudflare Workers hostname. Independent production/development D1 databases have all five migrations. Public listings need no sign-in. GitHub discovery collected 223 roles from six successful sources; Wellfound discovery completed all eight sources and 112 pages, collecting 2,240 listings. The recovered run succeeded across bounded continuation instances using the original global budgets. Discovery, connected-Gmail and daily-briefing schedules are deployed; a naturally scheduled instance has not yet been observed. Private owner-key setup, old-data import and optional Gemini/Gmail remain pending. Existing DNS and the old Site are unchanged. Pages project creation was recovered using the minimal API payload, omitting the optional deployment configuration. The Pages frontend is deployed and verified. The custom domain is active with HTTPS; public DNS resolves the CNAME correctly through both Cloudflare and Google resolvers. The public Worker hostname remains available.

Use Node 22.13+ and the checked-in lockfile. Run commands from the independent repository root.

A standard Workers hostname can bring the application online while Pages creation is unresolved. Set `workersDev: true` explicitly and use the confirmed Worker HTTPS hostname as `domain`; the Worker then serves the existing UI and API directly, with private routes still protected by device sessions. The default remains a private backend (`workersDev: false`) for Pages service binding. This does not configure the custom domain or change external DNS.

## 1. Keep existing DNS and prepare Pages

Use an application subdomain such as `launch.<owned-domain>`. Pages supports an external DNS CNAME for a subdomain; an apex Pages domain requires Cloudflare nameservers. Do not continue the domain-zone activation or change nameservers for this setup. Keep existing records, including other websites, mail and verification records.

1. Open [Cloudflare Workers & Pages](https://dash.cloudflare.com/) in the intended account.
2. Open **Create application → Pages**. Prepare a Direct Upload project. Do not upload or publish an application until approved. If the dashboard requires deployment to continue, stop at that step and report the options shown.
3. The proposed project name is in ignored deployment settings. The actual project name and assigned `*.pages.dev` hostname must be confirmed before constructing the DNS target. The failed CLI request reserved nothing. The later minimal API request confirmed the assigned hostname: `launch-jaynishthakar.pages.dev`.
4. The CLI's `pages project create` now automatically delegates some new projects to Workers and can attempt deployment. For this architecture, use its verified Pages-only creation mode: `npx wrangler pages project create <project-name> --production-branch main --force`. Here `--force` bypasses delegation; it does not overwrite a project. Do not retry the known error unchanged. The minimal documented API request with only `{name, production_branch}` succeeded; the CLI request had also supplied optional deployment configuration.

Pages hosts the public entrypoint; a service binding forwards requests to a Worker with no public routes, workers.dev or preview URLs. The backend retains D1, Workflows and Cron. [External-DNS custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/), [service bindings](https://developers.cloudflare.com/pages/functions/bindings/).

## 2. Validate and configure

```powershell
npm ci
npm test
npm run db:local
npm run dev:pages
```

Open `http://127.0.0.1:8767`. This uses the real local Pages/Worker/D1/Workflow runtime with a loopback-only development identity and persistent local data. Build again after source changes; the Pages runner uses prebuilt backend code to avoid Wrangler's multi-config build-directory issue. `npm run dev` runs only the backend at port 8766; stop it before starting the complete Pages runtime. `npm run preview` is a lightweight persistent SQLite preview without Workflow execution. Local development has no automatic cron.

Copy `deployment.settings.example.json` to ignored `deployment.settings.json` if needed. Set the account, independent D1, Worker and Pages project names, application subdomain and owner email. The owner email is a configuration label, not Google sign-in. Set provider/model/prices deliberately. Then run:

```powershell
npm run configure:production
npm run check:deploy
npm run check:pages
npx wrangler deploy --config wrangler.production.json --dry-run
```

The generator writes the private backend config and `.local/pages-production/wrangler.jsonc`. Pages requires a standard-named config in its working directory; `scripts/pages.mjs` supplies that directory. The Pages config contains only account/project metadata and a service binding, with no provider or owner secrets. Validation does not publish.

## 3. Personal access and secrets

No Google sign-in or Cloudflare Access setup is required. Anyone with the URL can browse public listings. Applications, profile, email summaries, exports and administrative controls remain private because a personal domain is still publicly reachable.

For private features, generate a random 32–256 character owner key in a password manager. Configure it as a backend secret, never a Pages variable, repository file, command argument or chat message. Enter it once at **Unlock this device** on the deployed HTTPS site. The HttpOnly secure session lasts up to 90 days. **Lock device** revokes that session; rotating the owner key revokes all sessions. No key is stored in browser local storage. Without this optional private-access configuration, the public site still operates and unlocking reports that setup is incomplete.

Wrangler's `secret put` can offer to create/upload a Worker when it does not exist yet. Do not accept that before public deployment approval. After approval, add secrets through the Worker dashboard or Wrangler's hidden prompt as part of the approved release:

```powershell
npx wrangler secret put OWNER_ACCESS_KEY --config wrangler.production.json
npx wrangler secret put AI_API_KEY --config wrangler.production.json
```

Gemini is the chosen model adapter, but no real key/request is configured yet. Discovery also supports the explicit `rules` planner without model fees. Choose that setting before deploying without a Gemini key; a configured model with a missing key reports failure and does not silently fall back. Review model availability, prices and platform plan requirements before activation; never enable paid billing without approval.

## 4. Optional Gmail consent

Gmail setup is separate from browsing or device unlocking. See [GMAIL_SETUP.md](GMAIL_SETUP.md) for the current setup helper and analyzer behavior. Skip it if email syncing is not wanted.

1. In [Google Cloud Console](https://console.cloud.google.com/), enable Gmail API and configure the consent audience/test users.
2. Create an OAuth Web application client with redirect URI exactly `<APP_ORIGIN>/auth/gmail/callback`.
3. Add `GOOGLE_CLIENT_ID` to deployment settings and backend secrets `GOOGLE_CLIENT_SECRET` and `TOKEN_ENCRYPTION_KEY`. The encryption key is random 32 bytes encoded base64url; preserve it securely for recovery.
4. Review Google's restricted-scope verification and Testing-mode refresh-token expiration requirements. Do not promise unattended mail sync until these are resolved for the intended account.
5. On the deployed custom hostname, unlock the device, open **Accounts → Connect read-only Gmail**, verify the mailbox, and grant consent. Only `gmail.readonly` is requested. Run a check and verify evidence, counts and links. No mail is sent or relabeled.

## 5. Publish only after approval

Review the generated configs, confirmed Pages project and target hostname, selected provider, secrets and plan before requesting approval. New databases are independent of old Sites resources. Apply additive schema and deploy the backend followed by Pages:

```powershell
npx wrangler d1 migrations apply DB --remote --config wrangler.production.json
npm run deploy:production
```

The backend has no public route. Its Cron Triggers can start immediately after backend deployment, so select a working model configuration first. Keep automation paused in D1 during secret setup if needed. The Pages project must already exist, or Wrangler may attempt to create/delegate it. The deploy runner must not be used to reserve a project before approval.

After approved publication:

1. Open **Workers & Pages → your Pages project → Custom domains → Set up a custom domain**.
2. Enter the application subdomain. Associate it in Pages before editing external DNS; a CNAME alone can cause a 522 error.
3. In the EXISTING DNS provider, add one CNAME. Name is the application label, e.g. `launch`; Target is the exact assigned Pages hostname, without `https://` or a path; TTL Auto/default. Some providers need the full hostname instead of the label. Do not guess the Pages target.
4. Leave nameservers and other records unchanged. Wait for Pages to show domain/certificate Active, then verify HTTPS.

## 6. Automatic jobs and data transfer

Backend schedules are deployment configuration:

| Operation | Cron in UTC | Behavior |
| --- | --- | --- |
| Public discovery | `0 */2 * * *` | Every two hours; durable source collection |
| Gmail | `0 * * * *` | Hourly, connected mailboxes only |
| Saved briefing | `30 14 * * *` | Daily at 20:00 Asia/Kolkata |

The browser, local computer and ChatGPT are not triggers. Inspect **Worker → Settings → Trigger Events / Cron Triggers** and **Workflows → selected workflow → Instances**. Allow trigger propagation time. Automation pause prevents new scheduled initiations; inspect existing instances separately.

Export the private tracker from the old signed-in Site. Keep the export private. Unlock the independent workspace, open Accounts and import into the EMPTY workspace. Verify record counts, original dates, statuses, notes, evidence and inbox chronology. Imports cannot replace a nonempty workspace. Public listings can be recollected. Keep the old Site, data and scheduled tasks until all production gates pass; retirement requires separate approval.

## 7. GitHub and updates

Cloudflare now uses `cloudflare-migration` as its production build branch. The build commands, production settings variable and root directory have been saved in the dashboard; automatic preview-branch builds are disabled. The migration source remains on that separate branch. CI installs the lockfile, runs tests and validates both bundles. Production publishing uses manual `workflow_dispatch` and a protected GitHub `production` environment with a human reviewer. Configure `CLOUDFLARE_API_TOKEN` and `LAUNCH_DEPLOYMENT_SETTINGS`; scope the token to the intended Pages, Worker, D1 and Workflow resources. Runtime owner/model/Gmail secrets remain only in the backend's secret store.

Do not enable automatic production publication on push without approval. Keep generated configs, `.local`, `.wrangler`, data exports, credentials and old `.openai` hosting files out of Git. Use separate Worker, Pages project, D1, Workflow and hostname for hosted staging; do not bind a preview to production private data.

### Cloudflare GitHub-connected Worker builds

A repository connection does not select the migration branch or production configuration automatically. The current application code is on `cloudflare-migration`; `main` contains only a README. Building `main` produces the reported "Could not detect a directory containing static files" error. An incorrect root directory can produce the same symptom.

For the connected backend Worker, configure **Settings → Builds**:

| Setting | Value |
| --- | --- |
| Repository | The Launch GitHub repository |
| Production branch | `cloudflare-migration` until an approved merge |
| Root directory | Repository root (`/`), not the local checkout folder name |
| Build command | `npm run configure:production && npm run build` |
| Deploy command | `npx wrangler deploy --config wrangler.production.json` |
| Build variable | `LAUNCH_DEPLOYMENT_SETTINGS`, the JSON settings object |

The build variable can contain account/database IDs, owned hostname, project names, owner email and provider selection. It must not contain API keys or owner access keys. `workerName` must exactly match the connected Worker (currently `launch`). The configuration generator accepts this variable directly and falls back to the ignored settings file only for local development. The default `npx wrangler deploy` reads the local-development config and its nondeployable database placeholder; do not use it for production.

Apply D1 migrations and configure required runtime secrets before retrying a production build. Gemini requires its backend `AI_API_KEY`; `rules` is the explicit option for deployment without a model key. Runtime secrets go under the Worker's Variables and Secrets, not in the settings JSON or Git. A deployment also activates its configured cron schedules. Use a validation-only deploy command (`npx wrangler deploy --config wrangler.production.json --dry-run`) while reviewing settings and until publication is approved. Changing the production branch can start a build; set validation-only mode first.

This Git connection deploys the backend only. The public Pages frontend is now bound to that backend. The custom domain is configured using the existing external DNS provider. Backend UI/API updates take effect through the Pages service binding; redeploy Pages when its gateway or binding changes. Do not connect a Pages preview to the production private backend. Choose either these Cloudflare backend builds or the protected GitHub release workflow as the long-term backend publishing mechanism; avoid two competing automatic deployers.

## 8. Verify and monitor

- Run `npm run verify:production -- https://<application-subdomain>` for public reachability and anonymous private-route denial.
- Browse with a clean browser: listings should load without sign-in, private exports and controls must remain unavailable.
- Unlock, import data and verify persistence. Lock, verify access is removed, then unlock again. Check mobile/desktop layout and keyboard controls.
- Run discovery and inspect source timestamps, tool steps, counts, partial/error coverage and original source links.
- Verify one live Gemini decision if configured. Adapter mocks are not a live request check. Verify Gmail separately if enabled.
- Save a briefing and check execution history and the saved report.
- Observe a scheduled cloud instance while browsers and local processes are closed; verify a later instance continues persisted source cursors.
- Inspect **Worker → Observability / Logs**, **Workflows → Instances** and D1 run/step records. `npx wrangler tail --config wrangler.production.json` follows selected operational logs. Never log authorization headers, owner keys, mail bodies or OAuth callback query strings.

A successful local build does not fulfill production verification. Browser/mobile visual QA remains unverified because the browser tool failed.

## 9. Backup and recovery

Before production schema/bulk changes, obtain a [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) bookmark and export into an ignored private path:

```powershell
npx wrangler d1 time-travel info <database-name>
npx wrangler d1 export DB --remote --config wrangler.production.json --output backups/launch-before-change.sql
```

Retention depends on plan. Keep encrypted offline copies and the Gmail encryption key separately. Backups contain private data; never commit them. Restoration needs approval. Prefer restoring into a separate database, validating counts, then changing the binding. Code rollback does not undo SQL: recover the backend with Wrangler deployments/rollback and the Pages deployment through its dashboard, checking compatibility with the retained schema.

For stuck work, inspect the Workflow instance and D1 run before retrying. Successful checkpoints, source leases/TTLs and stable source/message IDs prevent duplicate effects. After an unrecoverable instance, a new authorized run can continue stored source cursors. Missing storage or failed token decryption must remain visible errors.

## Free-plan scan recovery

Cloudflare Free limits a Workflow instance to 50 external requests across all steps, rather than resetting the allowance at each checkpoint. The first full Wellfound cloud scan retained 1,010 listings and 49 successful pages before exposing that platform limit. The runtime now hands off after 24 charged requests into deterministic continuation instances, keeping the same D1 run, step sequence, time ceiling and global budgets. Recovery preserved the source cursor and all listings, backed up the old public operational state, and cleared only the three platform-quota source errors before resuming. Existing step history is retained. Gmail batches now use one page of ten messages per Workflow instance, preserving their query and cursor across continuations. A worst-case batch costs 14 external requests, so all three attempts fit below the 50-request instance limit. Each original run retains its time, request and step budgets; any remaining cursor resumes on the next hourly run.

## Verified custom hostname

On 7 December 2026, the external CNAME was confirmed, Cloudflare DNS verification and certificate validation reached Active, HTTP redirected to HTTPS, and the custom hostname served UI/assets/feeds successfully. Anonymous private routes returned 401. The local deployment settings and Cloudflare Git build variable use the custom hostname as the application origin. Nameservers and the existing unrelated website record were preserved.

## Runtime compatibility for Google OAuth

The Worker uses `redirect: error` to prevent credential-bearing requests from following redirects. With the pinned compatibility date 2026-12-04, Cloudflare requires the explicit `fetch_redirect_error` flag. Without it, Google token exchange fails before a network request is made. Keep that flag in the base config and regenerated production config; production generation and workerd tests cover it. Cloudflare documents the gate in its [redirect-mode changelog](https://developers.cloudflare.com/changelog/post/2026-11-28-fetch-redirect-error/). The Pages gateway does not make these credential-bearing Google requests.
