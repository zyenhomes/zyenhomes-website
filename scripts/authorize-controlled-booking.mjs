// Exact authorization for the existing controlled quote; no network or writes.
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
export const APPROVED_QUOTE=Object.freeze({
 quoteId:"6b0cf85660b7ec6d39f5178c",ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140,
 expiresAt:"2026-12-01T04:15:18.505Z",sourceCommit:"153bd8abb8546fe34dec65038022d8d0f1a23bbc",sourceRun:"46351428870"
});
export function authorizeRecord(env,head){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||
    env.GITHUB_RUN_ATTEMPT!=="1"||
    env.APPROVAL!=="PREPARE_ONE_CONTROLLED_BOOKING "+head+" "+APPROVED_QUOTE.quoteId)
  throw Error("record_approval_required");
 return APPROVED_QUOTE;
}
export function assertApprovedAudit(a,expected,now=Date.now()){
 if(!Number.isFinite(now)||!expected||a?.quote_id!==expected.quoteId||
    a.rate_plan_id!==expected.ratePlanId||a.currency!==expected.currency||
    a.total_cents!==expected.totalCents||a.quote_expires_at!==expected.expiresAt||
    a.commit_sha!==expected.sourceCommit||a.run_id!==expected.sourceRun||
    a.state!=="verified"||!(Date.parse(a.quote_expires_at)>now))
  throw Error("approved_quote_audit_mismatch");
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const git=spawnSync("git",["rev-parse","HEAD"],{encoding:"utf8"});
 if(git.status!==0)throw Error("head_unverified");
 authorizeRecord(process.env,git.stdout.trim());
 console.log("PASS: exact commit and quote first-attempt authorization");
}
