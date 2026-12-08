// Recovery metadata stored in the existing encrypted GitHub checkpoint.
import {isDeepStrictEqual} from "node:util";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE, APPROVED_PLATER_JAN13_QUOTE, APPROVED_PLATER_JAN10_QUOTE, APPROVED_FRESH_PLATER_QUOTE, APPROVED_PLATER_QUOTE, VERIFIED_FRESH_QUOTE } from "./controlled-booking-identity.mjs";

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha256=/^[a-f0-9]{64}$/;
const run=/^[1-9][0-9]{0,19}$/;

function validateCandidate(value){
 const quote=[APPROVED_FRESH_PLATER_JAN13_QUOTE,APPROVED_PLATER_JAN13_QUOTE, APPROVED_PLATER_JAN10_QUOTE,APPROVED_PLATER_QUOTE,VERIFIED_FRESH_QUOTE].find(q=>q.quoteId===value?.flags?.GUESTY_CONTROLLED_V2_QUOTE_ID);
 if(!quote||!uuid.test(value?.candidate??"")||value.candidate===DISABLED_ACTIVE||
    !sha256.test(value?.checksum??"")||value.restoreVersion!==DISABLED_ACTIVE||
    value.flags?.GUESTY_CONTROLLED_V2_QUOTE_ID!==quote.quoteId||
    value.flags?.GUESTY_CONTROLLED_V2_RATE_PLAN_ID!==quote.ratePlanId||
    value.flags?.GUESTY_V2_AUTH_MODE!=="worker_oauth"||
    value.flags?.GUESTY_V2_REGISTRATION_ENABLED!=="false")
  throw Error("fresh_inquiry_recovery_candidate_invalid");
 return value;
}

export function createFreshInquiryRecovery({accountId,store,settings,operations,report=()=>{}}={}){
 if(!/^[a-f0-9]{32}$/.test(accountId??"")||typeof store?.save!=="function"||
    typeof store?.load!=="function"||typeof store?.clear!=="function"||
    typeof settings?.temporarilyDisable!=="function"||typeof settings?.restore!=="function"||
    typeof operations?.recover!=="function")throw Error("fresh_inquiry_recovery_dependencies_missing");
 function validateCheckpoint(record,runId){
  if(!run.test(runId??"")||record?.runId!==runId||record.checkpoint?.schema!==2||
     record.checkpoint.accountId!==accountId||record.checkpoint.target!==TARGET)
   throw Error("fresh_inquiry_recovery_checkpoint_mismatch");
  return validateCandidate(record.checkpoint.inquiry);
 }

 async function recover(runId){
  const record=await store.load();
  if(record===null)return false;
  const candidate=validateCheckpoint(record,runId);
  // Keep all recovery evidence if either verification fails.
  if(await operations.recover(candidate)!==true)throw Error("fresh_inquiry_traffic_restore_unverified");
  await settings.restore(record.checkpoint);
  await store.clear(record);
  return true;
 }

 async function execute({runId,candidate,operation}={}){
  validateCandidate(candidate);
  if(!run.test(runId??"")||typeof operation!=="function")
   throw Error("fresh_inquiry_recovery_input_invalid");
  if(await store.load()!==null)throw Error("fresh_inquiry_checkpoint_pending");
  const result=await settings.temporarilyDisable({
   async saveCheckpoint(privacy){
    const checkpoint={...privacy,inquiry:structuredClone(candidate)};
    validateCheckpoint({runId,checkpoint},runId);
    await store.save(runId,checkpoint);
    const saved=await store.load();
    validateCheckpoint(saved,runId);
    if(!isDeepStrictEqual(saved.checkpoint,checkpoint))throw Error("fresh_inquiry_checkpoint_persistence_unverified");
    report({phase:"verify_saved_recovery_checkpoint",status:"passed"});
   },
   operation,
   async beforeRestore(){
    if(await operations.recover(candidate)!==true)throw Error("fresh_inquiry_traffic_restore_unverified");
   }
  });
  if(!await recover(runId))throw Error("fresh_inquiry_checkpoint_missing");
  return result;
 }

 return Object.freeze({execute,recover});
}
