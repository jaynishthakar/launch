export function matchesGithub(job,{query='',sourceId='',location='india_remote',internships=true,profile=true,days=0,now=Date.now()}={}){
 if(internships&&!job.internship)return false;
 if(profile&&job.profile_conflict)return false;
 if(location==='india_remote'&&!job.india&&!['india','worldwide'].includes(job.remote_eligibility))return false;
 if(location==='preferred'&&!job.preferred_location)return false;
 if(location==='india'&&!job.india)return false;
 if(location==='remote'&&!job.remote)return false;
 if(sourceId&&!job.source_references?.some(s=>s.id===sourceId))return false;
 if(days&&(!job.posted_at||Date.parse(job.posted_at)<now-days*86400000||Date.parse(job.posted_at)>now+86400000))return false;
 const text=`${job.company} ${job.title} ${job.location} ${job.description}`.toLowerCase();return query.toLowerCase().trim().split(/\s+/).every(q=>text.includes(q));
}
