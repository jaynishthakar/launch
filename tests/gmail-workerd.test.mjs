import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

const config=JSON.parse(await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const fixture=`import {googleJSON} from './worker/google-http.js';
import {gmailErrorReport} from './worker/gmail-errors.js';
export default {async fetch(){try{
const token=await googleJSON('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:'fixture-client',client_secret:'fixture-secret',grant_type:'authorization_code',code:'fixture-code',code_verifier:'fixture-pkce'})});
const profile=await googleJSON('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:'Bearer '+token.access_token}});
return Response.json({connected:Boolean(token.refresh_token&&profile.emailAddress)});
}catch(error){return Response.json(gmailErrorReport(error,'callback'),{status:400});}}};`;
const bundled=await build({stdin:{contents:fixture,resolveDir:process.cwd(),sourcefile:'gmail-runtime-fixture.js'},bundle:true,write:false,format:'esm',platform:'neutral',conditions:['workerd','worker','browser'],target:['es2022']});

async function runtime(t,{redirect=false,flags=config.compatibility_flags}={}){
 const calls=[];
 const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true,script:bundled.outputFiles[0].text,compatibilityDate:config.compatibility_date,compatibilityFlags:flags,
  outboundService:async request=>{
   calls.push({url:request.url,method:request.method});
   if(request.url==='https://oauth2.googleapis.com/token'){
    const form=new URLSearchParams(await request.text());assert.equal(form.get('client_id'),'fixture-client');assert.equal(form.get('client_secret'),'fixture-secret');assert.equal(form.get('grant_type'),'authorization_code');assert.equal(form.get('code_verifier'),'fixture-pkce');
    return redirect?new Response(null,{status:307,headers:{Location:'https://untrusted.example.test/token'}}):Response.json({access_token:'fixture-access',refresh_token:'fixture-refresh'});
   }
   if(request.url==='https://gmail.googleapis.com/gmail/v1/users/me/profile'){assert.equal(request.headers.get('Authorization'),'Bearer fixture-access');return Response.json({emailAddress:'fixture@example.test'});}
   throw Error('Unexpected outbound destination');
  }
 }));
 t.after(()=>mf.dispose());
 return {mf,calls};
}

test('Cloudflare runtime sends Google token POST and authenticated Gmail GET with the deployed compatibility flags',async t=>{
 const {mf,calls}=await runtime(t),response=await mf.dispatchFetch('https://runtime-fixture.test');assert.equal(response.status,200,await response.clone().text());assert.deepEqual(await response.json(),{connected:true});
 assert.deepEqual(calls.map(c=>c.url),['https://oauth2.googleapis.com/token','https://gmail.googleapis.com/gmail/v1/users/me/profile']);
});

test('Cloudflare runtime refuses a token-service redirect without forwarding credentials to its target',async t=>{
 const {mf,calls}=await runtime(t,{redirect:true}),response=await mf.dispatchFetch('https://runtime-fixture.test'),report=await response.json();assert.equal(response.status,400);assert.equal(report.code,'google_request_failed');assert.equal(report.stage,'token_exchange');
 assert.deepEqual(calls.map(c=>c.url),['https://oauth2.googleapis.com/token']);
});

test('removing the redirect compatibility flag reproduces the original failure before any outbound request',async t=>{
 const {mf,calls}=await runtime(t,{flags:[]}),response=await mf.dispatchFetch('https://runtime-fixture.test'),report=await response.json();assert.equal(response.status,400);assert.equal(report.code,'google_request_failed');assert.equal(report.stage,'token_exchange');assert.deepEqual(calls,[]);
});
