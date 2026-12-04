// Read-only reachability check; authenticated features need separate verification.
const origin=process.argv[2];const u=new URL(origin);if(u.protocol!=='https:'||u.pathname!=='/')throw Error('Provide the deployed HTTPS origin.');
for(const path of ['/healthz','/','/app.js','/style.css','/api/github/feed','/api/wellfound/feed']){
 const r=await fetch(new URL(path,u),{redirect:'manual',signal:AbortSignal.timeout(20000)});
 console.log(path,r.status);
 if(r.status===302){console.log('Access sign-in is required; verify this route in an authenticated browser.');continue;}
 if(!r.ok)throw Error('Production route failed: '+path);
}
console.log('Public reachability checked. Verify private records, cron, OAuth and TLS with the deployment checklist.');
