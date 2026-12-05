# Launch deployment and recovery

Status updated 5 December 2026: Cloudflare login is verified. Separate independent production/development D1 databases have been created and initialized with all four migrations. The original Site, its database and tasks remain unchanged. DNS, Access and public deployment are still pending; public deployment requires the user's approval.

Run commands from the application repository: `dashboard/` in the original workspace, repository root after cloning the independent GitHub repository. Use Node 22.13+ and the checked-in lockfile.

## Current next steps

The selected account has no domain zone or Access application yet. Account/database IDs are saved only in ignored local settings and resource-only Wrangler configs in `.local/`. Both cloud databases have four recorded migrations; the new production database has zero personal workspaces. No Worker or cron schedule has been deployed.

In the dashboard, onboard the owned domain on the intended plan, preserve existing DNS records, and follow the assigned nameserver instructions at the registrar. Then enable Zero Trust, choose the intended team name and Free plan if suitable, and create a Self-hosted Access application for the intended hostname with an Allow policy limited to the owner email. Record the team domain and Audience (AUD) tag; these are configuration values, not API secrets. Do not send API keys, OAuth tokens or payment details in chat. Gemini and optional Gmail secrets remain separate deployment gates.

## 1. Prepare the accounts and domain

1. Sign into the intended Cloudflare account at [Cloudflare dashboard](https://dash.cloudflare.com/). The supplied account email is recorded only in ignored local deployment settings.
2. Choose **Add a domain / Add a site**, enter the owned domain, review existing DNS and select the intended plan. Do not purchase a domain or paid plan as part of an automated setup.
3. If the domain is not already active on Cloudflare, change nameservers at its registrar to the exact values Cloudflare supplies. Preserve existing mail/MX/TXT records. Wait for the zone to become Active. Do not replace existing website records without a cutover decision.
4. In **Compute (Workers) → Workers & Pages**, plan an independent Worker. In **Storage & Databases → D1**, create a new database for production and a separate one for any hosted development environment. Record the real account and database IDs; never reuse the old Sites-managed database ID.

## 2. Configure independent sign-in first

1. Open **Zero Trust / Cloudflare One** and select a team name if none exists.
2. In **Access → Applications**, add a **Self-hosted** application for the chosen hostname. Start by protecting the whole hostname so the personal tracker is private.
3. Add an **Allow** policy for your own email, or explicitly intended users. Use email one-time PIN or an identity provider you control. Do not create an Everyone/Bypass policy for private APIs.
4. Record the team domain and application's **Audience (AUD)** tag. The Worker verifies Access's signed JWT, not arbitrary identity headers. Add your email to `adminEmails` for source refresh/pause controls.
5. Keep `workers_dev` and preview URLs disabled in production. Ensure any alternate hostname has the same Access policy or no route. A whole-host Access policy means public preview routes also require sign-in; the application's public preview contract remains available if a carefully scoped public-read policy is added later.

## 3. Configure and validate locally

```powershell
npm ci
npm test
npm run db:local
npm run dev
```

Open the localhost URL Wrangler prints. This is a real local Worker/D1/Workflow runtime with a loopback-only development identity. `npm run preview` is a lighter persistent SQLite preview; it intentionally cannot execute Workflows. Development has no automatic cron schedule. `--test-scheduled` permits explicit local scheduled-handler testing.

Copy `deployment.settings.example.json` to ignored `deployment.settings.json` if it does not exist. Fill in the real account, independent D1, owned domain, Access team/AUD and admin email. Keep the chosen provider/model/prices there. Then:

```powershell
npm run configure:production
npm run check:deploy
npx wrangler deploy --config wrangler.production.json --dry-run
```

The last two commands validate/package without publishing. The production generator refuses missing required fields. For a hosted staging environment, make a separate settings/config file with its own Worker, database, Workflow, Access AUD, hostname and secrets; do not share production data or cron schedules.

## 4. Authenticate and configure secrets

```powershell
npx wrangler login
npx wrangler whoami
```

Complete the official Cloudflare authorization in your browser and confirm the selected account. Do not paste credentials into chat. Wrangler authentication was verified on 5 December 2026 for the intended account. The saved OAuth authorization can manage Workers/D1 and read zones, but Access setup requires dashboard access; Access is not enabled yet. Cloudflare resource creation is not a substitute for approving public deployment.

Enter provider secrets using hidden prompts:

```powershell
npx wrangler secret put AI_API_KEY --config wrangler.production.json
```

For Gmail, also add `GOOGLE_CLIENT_SECRET` and `TOKEN_ENCRYPTION_KEY` in the same way. Do not activate billable services without reviewing their terms and costs. Cloudflare may require an appropriate plan for selected runtime limits; account provisioning must confirm availability rather than assuming it.

## 5. Optional Gmail OAuth setup

1. In [Google Cloud Console](https://console.cloud.google.com/), select/create your own project and enable **Gmail API**.
2. Configure **Google Auth Platform / OAuth consent**, audience and your test users as applicable.
3. Create an OAuth **Web application** client. Register exactly `<APP_ORIGIN>/auth/gmail/callback` as an authorized redirect URI.
4. Put the client ID into local deployment settings and the secret into the Worker secret store. Add the encryption secret described in `ENVIRONMENT_VARIABLES.md`.
5. Review Google's requirements for restricted Gmail read scopes and Testing-mode token expiration. Personal testing and a generally available production OAuth application have different verification requirements.
6. After deployment and Access sign-in, open **Accounts → Connect read-only Gmail**. Verify the Google mailbox before granting access. Run **Automation → Check connected Gmail** and verify the imported counts and original message links. Imported historical mail is not proof of a live connection.

## 6. Deploy only after approval

Before the first publish, review the generated config, Access policy, provider model/cost settings and target hostname. Apply schema to the new database, then deploy:

```powershell
npx wrangler d1 migrations apply DB --remote --config wrangler.production.json
npm run deploy:production
```

Do not run those commands against the old Sites resources. The generated configuration includes the custom-domain route and Cron Triggers. A Custom Domain can also be added through **Workers & Pages → Worker → Settings → Domains & Routes → Add → Custom Domain**. Enter the owned hostname, then confirm it after approval. Cloudflare provisions the required DNS/certificate; check for conflicting existing CNAME records and do not delete them without authorization. [Official custom-domain instructions](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).

Production schedules are stored in configuration: discovery `0 */2 * * *` (every two hours UTC), connected Gmail `0 * * * *`, briefing `30 14 * * *` (20:00 Asia/Kolkata). Cron starts durable instances; source work runs in Workflows. Check **Worker → Settings → Trigger Events / Cron Triggers**, and **Workflows → selected workflow → Instances**. Allow Cloudflare's trigger propagation time before diagnosing a newly saved schedule as broken.

## 7. Import the old private workspace

While signed into the original Site, open Profile and **Export tracker**. Keep that file private. In the independently authenticated empty Launch workspace, open Accounts, choose the JSON export and **Import into empty workspace**. Validate the displayed application/inbox counts, original dates, statuses and evidence. An import cannot overwrite a nonempty workspace. Direct copying of the old owner key is unsupported. Public listings can be recollected.

Keep the old Site and tasks until the new application passes verification. Pausing old schedules, removing old hosting or deleting data requires separate explicit approval.

## 8. GitHub and reproducible updates

The target GitHub repository was inspected and initially contained only a README. A separate local checkout is prepared to preserve the old Site Git history. No remote branch is overwritten. Exclude `.local`, `.wrangler`, data exports, secrets, legacy deployment archives and the old `.openai` configuration from the independent repository.

CI runs lockfile installation, tests and a Wrangler dry run for pushes/PRs. A manual production workflow uses a protected GitHub **production** environment and `workflow_dispatch`; configure environment secrets `CLOUDFLARE_API_TOKEN` and `LAUNCH_DEPLOYMENT_SETTINGS` (JSON matching the settings template). Use a scoped Cloudflare token authorized for the selected Worker, D1, Workflows and zone; never give repository collaborators a global API key. Runtime Gemini/Gmail secrets remain in Cloudflare, not in the build artifact. The production environment should require a human reviewer.

Alternatively use **Worker → Settings → Build** to connect GitHub and configure install/build/deploy commands and branch rules. Choose one production publishing mechanism, and keep production deployment gated. Do not enable push-to-production until the user approves that behavior. [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

## 9. Verify and monitor

- Run `npm run verify:production -- https://<owned-hostname>` for HTTPS reachability. An Access redirect still requires authenticated browser checks.
- Verify your signed-in private records and sign-in isolation using another intended account. Spoofed identity headers must not grant access.
- In Automation, start discovery, inspect completed steps, checked times, counts and honest partial/error coverage. Confirm original source URLs and no automatic application submission.
- Verify one real Gemini selection with the configured key. Adapter mocks are not a live provider check.
- Verify read-only Gmail, deduplication and mailbox identity separately. No send/label permissions should exist.
- Prepare a briefing and check the saved `daily_reports` row and execution history.
- Observe a scheduled instance while the browser and local dev server are closed. Confirm D1 results persist and a later instance resumes a partial scan.
- Inspect **Worker → Observability / Logs**, **Workflows → Instances** and scoped D1 run/step records. Use `npx wrangler tail --config wrangler.production.json` for live operational events. Do not enable logging of OAuth callback query strings, authorization headers or provider response bodies.
- Check desktop/mobile layout and keyboard controls. Verify the custom domain's valid certificate and Access policy on every alternate hostname.

These production gates are not fulfilled by a local test or successful build. Do not declare the migration complete until all relevant live checks pass.

## 10. Backup, rollback and recovery

D1 [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) is automatic on production-backend databases; retention depends on the plan. Before schema or bulk-data changes, record a bookmark with `npx wrangler d1 time-travel info <database-name>` and export to a private, ignored backup path:

```powershell
npx wrangler d1 export DB --remote --config wrangler.production.json --output backups/launch-before-change.sql
```

Keep encrypted offline copies and the encryption key separately. SQL exports contain private records and encrypted tokens; never commit them. Restoring changes data and requires approval. Prefer restoring an export into a separate recovery database and validating counts before switching the Worker binding. Time Travel restore to an approved bookmark is an alternative; record the current bookmark first. Code rollback via Wrangler does not undo SQL migrations.

To recover agent work, inspect the run and Workflow instance first. Successful D1 tool checkpoints avoid duplicate effects on step retries; source TTLs/leases and stable listing/message IDs make a new authorized run safe. Workflows have platform retention limits; after an unrecoverable instance, start a new run to continue persisted source cursors. Pause new initiations in Automation during maintenance. D1 failure or token decryption failure must surface as an error, not an empty successful mailbox.
