// Read-only HTTPS/public/private-boundary checks; no credentials are sent.
const origin=process.argv[2];const u=new URL(origin);if(u.protocol!=='https:'||u.pathname!=='/')throw Error('Provide the deployed HTTPS origin.');
for(const path of ['/healthz','/','/app.js','/style.css','/api/github/feed','/api/wellfound/feed','/api/state']){
 const r=await fetch(new URL(path,u),{redirect:'manual',signal:AbortSignal.timeout(20000)});
 console.log(path,r.status);
 if(!r.ok)throw Error('Public route failed: '+path);
 if(path==='/api/state'&&(await r.json()).public_preview!==true)throw Error('Anonymous workspace must contain public preview only.');
}
for(const path of ['/api/export','/api/connections','/api/gmail/settings','/api/gmail/disconnect','/api/automation','/api/agent/runs','/api/report/saved']){
 const r=await fetch(new URL(path,u),{redirect:'manual',signal:AbortSignal.timeout(20000)});console.log(path,r.status);if(r.status!==401)throw Error('Private route did not deny anonymous access: '+path);
}
console.log('Public reachability and anonymous privacy checked. Verify device access, cron, data persistence and optional OAuth separately.');
