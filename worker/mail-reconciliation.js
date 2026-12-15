import {add} from './model.js';
import {normalizeApplicationURL,normalizedCompany,normalizedRole} from './mail-analysis.js';

function compatible(job,message){
 return (!message.company||normalizedCompany(job.company)===normalizedCompany(message.company))&&
  (!message.role||normalizedRole(job.title)===normalizedRole(message.role))&&
  (!message.application_reference||!job.application_reference||message.application_reference===job.application_reference);
}
export function rememberMailLinks(index,job,message={}){
 if(message.dismissed_at)return;
 const links=index.get(job.id)||new Set();
 for(const raw of [job.url,...(message.application_urls||[message.application_url])]){const url=normalizeApplicationURL(raw);if(url&&!url.startsWith('https://mail.google.com/'))links.add(url);}
 index.set(job.id,links);
}
export function indexMailLinks(state){
 const index=new Map();for(const job of state.jobs)rememberMailLinks(index,job);
 for(const message of state.inbox)if(!message.dismissed_at&&message.application_id)rememberMailLinks(index,{id:message.application_id},message);
 return index;
}
export function matchMail(state,message,linksByJob=indexMailLinks(state)){
 if(message.dismissed_at)return {reason:'Dismissed message'};
 if(message.match_locked)return {job:state.jobs.find(j=>j.id===message.application_id),reason:'manual'};
 if(message.application_id){const job=state.jobs.find(j=>j.id===message.application_id);if(job)return {job,reason:message.match_reason||'explicit application'};}
 const urls=(message.application_urls||[message.application_url]).filter(Boolean).map(normalizeApplicationURL);
 if(urls.length>1)return {reason:'Email references several job postings'};
 let candidates=state.jobs.filter(j=>urls.some(u=>linksByJob.get(j.id)?.has(u)));
 if(candidates.length)return candidates.length===1?{job:candidates[0],reason:'job link'}:{reason:'Several applications match the job links'};
 if(message.thread_id){
  const ids=new Set(state.inbox.filter(m=>!m.dismissed_at&&m.id!==message.id&&m.account_email===message.account_email&&m.thread_id===message.thread_id&&m.application_id).map(m=>m.application_id));
  candidates=state.jobs.filter(j=>ids.has(j.id));
  if(candidates.length)return candidates.length===1&&compatible(candidates[0],message)?{job:candidates[0],reason:'email thread'}:{reason:'Thread contains conflicting application details'};
 }
 if(message.company&&message.role){
  candidates=state.jobs.filter(j=>normalizedCompany(j.company)===normalizedCompany(message.company)&&normalizedRole(j.title)===normalizedRole(message.role));
  candidates=candidates.filter(j=>!message.application_reference||!j.application_reference||message.application_reference===j.application_reference);
  candidates=candidates.filter(j=>!urls.length||!linksByJob.get(j.id)?.size||urls.some(u=>linksByJob.get(j.id).has(u)));
  if(candidates.length)return candidates.length===1?{job:candidates[0],reason:'company and role'}:{reason:'Several applications have this company and role'};
 }
 return {reason:'No unique application match'};
}
export function createMailApplication(state,message,{company=message.company,role=message.role}={}){
 if(!String(company||'').trim()||!String(role||'').trim())throw Error('Enter the company and role from the original email.');
 const result=add(state,{source:'email',url:message.source_url,company,title:role});
 const job=state.jobs.find(j=>j.id===result.id);
 if(message.application_reference)job.application_reference=message.application_reference;
 return {job,added:!result.duplicate};
}
