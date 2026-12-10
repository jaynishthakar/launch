import {advanceRun} from './agent/orchestrator.js';
import {readRun,finishRun} from './agent/store.js';

// Free Workflows allow 50 external subrequests per INSTANCE, including all
// steps and sleeps. Leave room for the next bounded tool, its retry and a model
// decision. Continuations share the original D1 run and every global budget.
const INSTANCE_REQUEST_THRESHOLD=24;
const TERMINAL=['succeeded','partial','failed','budget_exhausted'];
async function continuationId(id,n){
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 return 'cont-'+hash+'-'+n;
}
export async function runAgentWorkflow(env,event,step,{advance=advanceRun}={}){
 const id=event.payload?.runId;
 if(typeof id!=='string'||!id)throw Error('A run ID is required.');
 try{
  const initial=await step.do('read-budget',()=>readRun(env.DB,id));
  const start=event.payload.startStep??0;
  if(!Number.isInteger(start)||start<0||start>initial.limits.maxSteps)throw Error('Invalid continuation step.');
  for(let n=start;n<=initial.limits.maxSteps;n++){
   // Checkpoint the decision too, so replay cannot hand off at an earlier step.
   const current=await step.do('platform-budget-'+n,async()=>{const r=await readRun(env.DB,id);return {apiCalls:r.api_calls,status:r.status};});
   if(TERMINAL.includes(current.status))return {runId:id,status:current.status};
   if(n>start&&(initial.objective==='gmail'||current.apiCalls-initial.api_calls>=INSTANCE_REQUEST_THRESHOLD)){
    return await step.do('continue-at-'+n,async()=>{
     const instanceId=await continuationId(id,n);
     try{await env.AGENT_WORKFLOW.create({id:instanceId,params:{runId:id,startStep:n}});}
     catch{await (await env.AGENT_WORKFLOW.get(instanceId)).status();}
     return {runId:id,status:'continued',instanceId,startStep:n};
    });
   }
   const result=await step.do('agent-step-'+n,{retries:{limit:initial.limits.maxRetries,delay:'10 seconds',backoff:'exponential'},timeout:'4 minutes'},()=>advance(env,id,n));
   if(result.done)return {runId:id,status:result.status};
   if(result.waitMs)await step.sleep('source-cadence-'+n,result.waitMs);
  }
 }catch{
  await step.do('persist-terminal-error',()=>finishRun(env.DB,id,'failed',{},'Workflow failed after bounded retries. Check step history and Cloudflare logs.'));
  throw Error('Launch workflow failed.');
 }
}
