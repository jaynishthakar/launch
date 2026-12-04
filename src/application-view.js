export function isApplication(job){return Boolean(job.applied_at)||['applied','response','assessment','interview','offer','rejected','expired','withdrawn'].includes(job.status);}
export function applicationView(job,mode){return !mode||(mode==='applications'?isApplication(job):!isApplication(job));}
export function defaultWellfoundTab(tracked,publicView){return !publicView&&tracked.some(j=>j.source==='wellfound'&&isApplication(j))?'applications':'discover';}
