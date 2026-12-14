import {boundedText} from './network.js';
import {getAccountSyncContext,ingestAccountUpdates} from './account-sync.js';
import {getSetting,setSetting} from './operations.js';
import {analyzeGmailMessage} from './mail-analysis.js';
import {gmailError,googleError} from './gmail-errors.js';
export {classifyJobMail} from './mail-analysis.js';

const encoder=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const unb64=text=>Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const digest=async value=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));
async function tokenKey(env){let bytes;try{bytes=unb64(env.TOKEN_ENCRYPTION_KEY||'');}catch{throw gmailError('encryption_key_invalid',{gmailStage:'configuration'});}if(bytes.length!==32)throw gmailError('encryption_key_invalid',{gmailStage:'configuration'});return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);}
export async function encryptToken(env,owner,value){const iv=crypto.getRandomValues(new Uint8Array(12));const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(owner)},await tokenKey(env),encoder.encode(value));return b64(iv)+'.'+b64(new Uint8Array(body));}
export async function decryptToken(env,owner,value){const [iv,body]=value.split('.');return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:encoder.encode(owner)},await tokenKey(env),unb64(body)));}
function oauthConfig(env){let u;try{u=new URL(env.APP_ORIGIN||'http://invalid.local');}catch{throw gmailError('oauth_origin_invalid',{gmailStage:'configuration'});}if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw gmailError('oauth_origin_invalid',{gmailStage:'configuration'});if(!String(env.GOOGLE_CLIENT_ID||'').trim()||!String(env.GOOGLE_CLIENT_SECRET||'').trim())throw gmailError('oauth_not_configured',{gmailStage:'configuration'});return {origin:u.origin,redirect:u.origin+'/auth/gmail/callback'};}
async function jsonFetch(url,options,fetcher=fetch){
 const stage=url.startsWith('https://oauth2.googleapis.com/')?'token_exchange':url.endsWith('/profile')?'gmail_profile':'gmail_read';
 let response;try{response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw gmailError('google_request_failed',{gmailStage:stage});}
 let body;try{body=JSON.parse(await boundedText(response,2000000));}catch{if(!response.ok)throw googleError(response.status,null,stage);throw gmailError('google_response_invalid',{gmailStage:stage});}
 if(!response.ok)throw googleError(response.status,body,stage);
 return body;
}
async function exchange(env,body,fetcher){return jsonFetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...body,client_id:String(env.GOOGLE_CLIENT_ID||'').trim(),client_secret:String(env.GOOGLE_CLIENT_SECRET||'').trim()})},fetcher);}
export async function beginGmailAuth(request,env,identity){
  const cfg=oauthConfig(env),state=b64(crypto.getRandomValues(new Uint8Array(32))),verifier=b64(crypto.getRandomValues(new Uint8Array(48)));
  if(new URL(request.url).origin!==cfg.origin)throw gmailError('oauth_wrong_origin',{gmailStage:'start'});
  await tokenKey(env);
  await env.DB.prepare('DELETE FROM oauth_states WHERE expires_at<?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO oauth_states(state_hash,owner,verifier,expires_at) VALUES(?,?,?,?)').bind(await digest(state),identity.id,verifier,Date.now()+600000).run();
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id:String(env.GOOGLE_CLIENT_ID).trim(),redirect_uri:cfg.redirect,response_type:'code',scope:'https://www.googleapis.com/auth/gmail.readonly',access_type:'offline',prompt:'consent',state,code_challenge:await digest(verifier),code_challenge_method:'S256'}).toString();
  await setSetting(env.DB,'gmail-connection-issue:'+identity.id,null);
  return new Response(null,{status:302,headers:{Location:url.href,'Cache-Control':'no-store','Set-Cookie':'__Host-launch_oauth='+state+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600'}});
}
export async function finishGmailAuth(request,env,identity,{fetcher=fetch}={}){
  const cfg=oauthConfig(env),url=new URL(request.url),state=url.searchParams.get('state'),code=url.searchParams.get('code');
  if(url.origin!==cfg.origin)throw gmailError('oauth_wrong_origin',{gmailStage:'callback'});
  await tokenKey(env);
  const cookie=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-launch_oauth='))?.slice('__Host-launch_oauth='.length);
  if(!cookie)throw gmailError('oauth_cookie_missing');
  if(!state||cookie!==state||state.length>100)throw gmailError('oauth_state_invalid');
  if(url.searchParams.has('error'))throw googleError(400,{error:url.searchParams.get('error')},'callback');
  if(!code||code.length>4096)throw gmailError('oauth_state_invalid');
  const pending=await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash=? AND owner=? AND expires_at>? RETURNING verifier').bind(await digest(state),identity.id,Date.now()).first();
  if(!pending)throw gmailError('oauth_expired');
  const tokens=await exchange(env,{grant_type:'authorization_code',code,code_verifier:pending.verifier,redirect_uri:cfg.redirect},fetcher);
  const profile=await jsonFetch('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:'Bearer '+tokens.access_token}},fetcher);
  if(!profile.emailAddress)throw gmailError('gmail_profile_missing',{gmailStage:'gmail_profile'});
  const old=await env.DB.prepare("SELECT encrypted_token,account_email FROM account_connections WHERE owner=? AND provider='gmail'").bind(identity.id).first();
  const refresh=tokens.refresh_token||(old?.account_email===profile.emailAddress?await decryptToken(env,identity.id,old.encrypted_token):null);
  if(!refresh)throw gmailError('gmail_offline_missing',{gmailStage:'token_exchange'});
  await env.DB.prepare("INSERT INTO account_connections(owner,provider,account_email,encrypted_token,updated_at) VALUES(?,'gmail',?,?,?) ON CONFLICT(owner,provider) DO UPDATE SET account_email=excluded.account_email,encrypted_token=excluded.encrypted_token,updated_at=excluded.updated_at").bind(identity.id,profile.emailAddress.toLowerCase(),await encryptToken(env,identity.id,refresh),new Date().toISOString()).run();
  if(old?.account_email!==profile.emailAddress.toLowerCase())await setSetting(env.DB,'gmail-progress:'+identity.id,{});
  await setSetting(env.DB,'gmail-connection-issue:'+identity.id,null);
  return new Response(null,{status:302,headers:{Location:cfg.origin+'/?gmail=connected','Cache-Control':'no-store','Set-Cookie':'__Host-launch_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'}});
}
export async function gmailStatus(env,owner){
 const progress=await getSetting(env.DB,'gmail-progress:'+owner,{}),settings=await getSetting(env.DB,'gmail-settings:'+owner,{history_days:180});
 return {history_days:settings.history_days,backlog_remaining:Boolean(progress.next_page),last_complete_at:progress.last_complete_at||null,cycle_started_at:progress.cycle_started_at||null,examined:progress.examined||0,messages_added:progress.messages_added||0,applications_added:progress.applications_added||0,connection_issue:await getSetting(env.DB,'gmail-connection-issue:'+owner,null)};
}
export async function configureGmailScan(env,owner,input){
 if(![30,90,180,365].includes(input.history_days))throw Object.assign(Error('Choose 30, 90, 180 or 365 days.'),{status:400});
 const active=await env.DB.prepare("SELECT id FROM agent_runs WHERE owner=? AND objective='gmail' AND status IN ('pending','running') AND created_at>?").bind(owner,new Date(Date.now()-110*60000).toISOString()).first();
 if(active)throw Object.assign(Error('Wait for the current email scan to finish before changing its history window.'),{status:409});
 await setSetting(env.DB,'gmail-settings:'+owner,{history_days:input.history_days});
 await setSetting(env.DB,'gmail-progress:'+owner,{});
 return gmailStatus(env,owner);
}
export async function syncGmail(env,owner,{fetcher=fetch,charge=async()=>{}}={}){
  oauthConfig(env);
  const connection=await env.DB.prepare("SELECT * FROM account_connections WHERE owner=? AND provider='gmail'").bind(owner).first();if(!connection)throw Error('No Gmail connection.');
  const refresh=await decryptToken(env,owner,connection.encrypted_token);await charge();
  const token=await exchange(env,{grant_type:'refresh_token',refresh_token:refresh},fetcher);
  const get=async path=>{await charge();return jsonFetch('https://gmail.googleapis.com/gmail/v1/users/me/'+path,{headers:{Authorization:'Bearer '+token.access_token}},fetcher);};
  const profile=await get('profile');if(profile.emailAddress?.toLowerCase()!==connection.account_email)throw Error('Mailbox identity mismatch. No import performed.');
  const context=await getAccountSyncContext(env.DB,owner),known=new Set(context.known_messages.filter(m=>m.account_email===connection.account_email).map(m=>m.message_id));
  const progressKey='gmail-progress:'+owner,progress=await getSetting(env.DB,progressKey,{});
  const settings=await getSetting(env.DB,'gmail-settings:'+owner,{history_days:180});
  const until=Math.floor(Date.now()/1000),since=Math.floor((progress.last_complete_at?Date.parse(progress.last_complete_at)-86400000:Date.now()-settings.history_days*86400000)/1000);
  const q=progress.query||`after:${since} before:${until} -in:sent -in:drafts -category:promotions -category:social (application OR applying OR recruiter OR recruiting OR assessment OR interview OR candidacy OR "offer letter")`;
  const cycleEnd=progress.cycle_end||new Date().toISOString();
  const messages=[];let next=progress.next_page||'',examined=0,restarted=false;
  for(let page=0;page<1;page++){
    let list;
    // One ten-message page costs at most 14 requests, including a stale cursor
    // restart. All three Workflow attempts fit its 50-request instance limit.
    try{list=await get('messages?'+new URLSearchParams({q,maxResults:'10',...(next?{pageToken:next}:{})}));}
    catch(error){if(error.status!==400||!next||restarted)throw error;next='';restarted=true;list=await get('messages?'+new URLSearchParams({q,maxResults:'10'}));}
    for(const item of (list.messages||[]).slice(0,10)){if(known.has(item.id))continue;const m=await get('messages/'+encodeURIComponent(item.id)+'?format=full');examined++;
      const analyzed=analyzeGmailMessage(m);if(analyzed)messages.push(analyzed);
    }
    next=list.nextPageToken||'';if(!next)break;
  }
  const result=await ingestAccountUpdates(env.DB,owner,{provider:'gmail',account_email:connection.account_email,verified_source:true,checked_at:new Date().toISOString(),messages});
  const saved=await getAccountSyncContext(env.DB,owner);
  if(messages.some(m=>!saved.known_messages.some(k=>k.message_id===m.message_id&&k.account_email===connection.account_email)))throw Error('Imported messages could not be verified.');
  const counts={examined:(progress.query?progress.examined||0:0)+examined,messages_added:(progress.query?progress.messages_added||0:0)+result.messages_added,applications_added:(progress.query?progress.applications_added||0:0)+result.applications_added,cycle_started_at:progress.query?progress.cycle_started_at:new Date().toISOString()};
  await setSetting(env.DB,progressKey,next?{...counts,query:q,next_page:next,cycle_end:cycleEnd,last_complete_at:progress.last_complete_at||null}:{...counts,last_complete_at:cycleEnd});
  return {status:next?'partial':'healthy',examined,messages_added:result.messages_added,applications_added:result.applications_added,unmatched:result.unmatched,duplicates:result.duplicates,truncated:Boolean(next),note:next?'Continuing the saved mailbox scan in another batch.':'Read-only mailbox scan completed; unmatched messages need review.'};
}
