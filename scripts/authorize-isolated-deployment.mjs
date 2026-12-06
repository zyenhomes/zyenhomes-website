// Pure authorization check; never invokes Wrangler or any network request.
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
import {EXISTING_CANDIDATE} from "./verify-nonblocking-uploaded-version.mjs";
export function authorizeDeployment(env,head){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||
    env.GITHUB_RUN_ATTEMPT!=="1"||
    env.APPROVAL!=="DEPLOY_ONE_DISABLED_ISOLATED_VERSION "+head+" "+EXISTING_CANDIDATE)
  throw Error("deployment_approval_required");
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const git=spawnSync("git",["rev-parse","HEAD"],{encoding:"utf8"});
 if(git.status!==0)throw Error("head_unverified");
 authorizeDeployment(process.env,git.stdout.trim());
 console.log("PASS: exact commit and candidate deployment authorization");
}
