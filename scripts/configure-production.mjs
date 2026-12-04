import {readFile,writeFile} from 'node:fs/promises';
const config=JSON.parse(await readFile('deployment.settings.json','utf8'));
for(const k of ['workerName','accountId','databaseName','databaseId','domain','accessTeamDomain','accessAudience'])if(typeof config[k]!=='string'||!config[k].trim())throw Error('Missing deployment setting: '+k);
if(!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(config.domain)||config.domain.includes('..'))throw Error('Use an owned hostname without scheme or path.');
if(!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(config.accessTeamDomain))throw Error('Invalid Access team domain.');
if(!Array.isArray(config.adminEmails)||!config.adminEmails.length||config.adminEmails.some(e=>typeof e!=='string'||!e.includes('@')))throw Error('At least one admin email is required.');
const production={...JSON.parse(await readFile('wrangler.jsonc','utf8')),name:config.workerName,account_id:config.accountId,
 d1_databases:[{binding:'DB',database_name:config.databaseName,database_id:config.databaseId,migrations_dir:'drizzle'}],
 workflows:[{binding:'AGENT_WORKFLOW',name:config.workerName+'-agent',class_name:'LaunchAgentWorkflow'}],
 routes:[{pattern:config.domain,custom_domain:true}],workers_dev:false,preview_urls:false,
 triggers:{crons:['0 */2 * * *','0 * * * *','30 14 * * *']},
 vars:{ENVIRONMENT:'production',APP_ORIGIN:'https://'+config.domain,ACCESS_TEAM_DOMAIN:config.accessTeamDomain,ACCESS_AUD:config.accessAudience,ADMIN_EMAILS:config.adminEmails.join(','),AI_PROVIDER:config.aiProvider||'rules',AI_MODEL:config.aiModel||'',AI_INPUT_USD_PER_MILLION:String(config.aiInputUsdPerMillion||''),AI_OUTPUT_USD_PER_MILLION:String(config.aiOutputUsdPerMillion||''),GOOGLE_CLIENT_ID:config.googleClientId||''}
};
await writeFile('wrangler.production.json',JSON.stringify(production,null,2)+'\n');
console.log('Prepared ignored production configuration. No resources created and no deployment performed.');
