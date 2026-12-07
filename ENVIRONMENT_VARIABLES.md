# Environment variables

Never put real secrets in this document, Git, browser JavaScript, URLs or shell command arguments. Use `npx wrangler secret put NAME --config wrangler.production.json` and enter the value at the hidden prompt, or Cloudflare Worker Settings → Variables and Secrets → Add → Secret. Keep `.dev.vars`, `deployment.settings.json` and generated `wrangler.production.json` ignored.

## Required production configuration

| Name | Purpose | Secret? |
| --- | --- | --- |
| `ENVIRONMENT` | `production`; local configuration uses `development` | No |
| `APP_ORIGIN` | Owned HTTPS origin without path; used for OAuth | No |
| `AUTH_MODE` | `device` for the personal deployment | No |
| `OWNER_ACCESS_KEY` | Password-manager-generated random access key, 32–256 characters; required for private workspace only | Yes |
| `ADMIN_EMAILS` | Owner email label; the first address identifies the personal owner, without Google login | No |
| `DB` | Wrangler D1 binding; not an environment secret | Binding |
| `AGENT_WORKFLOW` | Backend Workflow binding to `LaunchAgentWorkflow` | Binding |
| `BACKEND` | Pages service binding to the private Worker; no secrets in Pages | Binding |

The production configuration generator reads the JSON build variable `LAUNCH_DEPLOYMENT_SETTINGS`, falling back to local `deployment.settings.json` when the variable is absent. These contain only non-secret settings and bindings. The template contains no account ID, domain or credentials. The local settings contain the selected application subdomain, independent account/database IDs, proposed Pages project name and Gemini configuration. The Pages project is deployed, and the custom application hostname is active with HTTPS. Job collection currently uses the explicit rules planner; the Gemini adapter is available but its key is not configured. The Pages config is generated at `.local/pages-production/wrangler.jsonc`; it contains only account/project metadata and the service binding.

Generate the owner access key in a password manager and enter it through Wrangler's hidden secret prompt or the Worker dashboard. Never paste it in chat or save it in deployment settings. Without it, public listings still work and private unlocking returns a setup error. Changing this secret revokes all device sessions; **Lock device** revokes only the current session. No Google or Cloudflare Access account is required to browse.

## AI inference

| Name | Purpose |
| --- | --- |
| `AI_PROVIDER` | `rules`, `gemini`, `openai` or `anthropic` |
| `AI_MODEL` | Exact compatible model ID when a model provider is selected |
| `AI_API_KEY` | Secret API key for the selected provider |
| `AI_INPUT_USD_PER_MILLION` | Positive current standard text input price used for reservations |
| `AI_OUTPUT_USD_PER_MILLION` | Positive current text output/thinking price used for reservations |

Selected initial Gemini configuration: `gemini-3.1-flash-lite`, text input 0.25 and output 1.50 USD per million tokens, verified against [Google's pricing page](https://aistudio.google.com/docs/pricing#gemini-3.1-flash-lite) on 4 December 2026. Recheck prices/model availability before activation. This stores a configuration choice, not proof of a working API account. No Gemini key is in the workspace. Do not enable paid billing without reviewing it. ChatGPT subscription fees do not provide API credits for these adapters.

Switch providers by updating these fields, adding the correct `AI_API_KEY` secret and deploying the configuration; orchestration code remains unchanged. Adapters have deterministic contract tests. Real provider verification requires the selected provider's valid key and an approved model request. `rules` works without a key and makes no inference requests. A missing key for a configured model is a reported failure, not a silent fallback.

## Optional read-only Gmail

| Name | Purpose | Secret? |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Web application OAuth client ID | No |
| `GOOGLE_CLIENT_SECRET` | Matching OAuth client secret | Yes |
| `TOKEN_ENCRYPTION_KEY` | Random 32 bytes encoded as base64url; AES-256-GCM key | Yes |

Generate the encryption key using a trusted password manager or OS cryptographic random generator, then enter it directly in the secret prompt. Back it up securely. It must survive deployments and database restores. Deleting or changing it prevents decryption of existing Gmail tokens; reconnect accounts or implement a deliberate key-rotation migration. Refresh tokens are encrypted in D1 and bound to their owner's identity. Short-lived access tokens stay in memory.

Only `gmail.readonly` is requested. OAuth callback: `<APP_ORIGIN>/auth/gmail/callback`. The authorized user grants consent directly to Google. No send/delete/label scopes are requested. A Google OAuth project in Testing can have refresh-token expiry limits; review [Google's OAuth guidance](https://developers.google.com/identity/protocols/oauth2/web-server) and consent/verification requirements before promising unattended production mail sync.

## Budgets and optional events

Ceilings may be reduced with `AGENT_MAX_STEPS`, `AGENT_MAX_API_CALLS`, `AGENT_MAX_RETRIES`, `AGENT_MAX_DURATION_MS`, `AGENT_MAX_TOKENS`, `AGENT_MAX_COST_MICROUSD`. Defaults: 100, 700, 2, 6,600,000 ms, 50,000 tokens, 100,000 micro-USD. A monetary reservation is an estimate dependent on correct prices; configure provider-side spend limits as well. Source collection costs and Cloudflare platform costs are separate from model reservations.

`WEBHOOK_SECRET` enables timestamped HMAC discovery events. Leave unset if unused. A producer signs `<13-digit timestamp>.<raw JSON body>` with HMAC-SHA256 and sends the lowercase hex digest in `X-Launch-Signature` plus `X-Launch-Timestamp`. JSON must contain `objective: "discover"` and a unique 8–80 character `event_id` containing letters, digits, underscores or hyphens. Events older than five minutes fail; repeated event IDs map to the same Workflow.

`LOCAL_AUTH_USER` is allowed only with `ENVIRONMENT=development` and a loopback request hostname. The production generator never emits it. Never use the local configuration to deploy production. API endpoints remain same-origin across environments.
