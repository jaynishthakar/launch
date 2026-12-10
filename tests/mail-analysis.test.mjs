import test from 'node:test';
import assert from 'node:assert/strict';
import {database,authEnv,authHeaders} from './helpers.mjs';
import {analyzeGmailMessage,extractMailIdentity,classifyJobMail} from '../worker/mail-analysis.js';
import {ingestAccountUpdates,updateInboxItem} from '../worker/account-sync.js';
import {initial,add,update} from '../worker/model.js';
import {validateExport} from '../worker/migration.js';
import app from '../dist/server/index.js';
const received='2026-12-01T10:00:00Z';
const gmail=(subject='Application received: Software Intern at Acme',body='Thank you for applying. Company: Acme',extra={})=>({id:'receipt',threadId:'thread1',internalDate:String(Date.parse(received)),payload:{mimeType:'text/plain',headers:[{name:'Subject',value:subject},{name:'From',value:'Acme Careers <jobs@acme.test>'}],body:{data:Buffer.from(body).toString('base64url')}},...extra});
const payload=messages=>({provider:'gmail',account_email:'candidate@gmail.com',verified_source:true,checked_at:received,messages});
const read=async(db,owner='one')=>JSON.parse((await db.prepare('SELECT document FROM application_state WHERE owner=?').bind(owner).first()).document);
const save=async(db,state)=>db.prepare('UPDATE application_state SET document=? WHERE owner=?').bind(JSON.stringify(state),'one').run();

test('ordinary and HTML-only receipts extract explicit role/company without keeping bodies',()=>{
 const receipt=analyzeGmailMessage(gmail());assert.equal(receipt.company,'Acme');assert.equal(receipt.role,'Software Intern');assert.equal(receipt.submission_confirmed,true);assert.equal(receipt.category,'application_acknowledgement');assert.equal(receipt.body,undefined);
 const html=gmail('Application confirmation','');html.payload.mimeType='text/html';html.payload.body.data=Buffer.from('<script>Company: Evil</script><p>Thank you for applying.</p><p>Company: Example Ltd</p><p>Role: ML Intern</p><blockquote>Role: Old Role</blockquote>').toString('base64url');
 const parsed=analyzeGmailMessage(html);assert.equal(parsed.company,'Example Ltd');assert.equal(parsed.role,'ML Intern');assert.doesNotMatch(parsed.summary,/Evil|Old Role/);
 assert.equal(extractMailIdentity('Thanks for applying to Acme for a Backend Engineer position','','').role,'Backend Engineer');
});

test('sent mail, job alerts, incomplete applications and invitation banners do not establish submission',()=>{
 assert.equal(analyzeGmailMessage(gmail(undefined,undefined,{labelIds:['SENT']})),null);
 assert.equal(classifyJobMail('Job alert: Acme','Thank you for applying'),null);
 assert.equal(classifyJobMail('Finish your application to Acme','Your application remains incomplete.'),'follow_up');
 const banner=analyzeGmailMessage(gmail('Application received: Software Intern at Acme','Thank you for applying. Schedule an interview on our platform.'));assert.equal(banner.category,'application_acknowledgement');assert.equal(banner.interview_at,undefined);
 const invite=analyzeGmailMessage(gmail('Interview confirmation','Your interview is next Tuesday.'));assert.equal(invite.category,'interview_request');assert.equal(invite.interview_at,undefined);
 const booked=analyzeGmailMessage(gmail('Interview confirmed','2026-12-14T11:00:00+05:30'));assert.equal(booked.category,'interview_confirmed');assert.equal(booked.interview_at,'2026-12-14T05:30:00.000Z');
});

test('a clear receipt creates a dated application once and preserves its Gmail permalink through backup',async()=>{
 const db=database(),message=analyzeGmailMessage(gmail());const first=await ingestAccountUpdates(db,'one',payload([message]));assert.equal(first.applications_added,1);await ingestAccountUpdates(db,'one',payload([message]));
 const state=await read(db);assert.equal(state.jobs.length,1);assert.equal(state.inbox.length,1);assert.equal(state.jobs[0].source,'email');assert.equal(state.jobs[0].status,'applied');assert.equal(state.jobs[0].applied_at,new Date(received).toISOString());assert.match(state.jobs[0].url,/#all\/receipt$/);assert.equal(state.inbox[0].application_id,state.jobs[0].id);
 const backup=validateExport(state);assert.equal(backup.jobs[0].url,state.jobs[0].url);assert.equal(backup.inbox[0].role,'Software Intern');
});

test('partial receipts and generic interest acknowledgements stay for review',async()=>{
 const db=database();const vague=analyzeGmailMessage(gmail('Thank you for applying to Acme','Thank you for applying.'));
 const interest=analyzeGmailMessage(gmail('Interest in Software Intern at Acme','Thank you for your interest in the Software Intern at Acme.'));
 await ingestAccountUpdates(db,'one',payload([vague,{...interest,message_id:'interest'}]));const state=await read(db);assert.equal(state.jobs.length,0);assert.equal(state.inbox.length,2);assert.ok(state.inbox.every(m=>!m.application_id));
});

test('replies use mailbox-bound threads, update existing applications and never duplicate receipts',async()=>{
 const db=database();await ingestAccountUpdates(db,'one',payload([analyzeGmailMessage(gmail())]));
 const reply={...analyzeGmailMessage(gmail('Coding assessment','Please complete the online assessment.')),message_id:'assessment',received_at:'2026-12-02T10:00:00Z',company:'',role:''};
 await ingestAccountUpdates(db,'one',payload([reply]));let state=await read(db);assert.equal(state.jobs.length,1);assert.equal(state.jobs[0].status,'assessment');assert.equal(state.inbox.find(m=>m.message_id==='assessment').match_reason,'email thread');
 await ingestAccountUpdates(db,'one',{...payload([{...reply,message_id:'other-account'}]),account_email:'other@gmail.com'});state=await read(db);assert.equal(state.inbox.find(m=>m.message_id==='other-account').application_id,null);
});

test('same-company roles stay separate and duplicate company-role candidates require review',async()=>{
 const db=database();await ingestAccountUpdates(db,'one',payload([analyzeGmailMessage(gmail())]));let state=await read(db);
 const second=add(state,{source:'linkedin',url:'https://www.linkedin.com/jobs/view/123',company:'Acme',title:'ML Intern'});await save(db,state);
 await ingestAccountUpdates(db,'one',payload([{...analyzeGmailMessage(gmail('Application update','Company: Acme\nRole: ML Intern')),message_id:'ml',thread_id:'other'}]));state=await read(db);assert.equal(state.inbox.find(m=>m.message_id==='ml').application_id,second.id);
 add(state,{source:'linkedin',url:'https://www.linkedin.com/jobs/view/456',company:'Acme',title:'ML Intern'});await save(db,state);
 await ingestAccountUpdates(db,'one',payload([{...analyzeGmailMessage(gmail('Application update','Company: Acme\nRole: ML Intern')),message_id:'ambiguous',thread_id:'third'}]));state=await read(db);assert.equal(state.inbox.find(m=>m.message_id==='ambiguous').application_id,null);assert.match(state.inbox.find(m=>m.message_id==='ambiguous').match_reason,/Several/);
});

test('batch order is chronological, terminal decisions resist regressions and old receipts retain original submission date',async()=>{
 const db=database(),receipt=analyzeGmailMessage(gmail());const reject={...receipt,message_id:'reject',category:'rejection',received_at:'2026-12-03T10:00:00Z'};
 await ingestAccountUpdates(db,'one',payload([reject,receipt]));await ingestAccountUpdates(db,'one',payload([{...receipt,message_id:'late-assessment',category:'assessment',received_at:'2026-12-04T10:00:00Z'}]));
 const state=await read(db);assert.equal(state.jobs[0].status,'rejected');assert.equal(state.jobs[0].applied_at,new Date(received).toISOString());assert.equal(state.inbox[0].needs_review,true);
});

test('manual linking applies evidence immediately and explicit unmatching survives later sync',async()=>{
 const db=database(),receipt={...analyzeGmailMessage(gmail()),role:'',company:''};await ingestAccountUpdates(db,'one',payload([receipt]));let state=await read(db);
 const id=state.inbox[0].id;updateInboxItem(state,id,{create_application:true,company:'Acme',role:'Software Intern'});assert.equal(state.jobs[0].status,'applied');updateInboxItem(state,id,{application_id:null});await save(db,state);
 await ingestAccountUpdates(db,'one',payload([]));state=await read(db);assert.equal(state.inbox[0].application_id,null);assert.equal(state.inbox[0].match_locked,true);assert.equal(validateExport(state).inbox[0].match_locked,true);
});

test('exact tracked employer links match across sources without fetching email URLs',async()=>{
 const db=database();await ingestAccountUpdates(db,'one',payload([]));const state=await read(db);const {id}=add(state,{source:'github',url:'https://jobs.lever.co/acme/12345678-1234-1234-1234-123456789012',title:'Software Intern',company:'Acme'});await save(db,state);
 const receipt=analyzeGmailMessage(gmail('Application received','Thank you for applying. https://jobs.lever.co/acme/12345678-1234-1234-1234-123456789012?utm_source=email'));
 await ingestAccountUpdates(db,'one',payload([receipt]));const result=await read(db);assert.equal(result.jobs.length,1);assert.equal(result.inbox[0].application_id,id);
});

test('scan controls reject anonymous and cross-origin writes and return no secrets',async()=>{
 const env={...authEnv,DB:database()};
 const request=(path,owner,data,origin='https://launch.test')=>new Request('https://launch.test'+path,{method:data?'POST':'GET',headers:{...(owner?authHeaders(owner):{}),...(data?{Origin:origin,'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
 assert.equal((await app.fetch(request('/api/gmail/settings','',{history_days:365}),env)).status,401);
 assert.equal((await app.fetch(request('/api/gmail/settings','one',{history_days:365},'https://evil.test'),env)).status,403);
 assert.equal((await app.fetch(request('/api/gmail/settings','one',{history_days:3}),env)).status,400);
 assert.equal((await app.fetch(request('/api/gmail/settings','one',{history_days:365}),env)).status,200);
 const one=await(await app.fetch(request('/api/connections','one'),env)).json(),two=await(await app.fetch(request('/api/connections','two'),env)).json();assert.equal(one.gmail_scan.history_days,365);assert.equal(two.gmail_scan.history_days,180);assert.doesNotMatch(JSON.stringify(one),/encrypted_token|refresh_token|client_secret/);
 assert.equal((await app.fetch(request('/api/agent/run','one',{objective:'gmail'}),env)).status,400);
});

test('different posting IDs at the same company and role remain separate; multi-job footer links stay ambiguous',async()=>{
 const db=database(),first={...analyzeGmailMessage(gmail()),application_url:'https://wellfound.com/jobs/111-first',application_urls:['https://wellfound.com/jobs/111-first']};
 await ingestAccountUpdates(db,'one',payload([first]));
 const second={...first,message_id:'second-posting',thread_id:'second-thread',source_url:'https://mail.google.com/mail/u/0/#all/second',application_url:'https://wellfound.com/jobs/222-second',application_urls:['https://wellfound.com/jobs/222-second']};
 await ingestAccountUpdates(db,'one',payload([second]));let state=await read(db);assert.equal(state.jobs.length,2);assert.notEqual(state.inbox[0].application_id,state.inbox[1].application_id);
 const reply={...second,message_id:'posting-reply',category:'assessment',company:'',role:'',thread_id:'new-thread'};await ingestAccountUpdates(db,'one',payload([reply]));state=await read(db);assert.equal(state.inbox.find(m=>m.message_id==='posting-reply').application_id,state.inbox.find(m=>m.message_id==='second-posting').application_id);
 await ingestAccountUpdates(db,'one',payload([{...first,message_id:'footer',thread_id:'footer-thread',application_urls:[first.application_url,second.application_url]}]));state=await read(db);assert.equal(state.inbox.find(m=>m.message_id==='footer').application_id,null);assert.equal(state.jobs.length,2);
});
