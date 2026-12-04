// Opt-in real public source checks. In-memory DB only; no hosted data changes.
import {DatabaseSync} from 'node:sqlite';
import {createSourceFetcher} from '../worker/network.js';
import {GITHUB_SOURCES,parseGithubSource} from '../worker/github.js';
import {SEARCHES,parseListings} from '../worker/wellfound.js';
const sqlite=new DatabaseSync(':memory:');sqlite.exec('CREATE TABLE network_policy(origin TEXT PRIMARY KEY,robots TEXT,checked_at INTEGER,robots_status INTEGER,next_request_at INTEGER)');
const db={prepare(sql){let values=[];const q={bind(...v){values=v;return q;},async first(){return sqlite.prepare(sql).get(...values)||null;},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...values).changes)}};}};return q;}};
let calls=0;const sourceFetch=createSourceFetcher(db,{charge:async()=>{if(++calls>12)throw Error('Smoke-check API cap reached.');}});
const results=[];
for(const s of GITHUB_SOURCES){try{const r=await sourceFetch(s.raw_url);if(!r.ok)throw Error('HTTP '+r.status);const p=parseGithubSource(await r.text(),s);results.push({source:s.id,status:'healthy',matched:p.jobs.length});}catch(error){results.push({source:s.id,status:'error',error:error.message});}}
const s=SEARCHES[0];try{const r=await sourceFetch('https://wellfound.com'+s.path);if(!r.ok)throw Error('HTTP '+r.status);const p=parseListings(await r.text(),s);results.push({source:'wellfound-first-page',status:'healthy',collected:p.jobs.length,pages:p.pageCount});}catch(error){results.push({source:'wellfound-first-page',status:'error',error:error.message});}
console.log(JSON.stringify({checked_at:new Date().toISOString(),requests:calls,results},null,2));
if(results.some(r=>r.status==='error'))process.exitCode=2;
