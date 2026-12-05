import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
const rpc=(method,params)=>new Request('https://desk.test/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
test('collector and private account tools have bounded schemas',async()=>{const result=await(await worker.fetch(rpc('tools/list'),{})).json();assert.deepEqual(result.result.tools.map(t=>t.name),['refresh_wellfound','wellfound_status','get_application_sync_context','ingest_account_updates','refresh_github','github_status']);for(const tool of result.result.tools)assert.equal(tool.inputSchema.additionalProperties,false);});
test('anonymous MCP callers cannot run collection tools',async()=>{const result=await(await worker.fetch(rpc('tools/call',{name:'refresh_wellfound',arguments:{}}),{})).json();assert.equal(result.result.isError,true);assert.match(result.result.content[0].text,/Unlock this device/);});
