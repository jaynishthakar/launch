# Launch architecture

## Runtime

The production application uses a Cloudflare Pages entrypoint connected to one independently owned Worker through a service binding. React, CSS, SVGs and landscape JPEGs are bundled with its API. All browser calls are same-origin; the same frontend works on localhost, a development hostname and the production domain. There is no Sites runtime, ChatGPT identity, conversation, subscription, scheduler or browser dependency.

```mermaid
flowchart LR
  Browser --> Pages[Pages public entrypoint]
  Pages -->|private service binding| Worker[UI and API Worker]
  Worker --> D1[(D1)]
  Worker --> Workflow[Launch agent Workflow]
  Cron[Cron Triggers] --> Workflow
  Webhook[Signed events] --> Worker
  Workflow --> Planner[Controlled planner]
  Planner --> Registry[Allowed tool registry]
  Registry --> Sources[Public source HTTP]
  Registry --> Gmail[Read-only Gmail API]
  Registry --> D1
  Planner -. optional .-> AI[Gemini / OpenAI / Anthropic API]
```

Cloudflare Free caps external requests per Workflow instance, across all its steps. After 24 charged requests, the runtime checkpoints a deterministic continuation into a fresh instance before another bounded tool. Every instance shares the same D1 run, global step sequence, elapsed-time limit and resource budgets. Replays reuse checkpoints and cannot create duplicate continuations. Gmail reads at most three pages of ten messages per run, retaining its cursor for later checks.

Workflows can be initiated by a user action, a signed discovery webhook or Cloudflare Cron. `scheduled()` only initiates durable instances. A Workflow runs checkpointed steps and sleeps between resumable source batches. Platform retries use exponential backoff and a bounded retry count. Each step also writes its status in D1; a successful checkpoint is read before repeating any tool. Collectors retain their source cursors, ETags and leases when a run stops.

## Components

| Component | Responsibility |
| --- | --- |
| `src/` | Existing product UI; `Automation.jsx` adds task history and migration import |
| `worker/index.js` | HTTP routes, validation, scoping, static assets, compatible tool endpoint |
| `pages/worker.js` | Forward the original request to the private Worker without inventing identity |
| `worker/auth.js`, `worker/device-auth.js` | Anonymous public feeds, hashed owner device sessions and loopback-only local development identity |
| `worker/agent/orchestrator.js` | Objective management, eligible tools, decisions, checkpointing and completion |
| `worker/agent/tools.js` | Fixed public collectors, owner-only Gmail sync and saved briefing |
| `worker/agent/providers.js` | Provider-specific inference adapters behind one decision contract |
| `worker/agent/store.js` | Run state and atomic resource reservations |
| `worker/cloudflare.js` | Native Workflow entrypoint and scheduled handler |
| `worker/scheduling.js` | Deterministic cron instance IDs and per-account jobs |
| `worker/network.js` | Exact source allowlist, robots policy, source spacing, redirect denial and streamed size caps |
| `worker/gmail.js` | OAuth/PKCE, owner-bound encrypted offline token, read-only API, conservative extraction |
| `worker/migration.js` | Strict personal export validation and import into empty workspace |
| `drizzle/` | Append-only SQL migrations used by Wrangler |

## Agent decisions and limits

Objectives are `discover`, `wellfound`, `github`, `gmail` or `briefing`. They do not grant arbitrary instructions. A discovery run observes source coverage, age and status; selects eligible tools; normalizes and validates returned listings; and continues incomplete Wellfound pagination. Unvisited sources receive priority over additional pages. With multiple eligible public tools, the optional model chooses one through a constrained function call. When only one tool is eligible, no model request is needed. A source-state planner can run without any AI provider (`AI_PROVIDER=rules`); this is explicitly distinct from model reasoning.

The default hard ceilings per run are 100 steps, 700 outbound/API requests, two retries per step, 110 minutes elapsed, 50,000 reserved model tokens and USD 0.10 estimated reserved model spend. Environment variables may reduce these ceilings, not expand them. Tokens and model cost are conservative preflight reservations (UTF-8 prompt bytes plus schema overhead and capped output), not invoices. Configured model prices must match the chosen model; provider billing caps remain the independent final protection against price changes or provider accounting. Provider-returned actual token usage is stored with the decision when available. No browser or source content can change policy or budgets.

No tool can submit job applications, send email, modify Gmail labels, run shell commands, choose arbitrary URLs, expose secrets, migrate another user's records or recursively spawn agents. The autonomous tools are approved by their installation/configuration and narrow purpose; deployment, DNS changes, data replacement and paid-service activation remain human operations. Missing model credentials fail the model path; no silent mock or provider substitution occurs.

## Data and ownership

Public tables retain the original Wellfound/GitHub source facts and coverage. `application_state` remains a revision-controlled document keyed by the stable owner identity after device-session validation. Extra tables record run/step history, network policies, API limits, OAuth state, encrypted connections, runtime settings and daily briefing snapshots. Users see their own execution history; admins may inspect system history. The personal owner is an admin; its label comes from the first configured owner email. It is configuration, not Google authentication.

Private export/import preserves source IDs, applied/interview timestamps, verified evidence, notes, inbox links, review state and historical sync metadata. It does not copy credentials or claim an imported historical check is a connected account. Nonempty workspaces cannot be overwritten. Concurrent edits use optimistic revision checks. D1 batches are bounded; failed source fetches retain the public cache.

Gmail reads bounded pages from an overlapping window with a persistent pagination cursor, excludes promotional categories, deduplicates by mailbox/message ID and reads back imports. It does not send raw mail or private tracker state to an AI provider. Rule classification is deliberately conservative: unmatched receipts remain reviewable inbox messages, ambiguous interviews never become booked interviews, and unknown company/role details do not create invented applications. A truncated scan is reported as partial. Gmail OAuth and API behavior must be validated with the intended live mailbox before claiming it connected.

## Infrastructure selection

Pages + Workers + D1 + Workflows + Cron cover the current product. Pages supports an externally managed DNS subdomain, which the user prefers. Its advanced-mode Worker forwards every original request over a service binding, keeping browser calls same-origin. The backend has no public route, workers.dev or preview URL; it still owns Workflows and Cron because Pages cannot define those runtimes. R2 is unnecessary until actual file uploads/archive objects exist. KV is not needed for this data volume. A separate Queue adds no demonstrated benefit over durable Workflow initiation. Durable Objects are unnecessary for current leases and non-real-time operations. These are evaluated omissions, not missing placeholder integrations.

## Security and observability

Device mode ignores platform identity headers, Access JWTs and unverified email headers. A random owner key of at least 32 characters is stored only as a backend secret. Same-origin HTTPS JSON unlock requests are rate limited. Only hashes of the random device token and key fingerprint are persisted in D1; the cookie is HttpOnly, Secure, SameSite=Lax and host-scoped. Sessions expire after 90 days; logout revokes one session and rotating the owner key revokes all existing sessions. The unlock key is never stored in browser local storage. Public listings need no key. Private records, run controls and Gmail require unlocking. The legacy Access verifier remains available only when AUTH_MODE is explicitly access; it is not configured for this personal deployment. Private APIs verify identity, method, JSON type, origin and request size; state-changing operations have D1-backed rate limits. Source requests use fixed paths, deny redirects, respect robots and request spacing, and cap response bytes. HTML is never injected into React. API provider origins are fixed and use secrets only on the server. AES-GCM encrypts Gmail refresh tokens with the owner ID as associated data; changing the key requires a deliberate re-encryption/reconnect procedure.

Operational logs contain selected event/run/tool/status fields, never request headers or token-bearing provider responses. D1 run history includes tool names, reasons, attempts, summaries, status and reserved resources. The Wrangler configuration disables invocation logs and tracing, and redacts query strings to avoid storing OAuth query codes. Execution history and D1 Time Travel support investigations and recovery; see `DEPLOYMENT.md`.

## API contract

Original `/api/state`, profile, jobs, import, inbox review, report and export routes remain. Feed GETs are read-only; old public `/sync` routes return 405. Authenticated `/api/agent/run` starts work; `/api/agent/runs` and `/api/agent/runs/:id` expose scoped history. `/api/automation` is admin-only. `/api/connections` exposes only the caller's non-secret connection metadata. `/api/restore` imports validated old exports. `/auth/gmail/start` and `/auth/gmail/callback` implement OAuth. `/api/events` requires timestamped HMAC and an idempotency ID. `/mcp` retains existing tool contracts using owner device-session authentication; refresh tools now return queued run IDs.

## References checked during implementation

- [Cloudflare Workflow initiation](https://developers.cloudflare.com/workflows/build/trigger-workflows/) and [durable retry/sleep](https://developers.cloudflare.com/workflows/build/sleeping-and-retrying/).
- [Access JWT verification](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).
- [Gemini OpenAI-compatible tool calling](https://aistudio.google.com/docs/openai), [Anthropic tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview), and [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).
