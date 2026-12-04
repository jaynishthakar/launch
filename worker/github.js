// Fixed, public repositories only. No GitHub account or access token is required.
export const GITHUB_SOURCES=[
 {id:'simplify',repo:'SimplifyJobs/Summer2027-Internships',branch:'dev',path:'README.md',format:'simplify',label:'Pitt CSC & Simplify',scope:'Global summer 2027 tracker'},
 {id:'vansh',repo:'vanshb03/Summer2027-Internships',branch:'dev',path:'.github/scripts/listings.json',format:'vansh',label:'Vansh internship tracker',scope:'Global 2027 and off-season tracker'},
 {id:'india-tracker',repo:'Sarthzk/internship-tracker',branch:'main',path:'data/listings.json',format:'india',label:'India Tech Internships',scope:'India and remote-India internships'},
 {id:'internscan',repo:'vishnunandan555/internscan',branch:'main',path:'docs/in/api/active.json',format:'internscan',label:'Internscan · India',scope:'India internships from employer career pages'},
 {id:'fresherflow',repo:'FresherFlow/India-Jobs-Internships',branch:'main',path:'data/jobs.json',format:'fresherflow',label:'FresherFlow · India',scope:'India startups, internships and early-career jobs'},
 {id:'nextknock',repo:'itjayesh/fresher-jobs-india',branch:'main',path:'README.md',format:'markdown',label:'Fresher Jobs India',scope:'India and worldwide-remote startup roles'}
].map(s=>({...s,repository_url:'https://github.com/'+s.repo,source_url:`https://github.com/${s.repo}/blob/${s.branch}/${s.path}`,raw_url:`https://raw.githubusercontent.com/${s.repo}/${s.branch}/${s.path}`}));
const GH_INTERVAL=2*3600000,GH_RETRY=15*60000,GH_LEASE=180000;
const ghText=(value,max=1800)=>String(value??'').replace(/<br\s*\/?>/gi,', ').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&nbsp;|&#160;/g,' ').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Math.min(Number(n),0x10ffff))).replace(/\s+/g,' ').trim().slice(0,max);
export function githubJobURL(value){
 try{const u=new URL(String(value).replace(/&amp;/g,'&'));if(u.protocol!=='https:'||u.username||u.password||!u.hostname.includes('.')||/^(?:localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(u.hostname)||u.hostname.endsWith('.local'))return null;u.hash='';for(const key of [...u.searchParams.keys()])if(/^utm_/i.test(key)||key==='gh_src'||(key==='ref'&&u.searchParams.get(key)==='Simplify'))u.searchParams.delete(key);u.searchParams.sort();return u.href;}catch{return null;}
}
function ghDate(value){if(typeof value==='number'&&value>1000000000)return new Date(value<1e12?value*1000:value).toISOString();if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value))return null;const date=new Date(value);return Number.isFinite(date.getTime())?date.toISOString():null;}
function ghReadmeDate(body){const m=body.match(/Updated\s+(\d{1,2})\s+([A-Za-z]{3})\s+(20\d{2})/i);if(!m)return null;const month=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase());return month<0?null:new Date(Date.UTC(+m[3],month,+m[1])).toISOString();}
function ghRelativeDate(value,anchor){if(!anchor)return null;const text=ghText(value),n=/^today$/i.test(text)?0:/^yesterday$/i.test(text)?1:text.match(/^(\d+)\s+days?\s+ago$/i)?.[1];return n===undefined||n===null?null:new Date(Date.parse(anchor)-Number(n)*86400000).toISOString();}
const GH_INDIA=/\b(?:india|ind|mumbai|bombay|bangalore|bengaluru|hyderabad|pune|chennai|gurgaon|gurugram|noida|delhi|kolkata|ahmedabad|kochi|indore|jaipur|nagpur|coimbatore|surat|maharashtra|karnataka|telangana)\b/i;
const GH_TECH=/\b(?:software|swe|sde|frontend|front.end|backend|back.end|full.stack|developer|programmer|machine learning|deep learning|artificial intelligence|ai|ml|data scien\w*|data engineer\w*|nlp|computer vision|llm|agentic|devops|cloud|platform engineer\w*|security engineer\w*|cybersecurity|embedded|robotics|systems engineer\w*|it consultant)\b/i;
function ghNormalize(raw,source,at){
 const title=ghText(raw.title,350),company=ghText(raw.company,250),url=githubJobURL(raw.url);if(!title||!company||!url)return null;
 const location=ghText(Array.isArray(raw.locations)?raw.locations.join(', '):raw.location,600),description=ghText(raw.description,1800);
 const remote=raw.remote===true||/\bremote\b/i.test(location),india=GH_INDIA.test(location)||raw.country==='in';
 const worldwide=remote&&/worldwide|anywhere|global|all countries/i.test(location);
 const foreignRestriction=remote&&/\b(?:us|usa|united states|canada|europe|uk|united kingdom|emea|latam|north america)\b|,\s*(?:CA|NY|WA|TX|MA|IL|CO|FL|NJ|PA|GA|NC|VA)\b/i.test(location)&&!india&&!worldwide;
 const remoteEligibility=remote?(india?'india':worldwide?'worldwide':foreignRestriction?'restricted':'unknown'):null;
 const internship=/\bintern(?:ship)?s?\b|\bco[ -]?op\b|\bapprentic\w*\b/i.test(title+' '+(raw.job_type||''));
 const technical=GH_TECH.test(title)||['swe','data_ml','Software','AI/ML'].includes(raw.category);
 if(!technical||(!india&&!remote))return null;
 const degreeConflict=/\b(?:ph\.?\s?d|doctoral|mba)\b/i.test(title+' '+(raw.degree||''));
 const years=(raw.graduation_years||[]).map(Number).filter(n=>n>=2024&&n<=2035);
 const graduationConflict=years.length>0&&!years.includes(2028);
 const term=ghText(raw.season,100),termConflict=/\b(?:winter|spring|fall|autumn)\b/i.test(term+' '+title)||/\b(?:summer|internship)\s+202[0-6]\b/i.test(title);
 const notes=['June–July 2027 dates and 2028 graduation eligibility need confirmation on the employer’s listing.'];
 if(degreeConflict)notes.push('Source title or degree requirement specifies PhD/doctoral/MBA study.');
 if(graduationConflict)notes.push('Repository reports eligible graduation years: '+years.join(', ')+'. Verify with the employer.');
 if(termConflict)notes.push('Source indicates a different internship season or year.');
 if(remoteEligibility==='unknown')notes.push('Remote location is listed, but permission to work from India is not stated.');
 if(remoteEligibility==='restricted')notes.push('Remote role lists an overseas country or region restriction.');
 return {id:url,source:'github',url,title,company,location,description,compensation:ghText(raw.compensation,200),job_type:internship?'Internship':ghText(raw.job_type||'Job',100),internship,remote,india,remote_eligibility:remoteEligibility,preferred_location:/\bmumbai\b|\bbombay\b/i.test(location)||remoteEligibility==='india'||remoteEligibility==='worldwide',technical,posted_at:ghDate(raw.posted_at),source_added_at:ghDate(raw.source_added_at),source_age:ghText(raw.source_age,80),season:term,summer_2027:/summer[\s,-]*2027|2027[\s,-]*summer/i.test(title+' '+term),degree_conflict:degreeConflict,graduation_conflict:graduationConflict,term_conflict:termConflict,profile_conflict:degreeConflict||graduationConflict||termConflict,eligibility_notes:notes,source_references:[{id:source.id,repo:source.repo,url:source.source_url}],first_seen_at:at,last_seen_at:at};
}
function ghLinks(cell){return [...cell.matchAll(/href=["']([^"']+)["']/gi)].map(m=>m[1]);}
export function parseGithubSource(body,source,at=new Date().toISOString()){
 const raw=[];let upstreamUpdated=null,schemaRows=0;
 if(source.format==='simplify'){
  let company='';
  for(const row of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
   const cells=[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1]);if(cells.length<5)continue;schemaRows++;
   const candidate=ghText(cells[0]);if(candidate&&!/^[↳\s]+$/.test(candidate))company=candidate;
   if(/🔒|closed|no longer accepting/i.test(cells[3]))continue;
   const url=ghLinks(cells[3]).find(u=>githubJobURL(u));if(!url)continue;
   raw.push({company,title:ghText(cells[1]),locations:[ghText(cells[2])],url,job_type:'Internship',source_age:ghText(cells[4]),season:'Summer 2027 repository; verify exact role dates'});
  }
  if(!schemaRows)throw Error('Repository HTML table format changed; cached listings retained.');
 }else if(source.format==='markdown'){
  upstreamUpdated=ghReadmeDate(body);let header=null;
  for(const line of body.split(/\r?\n/)){
   if(!line.trim().startsWith('|'))continue;const cells=line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(c=>c.trim());
   if(cells[0]==='Company'&&cells[1]==='Role'){header=cells;continue;}if(!header||/^[-:\s]+$/.test(cells[0])||cells.length<5)continue;schemaRows++;
   const link=cells[4].match(/\[[^\]]*\]\((https:\/\/[^\s)]+)\)/)?.[1];if(/🔒|closed/i.test(cells[4]))continue;
   raw.push({company:cells[0],title:cells[1],locations:[cells[2]],posted_at:ghRelativeDate(cells[3],upstreamUpdated),source_age:cells[3],url:link});
  }
  if(!schemaRows)throw Error('Repository Markdown table format changed; cached listings retained.');
 }else{
  let data;try{data=JSON.parse(body);}catch{throw Error('Repository returned invalid JSON; cached listings retained.');}
  const items=['vansh','india'].includes(source.format)?data:data?.jobs;
  if(!Array.isArray(items))throw Error('Repository JSON schema changed; cached listings retained.');schemaRows=items.length;upstreamUpdated=ghDate(data?.updated_at);
  let valid=0;
  for(const j of items){
   if(!j||typeof j!=='object'||!(j.title&&((j.company_name||j.company))&&(j.url||j.applyLink)))continue;valid++;
   if(source.format==='vansh'){if(j.active!==true||j.is_visible===false)continue;raw.push({company:j.company_name,title:j.title,locations:j.locations,url:j.url,posted_at:j.date_posted,season:j.season,job_type:'Internship'});}
   if(source.format==='india'){if(j.status!=='open'||j.closed_at)continue;raw.push({company:j.company,title:j.title,locations:j.locations,url:j.url,posted_at:j.date_posted,remote:j.is_remote,category:j.category,country:'in',compensation:j.enrichment?.stipend});}
   if(source.format==='internscan')raw.push({company:j.company,title:j.title,locations:j.locations,url:j.url,posted_at:j.posted,category:j.category,country:j.country,job_type:'Internship'});
   if(source.format==='fresherflow'){if(j.status!=='PUBLISHED')continue;raw.push({company:j.company,title:j.title,locations:j.locations,url:j.applyLink,posted_at:j.postedAt,source_added_at:j.addedAt||j.dateAdded,job_type:j.type,remote:j.workMode==='REMOTE',description:j.notesHighlights||j.jobFunction,compensation:j.salaryRange,graduation_years:j.allowedPassoutYears,degree:(j.allowedDegrees||[]).join(' ')});}
  }
  if(items.length&&!valid)throw Error('Repository listing fields changed; cached listings retained.');
 }
 const jobs=raw.map(r=>ghNormalize(r,source,at)).filter(Boolean);return {jobs,schema_rows:schemaRows,open_rows:raw.length,matched_rows:jobs.length,upstream_updated_at:upstreamUpdated};
}
async function ghBatch(db,statements){for(let i=0;i<statements.length;i+=70){const part=statements.slice(i,i+70);if(db.batch)await db.batch(part);else for(const q of part)await q.run();}}
async function ghReadSources(db){const rows=(await db.prepare('SELECT id,state FROM github_sources').all()).results;return new Map(rows.map(r=>[r.id,JSON.parse(r.state)]));}
export async function githubStatus(db){const states=await ghReadSources(db),row=await db.prepare("SELECT state FROM github_sync WHERE id='main'").first();return {sync:row?JSON.parse(row.state):{status:'not_started',checked_at:null,last_success_at:null},sources:GITHUB_SOURCES.map(s=>({...s,raw_url:undefined,...states.get(s.id)}))};}
export async function syncGithub(db,{fetcher=fetch,now=Date.now()}={}){
 const at=new Date(now).toISOString();
 await db.prepare("INSERT OR IGNORE INTO github_sync(id,state,lease_until) VALUES('main','{}',0)").run();
 const row=await db.prepare("SELECT state,lease_until FROM github_sync WHERE id='main'").first(),previous=JSON.parse(row.state);
 if(row.lease_until>now)return {...previous,status:'scanning'};
 const interval=previous.status==='error'?GH_RETRY:GH_INTERVAL;
 if(previous.checked_at&&now-Date.parse(previous.checked_at)<interval)return previous;
 const lease=await db.prepare("UPDATE github_sync SET lease_until=? WHERE id='main' AND lease_until<=?").bind(now+GH_LEASE,now).run();if(!lease.meta.changes)return {...previous,status:'scanning'};
 const prior=await ghReadSources(db);let successes=0;const errors=[];
 try{
  for(const source of GITHUB_SOURCES){const old=prior.get(source.id)||{};let state={...old,checked_at:at,status:'error'};
   try{
    const response=await fetcher(source.raw_url,{redirect:'manual',signal:AbortSignal.timeout(16000),headers:{Accept:'text/plain, application/json','User-Agent':'LaunchJobDiscovery/1.0 (public repository listings)',...(old.etag?{'If-None-Match':old.etag}:{})}});
    if(response.status===304&&old.last_success_at){await db.prepare('UPDATE github_source_jobs SET last_seen_at=? WHERE source_id=? AND active=1').bind(at,source.id).run();state={...old,status:'healthy',checked_at:at,last_success_at:at,error:null,unchanged:true};}
    else{
     if(!response.ok)throw Error('GitHub returned HTTP '+response.status+'.');
     if(Number(response.headers.get('Content-Length'))>3500000)throw Error('Source exceeds the safe import size limit.');
     const body=await response.text();if(body.length>3500000)throw Error('Source exceeds the safe import size limit.');
     const parsed=parseGithubSource(body,source,at),unique=new Map(parsed.jobs.map(j=>[j.id,j]));
     await ghBatch(db,[...unique.values()].map(j=>db.prepare('INSERT INTO github_source_jobs(source_id,job_key,payload,first_seen_at,last_seen_at,active) VALUES(?,?,?,?,?,1) ON CONFLICT(source_id,job_key) DO UPDATE SET payload=excluded.payload,last_seen_at=excluded.last_seen_at,active=1').bind(source.id,j.id,JSON.stringify(j),at,at)));
     await db.prepare('UPDATE github_source_jobs SET active=0 WHERE source_id=? AND last_seen_at<>?').bind(source.id,at).run();
     state={status:'healthy',checked_at:at,last_success_at:at,error:null,etag:response.headers.get('ETag')||null,unchanged:false,matched_rows:unique.size,schema_rows:parsed.schema_rows,upstream_updated_at:parsed.upstream_updated_at};
    }
    successes++;
   }catch(error){state.error=String(error.message||error).slice(0,300);errors.push({source:source.id,message:state.error});}
   await db.prepare('INSERT INTO github_sources(id,state) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state').bind(source.id,JSON.stringify(state)).run();
  }
  const result={status:successes===GITHUB_SOURCES.length?'healthy':successes?'partial':'error',checked_at:at,last_success_at:successes===GITHUB_SOURCES.length?at:previous.last_success_at||null,sources_checked:GITHUB_SOURCES.length,sources_ok:successes,errors,refresh_interval_minutes:120};
  await db.prepare("UPDATE github_sync SET state=?,lease_until=0 WHERE id='main'").bind(JSON.stringify(result)).run();return result;
 }catch(error){await db.prepare("UPDATE github_sync SET lease_until=0 WHERE id='main'").run();throw error;}
}
export async function readGithubFeed(db){
 const status=await githubStatus(db),sourceStates=new Map(status.sources.map(s=>[s.id,s])),rows=(await db.prepare('SELECT source_id,job_key,payload,first_seen_at,last_seen_at FROM github_source_jobs WHERE active=1 ORDER BY last_seen_at DESC LIMIT 4000').all()).results;
 const jobs=new Map();
 for(const row of rows){const job=JSON.parse(row.payload),source=sourceStates.get(row.source_id);job.first_seen_at=row.first_seen_at;job.last_seen_at=row.last_seen_at;job.source_references=job.source_references.map(r=>({...r,checked_at:source?.checked_at,last_success_at:source?.last_success_at,status:source?.status||'unknown'}));
  const current=jobs.get(row.job_key);if(current){current.source_references.push(...job.source_references);if(row.first_seen_at<current.first_seen_at)current.first_seen_at=row.first_seen_at;if(row.last_seen_at>current.last_seen_at)current.last_seen_at=row.last_seen_at;if(!current.posted_at&&job.posted_at)current.posted_at=job.posted_at;current.profile_conflict||=job.profile_conflict;current.degree_conflict||=job.degree_conflict;current.graduation_conflict||=job.graduation_conflict;current.term_conflict||=job.term_conflict;current.eligibility_notes=[...new Set([...current.eligibility_notes,...job.eligibility_notes])];}else jobs.set(row.job_key,job);
 }
 const all=[...jobs.values()].sort((a,b)=>Number(Boolean(b.posted_at))*2+Number(Boolean(!b.posted_at&&b.source_added_at))-Number(Boolean(a.posted_at))*2-Number(Boolean(!a.posted_at&&a.source_added_at))||Date.parse(b.posted_at||b.source_added_at||b.first_seen_at)-Date.parse(a.posted_at||a.source_added_at||a.first_seen_at));
 return {...status,jobs:all.slice(0,1500),total_collected:all.length,truncated:rows.length===4000||all.length>1500,coverage_note:'Repository-listed roles from six configured public sources. Employer availability, India remote eligibility, summer dates and graduation requirements may need verification. Global trackers contain many overseas roles; unrelated non-remote overseas roles are excluded. Duplicate application URLs are merged with attribution.'};
}
export async function getGithubListing(db,id){const rows=(await db.prepare('SELECT payload FROM github_source_jobs WHERE job_key=? AND active=1').bind(id).all()).results;if(!rows.length)throw Error('This listing is no longer active in the GitHub discovery catalog. Refresh the feed.');const job=JSON.parse(rows[0].payload);return {source:'github',url:job.url,title:job.title,company:job.company,location:job.location,description:[job.description,...job.eligibility_notes,'Repository sources: '+rows.map(r=>JSON.parse(r.payload).source_references[0].url).join(', ')].filter(Boolean).join('\n')};}
