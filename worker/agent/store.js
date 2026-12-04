export const LIMITS={maxSteps:100,maxApiCalls:700,maxRetries:2,maxDurationMs:110*60000,maxTokens:50000,maxCostMicrousd:100000};
export function limitsFor(env={}) {
  const limits={...LIMITS};
  for(const [key,cap] of Object.entries(LIMITS)){const raw=env['AGENT_'+key.replace(/[A-Z]/g,c=>'_'+c).toUpperCase()],value=Number(raw);if(raw!==undefined&&Number.isFinite(value)&&(value>0||(key==='maxRetries'&&value===0)))limits[key]=Math.min(cap,Math.floor(value));}
  return limits;
}
export async function createRun(db,{id,owner='system',objective='discover',trigger='manual',limits=LIMITS}) {
  const at=new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO agent_runs(id,owner,objective,trigger_kind,status,created_at,updated_at,limits_json) VALUES(?,?,?,?,'pending',?,?,?)").bind(id,owner,objective,trigger,at,at,JSON.stringify(limits)).run();
  return readRun(db,id);
}
export async function readRun(db,id) { const row=await db.prepare('SELECT * FROM agent_runs WHERE id=?').bind(id).first(); if(!row)throw Error('Agent run not found.');return {...row,limits:JSON.parse(row.limits_json)}; }
export async function reserveResources(db,id,{apiCalls=0,tokens=0,costMicrousd=0}={}) {
  const run=await readRun(db,id),l=run.limits;
  if(Date.now()-Date.parse(run.created_at)>=l.maxDurationMs)throw Error('Agent time budget exhausted.');
  const update=await db.prepare('UPDATE agent_runs SET api_calls=api_calls+?,tokens=tokens+?,cost_microusd=cost_microusd+?,updated_at=? WHERE id=? AND api_calls+?<=? AND tokens+?<=? AND cost_microusd+?<=?').bind(apiCalls,tokens,costMicrousd,new Date().toISOString(),id,apiCalls,l.maxApiCalls,tokens,l.maxTokens,costMicrousd,l.maxCostMicrousd).run();
  if(!update.meta.changes)throw Error('Agent resource budget exhausted.');
}
export async function finishRun(db,id,status,result,error=null) {
  await db.prepare('UPDATE agent_runs SET status=?,result=?,error=?,updated_at=? WHERE id=?').bind(status,JSON.stringify(result||{}),error,new Date().toISOString(),id).run();
}
export async function listRuns(db,identity) {
  const rows=identity.admin?await db.prepare('SELECT * FROM agent_runs ORDER BY created_at DESC LIMIT 50').all():await db.prepare('SELECT * FROM agent_runs WHERE owner=? ORDER BY created_at DESC LIMIT 50').bind(identity.id).all();
  return rows.results.map(({limits_json,...r})=>({...r,limits:JSON.parse(limits_json),result:r.result?JSON.parse(r.result):null}));
}
