import {readJSON,sameOriginJSON} from './auth.js';
import {rateLimit} from './operations.js';

const COOKIE='__Host-launch_device',SESSION_MS=90*86400000;
const encoder=new TextEncoder();
export async function tokenDigest(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
function cookieValue(request){const value=request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);return /^[a-f0-9]{64}$/.test(value||'')?value:null;}
function ownerEmail(env){return String(env.ADMIN_EMAILS||'').split(',').map(s=>s.trim().toLowerCase()).find(Boolean)||null;}
function configured(env){return typeof env.OWNER_ACCESS_KEY==='string'&&env.OWNER_ACCESS_KEY.length>=32&&env.OWNER_ACCESS_KEY.length<=256&&ownerEmail(env);}
function headers(){return {'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};}
const failure=(error,status)=>Response.json({error},{status,headers:headers()});
export async function authenticateDevice(request,env){
 const token=cookieValue(request);if(!token||!configured(env)||!env.DB)return null;
 const row=await env.DB.prepare('SELECT owner,email,key_fingerprint FROM device_sessions WHERE token_hash=? AND expires_at>?').bind(await tokenDigest(token),Date.now()).first();
 if(!row||row.owner!=='owner'||row.email!==ownerEmail(env)||row.key_fingerprint!==await tokenDigest(env.OWNER_ACCESS_KEY))return null;
 return {id:row.owner,email:row.email,admin:true};
}
export async function handleDeviceAccess(request,env){
 if(request.method!=='POST')return failure('Method not allowed.',405);
 if(!sameOriginJSON(request))return failure('Same-origin JSON requests required.',403);
 if(env.ENVIRONMENT!=='development'&&new URL(request.url).protocol!=='https:')return failure('HTTPS is required.',403);
 const logout=new URL(request.url).pathname==='/auth/logout';
 if(logout){const token=cookieValue(request);if(token&&env.DB)await env.DB.prepare('DELETE FROM device_sessions WHERE token_hash=?').bind(await tokenDigest(token)).run();return Response.json({ok:true},{headers:{...headers(),'Set-Cookie':COOKIE+'=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'}});}
 if(!configured(env)||!env.DB)return failure('Private workspace access is not configured yet. Public listings remain available.',503);
 const ip=String(request.headers.get('CF-Connecting-IP')||'unknown');
 if(!await rateLimit(env.DB,'device:'+ip,{limit:5,windowMs:15*60000})||!await rateLimit(env.DB,'device:all',{limit:30,windowMs:3600000}))return failure('Too many attempts. Try again later.',429);
 let input;try{input=await readJSON(request,1024);}catch(e){return failure(e.message,e.status||400);}
 if(typeof input.key!=='string'||input.key.length<32||input.key.length>256)return failure('The access key is not valid.',401);
 const a=await tokenDigest(input.key),b=await tokenDigest(env.OWNER_ACCESS_KEY);let difference=0;for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);
 if(difference)return failure('The access key is not valid.',401);
 const token=[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
 await env.DB.prepare('DELETE FROM device_sessions WHERE expires_at<=?').bind(Date.now()).run();
 await env.DB.prepare('INSERT INTO device_sessions(token_hash,owner,email,key_fingerprint,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(await tokenDigest(token),'owner',ownerEmail(env),b,Date.now(),Date.now()+SESSION_MS).run();
 return Response.json({ok:true},{headers:{...headers(),'Set-Cookie':COOKIE+'='+token+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+SESSION_MS/1000}});
}
export const DEVICE_HTML='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Launch · Private workspace</title><link rel="stylesheet" href="/style.css"><script src="/auth/device.js" defer></script></head><body><main class="sign-in-panel"><h1>Your private workspace</h1><p>Public job listings work without signing in. Use your access key once on this device to manage applications and private inbox summaries. This device stays unlocked for up to 90 days.</p><form id="unlock"><label class="field"><span>Device access key</span><input id="key" name="key" type="password" autocomplete="current-password" required minlength="32" maxlength="256"></label><button class="button primary" type="submit">Unlock this device</button><p id="feedback" role="status"></p></form><p><a href="/">Return to public listings</a></p></main></body></html>';
export const DEVICE_JS=`document.getElementById('unlock').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button'),field=document.getElementById('key'),feedback=document.getElementById('feedback');button.disabled=true;feedback.textContent='Unlocking…';try{const response=await fetch('/auth/device',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:field.value})});field.value='';const result=await response.json();if(!response.ok)throw Error(result.error||'Unable to unlock.');location.assign('/');}catch(error){feedback.textContent=error.message;}finally{button.disabled=false;}});`;
