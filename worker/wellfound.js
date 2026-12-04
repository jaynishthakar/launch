// Public listing pages only. No candidate cookies, hidden APIs or challenge bypasses.
export const SEARCHES = [
  ['sde-india','Software engineering · India','/role/l/software-engineer/india'],
  ['ml-india','Machine learning · India','/role/l/machine-learning-engineer/india'],
  ['ai-india','AI engineering · India','/role/l/ai-engineer/india'],
  ['frontend-india','Frontend engineering · India','/role/l/frontend-engineer/india'],
  ['backend-india','Backend engineering · India','/role/l/backend-engineer/india'],
  ['sde-remote','Remote software engineering','/role/r/software-engineer'],
  ['ml-remote','Remote machine learning','/role/r/machine-learning-engineer'],
  ['ai-remote','Remote AI engineering','/role/r/ai-engineer']
].map(([id,label,path])=>({id,label,path}));
const INTERVAL_MS=2*60*60*1000, PARTIAL_INTERVAL_MS=60000, PAGE_BUDGET=6, MAX_PAGES=60;
const iso=()=>new Date().toISOString();
export function emptySync(){return {schema_version:2,status:'not_started',checked_at:null,last_success_at:null,cycle_started_at:null,cycle_completed_at:null,source_index:0,page:1,cycle:0,pages_scanned:0,errors:[],coverage:SEARCHES.map(s=>({...s,pages_scanned:0,total_pages:null,complete:false,limited:false}))};}
function safeText(value,max=2000){return String(value??'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
export function sourceJobURL(id,slug){
 if(!/^\d+$/.test(String(id))||!slug||!String(slug).trim())return null;
 return 'https://wellfound.com/jobs/'+id+'-'+encodeURIComponent(String(slug).trim());
}
function fallbackJobSlug(title){return String(title||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');}
export function usableListing(job){
 const slug=job.source_slug||job.url?.match(/\/jobs\/\d+-(.+)$/)?.[1];
 return {...job,url:sourceJobURL(job.id,slug||fallbackJobSlug(job.title)),open_url:'/out/wellfound/'+job.id};
}
export async function resolveWellfoundLink(db,id,{fetcher=fetch,now=Date.now()}={}){
 if(!/^\d+$/.test(id))return {error:'Invalid job link.'};
 const row=await db.prepare('SELECT payload FROM wellfound_jobs WHERE id=?').bind(id).first();
 if(!row)return {error:'This listing is not in the discovery catalog yet. Please return to Discover and refresh.'};
 const job=JSON.parse(row.payload),known=job.source_slug||job.url?.match(/\/jobs\/\d+-(.+)$/)?.[1];
 let target=sourceJobURL(id,known||fallbackJobSlug(job.title));
 if(!target)return {error:'The source link is being refreshed. Please try again after the next scan.'};
 if(job.link_verified_at&&now-Date.parse(job.link_verified_at)<6*3600000&&known)return {url:target};
 try{
  for(let step=0;step<3;step++){
   const response=await fetcher(target,{redirect:'manual',signal:AbortSignal.timeout(15000),headers:{Accept:'text/html','User-Agent':'LaunchJobDiscovery/1.0 (job link verification)'}});
   if(response.status>=300&&response.status<400){
    const next=new URL(response.headers.get('Location')||'',target);
    if(next.protocol!=='https:'||!['wellfound.com','www.wellfound.com'].includes(next.hostname)||next.pathname.match(/^\/jobs\/(\d+)-/)?.[1]!==id)throw Error('The source redirected away from this job.');
    target=next.href;continue;
   }
   if(!response.ok)return {error:response.status===404?'Wellfound did not return this listing. Its link may have changed or the job may have closed. The collector will recheck the original source pages.':'Wellfound could not verify this listing right now. Please try again later.'};
   const html=await response.text();
   if(/<title>[^<]*(?:page not found|404|just a moment|access denied)/i.test(html))throw Error('The source could not confirm this job.');
   job.source_slug=decodeURIComponent(new URL(target).pathname.match(/^\/jobs\/\d+-(.+)$/)[1]);job.url=target;job.link_verified_at=new Date(now).toISOString();
   await db.prepare('UPDATE wellfound_jobs SET payload=? WHERE id=?').bind(JSON.stringify(job),id).run();
   return {url:target};
  }
  return {error:'The source redirected too many times. Please try again after the next scan.'};
 }catch{return {error:'The source could not verify this link right now. Please try again later.'};}
}
export function parseListings(html,source,at=iso()){
 const match=html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
 if(!match)throw Error(/captcha|challenge-platform|access denied|just a moment/i.test(html)?'Wellfound blocked this request. No bypass attempted.':'Wellfound changed its public page format; no records were replaced.');
 let data;try{data=JSON.parse(match[1])?.props?.pageProps?.apolloState?.data;}catch{throw Error('Wellfound returned invalid listing data.');}
 if(!data||typeof data!=='object')throw Error('Public listing data was missing.');
 const resolve=value=>value?.__ref?data[value.__ref]:value;
 const records=[];
 for(const startup of Object.values(data)){
  if(startup?.__typename!=='StartupResult'||!startup.name)continue;
  for(const reference of startup.highlightedJobListings||[]){
   const job=resolve(reference);if(!job||!/^\d+$/.test(String(job.id))||!job.title)continue;
   let posted=typeof job.liveStartAt==='number'?new Date(job.liveStartAt*1000):new Date(job.liveStartAt);
   const postedAt=job.liveStartAt&&Number.isFinite(posted.getTime())?posted.toISOString():null;
   const locations=(job.locationNames||[]).map(v=>safeText(v,200));
   const accepted=(job.acceptedRemoteLocationNames||[]).map(v=>safeText(v,200));
   const description=safeText(job.description,2200);
   const title=safeText(job.title,300),jobType=safeText(job.jobType,80);
   const remote=job.remote===true||['REMOTE','REMOTE_ALLOWED'].includes(job.remoteConfig?.kind);
   const indiaRemote=remote&&accepted.some(v=>/^(india|everywhere|worldwide|global|asia|south asia|mumbai|maharashtra)$/i.test(v));
   const mumbai=locations.some(v=>/\bmumbai\b|\bbombay\b/i.test(v))&&(!remote||job.remoteConfig?.kind!=='REMOTE'||job.remoteConfig?.wfhFlexible===true);
   const internship=/internship|\binterns?\b/i.test(title+' '+jobType);
   records.push({id:String(job.id),source:'wellfound',source_slug:job.slug||null,url:sourceJobURL(job.id,job.slug),
    title,company:safeText(startup.name,300),location:locations.join(', '),description,
    compensation:safeText(job.compensation,300),job_type:jobType,remote,accepted_remote_locations:accepted,
    posted_at:postedAt,first_seen_at:at,last_seen_at:at,searches:[source.id],internship,
    preferred_location:mumbai||indiaRemote,location_verification:remote&&!accepted.length?'Remote eligibility not stated':indiaRemote?'Remote · India eligible':mumbai?'Mumbai':'Other location / restrictions',
    eligibility_notes:[...(remote&&!accepted.length?['Confirm remote eligibility from India']:[]),'June–July 2027 availability and graduation eligibility need confirmation'],
    experience_min:job.yearsExperienceMin??null});
  }
 }
 let pageCount=null;
 function findResults(node,depth=0){if(!node||typeof node!=='object'||depth>5)return;for(const [key,value] of Object.entries(node)){if(/seoLanding.*(?:SearchResults|JobSearch)/i.test(key)&&value&&typeof value==='object'&&Number.isFinite(value.pageCount))pageCount=value.pageCount;else if(depth<5&&!key.startsWith('JobListing')&&!key.startsWith('Startup'))findResults(value,depth+1);}}
 findResults(data.ROOT_QUERY);
 if(pageCount===null)throw Error('Wellfound pagination metadata was missing; coverage cannot be verified.');
 return {jobs:records,pageCount};
}
export function recentJobs(jobs,days=30,now=Date.now()){
 return jobs.filter(j=>j.posted_at&&Date.parse(j.posted_at)>=now-days*86400000&&Date.parse(j.posted_at)<=now+86400000)
  .sort((a,b)=>Date.parse(b.posted_at)-Date.parse(a.posted_at)||a.id.localeCompare(b.id));
}
async function upsertJobs(db,jobs,at){
 const statements=[];
 const ids=jobs.map(j=>j.id);
 const oldRows=ids.length?(await db.prepare('SELECT id,payload,first_seen_at FROM wellfound_jobs WHERE id IN ('+ids.map(()=>'?').join(',')+')').bind(...ids).all()).results:[];
 const existing=new Map(oldRows.map(row=>[row.id,row]));
 for(const job of jobs){
  const old=existing.get(job.id);
  if(old){const previous=JSON.parse(old.payload);job.first_seen_at=old.first_seen_at;job.searches=[...new Set([...(previous.searches||[]),...job.searches])];job.source_slug=job.source_slug||previous.source_slug||null;job.url=sourceJobURL(job.id,job.source_slug);if(previous.url===job.url)job.link_verified_at=previous.link_verified_at;}
  statements.push(db.prepare('INSERT INTO wellfound_jobs(id,payload,posted_at,first_seen_at,last_seen_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,posted_at=excluded.posted_at,last_seen_at=excluded.last_seen_at').bind(job.id,JSON.stringify(job),job.posted_at,job.first_seen_at,at));
 }
 if(statements.length){if(db.batch)await db.batch(statements);else for(const statement of statements)await statement.run();}
}
export async function syncWellfound(db,{fetcher=fetch,now=Date.now(),budget=PAGE_BUDGET}={}){
 await db.prepare("INSERT OR IGNORE INTO wellfound_sync(id,state,lease_until) VALUES('main',?,0)").bind(JSON.stringify(emptySync())).run();
 const row=await db.prepare("SELECT state,lease_until FROM wellfound_sync WHERE id='main'").first();
 let state=JSON.parse(row.state);if(state.schema_version!==2)state={...emptySync(),last_success_at:state.last_success_at};const inProgress=state.status==='scanning';
 const interval=inProgress?PARTIAL_INTERVAL_MS:state.status==='error'?15*60000:INTERVAL_MS;
 if((state.checked_at&&now-Date.parse(state.checked_at)<interval)||row.lease_until>now)return state;
 const lease=await db.prepare("UPDATE wellfound_sync SET lease_until=? WHERE id='main' AND lease_until<=?").bind(now+180000,now).run();
 if(!lease.meta.changes)return state;
 try{
  if(!inProgress){state={...emptySync(),cycle:(state.cycle||0)+1,last_success_at:state.last_success_at,cycle_started_at:iso()};}
  state.status='scanning';state.checked_at=new Date(now).toISOString();
  await db.prepare("UPDATE wellfound_sync SET state=? WHERE id='main'").bind(JSON.stringify(state)).run();
  for(let n=0;n<budget;n++){
   const pending=state.coverage.map((s,i)=>({s,i})).filter(({s})=>!s.complete&&!s.limited&&!s.error);
   if(!pending.length)break;
   const chosen=pending.find(({i})=>i>=state.source_index)||pending[0];state.source_index=chosen.i;state.page=chosen.s.pages_scanned+1;
   const source=SEARCHES[state.source_index],coverage=state.coverage[state.source_index];
   const url='https://wellfound.com'+source.path+(state.page>1?'?page='+state.page:'');
   try{
    const response=await fetcher(url,{headers:{Accept:'text/html','User-Agent':'LaunchJobDiscovery/1.0 (public listings; personal internship discovery)'},redirect:'manual',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Wellfound returned HTTP '+response.status+'.');
    const html=await response.text();if(html.length>5000000)throw Error('Public listing exceeded the 5 MB limit.');
    const parsed=parseListings(html,source,state.checked_at);
    await upsertJobs(db,parsed.jobs,state.checked_at);
    coverage.total_pages=parsed.pageCount;coverage.pages_scanned=state.page;state.pages_scanned++;
    if(state.page>=parsed.pageCount||state.page>=MAX_PAGES){coverage.complete=state.page>=parsed.pageCount;coverage.limited=!coverage.complete;}
    state.source_index=(state.source_index+1)%SEARCHES.length;state.page=1;
   }catch(error){
    if(error.retryAfterMs){state.retry_after_ms=error.retryAfterMs;break;}
    const message=String(error.message||error).slice(0,400);state.errors.push({source:source.label,page:state.page,message,at:state.checked_at});coverage.error=message;
    // Preserve existing jobs on failure and continue with other sources next.
    state.source_index=(state.source_index+1)%SEARCHES.length;state.page=1;
   }
   await db.prepare("UPDATE wellfound_sync SET state=? WHERE id='main'").bind(JSON.stringify(state)).run();
  }
  if(state.coverage.every(s=>s.complete||s.limited||s.error)){state.cycle_completed_at=iso();state.status=state.errors.length||state.coverage.some(s=>s.limited)?(state.pages_scanned?'partial':'error'):'healthy';if(state.status==='healthy')state.last_success_at=state.cycle_completed_at;}
  await db.prepare("UPDATE wellfound_sync SET state=?,lease_until=0 WHERE id='main'").bind(JSON.stringify(state)).run();
  return state;
 }catch(error){
  state.status='error';state.errors.push({source:'Storage / sync',message:String(error.message||error).slice(0,400),at:iso()});
  await db.prepare("UPDATE wellfound_sync SET state=?,lease_until=0 WHERE id='main'").bind(JSON.stringify(state)).run();throw error;
 }
}
export async function readFeed(db){
 const syncRow=await db.prepare("SELECT state FROM wellfound_sync WHERE id='main'").first();
 const rows=await db.prepare('SELECT payload FROM wellfound_jobs ORDER BY posted_at DESC LIMIT 4000').all();
 return {jobs:rows.results.map(r=>usableListing(JSON.parse(r.payload))),sync:syncRow?JSON.parse(syncRow.state):emptySync(),
  coverage_note:'Public role/location listings only. Ranking, source errors and page limits can make coverage incomplete. Posted dates can reflect reposts. Not every Wellfound posting is guaranteed.',
  recent_window_days:30,refresh_interval_minutes:120};
}
