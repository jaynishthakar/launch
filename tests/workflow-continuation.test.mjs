import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers.mjs';
import {createRun,readRun,reserveResources,finishRun} from '../worker/agent/store.js';
import {runAgentWorkflow} from '../worker/workflow-runner.js';

function checkpoint(){const cache=new Map();return {async do(name,options,fn){fn??=options;if(!cache.has(name))cache.set(name,structuredClone(await fn()));return structuredClone(cache.get(name));},async sleep(){}};}
function runtime(){const instances=new Map(),env={DB:database(),AGENT_WORKFLOW:{async create(instance){if(instances.has(instance.id))throw Error('exists');instances.set(instance.id,instance);return instance;},async get(id){if(!instances.has(id))throw Error('missing');return {async status(){return {status:'queued'};}};}}};return {env,instances};}

test('a large scan continues in a fresh instance without resetting its run, step sequence or request budget',async()=>{
 const {env,instances}=runtime(),id='large-scan',visited=[];await createRun(env.DB,{id,objective:'wellfound'});
 const advance=async(e,runId,n)=>{visited.push(n);await reserveResources(e.DB,runId,{apiCalls:7});if(n===7){await finishRun(e.DB,runId,'succeeded',{});return {done:true,status:'succeeded'};}return {done:false,waitMs:61000};};
 const first=await runAgentWorkflow(env,{payload:{runId:id}},checkpoint(),{advance});assert.equal(first.status,'continued');assert.equal(first.startStep,4);assert.equal(instances.size,1);assert.equal((await readRun(env.DB,id)).api_calls,28);
 const child=instances.get(first.instanceId);assert.equal(child.params.runId,id);assert.ok(child.id.length<=100);
 const second=await runAgentWorkflow(env,{payload:child.params},checkpoint(),{advance});assert.equal(second.status,'succeeded');assert.deepEqual(visited,[0,1,2,3,4,5,6,7]);assert.equal((await readRun(env.DB,id)).api_calls,56);assert.equal((await readRun(env.DB,id)).limits.maxApiCalls,700);
});

test('Workflow replay neither repeats completed source work nor creates another continuation',async()=>{
 const {env,instances}=runtime(),id='replay',steps=checkpoint();await createRun(env.DB,{id,objective:'wellfound'});let calls=0;
 const advance=async()=>{calls++;await reserveResources(env.DB,id,{apiCalls:8});return {done:false};};
 const first=await runAgentWorkflow(env,{payload:{runId:id}},steps,{advance});assert.equal(first.status,'continued');assert.equal(calls,3);
 const replay=await runAgentWorkflow(env,{payload:{runId:id}},steps,{advance});assert.deepEqual(replay,first);assert.equal(calls,3);assert.equal(instances.size,1);
});

test('continuations retain the original global budget and reject invalid step positions',async()=>{
 const {env}=runtime(),id='bounded';await createRun(env.DB,{id,objective:'wellfound',limits:{maxSteps:10,maxApiCalls:38,maxRetries:0,maxDurationMs:6600000,maxTokens:50000,maxCostMicrousd:100000}});
 const advance=async()=>{await reserveResources(env.DB,id,{apiCalls:8});return {done:false};};
 const first=await runAgentWorkflow(env,{payload:{runId:id}},checkpoint(),{advance});assert.equal(first.status,'continued');
 await assert.rejects(runAgentWorkflow(env,{payload:{runId:id,startStep:first.startStep}},checkpoint(),{advance}),/workflow failed/i);assert.equal((await readRun(env.DB,id)).api_calls,32);assert.equal((await readRun(env.DB,id)).status,'failed');
 const invalid=runtime();await createRun(invalid.env.DB,{id:'invalid',objective:'wellfound'});await assert.rejects(runAgentWorkflow(invalid.env,{payload:{runId:'invalid',startStep:-1}},checkpoint()),/workflow failed/i);
});

test('each Gmail batch continues in a fresh instance so all retry attempts fit the platform quota',async()=>{
 const {env,instances}=runtime(),id='mail-backlog',visited=[];await createRun(env.DB,{id,owner:'one',objective:'gmail'});
 const advance=async(e,runId,n)=>{visited.push(n);await reserveResources(e.DB,runId,{apiCalls:14});if(n===2){await finishRun(e.DB,runId,'succeeded',{});return {done:true,status:'succeeded'};}return {done:false,waitMs:61000};};
 let result=await runAgentWorkflow(env,{payload:{runId:id}},checkpoint(),{advance});assert.equal(result.startStep,1);
 result=await runAgentWorkflow(env,{payload:instances.get(result.instanceId).params},checkpoint(),{advance});assert.equal(result.startStep,2);
 result=await runAgentWorkflow(env,{payload:instances.get(result.instanceId).params},checkpoint(),{advance});assert.equal(result.status,'succeeded');assert.deepEqual(visited,[0,1,2]);assert.equal((await readRun(env.DB,id)).api_calls,42);
});
