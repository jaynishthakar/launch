// Pages is the public entrypoint. Service binding reaches the private backend.
// Cookies, original URL and Origin are preserved; no identity is inferred here.
export default {async fetch(request,env){
 if(!env.BACKEND)return new Response('Launch is being configured. Please try again later.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
 try{return await env.BACKEND.fetch(request);}catch{return new Response('Launch is temporarily unavailable.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
}};
