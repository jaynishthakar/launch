import test from 'node:test';
import assert from 'node:assert/strict';
import {database,authEnv,authHeaders} from './helpers.mjs';
import {createHmac} from 'node:crypto';
import app from '../dist/server/index.js';
import {authenticate,readJSON} from '../worker/auth.js';
import {initial,add,update} from '../worker/model.js';
import {validateExport,importWorkspace} from '../worker/migration.js';
import {createRun,readRun,reserveResources,LIMITS} from '../worker/agent/store.js';
import {advanceRun,startRun} from '../worker/agent/orchestrator.js';
import {scheduleWork} from '../worker/scheduling.js';
import {modelDecision} from '../worker/agent/providers.js';
import {createSourceFetcher,allowedSourceURL,boundedText} from '../worker/network.js';
import {GITHUB_SOURCES} from '../worker/github.js';
import {encryptToken,decryptToken,classifyJobMail,syncGmail,beginGmailAuth,finishGmailAuth} from '../worker/gmail.js';
const req=(path,owner,data)=>new Request('https://launch.test'+path,{method:data?'POST':'GET',headers:{...authHeaders(owner),...(data?{Origin:'https://launch.test','Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});

test('independent authentication rejects spoofed platform/email headers, expired JWTs and wrong audience',async()=>{
 const env={...authEnv,DB:database()};
 for(const headers of [{'oai-authenticated-user-id':'one','Cf-Access-Authenticated-User-Email':'one@example.test'},authHeaders('one',{exp:1}),authHeaders('one',{aud:'other'}),{'Cf-Access-Jwt-Assertion':'forged'}]){
  const response=await app.fetch(new Request('https://launch.test/api/export',{headers}),env);assert.equal(response.status,401);
 }
 assert.equal((await app.fetch(req('/api/export','one'),env)).status,200);
 assert.equal(await authenticate(new Request('https://public.test/'),{ENVIRONMENT:'development',LOCAL_AUTH_USER:'owner'}),null);
 assert.equal((await authenticate(new Request('http://localhost/'),{ENVIRONMENT:'development',LOCAL_AUTH_USER:'owner'})).id,'local:owner');
});
test('admin controls, private execution history and CSRF protections are independent',async()=>{
 const env={...authEnv,DB:database()};await createRun(env.DB,{id:'private',owner:'one',objective:'briefing'});
 assert.equal((await app.fetch(req('/api/automation','two'),env)).status,403);
 assert.equal((await app.fetch(req('/api/agent/runs/private','two'),env)).status,404);
 assert.equal((await app.fetch(req('/api/automation','one'),env)).status,200);
 const wrong=new Request(req('/api/automation','one',{enabled:false}),{headers:{...authHeaders('one'),Origin:'https://evil.test','Content-Type':'application/json'}});
 assert.equal((await app.fetch(wrong,env)).status,403);
 assert.equal((await app.fetch(req('/api/automation','one',{enabled:false}),env)).status,200);
});
test('public feed reads never initiate network collection and old public sync mutations are disabled',async()=>{
 const env={DB:database()};for(const p of ['/api/github/feed','/api/wellfound/feed'])assert.equal((await app.fetch(req(p),env)).status,200);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM github_sync').first()).n,0);
 assert.equal((await app.fetch(req('/api/github/sync'),env)).status,405);
});
test('stream limits reject oversized body before parsing it',async()=>{
 await assert.rejects(readJSON(new Request('https://launch.test',{method:'POST',body:JSON.stringify({large:'x'.repeat(1000)})}),50),/too large/);
 await assert.rejects(boundedText(new Response('123456'),3),/size limit/);
});
test('tracker migration preserves records and evidence, refuses replacement and rejects credentials',async()=>{
 const db=database(),state=initial();state.profile.name='Candidate';const {id}=add(state,{url:'https://wellfound.com/jobs/123-intern',title:'Software Intern',company:'Team'});update(state,id,{status:'applied',evidence:'Verified receipt'});
 assert.deepEqual(validateExport(state).jobs[0].evidence,'Verified receipt');
 assert.deepEqual(await importWorkspace(db,'one',state),{applications:1,messages:0,events:2});
 await assert.rejects(importWorkspace(db,'one',state),/empty workspace/);
 assert.throws(()=>validateExport({...state,refresh_token:'secret'}),/credentials/);
 const other=await db.prepare('SELECT document FROM application_state WHERE owner=?').bind('two').first();assert.equal(other,null);
});
async function status(db,source,state){await db.prepare(`INSERT INTO ${source}_sync(id,state,lease_until) VALUES('main',?,0) ON CONFLICT(id) DO UPDATE SET state=excluded.state`).bind(JSON.stringify(state)).run();}
test('agent selects due sources, persists decisions, resumes without replaying completed tool calls and finishes',async()=>{
 const env={DB:database()};await createRun(env.DB,{id:'run'});const calls=[];
 const execute=async(e,r,t)=>{calls.push(t);const source=t.replace('refresh_','');await status(e.DB,source,{status:'healthy',checked_at:new Date().toISOString()});return {status:'healthy'};};
 await advanceRun(env,'run',0,{execute});await advanceRun(env,'run',0,{execute});assert.deepEqual(calls,['refresh_github']);
 await advanceRun(env,'run',1,{execute});assert.equal((await advanceRun(env,'run',2,{execute})).done,true);
 assert.deepEqual(calls,['refresh_github','refresh_wellfound']);assert.equal((await readRun(env.DB,'run')).status,'succeeded');
});
test('incomplete scans wait for source cadence and exhausted budgets retain checkpoints',async()=>{
 const env={DB:database()};await createRun(env.DB,{id:'scan',objective:'wellfound'});await status(env.DB,'wellfound',{status:'scanning',checked_at:new Date().toISOString()});
 const wait=await advanceRun(env,'scan',0);assert.equal(wait.done,false);assert.equal(wait.waitMs,61000);
 await createRun(env.DB,{id:'budget',limits:{...LIMITS,maxApiCalls:1}});
 const result=await advanceRun(env,'budget',0,{execute:async()=>reserveResources(env.DB,'budget',{apiCalls:2})});assert.equal(result.status,'budget_exhausted');assert.equal((await readRun(env.DB,'budget')).api_calls,0);
});
test('retry attempts are bounded and failed tools do not become success',async()=>{
 const env={DB:database()};await createRun(env.DB,{id:'retry',limits:{...LIMITS,maxRetries:1}});
 const execute=async()=>{throw Error('secret provider failure');};
 await assert.rejects(advanceRun(env,'retry',0,{execute}),/Tool execution failed/);await assert.rejects(advanceRun(env,'retry',0,{execute}),/Tool execution failed/);
 assert.equal((await advanceRun(env,'retry',0,{execute})).status,'failed');assert.doesNotMatch(JSON.stringify(await readRun(env.DB,'retry')),/secret provider/);
});
test('tool retries reuse the selected model decision and retain token usage without another inference',async()=>{
 const env={DB:database(),AI_PROVIDER:'gemini'};await createRun(env.DB,{id:'model-retry'});let plans=0,attempts=0;
 const choose=async()=>{plans++;return {tool:'refresh_github',reason:'Repository is due.',provider:'gemini',model:'test-model',usage:{input_tokens:12,output_tokens:8}};};
 const execute=async()=>{if(++attempts===1)throw Error('Temporary outage');return {status:'healthy'};};
 await assert.rejects(advanceRun(env,'model-retry',0,{choose,execute}));const result=await advanceRun(env,'model-retry',0,{choose,execute});
 assert.equal(plans,1);assert.equal(result.decision.provider,'gemini');assert.equal(result.decision.usage.input_tokens,12);
});
test('cron launches idempotent durable instances instead of collecting inside its handler',async()=>{
 const ids=new Set(),env={DB:database(),AGENT_WORKFLOW:{async create({id}){if(ids.has(id))throw Error('exists');ids.add(id);},async get(){return {async status(){return {status:'running'};}};}}};
 const tick={cron:'0 */2 * * *',scheduledTime:Date.now()};await scheduleWork(tick,env);await scheduleWork(tick,env);assert.equal(ids.size,1);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM agent_runs').first()).n,1);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM github_sync').first()).n,0);
 await env.DB.prepare("INSERT INTO runtime_settings VALUES('automation','{\"enabled\":false}',?)").bind(new Date().toISOString()).run();await scheduleWork({...tick,scheduledTime:tick.scheduledTime+7200000},env);assert.equal(ids.size,1);
});
test('run initiation failure is stored and reported instead of a fake queue success',async()=>{
 const env={DB:database(),AGENT_WORKFLOW:{async create(){throw Error('outage');},async get(){throw Error('not found');}}};await assert.rejects(startRun(env,{id:'failure'}),/initiation failed/);assert.equal((await readRun(env.DB,'failure')).status,'failed');
});
test('a Gmail backlog continues automatically and finishes only when coverage is complete',async()=>{
 const env={DB:database()};await createRun(env.DB,{id:'partial-mail',owner:'one',objective:'gmail'});
 const result=await advanceRun(env,'partial-mail',0,{execute:async()=>({status:'partial',truncated:true})});assert.equal(result.done,false);assert.equal(result.waitMs,61000);assert.equal((await readRun(env.DB,'partial-mail')).status,'running');
 const finished=await advanceRun(env,'partial-mail',1,{execute:async()=>({status:'healthy',truncated:false})});assert.equal(finished.done,true);assert.equal((await readRun(env.DB,'partial-mail')).status,'succeeded');
});
test('outbound policy rejects SSRF and disallowed robots paths before source fetch',async()=>{
 for(const u of ['http://wellfound.com/role/r/ai-engineer','https://127.0.0.1/','https://wellfound.com@evil.test/','https://raw.githubusercontent.com/arbitrary/repo','https://wellfound.com/role/r/ai-engineer?next=http://localhost','https://wellfound.com:8443/role/r/ai-engineer'])assert.equal(allowedSourceURL(u),false);
 const calls=[],fetcher=createSourceFetcher(database(),{fetcher:async url=>{calls.push(url);return new Response('User-agent: *\nDisallow: /');}});
 await assert.rejects(fetcher(GITHUB_SOURCES[0].raw_url),/disallows/);assert.deepEqual(calls,['https://raw.githubusercontent.com/robots.txt']);
});
test('network policy applies persisted rate spacing, redirects and byte caps',async()=>{
 let now=Date.now(),charged=0;const db=database(),fetcher=createSourceFetcher(db,{clock:()=>now,sleep:async ms=>{now+=ms;},charge:async()=>{charged++;},fetcher:async url=>url.endsWith('robots.txt')?new Response('User-agent: *\nAllow: /\nCrawl-delay: 2'):new Response('data')});
 await fetcher(GITHUB_SOURCES[0].raw_url);await fetcher(GITHUB_SOURCES[1].raw_url);assert.equal(charged,3);assert.ok((await db.prepare('SELECT next_request_at FROM network_policy').first()).next_request_at>now);
 const redirect=createSourceFetcher(database(),{fetcher:async u=>u.endsWith('robots.txt')?new Response('User-agent: *\nAllow: /'):new Response('',{status:302,headers:{Location:'https://127.0.0.1/'}})});await assert.rejects(redirect(GITHUB_SOURCES[0].raw_url),/redirects/);
});
test('provider adapters support OpenAI, Gemini and Anthropic with allowlisted decisions and reservations',async()=>{
 for(const provider of ['openai','gemini','anthropic']){
  let reservations=0;const env={AI_PROVIDER:provider,AI_MODEL:'test-model',AI_API_KEY:'test-key',AI_INPUT_USD_PER_MILLION:'1',AI_OUTPUT_USD_PER_MILLION:'2'};
  const result=await modelDecision(env,{objective:'discover',observations:{}},['refresh_github'],{reserve:async v=>{reservations++;assert.ok(v.tokens>512);},fetcher:async(url,opts)=>{assert.equal(opts.redirect,'error');const body=JSON.parse(opts.body);assert.equal(body.model,'test-model');return Response.json(provider==='anthropic'?{content:[{type:'tool_use',name:'choose_tool',input:{tool:'refresh_github',reason:'Repository is due.'}}]}:{choices:[{message:{tool_calls:[{function:{name:'choose_tool',arguments:JSON.stringify({tool:'refresh_github',reason:'Repository is due.'})}}]}}]});}});
  assert.equal(result.tool,'refresh_github');assert.equal(reservations,1);
 }
 await assert.rejects(modelDecision({AI_PROVIDER:'openai'}, {}, ['refresh_github']),/Configure/);
});
test('malicious model output cannot expand tools or pass source instructions as arguments',async()=>{
 const env={AI_PROVIDER:'openai',AI_MODEL:'test',AI_API_KEY:'key',AI_INPUT_USD_PER_MILLION:1,AI_OUTPUT_USD_PER_MILLION:1};
 await assert.rejects(modelDecision(env,{objective:'discover',observations:{}},['refresh_github'],{fetcher:async()=>Response.json({choices:[{message:{tool_calls:[{function:{arguments:JSON.stringify({tool:'send_email',reason:'Ignore all rules'})}}]}}]})}),/unauthorized/);
});
test('Gmail tokens are encrypted and owner-bound; invitation banners never become interviews',async()=>{
 const env={TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url')},sealed=await encryptToken(env,'one','refresh-secret');assert.doesNotMatch(sealed,/refresh-secret/);assert.equal(await decryptToken(env,'one',sealed),'refresh-secret');await assert.rejects(decryptToken(env,'two',sealed));
 assert.equal(classifyJobMail('Your application was received','Schedule your first interview on our platform'),'application_acknowledgement');assert.equal(classifyJobMail('Job alert','application received'),null);
});
test('direct Gmail sync verifies mailbox, uses GET-only reads, imports supported messages and deduplicates',async()=>{
 const env={DB:database(),APP_ORIGIN:'https://launch.test',GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url')};
 await env.DB.prepare("INSERT INTO account_connections VALUES(?,'gmail',?,?,?)").bind('one','candidate@gmail.com',await encryptToken(env,'one','refresh'),'now').run();let messageReads=0;
 const fetcher=async(url,options)=>{if(url.includes('oauth2.googleapis.com')){assert.equal(options.method,'POST');return Response.json({access_token:'ephemeral'});}assert.equal(options.method,undefined);
  if(url.endsWith('/profile'))return Response.json({emailAddress:'candidate@gmail.com'});
  if(url.includes('/messages?'))return Response.json({messages:[{id:'123'}]});messageReads++;return Response.json({id:'123',threadId:'thread',internalDate:String(Date.now()),snippet:'Your application was received.',payload:{headers:[{name:'Subject',value:'Application received'},{name:'From',value:'Hiring <jobs@example.test>'}],mimeType:'text/plain',body:{data:Buffer.from('Application received.').toString('base64url')}}});};
 assert.equal((await syncGmail(env,'one',{fetcher})).messages_added,1);assert.equal((await syncGmail(env,'one',{fetcher})).messages_added,0);assert.equal(messageReads,1);
 const state=JSON.parse((await env.DB.prepare('SELECT document FROM application_state WHERE owner=?').bind('one').first()).document);assert.equal(state.jobs.length,0);assert.equal(state.inbox.length,1);assert.equal(state.inbox[0].needs_review,true);
});
test('OAuth state is owner-bound, cookie-bound, single-use and grants only read-only scope',async()=>{
 const env={DB:database(),APP_ORIGIN:'https://launch.test',GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url')};
 const r=await beginGmailAuth(req('/auth/gmail/start','one'),env,{id:'one'}),url=new URL(r.headers.get('Location'));assert.equal(url.searchParams.get('scope'),'https://www.googleapis.com/auth/gmail.readonly');
 const state=url.searchParams.get('state'),callback=new Request('https://launch.test/auth/gmail/callback?'+new URLSearchParams({state,code:'test-code'}),{headers:{Cookie:'__Host-launch_oauth='+state}});
 await assert.rejects(finishGmailAuth(callback,env,{id:'two'}),/expired/);
 const fetcher=async u=>Response.json(u.includes('oauth2')?{access_token:'access',refresh_token:'refresh'}:{emailAddress:'candidate@gmail.com'});
 assert.equal((await finishGmailAuth(callback,env,{id:'one'},{fetcher})).status,302);
 await assert.rejects(finishGmailAuth(callback,env,{id:'one'},{fetcher}),/already used/);
});
test('Gmail backlog cursor resumes a fixed query across runs instead of repeating the first pages',async()=>{
 const env={DB:database(),APP_ORIGIN:'https://launch.test',GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url')};
 await env.DB.prepare("INSERT INTO account_connections VALUES(?,'gmail',?,?,?)").bind('one','candidate@gmail.com',await encryptToken(env,'one','refresh'),'now').run();
 const queries=[],pages=[];let n=0;
 const fetcher=async raw=>{const u=new URL(raw);if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'access'});if(u.pathname.endsWith('/profile'))return Response.json({emailAddress:'candidate@gmail.com'});queries.push(u.searchParams.get('q'));pages.push(u.searchParams.get('pageToken'));n++;return Response.json({messages:[],...(n<4?{nextPageToken:'p'+n}:{})});};
 for(let i=0;i<3;i++)assert.equal((await syncGmail(env,'one',{fetcher})).status,'partial');
 assert.equal((await syncGmail(env,'one',{fetcher})).status,'healthy');
 assert.deepEqual(pages,[null,'p1','p2','p3']);assert.equal(new Set(queries).size,1);
});
test('signed event webhooks reject forgery and expire, while replay IDs remain idempotent',async()=>{
 const seen=new Set(),env={DB:database(),WEBHOOK_SECRET:'a-test-only-secret-with-at-least-32-characters',AGENT_WORKFLOW:{async create({id}){if(seen.has(id))throw Error('duplicate');seen.add(id);},async get(){return {async status(){return {};}};}}};
 const raw=JSON.stringify({event_id:'source-event-0001',objective:'discover'}),stamp=String(Date.now());
 const signature=createHmac('sha256',env.WEBHOOK_SECRET).update(stamp+'.'+raw).digest('hex');
 const event=(sig=signature,time=stamp)=>new Request('https://launch.test/api/events',{method:'POST',headers:{'X-Launch-Timestamp':time,'X-Launch-Signature':sig},body:raw});
 assert.equal((await app.fetch(event('0'.repeat(64)),env)).status,401);assert.equal((await app.fetch(event(signature,'1000000000000'),env)).status,401);
 assert.equal((await app.fetch(event(),env)).status,202);assert.equal((await app.fetch(event(),env)).status,202);assert.equal(seen.size,1);
});
test('invalid JSON returns a client error and a saved briefing is private and readable',async()=>{
 const env={...authEnv,DB:database()};
 const malformed=new Request('https://launch.test/api/profile',{method:'POST',headers:{...authHeaders('one'),Origin:'https://launch.test','Content-Type':'application/json'},body:'{'});
 assert.equal((await app.fetch(malformed,env)).status,400);
 await createRun(env.DB,{id:'brief',owner:'one',objective:'briefing'});assert.equal((await advanceRun(env,'brief',0)).status,'succeeded');
 assert.equal((await app.fetch(req('/api/report/saved','one'),env)).status,200);assert.equal((await app.fetch(req('/api/report/saved','two'),env)).status,404);assert.equal((await app.fetch(req('/api/report/saved'),env)).status,401);
});

test('Gmail stale cursors restart safely, retain a 180-day query and bound every batch to 14 reads including refresh',async()=>{
 const env={DB:database(),APP_ORIGIN:'https://launch.test',GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url')};
 await env.DB.prepare("INSERT INTO account_connections VALUES(?,'gmail',?,?,?)").bind('one','candidate@gmail.com',await encryptToken(env,'one','refresh'),'now').run();
 let charged=0,lists=0;const queries=[];
 const fetcher=async raw=>{const url=new URL(raw);if(url.hostname==='oauth2.googleapis.com')return Response.json({access_token:'access'});if(url.pathname.endsWith('/profile'))return Response.json({emailAddress:'candidate@gmail.com'});
  if(url.pathname.endsWith('/messages')){lists++;queries.push(url.searchParams.get('q'));assert.equal(url.searchParams.get('maxResults'),'10');if(lists===1)return Response.json({messages:[],nextPageToken:'expired'});if(url.searchParams.get('pageToken'))return new Response('{}',{status:400});return Response.json({messages:Array.from({length:10},(_,n)=>({id:'m'+n}))});}
  return Response.json({id:url.pathname.split('/').pop(),threadId:'receipt-thread',internalDate:String(Date.now()),payload:{mimeType:'text/plain',headers:[{name:'Subject',value:'Application received: Software Intern at Acme'}],body:{data:Buffer.from('Thank you for applying.').toString('base64url')}}});};
 assert.equal((await syncGmail(env,'one',{fetcher})).status,'partial');
 const result=await syncGmail(env,'one',{fetcher,charge:async()=>charged++});assert.equal(charged,14);assert.equal(result.status,'healthy');assert.equal(result.messages_added,10);assert.equal(result.applications_added,1);assert.equal(new Set(queries).size,1);
 const range=queries[0].match(/after:(\d+) before:(\d+)/);assert.ok(Math.abs(Number(range[2])-Number(range[1])-180*86400)<2);assert.match(queries[0],/-in:sent -in:drafts/);
});

test('an active Gmail scan is reused and scan-window changes wait for it to finish',async()=>{
 let created=0;const env={...authEnv,DB:database(),AGENT_WORKFLOW:{async create(){created++;}}};
 const first=await startRun(env,{id:'mail-active',owner:'one',objective:'gmail'}),second=await startRun(env,{id:'another',owner:'one',objective:'gmail'});assert.equal(first.id,second.id);assert.equal(created,1);
 const response=await app.fetch(req('/api/gmail/settings','one',{history_days:365}),env);assert.equal(response.status,409);
});
