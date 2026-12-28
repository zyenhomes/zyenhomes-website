// Exact authorization for the existing controlled quote; no network or writes.
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
import {APPROVED_QUOTE} from "./controlled-booking-identity.mjs";
export {APPROVED_QUOTE,assertApprovedAudit} from "./controlled-booking-identity.mjs";
export function authorizeRecord(env,head){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||
    env.GITHUB_RUN_ATTEMPT!=="1"||
    env.APPROVAL!=="PREPARE_ONE_CONTROLLED_BOOKING "+head+" "+APPROVED_QUOTE.quoteId)
  throw Error("record_approval_required");
 return APPROVED_QUOTE;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const git=spawnSync("git",["rev-parse","HEAD"],{encoding:"utf8"});
 if(git.status!==0)throw Error("head_unverified");
 authorizeRecord(process.env,git.stdout.trim());
 console.log("PASS: exact commit and quote first-attempt authorization");
}
