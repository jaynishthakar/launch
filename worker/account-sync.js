import {initial,add,update,stamp} from './model.js';
import {matchMail,createMailApplication,indexMailLinks,rememberMailLinks} from './mail-reconciliation.js';
import {normalizeApplicationURL} from './mail-analysis.js';

export const MESSAGE_CATEGORIES=['application_acknowledgement','recruiter_reply','assessment','interview_request','interview_confirmed','rejection','offer','follow_up'];
const ACCOUNT_STATUSES=['applied','response','assessment','interview','rejected','offer','expired','withdrawn'];
const clean=(value,max=1600)=>String(value??'').trim().slice(0,max);
function timestamp(value,label){
 if(!value||!/(Z|[+-]\d\d:\d\d)$/.test(value)||!Number.isFinite(Date.parse(value)))throw Error(label+' needs an ISO timestamp with timezone.');
 return new Date(value).toISOString();
}
function noCredentials(value,depth=0){
 if(depth>8)throw Error('Sync payload is too deeply nested.');
 if(!value||typeof value!=='object')return;
 for(const [key,item] of Object.entries(value)){
  if(/password|cookie|authorization|access_token|refresh_token|client_secret/i.test(key))throw Error('Credentials and browser sessions must never be included in sync data.');
  noCredentials(item,depth+1);
 }
}
function applicationURL(value){const url=normalizeApplicationURL(value);if(!url)throw Error('Expected an HTTPS application link.');return url;}
function sourceURL(value,provider){
 if(!value)return '';
 const u=new URL(value),hosts=provider==='gmail'?['mail.google.com']:['wellfound.com','www.wellfound.com'];
 if(u.protocol!=='https:'||!hosts.includes(u.hostname)||u.username||u.password)throw Error('Unexpected source reference URL.');
 return u.href;
}
async function ownedState(db,owner){
 if(!owner)throw Error('Sign in to synchronize personal records.');
 await db.prepare('INSERT OR IGNORE INTO application_state(owner,document,revision) VALUES(?,?,0)').bind(owner,JSON.stringify(initial())).run();
 const row=await db.prepare('SELECT document,revision FROM application_state WHERE owner=?').bind(owner).first();
 const state=JSON.parse(row.document);state.inbox??=[];state.account_sync??={};
 return {state,revision:row.revision};
}
async function saveOwned(db,owner,state,revision){
 const document=JSON.stringify(state);if(document.length>2000000)throw Error('Workspace is full. Export records before synchronizing more messages.');
 const saved=await db.prepare('UPDATE application_state SET document=?,revision=revision+1 WHERE owner=? AND revision=?').bind(document,owner,revision).run();
 if(!saved.meta.changes)throw Error('Workspace changed during sync. Read current context and retry the same batch; records are deduplicated.');
}
function privateEvent(state,kind,detail,jobId=null){state.events.unshift({id:crypto.randomUUID(),job_id:jobId,kind,detail,created_at:stamp()});}
function applyMessageStatus(state,message,job){
 if(!job||message.dismissed_at)return;
 message.application_id=job.id;
 const previous=Date.parse(job.status_observed_at||job.applied_at||0)||0;
 if(message.category==='application_acknowledgement'&&(!job.applied_at||Date.parse(job.applied_at)>Date.parse(message.received_at)))job.applied_at=message.received_at;
 if(Date.parse(message.received_at)<previous)return;
 const mapped={application_acknowledgement:'applied',recruiter_reply:'response',assessment:'assessment',interview_request:'response',interview_confirmed:'interview',rejection:'rejected',offer:'offer'}[message.category];
 if(!mapped)return;
 if(['offer','rejected','expired','withdrawn','archived'].includes(job.status)&&job.status!==mapped){message.needs_review=true;return;}
 if(mapped==='assessment'&&job.status==='interview')return;
 if(mapped==='applied'&&!['new','shortlisted','draft','applied'].includes(job.status))return;
 if(mapped==='response'&&['assessment','interview','offer','rejected','expired','withdrawn'].includes(job.status))return;
 if(mapped==='interview'&&!message.interview_at){message.needs_review=true;return;}
 const changes={status:mapped,evidence:`Gmail: ${message.subject} (${message.received_at}); message ${message.message_id}`};
 if(message.interview_at)changes.interview_at=message.interview_at;
 if(message.interview_link)changes.interview_link=message.interview_link;
 if(job.status!==mapped||(mapped==='interview'&&job.interview_at!==changes.interview_at))update(state,job.id,changes);
 job.status_observed_at=message.received_at;
 if(mapped==='applied'&&(!job.applied_at||Date.parse(job.applied_at)>Date.parse(message.received_at)))job.applied_at=message.received_at;
}
export async function getAccountSyncContext(db,owner){
 const {state}=await ownedState(db,owner);
 return {account_sync:state.account_sync,applications:state.jobs.map(j=>({id:j.id,source:j.source,url:j.url,title:j.title,company:j.company,status:j.status,source_status:j.source_status||null})),known_messages:state.inbox.map(m=>({provider:m.provider,account_email:m.account_email,message_id:m.message_id})),unmatched_messages:state.inbox.filter(m=>!m.dismissed_at&&!m.application_id).map(m=>({id:m.id,subject:m.subject,company:m.company,application_url:m.application_url||null}))};
}
export async function ingestAccountUpdates(db,owner,input){
 noCredentials(input);
 if(!['wellfound','gmail'].includes(input.provider))throw Error('Expected Wellfound or Gmail sync data.');
 if(input.verified_source!==true)throw Error('Read the authenticated source successfully before recording a connection.');
 const email=clean(input.account_email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('The verified source account email is required.');
 const checked=timestamp(input.checked_at,'Source check');
 const applications=input.applications||[],messages=input.messages||[];
 if(!Array.isArray(applications)||!Array.isArray(messages)||applications.length>200||messages.length>100)throw Error('Sync at most 200 applications and 100 messages per batch.');
 if(input.provider!=='gmail'&&messages.length)throw Error('Email messages require the Gmail source.');
 const {state,revision}=await ownedState(db,owner);
 const result={applications_added:0,applications_updated:0,messages_added:0,duplicates:0,unmatched:0};
 for(const record of applications){
  if(!ACCOUNT_STATUSES.includes(record.status)||!clean(record.evidence))throw Error('Each application needs a supported observed status and source evidence.');
  const observed=timestamp(record.observed_at||checked,'Application observation');
  const added=add(state,{...record,source:'wellfound'});const job=state.jobs.find(j=>j.id===added.id);
  if(!added.duplicate)result.applications_added++;
  if(!job.status_observed_at||Date.parse(observed)>=Date.parse(job.status_observed_at)){
   job.source_status=clean(record.source_status||record.status,150);
   if(record.status==='applied'&&!['new','shortlisted','draft','applied'].includes(job.status))continue;
   if(record.status==='response'&&['assessment','interview','offer','rejected','expired','withdrawn'].includes(job.status))continue;
   const changes={status:record.status,evidence:clean(record.evidence)};
   if(record.interview_at)changes.interview_at=timestamp(record.interview_at,'Interview');
   if(record.interview_link)changes.interview_link=clean(record.interview_link,1000);
   if(job.status!==record.status||(record.status==='interview'&&job.interview_at!==changes.interview_at)){update(state,job.id,changes);result.applications_updated++;}
   job.status_observed_at=observed;
   if(record.applied_at)job.applied_at=timestamp(record.applied_at,'Application date');
   else if(record.status==='applied'&&!job.applied_at)job.applied_at=observed;
  }
 }
 for(const raw of messages){
  if(!MESSAGE_CATEGORIES.includes(raw.category)||!clean(raw.message_id))throw Error('Each message needs a provider ID and a job-related category.');
  const id='gmail:'+email+':'+clean(raw.message_id,250);
  if(state.inbox.some(m=>m.id===id)){result.duplicates++;continue;}
 const message={id,provider:'gmail',account_email:email,message_id:clean(raw.message_id,250),thread_id:clean(raw.thread_id,250),from:clean(raw.from,350),subject:clean(raw.subject,500),summary:clean(raw.summary,1800),category:raw.category,company:clean(raw.company,250),role:clean(raw.role,250),application_reference:clean(raw.application_reference,100),identity_confidence:raw.identity_confidence==='explicit'?'explicit':'partial',submission_confirmed:raw.submission_confirmed===true,received_at:timestamp(raw.received_at,'Message receipt'),source_url:sourceURL(raw.source_url,'gmail'),application_id:null,application_url:raw.application_url?applicationURL(raw.application_url):null,needs_review:raw.needs_review===true,reviewed:false,imported_at:stamp()};
  if(raw.application_urls){if(!Array.isArray(raw.application_urls)||raw.application_urls.length>3)throw Error('At most three application links per email.');message.application_urls=raw.application_urls.map(applicationURL);}
  if(raw.application_id){if(!state.jobs.some(j=>j.id===raw.application_id))throw Error('Message application is not in this workspace.');message.application_id=raw.application_id;}
  if(!message.source_url)throw Error('A Gmail source link is required.');
  if(raw.action_at)message.action_at=timestamp(raw.action_at,'Action date');
  if(raw.interview_at)message.interview_at=timestamp(raw.interview_at,'Interview');
  if(raw.interview_link){const u=new URL(raw.interview_link);if(u.protocol!=='https:')throw Error('Expected an HTTPS interview link.');message.interview_link=u.href;}
  state.inbox.unshift(message);result.messages_added++;
  privateEvent(state,'email_received',`${message.company||message.from}: ${message.subject}`,message.application_id);
 }
 const chronological=state.inbox.filter(m=>!m.dismissed_at).sort((a,b)=>Date.parse(a.received_at)-Date.parse(b.received_at)||a.id.localeCompare(b.id));
 const mailLinks=indexMailLinks(state);
 // Receipts anchor conversations even when Gmail returns the newest replies first.
 for(const message of chronological){
  const match=matchMail(state,message,mailLinks);let job=match.job;
  if(!job&&!message.match_locked&&match.reason==='No unique application match'&&message.category==='application_acknowledgement'&&message.submission_confirmed&&message.identity_confidence==='explicit'&&message.company&&message.role){
   const created=createMailApplication(state,message);job=created.job;if(created.added)result.applications_added++;message.match_reason='application receipt';
  }else message.match_reason=match.reason;
  if(job){message.application_id=job.id;rememberMailLinks(mailLinks,job,message);applyMessageStatus(state,message,job);}
 }
 // Reconcile earlier messages against applications found later in the batch.
 for(const message of chronological){if(!message.application_id&&!message.match_locked){const match=matchMail(state,message,mailLinks);message.match_reason=match.reason;if(match.job){applyMessageStatus(state,message,match.job);rememberMailLinks(mailLinks,match.job,message);}}}
 result.unmatched=state.inbox.filter(m=>!m.dismissed_at&&!m.application_id).length;
 if(input.provider==='wellfound'&&input.profile){
  for(const key of ['name','education','graduation','skills','projects','portfolio','summary'])if(input.profile[key])state.profile[key]=clean(input.profile[key],3000);
 }
 state.account_sync[input.provider]={status:'verified',account_email:email,last_checked_at:checked,method:input.provider==='gmail'?'Gmail authorized connection':'Signed-in Wellfound observation',last_result:result};
 await saveOwned(db,owner,state,revision);
 return {...result,account:state.account_sync[input.provider]};
}
export function updateInboxItem(state,id,input){
 const item=(state.inbox||[]).find(m=>m.id===id);if(!item)throw Error('Message not found.');
 if(Object.hasOwn(input,'dismissed')){
  if(typeof input.dismissed!=='boolean')throw Error('dismissed must be true or false.');
  if(input.dismissed)item.dismissed_at ||= stamp();else delete item.dismissed_at;
  return {ok:true,dismissed:input.dismissed};
 }
 if(item.dismissed_at)throw Error('Restore this message before editing it.');
 if(Object.hasOwn(input,'reviewed'))item.reviewed=input.reviewed===true;
 if(Object.hasOwn(input,'application_id')){
  if(input.application_id&&!state.jobs.some(j=>j.id===input.application_id))throw Error('Application not found in your workspace.');
  item.application_id=input.application_id||null;
  item.match_locked=true;item.match_reason='manual';
 }
 if(input.create_application===true){if(item.application_id)throw Error('This message is already linked to an application.');const created=createMailApplication(state,item,{company:clean(input.company,250),role:clean(input.role,250)});item.application_id=created.job.id;item.match_locked=true;item.match_reason='manual';}
 if(item.application_id)for(const message of (state.inbox||[]).filter(m=>!m.dismissed_at&&m.application_id===item.application_id).sort((a,b)=>Date.parse(a.received_at)-Date.parse(b.received_at)))applyMessageStatus(state,message,state.jobs.find(j=>j.id===item.application_id));
 return {ok:true};
}
