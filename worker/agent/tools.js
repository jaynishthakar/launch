import {syncWellfound} from '../wellfound.js';
import {syncGithub,readGithubFeed} from '../github.js';
import {createSourceFetcher} from '../network.js';
import {reserveResources} from './store.js';
import {syncGmail} from '../gmail.js';
import {initial,report,today} from '../model.js';

async function sourceState(db,table) {
  const row=await db.prepare(`SELECT state FROM ${table} WHERE id='main'`).first();
  return row?JSON.parse(row.state):{status:'not_started'};
}
export async function observe(db) {
  return {wellfound:await sourceState(db,'wellfound_sync'),github:await sourceState(db,'github_sync')};
}
export function due(state,now=Date.now()) {
  const interval=state.status==='scanning'?60000:state.status==='error'?15*60000:2*3600000;
  return !state.checked_at||now-Date.parse(state.checked_at)>=interval;
}
export function eligibleTools(run,observations,now=Date.now()) {
  if(run.objective==='gmail')return ['sync_gmail'];
  if(run.objective==='briefing')return ['save_briefing'];
  const candidates=run.objective==='github'?['github']:run.objective==='wellfound'?['wellfound']:['github','wellfound'];
  return candidates.filter(s=>due(observations[s],now)).map(s=>'refresh_'+s);
}
export const TOOL_DESCRIPTIONS={refresh_github:'Check fixed public repository files and retain validated listings.',refresh_wellfound:'Continue a bounded public search-page scan and validate extracted jobs.',sync_gmail:'Read the connected owner’s Gmail using read-only OAuth and import conservative summaries.',save_briefing:'Persist the owner’s daily report from saved application evidence.'};
export async function executeTool(env,run,tool) {
  if(!Object.hasOwn(TOOL_DESCRIPTIONS,tool))throw Error('Tool is not allowed.');
  const requests=[];
  const fetcher=createSourceFetcher(env.DB,{charge:()=>reserveResources(env.DB,run.id,{apiCalls:1}),onRequest:r=>requests.push(r)});
  if(tool==='refresh_wellfound') {
    const state=await syncWellfound(env.DB,{fetcher});
    const count=await env.DB.prepare('SELECT COUNT(*) total FROM wellfound_jobs').first();
    return {source:'wellfound',status:state.status,checked_at:state.checked_at,pages_scanned:state.pages_scanned,errors:state.errors,coverage:state.coverage,retry_after_ms:state.retry_after_ms||0,total_collected:count.total,requests};
  }
  if(tool==='refresh_github'){const sync=await syncGithub(env.DB,{fetcher}),feed=await readGithubFeed(env.DB);return {source:'github',...sync,total_collected:feed.total_collected,requests};}
  if(tool==='sync_gmail')return syncGmail(env,run.owner,{charge:()=>reserveResources(env.DB,run.id,{apiCalls:1})});
  const row=await env.DB.prepare('SELECT document FROM application_state WHERE owner=?').bind(run.owner).first();
  const state=row?JSON.parse(row.document):initial(),day=today(),at=new Date().toISOString();
  const sources=await observe(env.DB),text=report(state)+'\n\n## Discovery coverage\n'+Object.entries(sources).map(([name,s])=>`- ${name}: ${s.status}; checked ${s.checked_at||'never'}; ${s.errors?.length||0} errors.`).join('\n');
  await env.DB.prepare('INSERT INTO daily_reports(owner,day,report,created_at) VALUES(?,?,?,?) ON CONFLICT(owner,day) DO UPDATE SET report=excluded.report,created_at=excluded.created_at').bind(run.owner,day,text,at).run();
  return {status:'healthy',day,report_saved:true};
}
