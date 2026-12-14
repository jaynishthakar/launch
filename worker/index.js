import {handleDeviceAccess,DEVICE_HTML,DEVICE_JS} from './device-auth.js';
import {authenticate,sameOriginJSON,readJSON,readText} from './auth.js';
import {rateLimit,getSetting,setSetting} from './operations.js';
import {startRun} from './agent/orchestrator.js';
import {listRuns} from './agent/store.js';
import {beginGmailAuth,finishGmailAuth,gmailStatus,configureGmailScan} from './gmail.js';
import {gmailErrorReport} from './gmail-errors.js';
import {importWorkspace} from './migration.js';
import {createSourceFetcher} from './network.js';
import {initial,mutate,report,summary,today} from './model.js';
import {syncWellfound,readFeed,resolveWellfoundLink} from './wellfound.js';
import {getAccountSyncContext,ingestAccountUpdates,updateInboxItem} from './account-sync.js';
import {accountTools} from './account-tools.js';
import {syncGithub,readGithubFeed,getGithubListing} from './github.js';
import {matchesGithub} from '../src/github-filters.js';
const HTML='__HTML__', CSS='__CSS__', JS='__JS__';
const ASSETS='__ASSETS__';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'"};
function reply(data,status=200,type='application/json'){return new Response(type==='application/json'?JSON.stringify(data):data,{status,headers:{...headers,'Content-Type':type+'; charset=utf-8'}});}
export default {async fetch(request,env,ctx){
 const url=new URL(request.url), path=url.pathname;
 try {
 const identity=await authenticate(request,env),owner=identity?.id;
 if(path==='/healthz')return reply({ok:true,service:'launch'});
 if(path==='/auth/login')return identity?Response.redirect(url.origin+'/',302):reply(DEVICE_HTML,200,'text/html');
 if(path==='/auth/device.js'&&request.method==='GET')return reply(DEVICE_JS,200,'text/javascript');
 if(['/auth/device','/auth/logout'].includes(path))return await handleDeviceAccess(request,env);
 if(path.startsWith('/auth/gmail/')){
  if(!identity)return reply({error:'Unlock this device before connecting Gmail.'},401);
  if(request.method!=='GET')return reply({error:'Method not allowed'},405);
  try{return path==='/auth/gmail/start'?await beginGmailAuth(request,env,identity):path==='/auth/gmail/callback'?await finishGmailAuth(request,env,identity):reply({error:'Not found'},404);}catch(error){
   const diagnostic={...gmailErrorReport(error,path.endsWith('/start')?'start':'callback'),checked_at:new Date().toISOString()};
   try{await setSetting(env.DB,'gmail-connection-issue:'+owner,diagnostic);}catch{}
   console.log(JSON.stringify({event:'gmail_connection_failed',...diagnostic}));
   return reply(diagnostic,400);
  }
 }
 if(path==='/api/events'&&request.method==='POST'){
  // Signed application event; the secret is never included in URLs or browser bundles.
  if(!env.WEBHOOK_SECRET)return reply({error:'Webhook is not configured.'},503);
  const raw=await readText(request,4096);
  const stamp=request.headers.get('X-Launch-Timestamp')||'',signature=request.headers.get('X-Launch-Signature')||'';
  if(!/^\d{13}$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>300000)return reply({error:'Expired event'},401);
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  if(!/^[a-f0-9]{64}$/.test(signature)||!await crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),x=>parseInt(x,16)),new TextEncoder().encode(stamp+'.'+raw)))return reply({error:'Invalid event signature'},401);
  const input=JSON.parse(raw);if(input.objective!=='discover'||!/^[a-zA-Z0-9_-]{8,80}$/.test(input.event_id||''))return reply({error:'Invalid event'},400);
  if(!await rateLimit(env.DB,'webhook',{limit:10,windowMs:3600000}))return reply({error:'Rate limit exceeded'},429);
  const run=await startRun(env,{id:'event-'+input.event_id,objective:'discover',trigger:'webhook'});return reply({run_id:run.id,status:run.status},202);
 }
 if(['/api/agent/runs','/api/agent/run','/api/automation','/api/connections','/api/gmail/settings','/api/gmail/disconnect','/api/restore'].includes(path)||path.startsWith('/api/agent/runs/')){
  if(!identity)return reply({error:'Unlock this device to access your workspace.'},401);
  if(!env.DB)return reply({error:'Storage is unavailable'},503);
  if(request.method==='POST'&&!sameOriginJSON(request))return reply({error:'Same-origin JSON requests required'},403);
  if(request.method==='POST'&&!await rateLimit(env.DB,'operation:'+owner,{limit:20}))return reply({error:'Rate limit exceeded'},429);
  if(path==='/api/agent/runs'&&request.method==='GET')return reply({runs:await listRuns(env.DB,identity),admin:identity.admin});
  if(path.startsWith('/api/agent/runs/')&&request.method==='GET'){
   const id=path.slice('/api/agent/runs/'.length),run=await env.DB.prepare('SELECT owner FROM agent_runs WHERE id=?').bind(id).first();
   if(!run||(!identity.admin&&run.owner!==owner))return reply({error:'Run not found'},404);
   const steps=await env.DB.prepare('SELECT * FROM agent_steps WHERE run_id=? ORDER BY step_number').bind(id).all();return reply({steps:steps.results.map(r=>({...r,result:r.result?JSON.parse(r.result):null}))});
  }
  if(path==='/api/agent/run'&&request.method==='POST'){
   const input=await readJSON(request,4096),objective=input.objective||'discover';
   if(!['discover','wellfound','github','gmail','briefing'].includes(objective))return reply({error:'Unknown objective'},400);
   if(['discover','wellfound','github'].includes(objective)&&!identity.admin)return reply({error:'Admin access required'},403);
   if(objective==='gmail'&&!await env.DB.prepare("SELECT owner FROM account_connections WHERE owner=? AND provider='gmail'").bind(owner).first())return reply({error:'Connect Gmail in Accounts before scanning.'},400);
   if(!await rateLimit(env.DB,'run:'+owner,{limit:6,windowMs:3600000}))return reply({error:'Hourly run limit exceeded'},429);
   const run=await startRun(env,{owner:['discover','wellfound','github'].includes(objective)?'system':owner,objective});return reply({run_id:run.id,status:run.status},202);
  }
  if(path==='/api/automation'){
   if(!identity.admin)return reply({error:'Admin access required'},403);
   if(request.method==='GET')return reply({...await getSetting(env.DB,'automation',{enabled:true}),schedules:[{objective:'discover',cadence:'Every two hours'},{objective:'gmail',cadence:'Hourly, connected mailboxes only'},{objective:'briefing',cadence:'Daily at 20:00 Asia/Kolkata'}],provider:env.AI_PROVIDER||'rules'});
   if(request.method==='POST'){const input=await readJSON(request,4096);if(typeof input.enabled!=='boolean')return reply({error:'enabled must be boolean'},400);await setSetting(env.DB,'automation',{enabled:input.enabled});return reply({enabled:input.enabled});}
  }
  if(path==='/api/connections'&&request.method==='GET'){
   const rows=await env.DB.prepare('SELECT provider,account_email,updated_at FROM account_connections WHERE owner=?').bind(owner).all();
   const run=await env.DB.prepare("SELECT id,status,created_at,updated_at FROM agent_runs WHERE owner=? AND objective='gmail' ORDER BY created_at DESC LIMIT 1").bind(owner).first();
   return reply({connections:rows.results,gmail_configured:Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.TOKEN_ENCRYPTION_KEY&&env.APP_ORIGIN),gmail_scan:await gmailStatus(env,owner),gmail_run:run});
  }
  if(path==='/api/gmail/settings'&&request.method==='POST')return reply(await configureGmailScan(env,owner,await readJSON(request,4096)));
  if(path==='/api/gmail/disconnect'&&request.method==='POST'){
   await env.DB.prepare("DELETE FROM account_connections WHERE owner=? AND provider='gmail'").bind(owner).run();
   return reply({ok:true});
  }
  if(path==='/api/restore'&&request.method==='POST')return reply(await importWorkspace(env.DB,owner,await readJSON(request,2000000)));
  return reply({error:'Method not allowed'},405);
 }

 if(request.method==='GET'&&path.startsWith('/out/wellfound/')){
  if(!await rateLimit(env.DB,'outbound:'+String(request.headers.get('cf-connecting-ip')||'local'),{limit:20}))return reply({error:'Please wait before opening more listings.'},429);
  const resolved=await resolveWellfoundLink(env.DB,path.slice('/out/wellfound/'.length),{fetcher:createSourceFetcher(env.DB)});
  if(resolved.url)return new Response(null,{status:302,headers:{Location:resolved.url,'Cache-Control':'no-store'}});
  return reply('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Launch · Listing unavailable</title><link rel="stylesheet" href="/style.css"><main class="sign-in-panel"><h1>We couldn’t open this listing.</h1><p>'+resolved.error+'</p><a class="button primary" href="/">Return to Launch</a></main></html>',200,'text/html');
 }
 if(path==='/mcp'&&request.method==='POST'){
  const rpc=await readJSON(request);
  const answer=result=>reply({jsonrpc:'2.0',id:rpc.id,result});
  if(rpc.method==='server/discover')return answer({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
  if(rpc.method==='tools/list')return answer({tools:[{name:'refresh_wellfound',description:'Refresh Launch’s shared cache of public Wellfound listings. Resumable batches; never submits applications or edits personal records.',inputSchema:{type:'object',properties:{},additionalProperties:false}},{name:'wellfound_status',description:'Read the automatic Wellfound collector status and source coverage.',inputSchema:{type:'object',properties:{},additionalProperties:false}},...accountTools,{name:'refresh_github',description:'Refresh public listings from Launch’s six configured GitHub repositories. Respects a two-hour cache and never applies to jobs or edits personal records.',inputSchema:{type:'object',properties:{},additionalProperties:false}},{name:'github_status',description:'Read repository discovery coverage, errors and a sample of India/remote technical internships matching the configured 2028 graduation preferences. Source-reported eligibility needs verification.',inputSchema:{type:'object',properties:{},additionalProperties:false}}]});
  if(rpc.method==='tools/call'){
   if(!owner)return answer({isError:true,content:[{type:'text',text:'Unlock this device to use the workspace tools.'}]});
   try{
    if(!await rateLimit(env.DB,'mcp:'+owner,{limit:30}))throw Error('Tool rate limit exceeded.');
    if(['refresh_github','github_status'].includes(rpc.params?.name)){
     if(rpc.params.name==='refresh_github'){if(!identity.admin)throw Error('Admin access required.');const run=await startRun(env,{objective:'github'});return answer({content:[{type:'text',text:'Refresh queued: '+run.id}]});}
     const feed=await readGithubFeed(env.DB),result={sync:feed.sync,sources:feed.sources,total_collected:feed.total_collected,recommended:feed.jobs.filter(j=>matchesGithub(j)).slice(0,12),coverage_note:feed.coverage_note};
     return answer({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
    }
    if(['get_application_sync_context','ingest_account_updates'].includes(rpc.params?.name)){
     const result=rpc.params.name==='get_application_sync_context'?await getAccountSyncContext(env.DB,owner):await ingestAccountUpdates(env.DB,owner,rpc.params.arguments||{});
     return answer({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
    }
    if(!['refresh_wellfound','wellfound_status'].includes(rpc.params?.name))throw Error('Unknown tool.');
    if(rpc.params.name==='refresh_wellfound'){if(!identity.admin)throw Error('Admin access required.');const run=await startRun(env,{objective:'wellfound'});return answer({content:[{type:'text',text:'Refresh queued: '+run.id}]});}
    const row=await env.DB.prepare("SELECT state FROM wellfound_sync WHERE id='main'").first();
    const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM wellfound_jobs').first();
    const result={sync:row?JSON.parse(row.state):null,total_collected:count.total};
    return answer({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
   }catch(error){return answer({isError:true,content:[{type:'text',text:String(error.message||error)}]});}
  }
  return reply({jsonrpc:'2.0',id:rpc.id,error:{code:-32601,message:'Method not found'}});
 }
 if(request.method==='GET'&&Object.hasOwn(ASSETS,path)){const asset=ASSETS[path];return new Response(Uint8Array.from(atob(asset.data),c=>c.charCodeAt(0)),{headers:{...headers,'Content-Type':asset.type,'Cache-Control':'private, max-age=3600'}});}
 if(request.method==='GET'&&['/','/app.js','/style.css'].includes(path))return reply(path==='/'?HTML:path==='/app.js'?JS:CSS,200,path==='/'?'text/html':path==='/app.js'?'text/javascript':'text/css');
 if(!path.startsWith('/api/'))return reply({error:'Not found'},404);
 if(['/api/github/feed','/api/wellfound/feed'].includes(path)&&request.method==='GET'){
  if(!env.DB)return reply({error:'Discovery storage is unavailable.'},503);
  return reply(path==='/api/github/feed'?await readGithubFeed(env.DB):await readFeed(env.DB));
 }
 if(['/api/github/sync','/api/wellfound/sync'].includes(path))return reply({error:'Use the private Automation controls to start a background refresh.'},405);
 if(!owner){
  if(request.method==='GET'&&path==='/api/state'){const preview=initial();return reply({...preview,summary:summary(preview),today:today(),revision:0,public_preview:true});}
  return reply({error:'Unlock this device to access your application records.'},401);
 }
 try{
  if(!env.DB)throw Error('Database binding unavailable.');
  if(!['GET','POST'].includes(request.method))return reply({error:'Method not allowed'},405);
  if(request.method==='POST'&&!sameOriginJSON(request))return reply({error:'Same-origin JSON requests required'},403);
  if(request.method==='POST'&&!await rateLimit(env.DB,'write:'+owner,{limit:60}))return reply({error:'Rate limit exceeded'},429);
  await env.DB.prepare('INSERT OR IGNORE INTO application_state(owner,document,revision) VALUES(?,?,0)').bind(owner,JSON.stringify(initial())).run();
  const row=await env.DB.prepare('SELECT document,revision FROM application_state WHERE owner=?').bind(owner).first();const state=JSON.parse(row.document);
  if(request.method==='GET'){
   for(const job of state.jobs)if(job.source==='wellfound'&&/\/jobs\/\d+\/?$/.test(job.url))job.open_url='/out/wellfound/'+job.url.match(/\/jobs\/(\d+)/)[1];
   if(path==='/api/state')return reply({...state,today:today(),summary:summary(state),revision:row.revision,identity:{email:identity.email,admin:identity.admin}});
   if(path==='/api/report')return reply(report(state),200,'text/markdown');
   if(path==='/api/report/saved'){const saved=await env.DB.prepare('SELECT day,report,created_at FROM daily_reports WHERE owner=? ORDER BY day DESC LIMIT 1').bind(owner).first();return saved?reply(saved):reply({error:'No saved briefing yet. Prepare one in Automation.'},404);}
   if(path==='/api/export')return reply(state);
   return reply({error:'Not found'},404);
  }
  const input=await readJSON(request);
  let result;try{result=path==='/api/github/track'?mutate(state,'/api/jobs',await getGithubListing(env.DB,String(input.id||''))):path.startsWith('/api/inbox/')?updateInboxItem(state,decodeURIComponent(path.slice('/api/inbox/'.length)),input):mutate(state,path,input);}catch(e){return reply({error:e.message},400);}
  const document=JSON.stringify(state);if(document.length>2000000)return reply({error:'Tracker is full; export your data before adding more records.'},413);
  const saved=await env.DB.prepare('UPDATE application_state SET document=?,revision=revision+1 WHERE owner=? AND revision=?').bind(document,owner,row.revision).run();
  if(!saved.meta.changes)return reply({error:'Another update happened. Refresh and retry; your change was not saved.'},409);
  return reply(result);
 }catch(e){if(e.status)return reply({error:e.message},e.status);console.error(JSON.stringify({event:'storage_failure',request_id:request.headers.get('cf-ray')||null}));return reply({error:'Unable to access storage. Please retry.'},500);}
}catch(error){return reply({error:error.status?error.message:'Operation failed. Check configuration and execution history.'},error.status||500);}
}};
