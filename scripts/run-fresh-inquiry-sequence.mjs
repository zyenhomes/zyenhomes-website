// Offline-testable coordinator. All Cloudflare operations must be supplied by the caller.
import {createHash} from "node:crypto";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {CONTROLLED_REQUEST_ID,FRESH_BOOKING_QUOTE_TEST_KEY,PLATER_JAN13_REQUEST_ID} from "./controlled-booking-record.mjs";
import {FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY} from "./controlled-guesty-quote-claim.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {DISABLED_ACTIVE,planFreshInquiryExecution} from "./controlled-activation-release-plan.mjs";
import {buildControlledApproval,invokeControlledInquiry} from "./controlled-inquiry-invocation.mjs";
import {runV2Sequence} from "./wire-v2-inquiry.mjs";

export function verifyFreshInquiryBuild({head,receipt,bundle,checksum}={}){
 const plater=receipt?.mode==="plater-inquiry-worker-oauth";
 const quote=plater?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE;
 if(!/^[a-f0-9]{40}$/.test(head??"")||!Buffer.isBuffer(bundle)||
    !/^[a-f0-9]{64}$/.test(checksum??"")||
    createHash("sha256").update(bundle).digest("hex")!==checksum||
    receipt?.head!==head||receipt.checksum!==checksum||receipt.byteLength!==bundle.length||!bundle.length||
    (!plater&&receipt.mode!=="fresh-inquiry-worker-oauth")||
    receipt.entry!=="guesty-nonblocking-isolated-worker-candidate.js"||
    receipt.uploadAuthorized!==false||receipt.deployAuthorized!==false||
    receipt.quoteId!==quote.quoteId||receipt.ratePlanId!==quote.ratePlanId||
    receipt.flags?.GUESTY_V2_AUTH_MODE!=="worker_oauth"||
    receipt.flags?.GUESTY_CONTROLLED_V2_QUOTE_ID!==quote.quoteId||
    receipt.flags?.GUESTY_CONTROLLED_V2_RATE_PLAN_ID!==quote.ratePlanId||
    V2_ID.requestId!==(plater?PLATER_JAN13_REQUEST_ID:CONTROLLED_REQUEST_ID)||V2_ID.testKey!==(plater?FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY:FRESH_BOOKING_QUOTE_TEST_KEY)||
    Object.entries(quote).some(([field,value])=>V2_ID[field]!==value))
   throw Error("fresh_inquiry_build_mismatch");
 return true;
}

export async function runFreshInquirySequence({
 head,receipt,bundle,checksum,start,cutoff,guest,runId,token,transport,clock=Date.now,
 preflight,waitForStart,deploy,verifyBeforeInvocation,verifyAudit,restore,verifyDisabled,
 phase=(_name,action)=>action()
}={}){
 verifyFreshInquiryBuild({head,receipt,bundle,checksum});
 if([clock,preflight,waitForStart,deploy,verifyBeforeInvocation,verifyAudit,restore,verifyDisabled,transport]
    .some(step=>typeof step!=="function")||!/^[A-Za-z0-9_-]{48,256}$/.test(token??""))
   throw Error("fresh_inquiry_adapters_missing");
 const {activeVersion,recoveryVersion,attemptCount,record}=await preflight();
 const plater=receipt.mode==="plater-inquiry-worker-oauth";
 const quote=plater?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE;
 const plan=planFreshInquiryExecution({start,cutoff,now:clock(),quoteId:record?.quoteId,
  ratePlanId:record?.ratePlanId,totalCents:record?.totalCents,sourceCommit:head,
  activeVersion,recoveryVersion,attemptCount});
 if(record.currency!==quote.currency||record.expiresAt!==quote.expiresAt||
    !/^[0-9]{1,30}$/.test(runId??""))
   throw Error("fresh_inquiry_booking_mismatch");
 await waitForStart(start);
 const now=clock();
 if(now<Date.parse(start)||now+360000>=Date.parse(cutoff))
   throw Error("fresh_inquiry_execution_window_unavailable");
 return runV2Sequence({
  deploy:()=>deploy(plan),
  invoke:async()=>{
   if(await verifyBeforeInvocation(plan)!==true)throw Error("fresh_inquiry_runtime_unverified");
   const approval=await phase("build_inquiry_approval",()=>buildControlledApproval({record,expectedQuoteId:quote.quoteId,
    expectedRatePlanId:quote.ratePlanId,expectedTotalCents:quote.totalCents,requestId:plater?PLATER_JAN13_REQUEST_ID:CONTROLLED_REQUEST_ID,
    guest,runId,deadline:cutoff,now:clock()}));
   const result=await phase("invoke_one_controlled_inquiry",()=>invokeControlledInquiry({approval,token,transport,deadline:cutoff,now:clock}));
   await phase("verify_inquiry_audit",async()=>{
    if(await verifyAudit(approval)!==true)throw Error("fresh_inquiry_audit_unverified");
   });
   return result;
  },
  restore:()=>restore(DISABLED_ACTIVE),
  verifyDisabled:()=>verifyDisabled(DISABLED_ACTIVE)
 });
}
