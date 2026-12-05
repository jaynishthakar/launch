import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import path from 'node:path';
await mkdir('dist/server',{recursive:true});
await mkdir('dist/pages',{recursive:true});
const browser=await build({entryPoints:['src/App.jsx'],bundle:true,write:false,minify:true,platform:'browser',format:'iife',target:['es2022'],define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof'});
const assets={};
for(const [url,file,type] of [['/images/summit.jpg','public/images/summit.jpg','image/jpeg'],['/images/horizon.jpg','public/images/horizon.jpg','image/jpeg'],['/images/grain.svg','public/images/grain.svg','image/svg+xml'],['/logo.svg','public/logo.svg','image/svg+xml']])assets[url]={type,data:(await readFile(file)).toString('base64')};
let code=await readFile('worker/index.js','utf8');
for(const [key,value] of Object.entries({HTML:await readFile('public/index.html','utf8'),CSS:await readFile('public/style.css','utf8'),JS:browser.outputFiles[0].text,ASSETS:assets}))code=code.replace("'__"+key+"__'",()=>JSON.stringify(value));
const ui={name:'embed-ui',setup(b){b.onLoad({filter:/worker[\\/]index\.js$/},()=>({contents:code,loader:'js',resolveDir:path.resolve('worker')}));}};
for(const [entry,outfile] of [['worker/index.js','dist/server/index.js'],['worker/cloudflare.js','dist/worker.js']])await build({entryPoints:[entry],outfile,bundle:true,format:'esm',platform:'neutral',conditions:['workerd','worker','browser'],target:['es2022'],external:['cloudflare:workers'],plugins:[ui],legalComments:'eof'});
await build({entryPoints:['pages/worker.js'],outfile:'dist/pages/_worker.js',bundle:true,format:'esm',platform:'neutral',target:['es2022']});
await writeFile('dist/pages/index.html','<!doctype html><title>Launch</title><p>Launch is starting.</p>');
// The local Pages preview receives the same gateway artifact as production.
await mkdir('pages/.local/public',{recursive:true});
for(const file of ['_worker.js','index.html'])await copyFile('dist/pages/'+file,'pages/.local/public/'+file);
await writeFile('dist/build-info.json',JSON.stringify({built_at:new Date().toISOString(),runtime:'independent-cloudflare',assets:Object.keys(assets)},null,2));
console.log('Built Launch UI, independent API and Cloudflare Workflow entrypoint.');
