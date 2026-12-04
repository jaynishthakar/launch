import robotsParser from 'robots-parser';
import {GITHUB_SOURCES} from './github.js';
import {SEARCHES} from './wellfound.js';

export const USER_AGENT = 'LaunchJobDiscovery/2.0';
export class NetworkDeferred extends Error { constructor(ms) {super('Source rate limit: retry later.'); this.retryAfterMs=ms;} }
export function allowedSourceURL(raw) {
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash) return false;
  if(u.hostname==='raw.githubusercontent.com') return GITHUB_SOURCES.some(s=>s.raw_url===u.href);
  if(u.hostname==='wellfound.com') {
    if(u.search && !/^\?page=[1-9]\d?$/.test(u.search)) return false;
    return SEARCHES.some(s=>s.path===u.pathname)||/^\/jobs\/\d+-[^/]+$/.test(u.pathname);
  }
  return false;
}
export async function boundedText(response, maxBytes) {
  if(Number(response.headers.get('Content-Length'))>maxBytes) throw Error('Source exceeds size limit.');
  const reader=response.body?.getReader(); if(!reader) return '';
  const chunks=[];let size=0;
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes)throw Error('Source exceeds size limit.');chunks.push(value);}} catch(e){await reader.cancel();throw e;}
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}
export function createSourceFetcher(db,{fetcher=fetch,charge=async()=>{},clock=()=>Date.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),onRequest=()=>{}}={}) {
  const trackedFetch=async(url,options)=>{const record={url,requested_at:new Date(clock()).toISOString(),status:null};onRequest(record);try{const response=await fetcher(url,options);record.status=response.status;return response;}catch(error){record.error='Network request failed.';throw error;}};
  return async function sourceFetch(raw,options={}) {
    if(!allowedSourceURL(raw)) throw Error('Source destination is not allowlisted.');
    const url=new URL(raw),now=clock(),origin=url.origin;
    let policy=await db.prepare('SELECT * FROM network_policy WHERE origin=?').bind(origin).first();
    if(!policy||now-policy.checked_at>86400000) {
      await charge();
      const robots=await trackedFetch(origin+'/robots.txt',{redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'User-Agent':USER_AGENT}});
      if(robots.status!==404&&!robots.ok) throw Error('Robots policy is unavailable or access is denied.');
      const body=robots.ok?await boundedText(robots,512000):'';
      const next=policy?.next_request_at||0;
      await db.prepare('INSERT INTO network_policy(origin,robots,checked_at,robots_status,next_request_at) VALUES(?,?,?,?,?) ON CONFLICT(origin) DO UPDATE SET robots=excluded.robots,checked_at=excluded.checked_at,robots_status=excluded.robots_status').bind(origin,body,now,robots.status,next).run();
      policy={robots:body,checked_at:now,next_request_at:next};
    }
    const robots=robotsParser(origin+'/robots.txt',policy.robots||'');
    if(robots.isAllowed(url.href,USER_AGENT)===false) throw Error('Source robots.txt disallows this path. No request made.');
    const spacing=Math.max(1000,(robots.getCrawlDelay(USER_AGENT)||1)*1000);
    let acquired=false;
    for(let attempt=0;attempt<3;attempt++){
      const current=clock();
      const lease=await db.prepare('UPDATE network_policy SET next_request_at=? WHERE origin=? AND next_request_at<=?').bind(current+spacing,origin,current).run();
      if(lease.meta.changes){acquired=true;break;}
      const row=await db.prepare('SELECT next_request_at FROM network_policy WHERE origin=?').bind(origin).first(),delay=Math.max(1,row.next_request_at-current);
      if(delay>15000)throw new NetworkDeferred(delay);
      await sleep(delay);
    }
    if(!acquired)throw new NetworkDeferred(spacing);
    await charge();
    const response=await trackedFetch(url.href,{...options,redirect:'manual',signal:AbortSignal.timeout(16000),headers:{...options.headers,'User-Agent':USER_AGENT}});
    if(response.status>=300&&response.status!==304&&response.status<400) throw Error('Source redirects are not followed.');
    const body=await boundedText(response,origin==='https://wellfound.com'?5000000:3500000);
    return new Response([204,304].includes(response.status)?null:body,{status:response.status,headers:response.headers});
  };
}
