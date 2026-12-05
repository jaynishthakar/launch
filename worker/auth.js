import {authenticateDevice} from './device-auth.js';
import {createRemoteJWKSet, jwtVerify} from 'jose';

const keysets = new Map();
export function accessIssuer(env) {
  const team = String(env.ACCESS_TEAM_DOMAIN || '');
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team)) return null;
  return 'https://' + team;
}
export async function authenticate(request, env) {
  const url = new URL(request.url);
  // Explicit loopback development only. This path cannot authenticate a deployed hostname.
  if (env.ENVIRONMENT === 'development' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && env.LOCAL_AUTH_USER) {
    return {id: 'local:' + env.LOCAL_AUTH_USER, email: env.LOCAL_AUTH_USER, admin: true};
  }
  if ((env.AUTH_MODE || 'device') !== 'access') return authenticateDevice(request,env);
  const issuer = accessIssuer(env), token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!issuer || !env.ACCESS_AUD || !token) return null;
  try {
    if (!keysets.has(issuer)) keysets.set(issuer, createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs')));
    const {payload} = await jwtVerify(token, keysets.get(issuer), {issuer, audience: env.ACCESS_AUD, algorithms: ['RS256'], requiredClaims: ['sub','exp','iat','email']});
    if (typeof payload.email !== 'string' || !payload.email.includes('@')) return null;
    const email = payload.email.toLowerCase();
    const admins = String(env.ADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    return {id: payload.sub, email, admin: admins.includes(email)};
  } catch { return null; }
}
export function sameOriginJSON(request) {
  return request.headers.get('Origin') === new URL(request.url).origin && request.headers.get('Content-Type')?.split(';')[0].trim() === 'application/json';
}
export async function readText(request, maxBytes = 1500000) {
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw Object.assign(Error('Request is too large.'), {status: 413});
  const reader = request.body?.getReader();
  if (!reader) throw Object.assign(Error('JSON body required.'), {status: 400});
  let bytes = 0, chunks = [];
  while (true) { const {done,value} = await reader.read(); if (done) break; bytes += value.byteLength; if (bytes > maxBytes) {await reader.cancel(); throw Object.assign(Error('Request is too large.'), {status: 413});} chunks.push(value); }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}
export async function readJSON(request,maxBytes=1500000) {
  const raw=await readText(request,maxBytes);
  let input; try {input = JSON.parse(raw);} catch {throw Object.assign(Error('Invalid JSON.'), {status: 400});}
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Object.assign(Error('Expected a JSON object.'), {status: 400});
  return input;
}
