import {INQUIRY_FAILURE_STAGES} from "./guesty-nonblocking-contract.js";
import {parseHandoff} from "./guesty-v2-ephemeral-auth.js";
// No live execution in this revision. Authentication is server-side only.
import {runIsolatedLiveCandidate} from "./guesty-nonblocking-live-orchestration.js";
import {createIsolatedRuntime} from "./guesty-nonblocking-runtime-candidate.js";
import {parseControlledApprovalRequest} from "./guesty-nonblocking-controlled-request.js";
import {assertControlledEnvironment} from "./guesty-nonblocking-controlled-guard.js";
import {assertActivationWindow,restrictControlledTransport} from "./guesty-nonblocking-activation-policy.js";
export const LIVE_EXECUTION_ENABLED=false;
export async function handleAuthenticatedInquiryTest(request,env,{entryEnabled=false}={}){
 const reply=(code,status)=>Response.json({success:false,code},{status,headers:{"Cache-Control":"no-store"}});
 const probe=request.method==="GET"&&new URL(request.url).pathname==="/internal/inquiry-auth-check";
 if(request.method!=="POST"&&!probe)return reply("METHOD_NOT_ALLOWED",405);
 if(env?.GUESTY_ISOLATED_INQUIRY_TEST_ENABLED!=="true")return reply("LIVE_TEST_DISABLED",403);
 const expected=env.GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN;
 const supplied=request.headers.get("Authorization")??"";
 if(typeof expected!=="string"||!/^[A-Za-z0-9_-]{48,256}$/.test(expected))return reply("NOT_AUTHORIZED",401);
 const encoder=new TextEncoder();
 const a=await crypto.subtle.digest("SHA-256",encoder.encode(supplied));
 const b=await crypto.subtle.digest("SHA-256",encoder.encode("Bearer "+expected));
 const aa=new Uint8Array(a),bb=new Uint8Array(b);
 let diff=0;for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];
 if(diff!==0)return reply("NOT_AUTHORIZED",401);
 if(!LIVE_EXECUTION_ENABLED||!entryEnabled)return reply("LIVE_EXECUTION_DISABLED",403);
 if(probe){try{assertControlledEnvironment(env);const now=Date.now(),start=Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START),end=Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE);if(!(start<=now&&now<end&&end-start<=900000))throw Error("window");return Response.json({authenticated:true,mode:"controlled_release",writeAuthorized:false},{headers:{"Cache-Control":"no-store"}});}catch{return reply("CONTROLLED_APPROVAL_REJECTED",403);}}
 let approval,handoff;
 try{assertControlledEnvironment(env);approval=await parseControlledApprovalRequest(request,env);assertActivationWindow(env,approval);handoff=parseHandoff({request,env,approval});}
 catch{return reply("CONTROLLED_APPROVAL_REJECTED",403);}
 const invocationEnv={...env,GUESTY_OPEN_API_CLIENT_ID:env.GUESTY_OPEN_API_CLIENT_ID,GUESTY_OPEN_API_CLIENT_SECRET:env.GUESTY_OPEN_API_CLIENT_SECRET,ISOLATED_BOOKING_DB:env.ISOLATED_BOOKING_DB,GUESTY_ISOLATED_APPROVAL_JSON:JSON.stringify(approval)};
 const runtime=createIsolatedRuntime(invocationEnv,restrictControlledTransport({env:invocationEnv,approval,transport:(url,options)=>fetch(url,options),handoff}),{handoff});
 if(!runtime)return reply("ISOLATED_RUNTIME_DISABLED",403);
 const result=await runIsolatedLiveCandidate({env:invocationEnv,...runtime});
 const failureStage=INQUIRY_FAILURE_STAGES.includes(result.failureStage)?result.failureStage:null;
 return Response.json({success:false,failureStage,state:result.state,auditRecorded:result.auditRecorded===true,reconciled:result.reconciled===true,reason:result.reason??null,retryAutomatically:false},{status:result.state==="blocked"?403:202,headers:{"Cache-Control":"no-store"}});
}
