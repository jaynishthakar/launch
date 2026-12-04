import {scheduleWork} from './scheduling.js';
import {WorkflowEntrypoint} from 'cloudflare:workers';
import app from './index.js';
import {advanceRun,startRun} from './agent/orchestrator.js';
import {readRun,finishRun} from './agent/store.js';
import {getSetting,logEvent} from './operations.js';

export class LaunchAgentWorkflow extends WorkflowEntrypoint {
  async run(event,step) {
    const id=event.payload.runId;
    try {
      const run=await step.do('read-budget',()=>readRun(this.env.DB,id));
      for(let n=0;n<=run.limits.maxSteps;n++) {
        const result=await step.do('agent-step-'+n,{retries:{limit:run.limits.maxRetries,delay:'10 seconds',backoff:'exponential'},timeout:'4 minutes'},()=>advanceRun(this.env,id,n));
        if(result.done)return {runId:id,status:result.status};
        if(result.waitMs)await step.sleep('source-cadence-'+n,result.waitMs);
      }
    }catch{
      await step.do('persist-terminal-error',()=>finishRun(this.env.DB,id,'failed',{},'Workflow failed after bounded retries. Check step history and Cloudflare logs.'));
      throw Error('Launch workflow failed.');
    }
  }
}
export default {fetch:app.fetch,async scheduled(controller,env,ctx){ctx.waitUntil(scheduleWork(controller,env));}};
