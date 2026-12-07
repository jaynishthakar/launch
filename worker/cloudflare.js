import {scheduleWork} from './scheduling.js';
import {WorkflowEntrypoint} from 'cloudflare:workers';
import app from './index.js';
import {runAgentWorkflow} from './workflow-runner.js';

export class LaunchAgentWorkflow extends WorkflowEntrypoint {
  async run(event,step) {return runAgentWorkflow(this.env,event,step);}
}
export default {fetch:app.fetch,async scheduled(controller,env,ctx){ctx.waitUntil(scheduleWork(controller,env));}};
