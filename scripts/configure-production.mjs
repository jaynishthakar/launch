import {mkdir,readFile,writeFile} from 'node:fs/promises';
let raw=process.env.LAUNCH_DEPLOYMENT_SETTINGS;
if(raw===undefined){
 try{raw=await readFile('deployment.settings.json','utf8');}
 catch{throw Error('Set LAUNCH_DEPLOYMENT_SETTINGS in the build environment or create local deployment.settings.json.');}
}
let config;try{config=JSON.parse(raw);}catch{throw Error('Deployment settings must contain valid JSON.');}
if(!config||typeof config!=='object'||Array.isArray(config))throw Error('Deployment settings must be a JSON object.');
for(const k of ['workerName','pagesProjectName','accountId','databaseName','databaseId','domain'])if(typeof config[k]!=='string'||!config[k].trim())throw Error('Missing deployment setting: '+k);
if(!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(config.domain)||config.domain.includes('..'))throw Error('Use an owned hostname without scheme or path.');
if(!/^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/.test(config.pagesProjectName))throw Error('Use a valid Pages project name.');
if(config.domain.split('.').length<3)throw Error('External DNS setup requires an application subdomain.');
if(!Array.isArray(config.adminEmails)||!config.adminEmails.length||config.adminEmails.some(e=>typeof e!=='string'||!e.includes('@')))throw Error('At least one admin email is required.');
const production={...JSON.parse(await readFile('wrangler.jsonc','utf8')),name:config.workerName,account_id:config.accountId,
 d1_databases:[{binding:'DB',database_name:config.databaseName,database_id:config.databaseId,migrations_dir:'drizzle'}],
 workflows:[{binding:'AGENT_WORKFLOW',name:config.workerName+'-agent',class_name:'LaunchAgentWorkflow'}],
 routes:[],workers_dev:config.workersDev===true,preview_urls:false,
 triggers:{crons:['0 */2 * * *','0 * * * *','30 14 * * *']},
 vars:{ENVIRONMENT:'production',APP_ORIGIN:'https://'+config.domain,AUTH_MODE:'device',ADMIN_EMAILS:config.adminEmails.join(','),AI_PROVIDER:config.aiProvider||'rules',AI_MODEL:config.aiModel||'',AI_INPUT_USD_PER_MILLION:String(config.aiInputUsdPerMillion||''),AI_OUTPUT_USD_PER_MILLION:String(config.aiOutputUsdPerMillion||''),...(config.googleClientId?{GOOGLE_CLIENT_ID:config.googleClientId}:{})}
};
await writeFile('wrangler.production.json',JSON.stringify(production,null,2)+'\n');
const pages={$schema:'../../node_modules/wrangler/config-schema.json',name:config.pagesProjectName,pages_build_output_dir:'../../dist/pages',compatibility_date:'2026-12-05',services:[{binding:'BACKEND',service:config.workerName}]};
await mkdir('.local/pages-production',{recursive:true});
await writeFile('.local/pages-production/wrangler.jsonc',JSON.stringify(pages,null,2)+'\n');
console.log('Prepared ignored production configuration. No resources created and no deployment performed.');
