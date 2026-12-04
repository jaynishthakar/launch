import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesDiscovery} from '../src/discovery-filters.js';
const fresh={posted_at:new Date().toISOString(),title:'Backend Engineer',company:'Example',description:'Python',internship:false,preferred_location:false};
test('default view includes all recent collected jobs instead of silently applying internship and location gates',()=>{assert.equal(matchesDiscovery(fresh),true);});
test('recommended filters remain explicit and independently selectable',()=>{assert.equal(matchesDiscovery(fresh,{internships:true}),false);assert.equal(matchesDiscovery({...fresh,internship:true},{internships:true}),true);assert.equal(matchesDiscovery({...fresh,internship:true},{internships:true,location:true}),false);assert.equal(matchesDiscovery({...fresh,internship:true,preferred_location:true},{internships:true,location:true}),true);});
test('all recent view still excludes stale, missing or future posting dates',()=>{for(const posted_at of [null,new Date(Date.now()-40*86400000).toISOString(),new Date(Date.now()+3*86400000).toISOString()])assert.equal(matchesDiscovery({...fresh,posted_at}),false);});
