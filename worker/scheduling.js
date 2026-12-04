import {startRun} from './agent/orchestrator.js';
import {getSetting,logEvent} from './operations.js';
export async function scheduleWork(controller,env) {
  const settings=await getSetting(env.DB,'automation',{enabled:true});if(settings.enabled===false)return;
  const at=controller.scheduledTime||Date.now(),hour=Math.floor(at/3600000);
  if(controller.cron==='0 */2 * * *') await startRun(env,{id:'discovery-'+Math.floor(hour/2),objective:'discover',trigger:'cron'});
  if(controller.cron==='0 * * * *') {
    const owners=await env.DB.prepare("SELECT owner FROM account_connections WHERE provider='gmail'").all();
    for(const {owner} of owners.results)await startRun(env,{id:'gmail-'+await ownerHash(owner)+'-'+hour,owner,objective:'gmail',trigger:'cron'});
  }
  if(controller.cron==='30 14 * * *') {
    const owners=await env.DB.prepare('SELECT owner FROM application_state').all();
    for(const {owner} of owners.results)await startRun(env,{id:'brief-'+await ownerHash(owner)+'-'+Math.floor(at/86400000),owner,objective:'briefing',trigger:'cron'});
  }
  logEvent('cron_initiated',{cron:controller.cron});
}
async function ownerHash(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].slice(0,12).map(x=>x.toString(16).padStart(2,'0')).join('');}
