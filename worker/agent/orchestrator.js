import {readRun,reserveResources,finishRun,limitsFor,createRun} from './store.js';
import {observe,eligibleTools,executeTool} from './tools.js';
import {modelDecision} from './providers.js';
import {logEvent,getSetting} from '../operations.js';

const TERMINAL=['succeeded','partial','failed','budget_exhausted'];
export async function startRun(env,{id=crypto.randomUUID(),owner='system',objective='discover',trigger='manual'}={}) {
  if(!['discover','wellfound','github','gmail','briefing'].includes(objective))throw Error('Unsupported objective.');
  if(objective==='gmail'){
    const active=await env.DB.prepare("SELECT id FROM agent_runs WHERE owner=? AND objective='gmail' AND status IN ('pending','running') AND created_at>? ORDER BY created_at DESC LIMIT 1").bind(owner,new Date(Date.now()-110*60000).toISOString()).first();
    if(active)return readRun(env.DB,active.id);
  }
  const run=await createRun(env.DB,{id,owner,objective,trigger,limits:limitsFor(env)});
  try {await env.AGENT_WORKFLOW.create({id,params:{runId:id}});}catch(error){
    // An existing deterministic instance means a duplicate cron/webhook was already accepted.
    try {await (await env.AGENT_WORKFLOW.get(id)).status();}catch{await finishRun(env.DB,id,'failed',{},'Workflow initiation failed.');throw Error('Workflow initiation failed.');}
  }
  return run;
}
export async function advanceRun(env,id,number,{execute=executeTool,choose=modelDecision,now=Date.now()}={}) {
  let run=await readRun(env.DB,id);
  if(TERMINAL.includes(run.status))return {done:true,status:run.status};
  const previous=await env.DB.prepare('SELECT result FROM agent_steps WHERE run_id=? AND step_number=? AND status=?').bind(id,number,'succeeded').first();
  if(previous)return JSON.parse(previous.result);
  if(number>=run.limits.maxSteps||now-Date.parse(run.created_at)>run.limits.maxDurationMs){await finishRun(env.DB,id,'budget_exhausted',{},'Step or time budget exhausted; source cursors are retained.');return {done:true,status:'budget_exhausted'};}
  const settings=await getSetting(env.DB,'automation',{enabled:true});
  if(settings.enabled===false){await finishRun(env.DB,id,'partial',{},'Automation is paused.');return {done:true,status:'partial'};}
  const observations=await observe(env.DB);
  let allowed=eligibleTools(run,observations,now);
  const tried=(await env.DB.prepare("SELECT DISTINCT tool FROM agent_steps WHERE run_id=? AND status='succeeded'").bind(id).all()).results.map(s=>s.tool);
  const untouched=allowed.filter(tool=>!tried.includes(tool));if(untouched.length)allowed=untouched;
  if(number>0&&run.objective==='briefing')allowed=[];
  if(!allowed.length){
    if(['discover','wellfound'].includes(run.objective)&&observations.wellfound.status==='scanning')return {done:false,waitMs:61000};
    const relevant=run.objective==='github'?[observations.github]:run.objective==='wellfound'?[observations.wellfound]:run.objective==='discover'?Object.values(observations):[];
    const status=relevant.some(s=>['partial','error'].includes(s.status))?'partial':'succeeded';
    await finishRun(env.DB,id,status,{sources:observations});return {done:true,status};
  }
  let decision={tool:allowed[0],reason:'Selected due work from source coverage and cache age.',provider:'rules'};
  const existing=await env.DB.prepare('SELECT tool,reason,attempts,result FROM agent_steps WHERE run_id=? AND step_number=?').bind(id,number).first();
  if(existing){decision={...(existing.result?JSON.parse(existing.result).decision:{}),tool:existing.tool,reason:existing.reason};if(existing.attempts>run.limits.maxRetries){await finishRun(env.DB,id,'failed',{},'Retry limit exceeded.');return {done:true,status:'failed'};}}
  else if((env.AI_PROVIDER||'rules')!=='rules'&&allowed.length>1&&run.objective!=='gmail'&&run.objective!=='briefing'){
    try{decision=await choose(env,{objective:run.objective,observations:Object.fromEntries(Object.entries(observations).map(([k,s])=>[k,{status:s.status,checked_at:s.checked_at,pages_scanned:s.pages_scanned,error_count:s.errors?.length||0}]))},allowed,{reserve:async v=>reserveResources(env.DB,id,{apiCalls:1,...v})});}
    catch(error){
      if(/budget exhausted/.test(error.message)){await finishRun(env.DB,id,'budget_exhausted',{},'Model reservation budget exhausted.');return {done:true,status:'budget_exhausted'};}
      const message=/Configure|prices are required/.test(error.message)?error.message:'Planner failed to return an authorized decision. Check provider availability and configuration.';
      await env.DB.prepare("INSERT INTO agent_steps(run_id,step_number,tool,reason,status,started_at,error,attempts) VALUES(?,?,'planner','Choose an eligible source tool','failed',?,?,1) ON CONFLICT(run_id,step_number) DO UPDATE SET attempts=attempts+1,error=excluded.error").bind(id,number,new Date().toISOString(),message).run();
      await finishRun(env.DB,id,'failed',{},message);return {done:true,status:'failed'};
    }
  }
  if(!allowed.includes(decision.tool))throw Error('Planner selected a tool outside the allowed objective.');
  const at=new Date().toISOString();
  const decisionMeta={provider:decision.provider||'rules',model:decision.model||null,usage:decision.usage||null};
  await env.DB.prepare("INSERT INTO agent_steps(run_id,step_number,tool,reason,status,started_at,attempts,result) VALUES(?,?,?,?,'running',?,1,?) ON CONFLICT(run_id,step_number) DO UPDATE SET status='running',attempts=attempts+1").bind(id,number,decision.tool,decision.reason,at,JSON.stringify({decision:decisionMeta})).run();
  await env.DB.prepare("UPDATE agent_runs SET status='running',steps=MAX(steps,?),updated_at=? WHERE id=?").bind(number+1,at,id).run();
  try {
    const result=await execute(env,run,decision.tool);
    if(JSON.stringify(result.errors||[]).includes('budget exhausted')){await env.DB.prepare("UPDATE agent_steps SET status='failed',error='Source API budget exhausted.',completed_at=? WHERE run_id=? AND step_number=?").bind(new Date().toISOString(),id,number).run();await finishRun(env.DB,id,'budget_exhausted',{},'Source API budget exhausted; cached data and scan cursor retained.');return {done:true,status:'budget_exhausted'};}
    const gmailBacklog=decision.tool==='sync_gmail'&&result.status==='partial'&&result.truncated===true;
    const privateOperation=['sync_gmail','save_briefing'].includes(decision.tool)&&!gmailBacklog;
    const terminalStatus=result.status==='partial'?'partial':result.status==='error'?'failed':'succeeded';
    const outcome={done:privateOperation,...(privateOperation?{status:terminalStatus}:{}),waitMs:gmailBacklog?61000:decision.tool==='refresh_wellfound'&&result.status==='scanning'?Math.max(61000,result.retry_after_ms||0):0,result,decision:decisionMeta};
    await env.DB.prepare("UPDATE agent_steps SET status='succeeded',result=?,completed_at=? WHERE run_id=? AND step_number=?").bind(JSON.stringify(outcome),new Date().toISOString(),id,number).run();
    logEvent('agent_step',{run_id:id,step:number,tool:decision.tool,status:result.status});
    if(privateOperation)await finishRun(env.DB,id,terminalStatus,result);
    return outcome;
  } catch(error) {
    const message=/budget/i.test(error.message)?'Agent resource budget exhausted.':'Tool execution failed; retry or inspect source coverage.';
    await env.DB.prepare("UPDATE agent_steps SET status='failed',error=?,completed_at=? WHERE run_id=? AND step_number=?").bind(message,new Date().toISOString(),id,number).run();
    if(/budget/i.test(error.message)){await finishRun(env.DB,id,'budget_exhausted',{},message);return {done:true,status:'budget_exhausted'};}
    throw Error(message);
  }
}
