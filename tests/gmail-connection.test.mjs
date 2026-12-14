import test from 'node:test';
import assert from 'node:assert/strict';
import {database,authEnv,authHeaders} from './helpers.mjs';
import app from '../dist/server/index.js';
import {beginGmailAuth,finishGmailAuth} from '../worker/gmail.js';
import {gmailErrorReport,googleError} from '../worker/gmail-errors.js';

function environment(){return {...authEnv,DB:database(),APP_ORIGIN:'https://launch.test',GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url')};}
async function callback(env,extra={}){
 const start=await beginGmailAuth(new Request('https://launch.test/auth/gmail/start'),env,{id:'one'}),state=new URL(start.headers.get('Location')).searchParams.get('state');
 return new Request('https://launch.test/auth/gmail/callback?'+new URLSearchParams({state,code:'private-code-must-not-be-logged',...extra}),{headers:{...authHeaders('one'),Cookie:'__Host-launch_oauth='+state}});
}

test('Google provider errors become fixed actionable messages and discard arbitrary response contents',()=>{
 for(const [reason,code] of [['invalid_client','google_client_rejected'],['invalid_grant','google_grant_invalid'],['client_user_mismatch','google_account_mismatch'],['redirect_uri_mismatch','google_redirect_mismatch'],['invalid_scope','gmail_scope_missing']]){
  const error=googleError(400,{error:reason,error_description:'private-token-and-mail-address'},'token_exchange'),report=gmailErrorReport(error,'callback');assert.equal(report.code,code);assert.equal(report.stage,'token_exchange');assert.doesNotMatch(JSON.stringify(report),/private-token|mail-address/);
 }
 const hostile=googleError(403,{error:{message:'secret-response',errors:[{reason:'unrecognized-secret'}],details:[{reason:'unknown-private'}]}},'gmail_profile');assert.equal(gmailErrorReport(hostile,'callback').code,'gmail_connection_failed');assert.doesNotMatch(JSON.stringify(gmailErrorReport(hostile,'callback')),/secret-response|unrecognized-secret|unknown-private/);
 assert.doesNotMatch(JSON.stringify(gmailErrorReport(Error('database password secret'),'callback')),/database password/);
});

test('a disabled Gmail API is distinguished from bad client credentials during the real callback sequence',async()=>{
 const env=environment(),request=await callback(env);let calls=0;
 const fetcher=async url=>{calls++;return url.startsWith('https://oauth2.googleapis.com/')?Response.json({access_token:'ephemeral-private-token',refresh_token:'private-refresh'}):Response.json({error:{code:403,message:'Sensitive provider diagnostic',errors:[{reason:'accessNotConfigured'}],details:[{reason:'SERVICE_DISABLED',metadata:{consumer:'projects/private-project'}}]}},{status:403});};
 await assert.rejects(finishGmailAuth(request,env,{id:'one'},{fetcher}),error=>{const report=gmailErrorReport(error,'callback');assert.equal(report.code,'gmail_api_disabled');assert.equal(report.stage,'gmail_profile');assert.equal(report.google_status,403);assert.match(report.error,/project that owns this OAuth client/);assert.doesNotMatch(JSON.stringify(report),/Sensitive|private-project|private-refresh|ephemeral/);return true;});
 assert.equal(calls,2);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM account_connections').first()).n,0);
});

test('missing callback cookies, tampered state, expired requests and denied consent stay separate and fail closed',async()=>{
 const env=environment(),request=await callback(env),url=new URL(request.url);let calls=0;const options={fetcher:async()=>{calls++;throw Error('Unexpected Google call');}};
 await assert.rejects(finishGmailAuth(new Request(url),env,{id:'one'},options),error=>error.gmailCode==='oauth_cookie_missing');
 await assert.rejects(finishGmailAuth(new Request(url,{headers:{Cookie:'__Host-launch_oauth=other-state'}}),env,{id:'one'},options),error=>error.gmailCode==='oauth_state_invalid');
 const denied=await callback(env,{error:'access_denied'});await assert.rejects(finishGmailAuth(denied,env,{id:'one'},options),error=>error.gmailCode==='google_access_denied');
 await env.DB.prepare('UPDATE oauth_states SET expires_at=1').run();await assert.rejects(finishGmailAuth(request,env,{id:'one'},options),error=>error.gmailCode==='oauth_expired');assert.equal(calls,0);
});

test('invalid encryption configuration is caught before redirecting, and origins must match without weakening cookie checks',async()=>{
 const env=environment();
 for(const key of ['', 'not_base64!', Buffer.alloc(16,1).toString('base64url')])await assert.rejects(beginGmailAuth(new Request('https://launch.test/auth/gmail/start'),{...env,TOKEN_ENCRYPTION_KEY:key},{id:'one'}),error=>error.gmailCode==='encryption_key_invalid');
 await assert.rejects(beginGmailAuth(new Request('https://worker-fallback.test/auth/gmail/start'),env,{id:'one'}),error=>error.gmailCode==='oauth_wrong_origin');assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM oauth_states').first()).n,0);
});

test('OAuth diagnostics persist privately for the owner without callback codes, provider bodies or session cookies',async t=>{
 const env=environment(),request=await callback(env),baseFetch=globalThis.fetch,logs=[];
 t.mock.method(console,'log',value=>logs.push(String(value)));
 globalThis.fetch=async(url,options)=>String(url)==='https://oauth2.googleapis.com/token'?Response.json({error:'invalid_client',error_description:'private-google-client-secret-echo'},{status:401}):baseFetch(url,options);
 t.after(()=>{globalThis.fetch=baseFetch;});
 const response=await app.fetch(request,env),report=await response.json();assert.equal(response.status,400);assert.equal(report.code,'google_client_rejected');assert.equal(report.stage,'token_exchange');
 const row=await env.DB.prepare('SELECT value FROM runtime_settings WHERE key=?').bind('gmail-connection-issue:one').first();assert.equal(JSON.parse(row.value).code,'google_client_rejected');
 const one=await(await app.fetch(new Request('https://launch.test/api/connections',{headers:authHeaders('one')}),env)).json();assert.equal(one.gmail_scan.connection_issue.code,'google_client_rejected');
 const two=await(await app.fetch(new Request('https://launch.test/api/connections',{headers:authHeaders('two')}),env)).json();assert.equal(two.gmail_scan.connection_issue,null);
 assert.equal((await app.fetch(new Request('https://launch.test/api/connections'),env)).status,401);
 assert.doesNotMatch(JSON.stringify([report,row,logs]),/private-google-client-secret-echo|private-code-must-not-be-logged|__Host-launch_oauth/);
});

test('successful OAuth clears old issues and stores only the owner-bound encrypted refresh token',async()=>{
 const env=environment(),request=await callback(env);
 await env.DB.prepare('UPDATE runtime_settings SET value=? WHERE key=?').bind('{"code":"old"}','gmail-connection-issue:one').run();
 const response=await finishGmailAuth(request,env,{id:'one'},{fetcher:async url=>Response.json(url.includes('oauth2.googleapis.com')?{access_token:'access-token',refresh_token:'refresh-token'}:{emailAddress:'candidate@gmail.com'})});assert.equal(response.status,302);
 assert.equal(JSON.parse((await env.DB.prepare('SELECT value FROM runtime_settings WHERE key=?').bind('gmail-connection-issue:one').first()).value),null);
 assert.doesNotMatch(JSON.stringify(await env.DB.prepare('SELECT encrypted_token FROM account_connections').first()),/refresh-token/);
});
