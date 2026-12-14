// Only fixed messages and allowlisted provider codes leave the OAuth handler.
// Provider bodies can contain credentials or account details and are discarded.
const messages={
 oauth_not_configured:'Google OAuth is not configured. Install the Google client ID and client secret for Launch.',
 oauth_origin_invalid:'Launch has an invalid APP_ORIGIN setting. Use the deployed HTTPS website origin.',
 oauth_wrong_origin:'Start the Gmail connection at https://launch.jaynishthakar.tech in this same browser, then reconnect.',
 encryption_key_invalid:'The Gmail token-encryption setting is invalid. Restore the original 32-byte base64url TOKEN_ENCRYPTION_KEY before reconnecting.',
 oauth_cookie_missing:'The connection cookie is missing. Open Launch directly in a browser tab and start Connect read-only Gmail again on the same hostname.',
 oauth_state_invalid:'The Google connection response could not be verified. Start Connect read-only Gmail again in the same browser.',
 oauth_expired:'This Google connection request expired or was already used. Start Connect read-only Gmail again; do not refresh the callback page.',
 google_access_denied:'Google permission was not granted. Reconnect and approve read-only Gmail access for your intended account.',
 google_account_mismatch:'Use the same Google account that created your Personal-mode OAuth client.',
 google_client_rejected:'Google rejected the OAuth client credentials. Install the matching client ID and client secret from the same Web application JSON, then reconnect.',
 google_redirect_mismatch:'The Google OAuth client must authorize this exact redirect URI: https://launch.jaynishthakar.tech/auth/gmail/callback',
 google_grant_invalid:'Google rejected an expired or already-used authorization code. Start a fresh Gmail connection from Accounts.',
 gmail_api_disabled:'Enable Gmail API in the Google Cloud project that owns this OAuth client, wait a minute, then reconnect.',
 gmail_scope_missing:'The account did not grant the required Gmail read-only permission. Reconnect and select the Gmail permission on Google\'s consent screen.',
 gmail_policy_blocked:'A Google account policy blocked Gmail access. Check the account\'s app-access policy before reconnecting.',
 google_request_failed:'Launch could not reach Google. Try a new Gmail connection shortly.',
 google_response_invalid:'Google returned an unexpected response. Try a new Gmail connection shortly.',
 gmail_profile_missing:'Google did not return a Gmail mailbox. Choose an account with Gmail enabled.',
 gmail_offline_missing:'Google did not grant offline mailbox access. Reconnect from Accounts and approve read-only Gmail access.',
 gmail_connection_failed:'Gmail connection failed. Start a new connection from Accounts; the safe diagnostic code can help identify the cause.'
};
export function gmailError(code,extra={}){
 if(!Object.hasOwn(messages,code))code='gmail_connection_failed';
 return Object.assign(Error(messages[code]),{gmailCode:code,...extra});
}
const reasons={
 invalid_client:'google_client_rejected',unauthorized_client:'google_client_rejected',
 invalid_grant:'google_grant_invalid',redirect_uri_mismatch:'google_redirect_mismatch',
 access_denied:'google_access_denied',client_user_mismatch:'google_account_mismatch',
 SERVICE_DISABLED:'gmail_api_disabled',API_DISABLED:'gmail_api_disabled',accessNotConfigured:'gmail_api_disabled',
 ACCESS_TOKEN_SCOPE_INSUFFICIENT:'gmail_scope_missing',insufficientPermissions:'gmail_scope_missing',invalid_scope:'gmail_scope_missing',
 domainPolicy:'gmail_policy_blocked',admin_policy_enforced:'gmail_policy_blocked'
};
export function googleError(status,body,stage){
 const value=body?.error;
 const candidates=[typeof value==='string'?value:'',...(Array.isArray(value?.errors)?value.errors.map(e=>e?.reason):[]),...(Array.isArray(value?.details)?value.details.map(e=>e?.reason):[])];
 const reason=candidates.find(r=>typeof r==='string'&&Object.hasOwn(reasons,r));
 return gmailError(reason?reasons[reason]:'gmail_connection_failed',{status,gmailStage:stage,googleReason:reason||'unknown'});
}
export function gmailErrorReport(error,phase){
 const code=Object.hasOwn(messages,error?.gmailCode)?error.gmailCode:'gmail_connection_failed';
 const stage=['configuration','start','callback','token_exchange','gmail_profile','gmail_read'].includes(error?.gmailStage)?error.gmailStage:phase;
 return {code,stage,error:messages[code],...(Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?{google_status:error.status}:{}),...(Object.hasOwn(reasons,error?.googleReason)?{google_reason:error.googleReason}:{})};
}
