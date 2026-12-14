import {boundedText} from './network.js';
import {gmailError,googleError} from './gmail-errors.js';

export async function googleJSON(url,options,fetcher=fetch){
 const stage=url.startsWith('https://oauth2.googleapis.com/')?'token_exchange':url.endsWith('/profile')?'gmail_profile':'gmail_read';
 let response;try{response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw gmailError('google_request_failed',{gmailStage:stage});}
 let body;try{body=JSON.parse(await boundedText(response,2000000));}catch{if(!response.ok)throw googleError(response.status,null,stage);throw gmailError('google_response_invalid',{gmailStage:stage});}
 if(!response.ok)throw googleError(response.status,body,stage);
 return body;
}
