import {boundedText} from './network.js';
import {getAccountSyncContext,ingestAccountUpdates} from './account-sync.js';
import {getSetting,setSetting} from './operations.js';

const encoder=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const unb64=text=>Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const digest=async value=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));
async function tokenKey(env){const bytes=unb64(env.TOKEN_ENCRYPTION_KEY||'');if(bytes.length!==32)throw Error('Configure a 32-byte token encryption secret.');return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);}
export async function encryptToken(env,owner,value){const iv=crypto.getRandomValues(new Uint8Array(12));const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(owner)},await tokenKey(env),encoder.encode(value));return b64(iv)+'.'+b64(new Uint8Array(body));}
export async function decryptToken(env,owner,value){const [iv,body]=value.split('.');return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:encoder.encode(owner)},await tokenKey(env),unb64(body)));}
function oauthConfig(env){const u=new URL(env.APP_ORIGIN||'http://invalid.local');if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash||u.username||u.password||!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)throw Error('Google OAuth is not configured.');return {origin:u.origin,redirect:u.origin+'/auth/gmail/callback'};}
async function jsonFetch(url,options,fetcher=fetch){const r=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Object.assign(Error('Google API returned HTTP '+r.status+'.'),{status:r.status});return JSON.parse(await boundedText(r,2000000));}
async function exchange(env,body,fetcher){return jsonFetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...body,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET})},fetcher);}
export async function beginGmailAuth(request,env,identity){
  const cfg=oauthConfig(env),state=b64(crypto.getRandomValues(new Uint8Array(32))),verifier=b64(crypto.getRandomValues(new Uint8Array(48)));
  await env.DB.prepare('DELETE FROM oauth_states WHERE expires_at<?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO oauth_states(state_hash,owner,verifier,expires_at) VALUES(?,?,?,?)').bind(await digest(state),identity.id,verifier,Date.now()+600000).run();
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:cfg.redirect,response_type:'code',scope:'https://www.googleapis.com/auth/gmail.readonly',access_type:'offline',prompt:'consent',state,code_challenge:await digest(verifier),code_challenge_method:'S256'}).toString();
  return new Response(null,{status:302,headers:{Location:url.href,'Cache-Control':'no-store','Set-Cookie':'__Host-launch_oauth='+state+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600'}});
}
export async function finishGmailAuth(request,env,identity,{fetcher=fetch}={}){
  const cfg=oauthConfig(env),url=new URL(request.url),state=url.searchParams.get('state'),code=url.searchParams.get('code');
  const cookie=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-launch_oauth='))?.slice('__Host-launch_oauth='.length);
  if(!state||!code||cookie!==state||state.length>100||code.length>4096)throw Error('Invalid OAuth response. Start the connection again.');
  const pending=await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash=? AND owner=? AND expires_at>? RETURNING verifier').bind(await digest(state),identity.id,Date.now()).first();
  if(!pending)throw Error('OAuth authorization expired or was already used.');
  const tokens=await exchange(env,{grant_type:'authorization_code',code,code_verifier:pending.verifier,redirect_uri:cfg.redirect},fetcher);
  const profile=await jsonFetch('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:'Bearer '+tokens.access_token}},fetcher);
  if(!profile.emailAddress)throw Error('Google did not return a mailbox identity.');
  const old=await env.DB.prepare("SELECT encrypted_token,account_email FROM account_connections WHERE owner=? AND provider='gmail'").bind(identity.id).first();
  const refresh=tokens.refresh_token||(old?.account_email===profile.emailAddress?await decryptToken(env,identity.id,old.encrypted_token):null);
  if(!refresh)throw Error('Google did not grant offline access. Reconnect and approve read-only access.');
  await env.DB.prepare("INSERT INTO account_connections(owner,provider,account_email,encrypted_token,updated_at) VALUES(?,'gmail',?,?,?) ON CONFLICT(owner,provider) DO UPDATE SET account_email=excluded.account_email,encrypted_token=excluded.encrypted_token,updated_at=excluded.updated_at").bind(identity.id,profile.emailAddress.toLowerCase(),await encryptToken(env,identity.id,refresh),new Date().toISOString()).run();
  return new Response(null,{status:302,headers:{Location:cfg.origin+'/?gmail=connected','Cache-Control':'no-store','Set-Cookie':'__Host-launch_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'}});
}
export function classifyJobMail(subject,body){
  const text=(subject+' '+body).slice(0,16000);
  if(/newsletter|job alert|recommended jobs|jobs for you|verify your|security alert/i.test(subject))return null;
  if(/(?:application|candidacy).{0,80}(?:unsuccessful|not moving forward|not selected)|unfortunately.{0,100}(?:application|position)|regret to inform/i.test(text))return 'rejection';
  if(/(?:coding|technical|online|take.home) (?:assessment|test|challenge)|complete.{0,30}assessment/i.test(text))return 'assessment';
  if(/(?:interview invitation|schedule (?:an?|your) interview|interview availability)/i.test(subject))return 'interview_request';
  if(/(?:offer letter|employment offer|offer of employment)/i.test(subject))return 'offer';
  if(/(?:application.{0,40}(?:received|submitted|confirmation)|thank you for applying|thanks for applying)/i.test(text))return 'application_acknowledgement';
  if(/(?:your application|following up.{0,40}application|re:.*(?:intern|engineer|developer))/i.test(subject))return 'recruiter_reply';
  return null;
}
function mailText(payload){
  const all=[];const visit=(p,depth=0)=>{if(!p||depth>8||all.join('').length>20000)return;if(p.mimeType==='text/plain'&&p.body?.data){try{all.push(new TextDecoder().decode(unb64(p.body.data)));}catch{}}for(const child of (p.parts||[]).slice(0,30))visit(child,depth+1);};visit(payload);return all.join('\n').slice(0,20000);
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
  const until=Math.floor(Date.now()/1000),since=Math.floor((progress.last_complete_at?Date.parse(progress.last_complete_at)-86400000:Date.now()-7*86400000)/1000);
  const q=progress.query||`after:${since} before:${until} -category:promotions -category:social (application OR recruiter OR assessment OR interview OR "offer letter")`;
  const cycleEnd=progress.cycle_end||new Date().toISOString();
  const messages=[];let next=progress.next_page||'',examined=0,restarted=false;
  for(let page=0;page<3;page++){
    let list;
    // Three pages of ten messages plus listing/token requests fit the free
    // Workflow instance's 50-request limit. The stored cursor resumes later.
    try{list=await get('messages?'+new URLSearchParams({q,maxResults:'10',...(next?{pageToken:next}:{})}));}
    catch(error){if(error.status!==400||!next||restarted)throw error;next='';restarted=true;list=await get('messages?'+new URLSearchParams({q,maxResults:'10'}));}
    for(const item of list.messages||[]){if(known.has(item.id))continue;const m=await get('messages/'+encodeURIComponent(item.id)+'?format=full');examined++;
      const headers=Object.fromEntries((m.payload?.headers||[]).map(h=>[h.name.toLowerCase(),h.value]));
      const body=mailText(m.payload),subject=String(headers.subject||'').slice(0,500),category=classifyJobMail(subject,body||m.snippet||'');if(!category)continue;
      const date=new Date(Number(m.internalDate));if(!Number.isFinite(date.getTime()))continue;
      const candidate=body.match(/https:\/\/(?:www\.)?wellfound\.com\/jobs\/\d+[-a-zA-Z0-9%]*/)?.[0];
      messages.push({message_id:m.id,thread_id:m.threadId,from:String(headers.from||'').slice(0,350),subject,summary:String(m.snippet||subject).replace(/<[^>]*>/g,' ').slice(0,1200),category,received_at:date.toISOString(),source_url:'https://mail.google.com/mail/u/0/#all/'+m.id,needs_review:true,...(candidate?{application_url:candidate}:{})});
    }
    next=list.nextPageToken||'';if(!next)break;
  }
  const result=await ingestAccountUpdates(env.DB,owner,{provider:'gmail',account_email:connection.account_email,verified_source:true,checked_at:new Date().toISOString(),messages});
  const saved=await getAccountSyncContext(env.DB,owner);
  if(messages.some(m=>!saved.known_messages.some(k=>k.message_id===m.message_id&&k.account_email===connection.account_email)))throw Error('Imported messages could not be verified.');
  await setSetting(env.DB,progressKey,next?{query:q,next_page:next,cycle_end:cycleEnd,last_complete_at:progress.last_complete_at||null}:{last_complete_at:cycleEnd});
  return {status:next?'partial':'healthy',examined,messages_added:result.messages_added,duplicates:result.duplicates,truncated:Boolean(next),note:next?'More candidate emails remain; review coverage.':'Read-only mailbox check completed.'};
}
