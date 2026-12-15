import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {database,authEnv,authHeaders} from './helpers.mjs';
import app from '../dist/server/index.js';
import {initial,report} from '../worker/model.js';
import {getAccountSyncContext,ingestAccountUpdates} from '../worker/account-sync.js';
import {validateExport,importWorkspace} from '../worker/migration.js';
import {encryptToken,syncGmail} from '../worker/gmail.js';

const date='2026-12-01T10:00:00Z';
const message={message_id:'irrelevant',thread_id:'thread-1',subject:'Receipt-like newsletter fixture',from:'jobs@example.test',summary:'Unrelated message fixture.',company:'Example',category:'application_acknowledgement',received_at:date,source_url:'https://mail.google.com/mail/u/0/#all/irrelevant',application_url:'https://wellfound.com/jobs/123-example'};
const payload=messages=>({provider:'gmail',account_email:'candidate@gmail.com',verified_source:true,checked_at:date,messages});
const environment=()=>({...authEnv,DB:database()});
async function state(env){return JSON.parse((await env.DB.prepare("SELECT document FROM application_state WHERE owner='one'").first()).document);}
async function change(env,id,body,owner='one',origin='https://launch.test'){
 return app.fetch(new Request('https://launch.test/api/inbox/'+encodeURIComponent(id),{method:'POST',headers:{...authHeaders(owner),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
}
async function seeded(){const env=environment();await ingestAccountUpdates(env.DB,'one',payload([message]));return {env,id:(await state(env)).inbox[0].id};}

test('dismissal is persistent and reversible without removing applications or changing message review state',async()=>{
 const {env,id}=await seeded(),before=await state(env);
 assert.equal((await change(env,id,{dismissed:true})).status,200);let saved=await state(env);assert.ok(saved.inbox[0].dismissed_at);assert.equal(saved.inbox[0].reviewed,false);assert.deepEqual(saved.jobs,before.jobs);
 const first=saved.inbox[0].dismissed_at;await change(env,id,{dismissed:true});assert.equal((await state(env)).inbox[0].dismissed_at,first);
 assert.equal((await change(env,id,{reviewed:true})).status,400);
 assert.equal((await change(env,id,{dismissed:false})).status,200);saved=await state(env);assert.equal(saved.inbox[0].dismissed_at,undefined);assert.equal(saved.inbox[0].subject,message.subject);assert.equal(saved.inbox[0].reviewed,false);
});

test('dismissed receipts stay deduplicated and cannot update a newly tracked application until restored',async()=>{
 const {env,id}=await seeded();await change(env,id,{dismissed:true});
 const added=await app.fetch(new Request('https://launch.test/api/jobs',{method:'POST',headers:{...authHeaders('one'),Origin:'https://launch.test','Content-Type':'application/json'},body:JSON.stringify({url:message.application_url,title:'Software Intern',company:'Example'})}),env);assert.equal(added.status,200);
 const imported=await ingestAccountUpdates(env.DB,'one',payload([message]));assert.equal(imported.duplicates,1);assert.equal(imported.messages_added,0);assert.equal(imported.unmatched,0);assert.equal((await state(env)).jobs[0].status,'new');
 const context=await getAccountSyncContext(env.DB,'one');assert.equal(context.known_messages.length,1);assert.equal(context.unmatched_messages.length,0);
 await change(env,id,{dismissed:false});await ingestAccountUpdates(env.DB,'one',payload([]));assert.equal((await state(env)).jobs[0].status,'applied');
});

test('dismissed messages are excluded from digest replies and cannot anchor an unrelated thread reply',async()=>{
 const {env,id}=await seeded();await app.fetch(new Request('https://launch.test/api/jobs',{method:'POST',headers:{...authHeaders('one'),Origin:'https://launch.test','Content-Type':'application/json'},body:JSON.stringify({url:message.application_url,title:'Software Intern',company:'Example'})}),env);
 await ingestAccountUpdates(env.DB,'one',payload([]));const linked=(await state(env)).inbox[0].application_id;assert.ok(linked);await change(env,id,{dismissed:true});
 await ingestAccountUpdates(env.DB,'one',payload([{...message,message_id:'thread-reply',subject:'Assessment fixture',category:'assessment',company:'',application_url:undefined,source_url:'https://mail.google.com/mail/u/0/#all/reply',received_at:'2026-12-02T10:00:00Z'}]));
 const saved=await state(env);assert.equal(saved.jobs.find(j=>j.id===linked).status,'applied');assert.equal(saved.inbox.find(m=>m.message_id==='thread-reply').application_id,null);
 const replies=report(saved).split('## Job replies and assessments')[1].split('## Coverage')[0];assert.doesNotMatch(replies,/Receipt-like newsletter fixture/);assert.match(replies,/Assessment fixture/);
});

test('Gmail scanning skips dismissed provider IDs without fetching or writing the original email',async()=>{
 const {env,id}=await seeded();await change(env,id,{dismissed:true});Object.assign(env,{APP_ORIGIN:'https://launch.test',GOOGLE_CLIENT_ID:'fixture-client',GOOGLE_CLIENT_SECRET:'fixture-secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,1).toString('base64url')});
 await env.DB.prepare("INSERT INTO account_connections VALUES(?,'gmail',?,?,?)").bind('one','candidate@gmail.com',await encryptToken(env,'one','fixture-refresh'),date).run();
 const calls=[];const fetcher=async(url,options)=>{calls.push({url,method:options.method||'GET'});if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-access'});if(url.endsWith('/profile'))return Response.json({emailAddress:'candidate@gmail.com'});if(url.includes('/messages?'))return Response.json({messages:[{id:'irrelevant'}]});throw Error('Dismissed message must not be fetched.');};
 const result=await syncGmail(env,'one',{fetcher});assert.equal(result.messages_added,0);assert.equal(result.unmatched,0);assert.equal(calls.length,3);assert.ok(calls.filter(c=>c.url.includes('gmail.googleapis.com')).every(c=>c.method==='GET'));assert.ok((await state(env)).inbox[0].dismissed_at);
});

test('dismissal controls enforce owner isolation, same-origin requests and a boolean action',async()=>{
 const {env,id}=await seeded();
 for(const [owner,origin,body,status] of [['','https://launch.test',{dismissed:true},401],['two','https://launch.test',{dismissed:true},400],['one','https://evil.test',{dismissed:true},403],['one','https://launch.test',{dismissed:'true'},400]])assert.equal((await change(env,id,body,owner,origin)).status,status);
 assert.equal((await state(env)).inbox[0].dismissed_at,undefined);
});

test('backup and restore preserve dismissal decisions and cannot reactivate them on re-import',async()=>{
 const {env,id}=await seeded();await change(env,id,{dismissed:true});const saved=await state(env),backup=validateExport(saved);assert.equal(backup.inbox[0].dismissed_at,saved.inbox[0].dismissed_at);
 const restored=database();await importWorkspace(restored,'one',backup);assert.equal((await ingestAccountUpdates(restored,'one',payload([message]))).messages_added,0);assert.equal((await getAccountSyncContext(restored,'one')).unmatched_messages.length,0);
 assert.throws(()=>validateExport({...saved,inbox:[{...saved.inbox[0],dismissed_at:'invalid-date'}]}),/timestamp/);
 const old=structuredClone(saved);delete old.inbox[0].dismissed_at;assert.equal(validateExport(old).inbox[0].dismissed_at,undefined);
});

test('the rendered inbox hides dismissed messages and exposes a dismissal action and restore folder',async()=>{
 const fixture=initial();fixture.inbox=[{...message,id:'visible',subject:'VISIBLE_FIXTURE'},{...message,id:'dismissed',subject:'DISMISSED_FIXTURE',dismissed_at:date}];
 const result=await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {Inbox} from './src/Accounts.jsx';export const html=renderToStaticMarkup(React.createElement(Inbox,{state:${JSON.stringify(fixture)},api:()=>{},reload:()=>{},toast:()=>{}}));`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs'});
 const module={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 assert.match(module.exports.html,/VISIBLE_FIXTURE/);assert.doesNotMatch(module.exports.html,/DISMISSED_FIXTURE/);assert.match(module.exports.html,/Dismiss from tracker/);assert.match(module.exports.html,/Dismissed \(1\)/);
});
