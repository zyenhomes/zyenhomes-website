// Pure quote authorization check. No network or writes.
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
export function authorizeQuote(env,head){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||
    env.GITHUB_RUN_ATTEMPT!=="1"||
    env.APPROVAL!=="CREATE_ONE_CONTROLLED_GUESTY_QUOTE "+head)
  throw Error("quote_approval_required");
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const git=spawnSync("git",["rev-parse","HEAD"],{encoding:"utf8"});
 if(git.status!==0)throw Error("head_unverified");
 authorizeQuote(process.env,git.stdout.trim());
 console.log("PASS: exact commit-specific first-attempt quote authorization");
}
