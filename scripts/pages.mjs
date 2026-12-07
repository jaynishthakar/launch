// Pages requires a standard-named Wrangler config in its actual working directory.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const mode=process.argv[2];
if(!['dev','deploy'].includes(mode))throw Error('Use dev or deploy.');
const cli=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
const cwd=fileURLToPath(new URL(mode==='dev'?'../pages/':'../.local/pages-production/',import.meta.url));
const commandEnv={...process.env};
if(mode==='deploy'){
 const backend=JSON.parse(await readFile(new URL('../wrangler.production.json',import.meta.url),'utf8'));
 if(!backend.account_id)throw Error('Generate production configuration first.');
 commandEnv.CLOUDFLARE_ACCOUNT_ID=backend.account_id;
}
if(mode==='dev'){
 const root=new URL('../',import.meta.url),backend=JSON.parse(await readFile(new URL('wrangler.jsonc',root),'utf8'));
 // Wrangler's multi-config dev runs custom builds from the Pages directory.
 // The normal build has already run; use its output and the same local D1.
 delete backend.build;delete backend.$schema;
 backend.main=fileURLToPath(new URL('dist/worker.js',root));
 for(const db of backend.d1_databases)db.migrations_dir=fileURLToPath(new URL('drizzle/',root));
 await mkdir(new URL('.local/',root),{recursive:true});
 await writeFile(new URL('.local/wrangler-pages-backend.json',root),JSON.stringify(backend,null,2));
}
const args=mode==='dev'?['pages','dev','-c','wrangler.jsonc','-c','../.local/wrangler-pages-backend.json','--persist-to','../.wrangler/state','--ip','127.0.0.1','--port','8767']:['pages','deploy','--branch','main'];
const result=spawnSync(process.execPath,[cli,...args],{cwd,env:commandEnv,stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
