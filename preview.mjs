// Persistent loopback preview; no production connections or cloud task execution.
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,mkdirSync} from 'node:fs';
import worker from './dist/server/index.js';
mkdirSync('.local',{recursive:true});
const sqlite=new DatabaseSync('.local/launch.sqlite');
sqlite.exec('CREATE TABLE IF NOT EXISTS preview_migrations(name TEXT PRIMARY KEY)');
for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())if(!sqlite.prepare('SELECT 1 FROM preview_migrations WHERE name=?').get(name)){
 sqlite.exec('BEGIN');try{sqlite.exec(readFileSync('drizzle/'+name,'utf8'));sqlite.prepare('INSERT INTO preview_migrations VALUES(?)').run(name);sqlite.exec('COMMIT');}catch(e){sqlite.exec('ROLLBACK');throw e;}
}
const DB={prepare(sql){let args=[];const q={bind(...v){args=v;return q;},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}};},async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};}};return q;}};
const env={DB,ENVIRONMENT:'development',LOCAL_AUTH_USER:'developer@localhost',AGENT_WORKFLOW:{async create(){throw Error('Use npm run dev for Workflows.');},async get(){throw Error('No workflow runtime in lightweight preview.');}}};
http.createServer(async(req,res)=>{try{
 if(!['127.0.0.1:8766','localhost:8766'].includes(req.headers.host)){res.writeHead(403).end();return;}
 const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>2100000){res.writeHead(413).end();return;}chunks.push(chunk);}
 const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:new Headers(req.headers),...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
 const result=await worker.fetch(request,env);res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
}catch{res.writeHead(500).end('Preview error');}}).listen(8766,'127.0.0.1',()=>console.log('Preview: http://127.0.0.1:8766 (persistent local data; use npm run dev for Workflows)'));
