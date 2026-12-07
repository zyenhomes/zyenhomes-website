import {assertInquiryOnly,verifyV3InquiryResponse,SubmissionTransportError} from "./guesty-nonblocking-contract.js";
// Unwired execution candidate. No default fetch and no live execution.
import {INQUIRY_URL,LIVE_TEST_TRANSPORT_ENABLED} from "./guesty-nonblocking-live-test-candidate.js";
import {classifyGuestyInquiryResponse} from "../scripts/guesty-inquiry-submission-adapter-offline.mjs";
import {boundedSignal} from "./guesty-controlled-quote-read.js";
export const EXECUTION_ENABLED=false;
export async function executeIsolatedInquiry({env,body,token,transport,expectedUnitTypeId}={}){
 if(!EXECUTION_ENABLED||!LIVE_TEST_TRANSPORT_ENABLED||env?.GUESTY_ISOLATED_INQUIRY_TEST_ENABLED!=="true")
 return {state:"blocked",reason:"execution_disabled",retryAutomatically:false};
 return executeWithInjectedTransport({body,token,transport,expectedUnitTypeId});
}
// Shared implementation; callers must supply an authorized transport. No default fetch.
export async function executeWithInjectedTransport({body,token,transport,expectedUnitTypeId}={}){
 try{assertInquiryOnly(body)}catch{return {state:"blocked",reason:"unsafe_configuration",retryAutomatically:false};}
 if(body?.status!=="inquiry"||body.ignoreCalendar!==false||body.ignoreTerms!==false||body.ignoreBlocks!==false||
 Object.keys(body).some(k=>!["quoteId","status","ratePlanId","ignoreCalendar","ignoreTerms","ignoreBlocks","guest"].includes(k))||
 !body.guest||Object.keys(body.guest).some(k=>!["firstName","lastName","email","phones"].includes(k))||
 typeof token!=="string"||!token.trim()||typeof transport!=="function")
 return {state:"blocked",reason:"unsafe_configuration",retryAutomatically:false};
 let deadline;
 try{deadline=boundedSignal(15000);}catch{
  return {...classifyGuestyInquiryResponse({transportError:true}),reason:"submission_preflight_failed"};
 }
 try{
 const response=await transport(INQUIRY_URL,{method:"POST",redirect:"error",signal:deadline.signal,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body)});
 let payload;try{payload=await response.json()}catch{}
 if(response.status>=200&&response.status<300&&expectedUnitTypeId){
 const checked=verifyV3InquiryResponse(payload,{quoteId:body.quoteId,unitTypeId:expectedUnitTypeId});
 return {...checked,reference:checked.reference??classifyGuestyInquiryResponse({status:response.status,body:payload}).reference,
  ...(checked.state!=="needs_verification"?{reason:"submission_response_unverified"}:{})};
 }
 if(response.status>=300&&response.status<400)return {...classifyGuestyInquiryResponse({transportError:true}),reason:"submission_redirect_denied"};
 const result=classifyGuestyInquiryResponse({status:response.status,body:payload});
 if(result.state==="needs_verification")return result;
 const reason=!Number.isInteger(response.status)?"submission_status_missing":
   response.status>=500?"submission_upstream_5xx":
   response.status>=200&&response.status<300?"submission_response_unverified":"submission_http_rejected";
 return {...result,reason};
 }catch(error){return {...classifyGuestyInquiryResponse({transportError:true}),reason:error instanceof SubmissionTransportError?error.reason:"submission_transport_failed"};}
 finally{deadline?.dispose();}
}
