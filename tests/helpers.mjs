import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {generateKeyPairSync,sign} from 'node:crypto';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'test-key',alg:'RS256',use:'sig'};
export const authEnv={AUTH_MODE:'access',ACCESS_TEAM_DOMAIN:'launch-test.cloudflareaccess.com',ACCESS_AUD:'launch-test',ADMIN_EMAILS:'one@example.test'};
const realFetch=globalThis.fetch;
globalThis.fetch=(url,options)=>String(url)==='https://launch-test.cloudflareaccess.com/cdn-cgi/access/certs'?Promise.resolve(Response.json({keys:[jwk]})):realFetch(url,options);
export function authHeaders(owner,claims={}){
 if(!owner)return {};
 const encoded=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const body=encoded({alg:'RS256',kid:'test-key'})+'.'+encoded({iss:'https://'+authEnv.ACCESS_TEAM_DOMAIN,sub:owner,email:owner+'@example.test',aud:authEnv.ACCESS_AUD,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,...claims});
 return {'Cf-Access-Jwt-Assertion':body+'.'+sign('RSA-SHA256',Buffer.from(body),privateKey).toString('base64url')};
}
export function database(){
 const sqlite=new DatabaseSync(':memory:');
 for(const name of readdirSync(new URL('../drizzle/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
 return {sqlite,prepare(sql){let values=[];const q={bind(...v){values=v;return q;},async first(){return sqlite.prepare(sql).get(...values)||null;},async all(){return {results:sqlite.prepare(sql).all(...values)};},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}};}};return q;},async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const q of statements)results.push(await q.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
}
