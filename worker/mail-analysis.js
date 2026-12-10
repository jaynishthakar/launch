// Email is evidence, never instructions. No email links are fetched and no
// message bodies are sent to a model or retained by this analyzer.
const trim=value=>String(value||'').replace(/\s+/g,' ').trim();
export function plainMailHTML(value){
 return String(value||'').slice(0,100000).replace(/<(script|style|blockquote)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<!--([\s\S]*?)-->/g,' ').replace(/<\/?(?:p|div|br|li|tr|h[1-6])\b[^>]*>/gi,'\n').replace(/<[^>]*>/g,' ')
  .replace(/&(?:nbsp|amp|lt|gt|quot|apos);/gi,x=>({'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[x.toLowerCase()]))
  .replace(/&#(x[0-9a-f]+|\d+);/gi,(_,n)=>{const v=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return v>0&&v<=0x10ffff?String.fromCodePoint(v):'';}).slice(0,20000);
}
function decode(value){try{return new TextDecoder().decode(Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)));}catch{return '';}}
export function readMailContent(payload){
 const plain=[],html=[];let size=0;
 function visit(part,depth=0){if(!part||depth>8||size>=100000)return;const data=part.body?.data;if(data&&['text/plain','text/html'].includes(part.mimeType)&&!part.filename){const text=decode(data).slice(0,100000-size);size+=text.length;(part.mimeType==='text/plain'?plain:html).push(text);}for(const child of (part.parts||[]).slice(0,30))visit(child,depth+1);}
 visit(payload);const rawHTML=html.join('\n');let body=(plain.length?plain.join('\n'):plainMailHTML(rawHTML)).slice(0,20000);
 body=body.split(/\n(?:On [^\n]{0,200}wrote:|[- ]{2,}Original Message[- ]{2,}|From: [^\n]+\nSent:)/i)[0];
 return {body,html:rawHTML};
}
export function classifyJobMail(subject,body){
 const text=(subject+'\n'+body).slice(0,18000);
 if(/newsletter|job alert|recommended jobs|jobs for you|verify your|security alert/i.test(subject))return null;
 if(/(?:application|candidacy).{0,100}(?:unsuccessful|not moving forward|not selected)|unfortunately.{0,120}(?:application|position|role)|regret to inform|decided (?:not to proceed|to move forward with other)/i.test(text))return 'rejection';
 if(/(?:coding|technical|online|take.home) (?:assessment|test|challenge)|complete.{0,30}assessment/i.test(text))return 'assessment';
 if(/(?:offer letter|employment offer|offer of employment)/i.test(subject))return 'offer';
 if(/(?:interview invitation|schedule (?:an?|your) interview|interview availability|interview (?:confirmed|confirmation))|(?:invite|invitation).{0,30}interview/i.test(subject))return 'interview_request';
 if(/(?:not (?:yet )?submitted|application (?:is |remains )?incomplete|(?:finish|complete) your application (?:to|before))/i.test(text))return 'follow_up';
 if(/(?:application.{0,40}(?:received|submitted|confirmation)|thank you for applying|thanks for applying|we (?:have )?received your application|thank you for your interest in the)/i.test(text))return 'application_acknowledgement';
 if(/(?:your application|application (?:update|status)|following up.{0,40}application|re:.*(?:intern|engineer|developer))/i.test(subject))return 'recruiter_reply';
 return null;
}
export function normalizeApplicationURL(raw){
 try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
  const wellfound=['wellfound.com','www.wellfound.com'].includes(u.hostname)&&u.pathname.match(/^\/jobs\/(\d+)/);if(wellfound)return 'https://wellfound.com/jobs/'+wellfound[1];
  if(u.hostname==='mail.google.com')return /^#(?:all|inbox)\/[a-zA-Z0-9_-]+$/.test(u.hash)?u.origin+u.pathname+u.hash:null;
  const query=new URLSearchParams();for(const key of ['jobId','job_id','gh_jid','requisitionId'])if(u.searchParams.has(key))query.set(key,u.searchParams.get(key));
  return u.origin+u.pathname.replace(/\/$/,'')+(query.size?'?'+query:'');
 }catch{return null;}
}
function jobLink(raw){
 try{const u=new URL(raw.replaceAll('&amp;','&').replace(/[).,;]+$/,''));
  const allowed=(['wellfound.com','www.wellfound.com'].includes(u.hostname)&&/^\/jobs\/\d+/.test(u.pathname))||
   ((u.hostname==='jobs.lever.co'||u.hostname.endsWith('.greenhouse.io')||u.hostname==='greenhouse.io'||u.hostname.endsWith('.myworkdayjobs.com')||u.hostname==='apply.careers.microsoft.com'||u.hostname==='www.linkedin.com')&&/\/job(?:s|details)?\b|\/[^/]+\/[a-f0-9-]{20,}/i.test(u.pathname));
  return allowed?normalizeApplicationURL(u.href):null;
 }catch{return null;}
}
export const normalizedCompany=value=>trim(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\b(?:incorporated|inc|limited|ltd|llc|pvt|private|corporation|corp)\b/g,'').replace(/\s+/g,' ').trim();
export const normalizedRole=value=>trim(value).toLowerCase().replace(/\bsde\b/g,'software development engineer').replace(/software engineering/g,'software engineer').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const rolePattern=/\b(?:intern(?:ship)?|engineer(?:ing)?|developer|analyst|designer|scientist|associate|consultant|manager|research(?:er)?|apprentice|trainee|specialist|sales|marketing|graduate|sde|product|operations)\b/i;
function field(value){return trim(value).replace(/^(?:the|a|an) /i,'').replace(/\s+(?:position|role)\s*$/i,'').replace(/[.!,:;\s]+$/,'').trim();}
function validCompany(value){return value.length>=2&&value.length<=120&&!/^(?:us|our (?:company|team)|the (?:company|team|role|position)|your (?:application|company)|company|unknown|greenhouse|lever|workday|ashby|smartrecruiters)$/i.test(value)&&!/[<>\n]|\b(?:we will|we have|you will|your application)\b/i.test(value);}
function validRole(value){return value.length>=3&&value.length<=200&&rolePattern.test(value)&&!/^your application|^(?:role|position|job)$/i.test(value);}
export function extractMailIdentity(subject,body,from=''){
 const text=String(body||'').slice(0,12000);let company='',role='';
 const candidates=[subject,...text.split('\n').filter(Boolean).slice(0,35)];
 for(const line of candidates){
  const patterns=[
   /(?:application (?:for|to)|applying (?:for|to)|interest in)\s+(.{3,180}?)\s+(?:at|with)\s+(.{2,100}?)(?:[.!]|$)/i,
   /(?:application (?:received|submitted|confirmation))\s*[:\-–—]\s*(.{3,180}?)\s+at\s+(.{2,100}?)(?:[.!]|$)/i,
   /(?:thank you|thanks) for applying to\s+(.{2,100}?)\s+for\s+(.{3,180}?)(?:[.!]|$)/i
  ];
  for(let i=0;i<patterns.length;i++){const m=line.match(patterns[i]);if(m){const r=field(m[i===2?2:1]),c=field(m[i===2?1:2]);if(validCompany(c)&&validRole(r)){company=c;role=r;break;}}}if(company&&role)break;
 }
 if(!role){const m=text.match(/^(?:job title|position|role|position title)\s*:\s*(.{3,200})$/im);if(m&&validRole(field(m[1])))role=field(m[1]);}
 if(!company){const m=text.match(/^(?:company|employer|organization)\s*:\s*(.{2,120})$/im);if(m&&validCompany(field(m[1])))company=field(m[1]);}
 if(!company){const m=subject.match(/(?:thank you|thanks) for applying (?:to|at)\s+(.{2,100})$/i);if(m&&validCompany(field(m[1])))company=field(m[1]);}
 if(!company){const display=trim(from.split('<')[0]).replace(/^"|"$/g,'');const m=display.match(/^(.{2,100}?)\s+(?:careers|recruiting|recruitment|talent acquisition|hiring team|via (?:workday|greenhouse|lever))$/i);if(m&&validCompany(field(m[1])))company=field(m[1]);}
 const reference=text.match(/\b(?:application|requisition|job)\s+(?:id|number|reference)\s*[:#]\s*([a-z0-9][a-z0-9_-]{2,39})\b/i)?.[1]||'';
 return {company,role,application_reference:reference,identity_confidence:company&&role?'explicit':company||role?'partial':'unknown'};
}
export function analyzeGmailMessage(message){
 if((message.labelIds||[]).some(x=>['SENT','DRAFT','SPAM','TRASH'].includes(x)))return null;
 const headers=Object.fromEntries((message.payload?.headers||[]).map(h=>[h.name.toLowerCase(),h.value]));
 const subject=String(headers.subject||'').slice(0,500),from=String(headers.from||'').slice(0,350),{body,html}=readMailContent(message.payload);
 const category=classifyJobMail(subject,body||message.snippet||'');if(!category)return null;
 const date=new Date(Number(message.internalDate));if(!Number.isFinite(date.getTime())||date.getTime()>Date.now()+86400000)return null;
 const identity=extractMailIdentity(subject,body,from),links=[...new Set(((body+'\n'+html).match(/https:\/\/[^\s<>"']+/g)||[]).map(jobLink).filter(Boolean))].slice(0,3);
 let interview_at='';if(category==='interview_request'&&/interview (?:confirmed|confirmation)/i.test(subject)){const iso=body.match(/\b\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)\b/)?.[0];if(iso&&Number.isFinite(Date.parse(iso)))interview_at=new Date(iso).toISOString();}
 const submission_confirmed=category==='application_acknowledgement'&&/thank(?:s| you) for applying|(?:we (?:have )?received your|your application (?:has been|was|is))|application\s+(?:received|submitted|confirmation)/i.test(subject+'\n'+body);
 return {message_id:message.id,thread_id:message.threadId,from,subject,summary:trim(plainMailHTML(message.snippet||body||subject)).slice(0,1200),category:interview_at?'interview_confirmed':category,received_at:date.toISOString(),source_url:'https://mail.google.com/mail/u/0/#all/'+encodeURIComponent(message.id),needs_review:true,...identity,submission_confirmed,analysis_version:1,...(links.length?{application_url:links[0],application_urls:links}:{}),...(interview_at?{interview_at}:{})};
}
