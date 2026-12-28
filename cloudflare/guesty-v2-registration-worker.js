// Registration-only entry. Native D1 batch; never submits inquiries or requests OAuth.
import {registerPinnedV2} from "../scripts/v2-pinned-registration.mjs";
import {RATE_PLAN_EVIDENCE,assertRatePlanEvidence} from "../scripts/v2-rate-plan-evidence.mjs";
import {COMPARISON_EVIDENCE as e,V2_REQUEST} from "../scripts/prepare-v2-quote-registration.mjs";
import {DB,FLAGS} from "../scripts/nonblocking-upload-preflight.mjs";
export const REGISTRATION_ENABLED=false;
export function makeRegistrationHandler({enabled=REGISTRATION_ENABLED,clock=Date.now,register=registerPinnedV2}={}){
 return async(request,env)=>{
 const reply=(status,code)=>Response.json({code,writeAuthorized:false},{status,headers:{"Cache-Control":"no-store"}});
 const u=new URL(request.url);
 if(u.pathname!=="/internal/v2-register"||request.method!=="POST")return reply(403,"REGISTRATION_ONLY");
 if(!enabled||env?.GUESTY_V2_REGISTRATION_ENABLED!=="true"||Object.entries(FLAGS).some(([k,v])=>env[k]!==v))return reply(403,"REGISTRATION_DISABLED");
 const token=env.GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN;
 if(typeof token!=="string"||! /^[A-Za-z0-9_-]{48,256}$/.test(token))return reply(401,"NOT_AUTHORIZED");
 const digest=async s=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
 const a=await digest(request.headers.get("Authorization")??""),b=await digest("Bearer "+token);
 let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];if(diff)return reply(401,"NOT_AUTHORIZED");
 const now=clock(),start=Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START),end=Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE);
 if(!Number.isFinite(now)||!(start<=now&&now<end&&end-start<=900000&&end<=Date.parse(e.expiresAt))||env.GUESTY_CONTROLLED_V2_QUOTE_ID!==e.quoteId||env.GUESTY_CONTROLLED_V2_RATE_PLAN_ID!==RATE_PLAN_EVIDENCE.ratePlanId||!env.ISOLATED_BOOKING_DB)return reply(403,"REGISTRATION_WINDOW_INVALID");
 if((request.headers.get("content-type")??"").split(";")[0]!=="application/json"||!request.body)return reply(400,"REGISTRATION_BODY_INVALID");
 try{
 const reader=request.body.getReader(),chunks=[];let length=0;
 try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;if(length>131072){await reader.cancel();throw Error("too large")}chunks.push(r.value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(length);let off=0;for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.byteLength}
 const p=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
 if(p?.quoteId!==e.quoteId||p.ratePlanId!==env.GUESTY_CONTROLLED_V2_RATE_PLAN_ID||p.sourceRun!==e.sourceRun||p.sourceCommit!==e.sourceCommit||p.tag?.ref!==e.tag||p.tag.object?.sha!==e.sourceCommit||p.tag.object?.type!=="commit"||clock()>=end)return reply(403,"REGISTRATION_PROVENANCE_INVALID");
 assertRatePlanEvidence(p.evidence,clock());
 const result=await register({db:env.ISOLATED_BOOKING_DB,evidence:p.evidence,guest:p.guest,authorization:{approved:true,requestId:V2_REQUEST,quoteId:e.quoteId,databaseId:DB},clock});
 return Response.json({requestId:result.requestId,quoteId:result.quoteId,ratePlanId:result.ratePlanId,readbackVerified:result.readbackVerified,inquiryAuthorized:false},{headers:{"Cache-Control":"no-store"}});
 }catch{return reply(409,"REGISTRATION_UNCERTAIN_DO_NOT_RETRY")}
 };
}
export default {fetch:makeRegistrationHandler()};
