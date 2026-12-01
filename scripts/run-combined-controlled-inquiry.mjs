// Exact verified candidate and explicitly approved combined execution; no automatic inquiry retry.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {CANDIDATE} from "./controlled-activation-deployment.mjs";
import {BUILD_SHA,START,CUTOFF} from "./controlled-activation-version-only.mjs";
import {runOperation} from "./run-controlled-activation-operation.mjs";
export function authorizeCombined(env,head,now=Date.now()){
 if(!Number.isFinite(now)||now<Date.parse(START))throw Error("activation_not_started");
 if(now+420000>=Date.parse(CUTOFF))throw Error("activation_insufficient_time");
 if(!/^[A-Za-z0-9_-]{48,256}$/.test(env.CONTROLLED_INQUIRY_TOKEN??""))throw Error("controlled_inquiry_token_missing_or_invalid_format");
 if(!/^[a-f0-9-]{36}$/i.test(CANDIDATE)||!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="RUN_ONE_INQUIRY_AND_RESTORE "+head+" "+CANDIDATE+" "+BUILD_SHA||!Number.isFinite(now)||now<Date.parse(START)||now+420000>=Date.parse(CUTOFF)||!/^[A-Za-z0-9_-]{48,256}$/.test(env.CONTROLLED_INQUIRY_TOKEN??""))throw Error("combined_approval_or_window_invalid");
}
function safeFailure(e){const m=e?.message;return typeof m==="string"&&/^[A-Za-z0-9_:.-]{1,180}$/.test(m)?m:"unclassified_failure";}
export async function sequence(run){
 let failure,result;
 try{await run("deploy");result=await run("inquiry");}
 catch(e){failure=e;console.log("Primary controlled operation failure: "+safeFailure(e));}
 try{await run("restore");}
 catch(e){throw new Error("RESTORATION_NOT_VERIFIED_USE_EMERGENCY_RESTORE; "+(failure?"combined operation also failed":"combined operation completed"),{cause:new Error(safeFailure(e))});}
 if(failure)throw failure;
 return result;
}
export async function runCombined(input){
 authorizeCombined(input.env,input.head,input.now?.()??Date.now());
 const commands={deploy:"DEPLOY_ONE_RESTRICTED_ACTIVATION",inquiry:"EXECUTE_ONE_CONTROLLED_INQUIRY",restore:"RESTORE_EXACT_DISABLED_WORKER"};
 return sequence(operation=>runOperation({...input,operation,env:{...input.env,APPROVAL:commands[operation]+" "+input.head+" "+CANDIDATE+" "+BUILD_SHA}}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const env=process.env;await runCombined({env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,guest:{email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE},transport:fetch});}
