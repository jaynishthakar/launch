import {defaults,statuses,initial,canonical} from './model.js';

function text(value,max=30000){if(typeof value!=='string'||value.length>max)throw Error('Invalid or oversized text in export.');return value;}
function date(value,optional=false){if(optional&&!value)return '';if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||!/(?:Z|[+-]\d\d:\d\d)$/.test(value))throw Error('Invalid timestamp in export.');return value;}
export function validateExport(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||!input.profile||!Array.isArray(input.jobs)||!Array.isArray(input.events))throw Error('Select a Launch tracker JSON export.');
  const raw=JSON.stringify(input);if(raw.length>2000000||/"(?:password|access_token|refresh_token|client_secret|cookie|authorization)"\s*:/i.test(raw))throw Error('Export is oversized or contains credentials.');
  if(input.jobs.length>1000||input.events.length>10000||(input.inbox||[]).length>2000)throw Error('Export exceeds migration limits.');
  const state=initial();for(const k of Object.keys(defaults))if(Object.hasOwn(input.profile,k))state.profile[k]=text(input.profile[k]);
  const ids=new Set();
  state.jobs=input.jobs.map(j=>{
    if(!j||!['wellfound','github','linkedin','email'].includes(j.source)||!statuses.includes(j.status))throw Error('Invalid application in export.');
    const out={id:text(j.id,200),source:j.source,url:canonical(j.url,j.source),status:j.status};if(!out.id||ids.has(out.id))throw Error('Duplicate application ID.');ids.add(out.id);
    for(const k of ['title','company','location','description','note','evidence'])out[k]=text(j[k]||'');
    if(!out.title||!out.company)throw Error('Application title and company are required.');
    for(const k of ['created_at','updated_at'])out[k]=date(j[k]);
    for(const k of ['applied_at','interview_at','status_observed_at'])if(j[k])out[k]=date(j[k],true);
    out.interview_link=j.interview_link?canonical(j.interview_link):'';
    if(j.source_status)out.source_status=text(j.source_status,200);
    if(j.application_reference)out.application_reference=text(j.application_reference,100);
    if(out.status==='applied'&&!out.evidence)throw Error('Applied records require evidence.');
    if(out.status==='interview'&&!out.interview_at)throw Error('Interview records need an explicit timestamp.');
    return out;
  });
  state.events=input.events.map(e=>({id:text(e.id,200),job_id:e.job_id&&ids.has(e.job_id)?e.job_id:null,kind:text(e.kind,100),detail:text(e.detail,2000),created_at:date(e.created_at)}));
  const mids=new Set();state.inbox=(input.inbox||[]).map(m=>{
    if(!m||m.provider!=='gmail'||!m.id||mids.has(m.id))throw Error('Invalid or duplicate inbox record.');mids.add(m.id);
    const u=new URL(m.source_url);if(u.protocol!=='https:'||u.hostname!=='mail.google.com'||u.username||u.password)throw Error('Invalid email source.');
    const out={};for(const k of ['id','provider','account_email','message_id','thread_id','from','subject','summary','category','company','role','application_reference','identity_confidence','match_reason'])out[k]=text(m[k]||'',k==='summary'?1800:1000);
    out.match_locked=m.match_locked===true;out.submission_confirmed=m.submission_confirmed===true;
    out.source_url=u.href;out.received_at=date(m.received_at);out.imported_at=date(m.imported_at||m.received_at);out.application_id=ids.has(m.application_id)?m.application_id:null;out.reviewed=m.reviewed===true;out.needs_review=m.needs_review===true;
    for(const k of ['action_at','interview_at','dismissed_at'])if(m[k])out[k]=date(m[k]);
    if(m.interview_link)out.interview_link=canonical(m.interview_link);
    if(m.application_url)out.application_url=canonical(m.application_url);
    if(m.application_urls){if(!Array.isArray(m.application_urls)||m.application_urls.length>3)throw Error('Invalid application links.');out.application_urls=m.application_urls.map(u=>canonical(u));}
    return out;
  });
  // Historical checks survive the transfer, but are explicitly historical, not a live connection.
  for(const p of ['gmail','wellfound'])if(input.account_sync?.[p]){const a=input.account_sync[p];state.account_sync[p]={status:'historical',account_email:text(a.account_email||'',300),last_checked_at:date(a.last_checked_at),method:'Imported historical check; reconnect source',last_result:{}};}
  return state;
}
export async function importWorkspace(db,owner,input){
  const state=validateExport(input),document=JSON.stringify(state);
  await db.prepare('INSERT OR IGNORE INTO application_state(owner,document,revision) VALUES(?,?,0)').bind(owner,JSON.stringify(initial())).run();
  const old=await db.prepare('SELECT document,revision FROM application_state WHERE owner=?').bind(owner).first(),current=JSON.parse(old.document);
  if(current.jobs?.length||current.events?.length||current.inbox?.length||Object.entries(defaults).some(([k,v])=>current.profile?.[k]&&current.profile[k]!==v))throw Object.assign(Error('Import requires an empty workspace. Export your current workspace before planning a merge.'),{status:409});
  const result=await db.prepare('UPDATE application_state SET document=?,revision=revision+1 WHERE owner=? AND revision=?').bind(document,owner,old.revision).run();if(!result.meta.changes)throw Object.assign(Error('Workspace changed. Refresh before importing.'),{status:409});
  return {applications:state.jobs.length,messages:state.inbox.length,events:state.events.length};
}
