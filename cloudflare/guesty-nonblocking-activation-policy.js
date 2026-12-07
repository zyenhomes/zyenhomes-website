import {validateHandoff,HANDOFF_MODE} from "./guesty-v2-ephemeral-auth.js";
import {V2_ID,isV2Approval} from "../scripts/v2-inquiry-identity.mjs";
// Controlled activation policy. No default network, CLI, upload or deployment.
// The authenticated route's existing hard gates remain false.
import {APPROVED_QUOTE} from "../scripts/controlled-booking-identity.mjs";
import {assertControlledApproval,assertControlledEnvironment} from "./guesty-nonblocking-controlled-guard.js";
import {assertInquiryOnly,SubmissionTransportError} from "./guesty-nonblocking-contract.js";
import {boundedSignal,quoteReadUrl} from "./guesty-controlled-quote-read.js";
export {boundedSignal};
export const MAX_ACTIVATION_MS=900000;
const origin="https://open-api.guesty.com";

const submitUrl=origin+"/v1/reservations-v3/quote";
const tokenUrl=origin+"/oauth2/token";
// Worker-safe: the only values propagated are these fixed diagnostic codes.
export const OAUTH_POLICY_FAILURES=Object.freeze(["window","redirect","method","sequence","body","content_type","keys","grant","scope","client_id","client_secret","timeout_setup"]);
export function denyOAuth(field){throw Error("controlled_oauth_"+field);}
export function assertActivationWindow(env,approval,now=Date.now()){
 assertControlledEnvironment(env);
 assertControlledApproval(approval,now);
 const v2=isV2Approval(approval);
 const expected=v2?{...V2_ID,ratePlanId:env.GUESTY_CONTROLLED_V2_RATE_PLAN_ID}:APPROVED_QUOTE;
 if(v2&&(env.GUESTY_CONTROLLED_V2_QUOTE_ID!==V2_ID.quoteId||!expected.ratePlanId))throw Error("v2_release_not_pinned");
 const start=Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START);
 const end=Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE);
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>now||now>=end||
    end<=start||end-start>MAX_ACTIVATION_MS||end>Date.parse(expected.expiresAt)||
    Date.parse(approval.issuedAt)<start||Date.parse(approval.expiresAt)>end||
    approval.quoteId!==expected.quoteId||approval.ratePlanId!==expected.ratePlanId||
    approval.currency!==expected.currency||approval.totalCents!==expected.totalCents||
    approval.quoteExpiresAt!==expected.expiresAt)
   throw Error("activation_window_or_quote_mismatch");
 return Math.min(end,Date.parse(approval.expiresAt));
}
export function restrictControlledTransport({env,approval,transport,clock=Date.now,handoff=null}={}){
 if(typeof transport!=="function"||typeof clock!=="function")throw Error("missing_restricted_transport");
 if((env.GUESTY_V2_AUTH_MODE===HANDOFF_MODE)!==!!handoff)throw Error("v2_handoff_mode_mismatch");
 if(handoff)validateHandoff({...handoff,approval,now:clock()});
 let tokenSent=!!handoff,quoteRead=false,submitted=false,reservationRead=false;
 return async function request(url,options={}){
   const oauth=url===tokenUrl;
   const inquiryPost=url===submitUrl&&options.method==="POST";
   const deny=()=>{throw inquiryPost?new SubmissionTransportError("submission_policy_denied"):Error("controlled_transport_denied");};
   if(handoff){
     if(oauth)denyOAuth("sequence");
     try{
       validateHandoff({...handoff,approval,now:clock()});
       if(new Headers(options.headers).get("authorization")!=="Bearer "+handoff.token)throw Error("v2_handoff_bearer_mismatch");
     }catch(e){if(inquiryPost)deny();throw e;}
   }
   const now=clock();let end;
   try{end=assertActivationWindow(env,approval,now)}catch(e){if(oauth)denyOAuth("window");if(inquiryPost)deny();throw e;}
   const remaining=end-now;
   if(remaining<1000){if(oauth)denyOAuth("window");deny();}
   if(options.redirect!=="error"){if(oauth)denyOAuth("redirect");deny();}
   if(oauth&&options.method!=="POST")denyOAuth("method");
   if(oauth&&(tokenSent||submitted))denyOAuth("sequence");
   const exactQuoteGet=url===quoteReadUrl(approval.quoteId)&&options.method==="GET";
   if(url===tokenUrl&&options.method==="POST"&&!tokenSent&&!submitted){
     if(typeof options.body!=="string")denyOAuth("body");
     const type=new Headers(options.headers).get("content-type");
     if(type?.split(";")[0].trim().toLowerCase()!=="application/x-www-form-urlencoded")denyOAuth("content_type");
     const form=new URLSearchParams(options.body);
     const keys=[...form.keys()].sort().join(",");
     if(keys!=="client_id,client_secret,grant_type,scope")denyOAuth("keys");
     if(form.get("grant_type")!=="client_credentials")denyOAuth("grant");
     if(form.get("scope")!=="open-api")denyOAuth("scope");
     if(form.get("client_id")!==env.GUESTY_OPEN_API_CLIENT_ID)denyOAuth("client_id");
     if(form.get("client_secret")!==env.GUESTY_OPEN_API_CLIENT_SECRET)denyOAuth("client_secret");
     tokenSent=true;
   }else if(exactQuoteGet&&tokenSent&&!quoteRead&&!submitted&&options.body===undefined){
     quoteRead=true;
   }else if(url===submitUrl&&options.method==="POST"&&tokenSent&&quoteRead&&!submitted){
     let body;
     try{body=JSON.parse(options.body);assertInquiryOnly(body);}catch{deny();}
     if(body.quoteId!==approval.quoteId||body.ratePlanId!==approval.ratePlanId||
       body.guest.firstName!=="Zyen"||body.guest.lastName!=="Test"||
       body.guest.email!==approval.guestEmail||body.guest.phones.length!==1||
       body.guest.phones[0]!==approval.guestPhone)deny();
     submitted=true; // Consumed before transport, even if the result is uncertain.
   }else if(options.method==="GET"&&submitted&&!reservationRead&&options.body===undefined){
     const u=new URL(url),id=u.searchParams.get("reservationIds");
     if(u.origin!==origin||u.pathname!=="/v1/reservations-v3"||!id||!/^[a-f0-9]{24}$/i.test(id)||
       [...u.searchParams.keys()].sort().join(",")!=="applyGuestFacingMerges,includePaymentsTemplate,mergeAccommodationFarePriceComponents,reservationIds"||
       ["applyGuestFacingMerges","includePaymentsTemplate","mergeAccommodationFarePriceComponents"].some(k=>u.searchParams.get(k)!=="false"))
       deny();
     reservationRead=true;
   }else deny();
   let deadline;
   try{deadline=boundedSignal(Math.min(15000,remaining));}catch{if(oauth)denyOAuth("timeout_setup");if(inquiryPost)throw new SubmissionTransportError("submission_preflight_failed");deny();}
   try{
     // Never follow a redirect or return its headers or body.
     const classifyRedirect=oauth||exactQuoteGet||inquiryPost;
     const response=await transport(url,{...options,redirect:classifyRedirect?"manual":"error",signal:deadline.signal});
     if(classifyRedirect&&response?.status>=300&&response.status<400)return {ok:false,status:response.status};
     // Consume the bounded response before disposing the timer; preserve status and JSON interface.
     if(response&&typeof response.json==="function"){
       let data,invalid=false;
       try{data=await response.json()}catch{invalid=true;}
       return {ok:response.ok,status:response.status,async json(){if(invalid)throw Error("controlled_response_json_invalid");return data;}};
     }
     return response;
   }catch(e){
     if(oauth)throw Error(deadline.signal.aborted||e?.name==="TimeoutError"||e?.name==="AbortError"?"controlled_oauth_network_timeout":"controlled_oauth_network_failure");
     if(inquiryPost)throw new SubmissionTransportError(
       deadline.signal.aborted||e?.name==="TimeoutError"||e?.name==="AbortError"?"submission_network_timeout":"submission_transport_failed"
     );
     throw e;
   }finally{deadline.dispose();}

 };
}
