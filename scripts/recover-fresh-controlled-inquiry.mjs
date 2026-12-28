import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {createGithubPrivacyStore} from "./isolated-privacy-github-store.mjs";
import {createIsolatedPrivacySettings} from "./isolated-privacy-settings.mjs";
import {createFreshInquiryRecovery} from "./fresh-inquiry-recovery.mjs";
import {makeCloudflareFreshInquiry} from "./v2-concrete-transports.mjs";
import {verifyRunnerPrivacy} from "./v2-handoff-privacy.mjs";

export async function recoverFreshInquiry({env,head,transport}={}){
 verifyRunnerPrivacy(env);
 const {GITHUB_SHA,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_EVENT_NAME,GITHUB_RUN_ATTEMPT,
  APPROVAL,GITHUB_RUN_ID,GITHUB_TOKEN,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_ISOLATED_UPLOAD_TOKEN:token,
  ISOLATED_PRIVACY_RECOVERY_KEY:key}=env??{};
 const automatic=["RUN_ONE_FRESH_CONTROLLED_INQUIRY","RUN_ONE_PLATER_CONTROLLED_INQUIRY"]
  .some(command=>APPROVAL?.startsWith(command+" "+head+" "));
 const runId=automatic?GITHUB_RUN_ID:APPROVAL?.split(" ").at(-1);
 if(!/^[a-f0-9]{40}$/.test(head??"")||GITHUB_SHA!==head||GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||
    GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||GITHUB_EVENT_NAME!=="workflow_dispatch"||
    GITHUB_RUN_ATTEMPT!=="1"||!/^[1-9][0-9]{0,19}$/.test(runId??"")||
    (!automatic&&APPROVAL!=="RECOVER_FRESH_CONTROLLED_INQUIRY "+head+" "+runId)||
    !GITHUB_TOKEN||!token||typeof transport!=="function")
  throw Error("fresh_inquiry_recovery_approval_invalid");
 const authenticated=secret=>(url,options)=>transport(url,{
  ...options,headers:{...options.headers,Authorization:"Bearer "+secret,Accept:"application/json"}
 });
 const store=createGithubPrivacyStore({request:authenticated(GITHUB_TOKEN),baseSha:head,accountId:account,
  key:key?.trim().toLowerCase()});
 const settings=createIsolatedPrivacySettings({accountId:account,request:authenticated(token)});
 const cf=makeCloudflareFreshInquiry({account,token,transport});
 const recovery=createFreshInquiryRecovery({accountId:account,store,settings,operations:{
  recover:candidate=>cf.recover({...candidate,runtimeTransport:(url,options)=>{
   if(options?.method&&options.method!=="GET")throw Error("fresh_inquiry_recovery_runtime_read_only");
   return transport(url,options);
  }})
 }});
 return {recovered:await recovery.recover(runId)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const head=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
 try{console.log(JSON.stringify(await recoverFreshInquiry({env:process.env,head,transport:fetch})));}catch{
  console.error("fresh_inquiry_recovery_failed");
  process.exitCode=1;
 }
}
