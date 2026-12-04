export function matchesDiscovery(job,{days=30,internships=false,location=false,query=''}={}){
 const date=job.posted_at&&Date.parse(job.posted_at),age=date?Date.now()-date:null;
 if(days&&(!date||age>days*86400000||age < -86400000))return false;
 if(internships&&!job.internship)return false;
 if(location&&!job.preferred_location)return false;
 return `${job.title} ${job.company} ${job.description}`.toLowerCase().includes(query.toLowerCase());
}
