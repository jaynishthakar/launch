import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {database,authHeaders} from './helpers.mjs';
import app from '../dist/server/index.js';
import gateway from '../pages/worker.js';
import {tokenDigest} from '../worker/device-auth.js';
const key='test-only-'+ 'a'.repeat(48);
const environment=()=>({ENVIRONMENT:'production',AUTH_MODE:'device',ADMIN_EMAILS:'owner@example.test',OWNER_ACCESS_KEY:key,DB:database()});
const request=(path,{body,cookie,origin='https://launch.test',headers={},method=body?'POST':'GET'}={})=>new Request('https://launch.test'+path,{method,headers:{...headers,...(cookie?{Cookie:cookie}:{}),...(body?{Origin:origin,'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
async function unlock(env){const response=await app.fetch(request('/auth/device',{body:{key}}),env);assert.equal(response.status,200);return response.headers.get('set-cookie').split(';')[0];}

test('anonymous site and feeds work without configuration, while private data and controls remain inaccessible',async()=>{
 const env=environment();delete env.OWNER_ACCESS_KEY;
 for(const path of ['/','/auth/login','/auth/device.js','/api/github/feed','/api/wellfound/feed'])assert.equal((await app.fetch(request(path),env)).status,200);
 const state=await (await app.fetch(request('/api/state'),env)).json();assert.equal(state.public_preview,true);assert.equal(state.jobs.length,0);
 for(const path of ['/api/export','/api/connections','/api/agent/runs','/api/automation','/api/report/saved'])assert.equal((await app.fetch(request(path,{headers:{...authHeaders('one'),'oai-authenticated-user-id':'owner'}}),env)).status,401);
 assert.equal((await app.fetch(request('/auth/device',{body:{key}}),env)).status,503);
});

test('one-time device unlock stores hashes only, keeps private records across requests and revokes on logout',async()=>{
 const env=environment();const response=await app.fetch(request('/auth/device',{body:{key}}),env);assert.equal(response.status,200);
 const setCookie=response.headers.get('set-cookie');for(const flag of ['__Host-launch_device=','HttpOnly','Secure','SameSite=Lax','Path=/','Max-Age=7776000'])assert.ok(setCookie.includes(flag));
 const cookie=setCookie.split(';')[0],token=cookie.split('=')[1];const row=await env.DB.prepare('SELECT * FROM device_sessions').first();assert.equal(row.token_hash,await tokenDigest(token));assert.equal(row.key_fingerprint,await tokenDigest(key));assert.ok(!JSON.stringify(row).includes(token));assert.ok(!JSON.stringify(row).includes(key));
 assert.equal((await app.fetch(request('/api/profile',{cookie,body:{name:'Private Candidate'}}),env)).status,200);
 const state=await (await app.fetch(request('/api/state',{cookie}),env)).json();assert.equal(state.profile.name,'Private Candidate');assert.equal(state.identity.admin,true);
 assert.notEqual((await (await app.fetch(request('/api/state'),env)).json()).profile.name,'Private Candidate');
 assert.equal((await app.fetch(request('/auth/logout',{cookie,body:{}}),env)).status,200);
 assert.equal((await app.fetch(request('/api/export',{cookie}),env)).status,401);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM device_sessions').first()).n,0);
});

test('expired sessions, key rotation, owner changes and forged cookies fail closed',async()=>{
 const env=environment(),cookie=await unlock(env);
 assert.equal((await app.fetch(request('/api/export',{cookie}),{...env,OWNER_ACCESS_KEY:'changed-'+key})).status,401);
 assert.equal((await app.fetch(request('/api/export',{cookie}),{...env,ADMIN_EMAILS:'other@example.test'})).status,401);
 assert.equal((await app.fetch(request('/api/export',{cookie:'__Host-launch_device='+'f'.repeat(64)}),env)).status,401);
 await env.DB.prepare('UPDATE device_sessions SET expires_at=1').run();assert.equal((await app.fetch(request('/api/export',{cookie}),env)).status,401);
});

test('unlock requires same-origin JSON, HTTPS and a bounded correct key; repeated guesses are limited',async()=>{
 const env=environment();assert.equal((await app.fetch(request('/auth/device'),env)).status,405);
 assert.equal((await app.fetch(request('/auth/device',{body:{key},origin:'https://evil.test'}),env)).status,403);
 assert.equal((await app.fetch(new Request('http://launch.test/auth/device',{method:'POST',headers:{Origin:'http://launch.test','Content-Type':'application/json'},body:JSON.stringify({key})}),env)).status,403);
 assert.equal((await app.fetch(request('/auth/device',{body:{key:'b'.repeat(2000)}}),env)).status,413);
 for(let i=0;i<4;i++)assert.equal((await app.fetch(request('/auth/device',{body:{key:'wrong'.repeat(10)}}),env)).status,401);
 assert.equal((await app.fetch(request('/auth/device',{body:{key}}),env)).status,429);
});

test('cross-origin logout cannot revoke a device, and D1 failures give a generic response',async()=>{
 const env=environment(),cookie=await unlock(env);
 assert.equal((await app.fetch(request('/auth/logout',{cookie,body:{},origin:'https://evil.test'}),env)).status,403);
 assert.equal((await app.fetch(request('/api/export',{cookie}),env)).status,200);
 const broken={...env,DB:{prepare(){throw Error('sensitive backend details');}}};
 const response=await app.fetch(request('/api/export',{cookie}),broken);assert.equal(response.status,500);assert.ok(!(await response.text()).includes('sensitive'));
});

test('Pages service binding preserves original URL, body, cookies, origin and backend response',async()=>{
 const original=request('/auth/device?example=1',{body:{key},cookie:'example=cookie'});let received;
 const response=await gateway.fetch(original,{BACKEND:{async fetch(req){received=req;return new Response('accepted',{status:201,headers:{'Set-Cookie':'example=new; HttpOnly'}});}}});
 assert.equal(received,original);assert.equal(received.url,original.url);assert.equal(received.headers.get('Origin'),'https://launch.test');assert.equal(received.headers.get('Cookie'),'example=cookie');assert.deepEqual(await received.json(),{key});assert.equal(response.status,201);assert.equal(response.headers.get('set-cookie'),'example=new; HttpOnly');
 for(const env of [{},{BACKEND:{fetch(){throw Error('secret internal URL');}}}]){const failure=await gateway.fetch(request('/'),env);assert.equal(failure.status,503);assert.ok(!(await failure.text()).includes('secret'));}
});

test('production generator creates a private backend and a Pages binding without Access or browser secrets',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'launch-config-'));await writeFile(join(directory,'wrangler.jsonc'),await readFile(new URL('../wrangler.jsonc',import.meta.url)));
 const settings={workerName:'test-backend',pagesProjectName:'test-launch',accountId:'test-account',databaseName:'test-database',databaseId:'test-id',domain:'launch.example.test',adminEmails:['owner@example.test']};
 await writeFile(join(directory,'deployment.settings.json'),JSON.stringify(settings));const script=resolve('scripts/configure-production.mjs');
 const result=spawnSync(process.execPath,[script],{cwd:directory,encoding:'utf8'});assert.equal(result.status,0,result.stderr);
 const backend=JSON.parse(await readFile(join(directory,'wrangler.production.json'))),pages=JSON.parse(await readFile(join(directory,'.local/pages-production/wrangler.jsonc')));
 assert.equal(pages.account_id,undefined,'Pages rejects account_id in its config; the runner supplies the account as an environment variable.');
 assert.equal(backend.workers_dev,false);assert.equal(backend.preview_urls,false);assert.ok(backend.compatibility_flags.includes('fetch_redirect_error'),'Production must support the no-redirect Google token exchange.');assert.deepEqual(backend.routes,[]);assert.equal(backend.vars.AUTH_MODE,'device');assert.equal(backend.vars.LOCAL_AUTH_USER,undefined);assert.equal(backend.vars.OWNER_ACCESS_KEY,undefined);assert.equal(Object.hasOwn(backend.vars,'GOOGLE_CLIENT_ID'),false,'An empty variable must not replace the Google client ID secret during a future deploy.');assert.equal(backend.triggers.crons.length,3);assert.deepEqual(pages.services,[{binding:'BACKEND',service:'test-backend'}]);assert.equal(pages.vars,undefined);
 await writeFile(join(directory,'deployment.settings.json'),JSON.stringify({...settings,domain:'example.test'}));assert.notEqual(spawnSync(process.execPath,[script],{cwd:directory}).status,0);
 // Cloudflare Git builds cannot access the deliberately ignored local settings.
 // The environment must take precedence even when a stale local file exists.
 const fromEnvironment=spawnSync(process.execPath,[script],{cwd:directory,encoding:'utf8',env:{...process.env,LAUNCH_DEPLOYMENT_SETTINGS:JSON.stringify({...settings,workerName:'connected-worker',workersDev:true})}});
 assert.equal(fromEnvironment.status,0,fromEnvironment.stderr);
 const configured=JSON.parse(await readFile(join(directory,'wrangler.production.json')));assert.equal(configured.name,'connected-worker');assert.equal(configured.d1_databases[0].database_id,'test-id');assert.equal(configured.workers_dev,true);assert.equal(configured.vars.AUTH_MODE,'device');assert.equal(configured.preview_urls,false);
 const invalid=spawnSync(process.execPath,[script],{cwd:directory,encoding:'utf8',env:{...process.env,LAUNCH_DEPLOYMENT_SETTINGS:'not-json-private-value'}});assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/valid JSON/);assert.ok(!invalid.stderr.includes('not-json-private-value'));
});
