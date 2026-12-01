import {V2_ID,isV2Approval} from "../scripts/v2-inquiry-identity.mjs";
// Controlled activation policy. No default network, CLI, upload or deployment.
// The authenticated route's existing hard gates remain false.
import {APPROVED_QUOTE} from "../scripts/controlled-booking-identity.mjs";
import {assertControlledApproval,assertControlledEnvironment} from "./guesty-nonblocking-controlled-guard.js";
import {assertInquiryOnly} from "./guesty-nonblocking-contract.js";
import {quoteReadUrl} from "./guesty-controlled-quote-read.js";
export const MAX_ACTIVATION_MS=900000;
const origin="https://open-api.guesty.com";

const submitUrl=origin+"/v1/reservations-v3/quote";
const tokenUrl=origin+"/oauth2/token";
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
export function restrictControlledTransport({env,approval,transport,clock=Date.now}={}){
 if(typeof transport!=="function"||typeof clock!=="function")throw Error("missing_restricted_transport");
 let tokenSent=false,quoteRead=false,submitted=false,reservationRead=false;
 return async function request(url,options={}){
   const now=clock(),end=assertActivationWindow(env,approval,now);
   const remaining=end-now;
   if(remaining<1000||options.redirect!=="error")throw Error("controlled_transport_denied");
   if(url===tokenUrl&&options.method==="POST"&&!tokenSent&&!submitted){
     const form=new URLSearchParams(options.body);
     const keys=[...form.keys()].sort().join(",");
     if(keys!=="client_id,client_secret,grant_type,scope"||form.get("grant_type")!=="client_credentials"||
       form.get("scope")!=="open-api"||form.get("client_id")!==env.GUESTY_OPEN_API_CLIENT_ID||
       form.get("client_secret")!==env.GUESTY_OPEN_API_CLIENT_SECRET)throw Error("controlled_transport_denied");
     tokenSent=true;
   }else if(url===quoteReadUrl(approval.quoteId)&&options.method==="GET"&&tokenSent&&!quoteRead&&!submitted&&options.body===undefined){
     quoteRead=true;
   }else if(url===submitUrl&&options.method==="POST"&&tokenSent&&quoteRead&&!submitted){
     const body=JSON.parse(options.body);
     assertInquiryOnly(body);
     if(body.quoteId!==approval.quoteId||body.ratePlanId!==approval.ratePlanId||
       body.guest.firstName!=="Zyen"||body.guest.lastName!=="Test"||
       body.guest.email!==approval.guestEmail||body.guest.phones.length!==1||
       body.guest.phones[0]!==approval.guestPhone)throw Error("controlled_transport_denied");
     submitted=true; // Consumed before transport, even if the result is uncertain.
   }else if(options.method==="GET"&&submitted&&!reservationRead&&options.body===undefined){
     const u=new URL(url),id=u.searchParams.get("reservationIds");
     if(u.origin!==origin||u.pathname!=="/v1/reservations-v3"||!id||!/^[a-f0-9]{24}$/i.test(id)||
       [...u.searchParams.keys()].sort().join(",")!=="applyGuestFacingMerges,includePaymentsTemplate,mergeAccommodationFarePriceComponents,reservationIds"||
       ["applyGuestFacingMerges","includePaymentsTemplate","mergeAccommodationFarePriceComponents"].some(k=>u.searchParams.get(k)!=="false"))
       throw Error("controlled_transport_denied");
     reservationRead=true;
   }else throw Error("controlled_transport_denied");
   return transport(url,{...options,redirect:"error",signal:AbortSignal.timeout(Math.min(15000,remaining))});
 };
}
