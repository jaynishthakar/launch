# Connect Gmail to Launch

The email analyzer is implemented. Real mailbox access requires your own Google OAuth client and consent. Do not paste credentials or mailbox exports in chat or commit them to Git.

## Google setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) with the Google account you want to use. Create or select a project for Launch. No billing upgrade is required by this implementation.
2. Under **APIs & Services → Library**, find **Gmail API** and enable it.
3. Open **Google Auth Platform**. Configure the app name **Launch**, support/developer contact, and an **External** audience for a personal Gmail account. In Testing, add your own mailbox as a test user.
4. Configure data access for `https://www.googleapis.com/auth/gmail.readonly`. Launch only reads messages; it has no send, delete or label-writing actions. Read-only Gmail is still a restricted scope, so follow Google's consent and verification requirements. Testing-mode refresh tokens for these scopes normally expire after seven days. Testing is useful for validation, but do not assume permanent hourly operation; resolve the appropriate publishing/verification status for your personal use and reconnect if needed. See [Google's OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) and [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes).
5. In **Clients → Create client**, choose **Web application**. Use **Launch Gmail** as the name and this exact **Authorized redirect URI**:

   ```text
   https://launch.jaynishthakar.tech/auth/gmail/callback
   ```

   Launch uses a server redirect flow; a JavaScript origin is not needed. Download the client JSON. Store it privately outside the repository; it contains a client secret.

## Configure the deployed app

The Windows helper reads your downloaded JSON locally, uses your existing Wrangler Cloudflare login, and installs the settings directly in your Worker. It does not print credentials or put them in command arguments or Git. Read the script before running if desired.

From the independent Launch repository in PowerShell:

```powershell
.\scripts\connect-gmail.ps1
```

Provide the file path when prompted. If private access is not configured yet, choose a random 32–256 character owner key in your password manager, save it, and enter it twice in the hidden prompts. Existing owner keys and encryption secrets are retained. A new encryption secret is generated automatically if needed; an encrypted recovery copy is saved to ignored `.local/private/gmail-token-key.dpapi.txt` using Windows DPAPI. That file can only be decrypted by the same Windows user/device, so preserve the key separately in your password manager for recovery on another device. To recover it locally, read the file through `ConvertTo-SecureString` and display/copy only in a private terminal, never chat.

The helper saves `GOOGLE_CLIENT_ID` as a Worker secret binding, although the client ID itself is public. Production config omits an empty client-ID variable so future GitHub builds preserve that secret. If you instead choose the existing `googleClientId` build-variable route, keep it consistent in local and Cloudflare build settings and configure the other secrets yourself.

If Wrangler is logged out, run `npx wrangler login` from the repository first and retry. The helper never creates a Google client or grants mailbox consent for you.

## Connect and scan

1. Open [Launch](https://launch.jaynishthakar.tech/), choose **Unlock private workspace**, and enter your saved owner key. Public job browsing continues without unlocking.
2. Open **Accounts → Connect read-only Gmail**. Select your intended mailbox and review Google's consent screen. Confirm read-only access directly with Google.
3. Select **Scan emails now**. The default first scan covers six months; Accounts offers one, three, six or twelve months. Saving the history window resets its coverage cursor but preserves applications and messages.
4. Open **Email tracker** for opportunities linked to emails, including existing Wellfound/GitHub/LinkedIn records. **Inbox** shows source messages, extracted roles, matching reasons, and unmatched items. You can link an existing opportunity or create an application after checking the original email.
5. After connection, deployed hourly cloud jobs continue checking the mailbox. A large scan resumes in bounded batches and retains its cursor if a run reaches a budget. Accounts distinguishes the latest successful batch from the last fully completed scan. Check Automation if a run fails or reconnect is required.

## Analyzer behavior and limits

- Clear receipts with explicit company and role can create an application and preserve the received date as submission evidence. Saving a job lead is not submission. Generic acknowledgements without enough detail remain for review.
- Matches use an exact job URL, a mailbox-bound email thread without conflicting details, or a unique normalized company and role. A company name alone never links messages. Multiple matching opportunities remain ambiguous.
- Replies can update response, assessment, interview, rejection or offer status. Older messages do not overwrite newer evidence. Terminal statuses resist automatic regression. An interview needs confirmation and an explicit timestamp with timezone.
- Use **Inbox → Dismiss from tracker** to remove an irrelevant message from the active inbox. Future scans keep that message dismissed. Choose **Dismissed → Restore to inbox** to undo it. Dismissal leaves the original Gmail message and existing application records intact.
- Review choices and explicit unlinking survive later scans. Export/import preserves email applications, matching metadata and original Gmail links.
- Messages are fetched directly from Google's API. Plain text and HTML are parsed locally in the Worker; attachments are not fetched, email links are not followed, and message bodies are not sent to Gemini or another model. Stored records contain summaries, source IDs/links and application evidence, not full mailbox bodies.
- The query excludes sent mail, drafts, promotional/social categories, spam and trash. The analyzer recognizes common English application language; unusual templates and vague replies can be missed. Coverage is bounded by the selected dates, query and resource budgets. Review original emails and add missing opportunities manually.
- Disconnect removes the saved mailbox credential while keeping imported records. You can revoke Launch's grant from your Google account separately. No email is sent, deleted, marked read or relabeled by Launch.

Live Google consent, mailbox import and a natural hourly Gmail run must be verified before describing mailbox tracking as active.

## Connection troubleshooting

Accounts retains the last connection issue privately. Start a fresh connection from the custom domain; do not refresh a failed callback URL or share its query string. `gmail_api_disabled` means enable Gmail API in the project owning the downloaded OAuth client. `google_client_rejected` means install the matching Web client ID and secret from the same JSON. `oauth_cookie_missing` means start again in a direct browser tab on the custom domain. `oauth_expired` requires a new authorization request. `google_account_mismatch` requires the account that created the Personal-mode client. Safe diagnostic codes and stages can be shared without sharing secrets.

For a new connection used only by you, Google now provides [Personal-mode onboarding](https://console.cloud.google.com/auth/overview/personal). Choose Web application and the same exact callback URI above. This mode is restricted to the creator's account and avoids Testing-mode seven-day expiry. Existing External apps cannot be converted to Personal; create a separate Personal-mode project if using this route, enable Gmail API in that project, then install its downloaded Web-client JSON with the existing helper. See [Google's Personal-mode documentation](https://support.google.com/cloud/answer/15544987?hl=en).
