export const defaults={name:'',summary:'',projects:'',portfolio:'',education:'',graduation:'2028',roles:'SDE, ML, AI',skills:'',locations:'Mumbai on-site, remote',availability:'June–July 2027',stipend:'₹10,000+ preferred; flexible for relevant experience'};
export const statuses=['new','shortlisted','draft','applied','response','assessment','interview','offer','rejected','expired','withdrawn','archived'];
export function initial(){return {profile:{...defaults},jobs:[],events:[],inbox:[],account_sync:{}};}
export function stamp(){return new Date().toISOString();}
export function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export function day(date){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date));}
export function canonical(raw,source){
 let u;try{u=new URL(raw);}catch{throw Error('Use a valid HTTPS job URL.');}
 if(u.protocol!=='https:'||u.username||u.password)throw Error('Use a valid HTTPS job URL.');
 if(source==='wellfound'){
  if(!['wellfound.com','www.wellfound.com'].includes(u.hostname)||!/^\/jobs\/\d+/.test(u.pathname))throw Error('Use a direct https://wellfound.com/jobs/<id> link.');
  return 'https://wellfound.com'+u.pathname.replace(/\/$/,'');
 }
 if(source==='email'){
  if(u.hostname!=='mail.google.com'||u.port||!/^#(?:all|inbox)\/[a-zA-Z0-9_-]+$/.test(u.hash))throw Error('Use the original Gmail message link.');
  return u.origin+u.pathname+u.hash;
 }
 u.hash='';return u.href;
}
function text(v,max=30000){return String(v??'').trim().slice(0,max);}
function log(state,job,kind){state.events.unshift({id:crypto.randomUUID(),job_id:job.id,kind,detail:`${job.company}: ${job.title}`,created_at:stamp()});}
export function add(state,input){
 const source=input.source||'wellfound';if(!['wellfound','github','linkedin','email'].includes(source))throw Error('Unknown source.');
 const url=canonical(input.url,source);const identity=source==='wellfound'?url.match(/\/jobs\/(\d+)/)[1]:null;const found=state.jobs.find(j=>j.url===url||(identity&&j.source==='wellfound'&&j.url.match(/\/jobs\/(\d+)/)?.[1]===identity));if(found){if(identity&&/\/jobs\/\d+-/.test(url))found.url=url;return {duplicate:true,id:found.id};}
 if(!text(input.title)||!text(input.company))throw Error('Title and company are required.');
 const job={id:crypto.randomUUID(),source,url,title:text(input.title,300),company:text(input.company,300),location:text(input.location,300),description:text(input.description),note:'',evidence:'',status:'new',created_at:stamp(),updated_at:stamp(),applied_at:'',interview_at:'',interview_link:''};
 if(source==='wellfound'&&input.open_url==='/out/wellfound/'+identity)job.open_url=input.open_url;state.jobs.unshift(job);log(state,job,'discovered');return {id:job.id,duplicate:false};
}
export function update(state,id,input){
 const job=state.jobs.find(j=>j.id===id);if(!job)throw Error('Application not found.');
 const next={...job};for(const key of ['title','company','location','description','note','evidence','status','interview_at','interview_link'])if(Object.hasOwn(input,key))next[key]=text(input[key]);
 if(!statuses.includes(next.status))throw Error('Unknown status.');
 if(!next.title||!next.company)throw Error('Title and company are required.');
 if(next.status==='applied'&&!next.evidence)throw Error('Add submission confirmation evidence before marking applied.');
 if(next.status==='interview'&&(!next.interview_at||!/(Z|[+-]\d\d:\d\d)$/.test(next.interview_at)||!Number.isFinite(Date.parse(next.interview_at))))throw Error('A confirmed interview needs a valid ISO date/time with timezone, e.g. 2027-05-01T14:00:00+05:30.');
 if(next.interview_link)canonical(next.interview_link);
 next.updated_at=stamp();if(next.status==='applied'&&!next.applied_at)next.applied_at=stamp();
 if(next.status!==job.status){log(state,next,next.status);next.status_observed_at=stamp();}Object.assign(job,next);
}
export function draft(state,id){
 const job=state.jobs.find(j=>j.id===id);if(!job)throw Error('Application not found.');
 const p=state.profile;if(!p.name||!p.summary)throw Error('Save your name and a verified experience summary in Profile first.');
 if(!['new','shortlisted','draft'].includes(job.status))throw Error('Only unsubmitted applications can be drafted.');
 if(job.company==='Verify company')throw Error('Verify the imported company and role before drafting.');
 let note=`Hi ${job.company} team,\n\nI'm ${p.name}, interested in your ${job.title} opportunity. ${p.summary}\n\n`;
 if(p.projects)note+=`Relevant work: ${p.projects}\n\n`;
 note+=`Availability: ${p.availability}.\n`;
 if(p.portfolio)note+=`Portfolio: ${p.portfolio}\n`;
 note+='\nI would welcome a conversation about how I could contribute to your team.';
 update(state,id,{status:'draft',note});return {note};
}
export function summary(s){const date=today();return {new:s.jobs.filter(j=>day(j.created_at)===date).length,applied:s.jobs.filter(j=>j.applied_at&&day(j.applied_at)===date).length,responses:s.events.filter(e=>day(e.created_at)===date&&['response','assessment','offer','rejected'].includes(e.kind)).length,interviews:s.jobs.filter(j=>j.status==='interview'&&Date.parse(j.interview_at)>=Date.now()).sort((a,b)=>Date.parse(a.interview_at)-Date.parse(b.interview_at))};}
export function report(s){const counts=summary(s);return [`# Internship digest — ${today()} (IST)`,'',`New leads: ${counts.new} · Confirmed submissions: ${counts.applied} · Response updates: ${counts.responses}`,'','## Today’s activity',...s.events.filter(e=>day(e.created_at)===today()).map(e=>`- ${e.kind}: ${e.detail}`),'','## Upcoming confirmed interviews',...counts.interviews.map(j=>`- ${j.company}: ${j.interview_at} ${j.interview_link}`),'','## Awaiting review',...s.jobs.filter(j=>['new','shortlisted','draft'].includes(j.status)).map(j=>`- ${j.company}: ${j.title} [${j.status}] ${j.url}`),'','## Job replies and assessments',...(s.inbox||[]).filter(m=>!m.dismissed_at&&(!m.reviewed||day(m.received_at)===today())).slice(0,50).map(m=>`- ${m.company||m.from}: ${m.subject} [${m.category}]${m.action_at?' — scheduled/due '+m.action_at:''} — ${m.summary} ${m.source_url}`),'','## Coverage','Wellfound: automatic public-listing discovery; check Discover for source coverage. Application submission remains manual.','GitHub: automatic discovery from configured repositories; check the GitHub workspace for coverage. Saving a lead is not submission.','LinkedIn: manual tracking only.',s.account_sync?.gmail?'Gmail: job summaries last checked '+s.account_sync.gmail.last_checked_at+'. See Inbox for source emails.':'Email replies and calendar are not connected; no updates does not mean no responses.','Calendar sync is not connected.'].join('\n');}
export function mutate(s,path,input){
 if(path==='/api/profile'){for(const key of Object.keys(defaults))if(Object.hasOwn(input,key))s.profile[key]=text(input[key]);return {ok:true};}
 if(path==='/api/jobs')return add(s,input);
 if(path==='/api/import'){
  const records=input.records;if(!Array.isArray(records)||!records.length||records.length>500)throw Error('Import 1–500 job records.');
  const result={imported:0,duplicates:0,errors:[]};records.forEach((r,i)=>{try{if(!r||typeof r!=='object'||Array.isArray(r))throw Error('Expected a job object.');if(r.source&&r.source!=='wellfound')throw Error('Automatic import supports Wellfound only.');const added=add(s,r);result[added.duplicate?'duplicates':'imported']++;}catch(e){result.errors.push(`Row ${i+1}: ${e.message}`);}});return result;
 }
 const m=path.match(/^\/api\/jobs\/([^/]+)(\/draft)?$/);if(m){if(m[2])return draft(s,m[1]);update(s,m[1],input);return {ok:true};}
 throw Error('Unknown operation.');
}
