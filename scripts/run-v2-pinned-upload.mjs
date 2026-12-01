// Prepared version-only runner. Source and workflow gates remain closed.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {BUILDS,pinnedUploadPlan} from "./v2-pinned-builds.mjs";
import {TARGET,DB} from "./nonblocking-upload-preflight.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {makeCloudflareV2} from "./v2-concrete-transports.mjs";
import {verifyV2Receipt} from "./v2-version-artifact.mjs";
export const UPLOAD_ENABLED=false;
export const UPLOAD_START="2026-12-02T01:00:00.000Z",UPLOAD_CUTOFF="2026-12-02T01:15:00.000Z";
export const UPLOAD_CLAIM="refs/tags/guesty-v2-registration-upload-6b0ecf1f2d8983b0d82521ed-consumed";
export async function claimRegistrationUpload({head,token,transport}){
 if(!/^[a-f0-9]{40}$/.test(head??"")||!token)throw Error("v2_upload_claim_denied");
 const r=await transport("https://api.github.com/repos/zyenhomes/zyenhomes-website/git/refs",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json"},body:JSON.stringify({ref:UPLOAD_CLAIM,sha:head})});
 if(r.status!==201)throw Error("v2_upload_claim_consumed_or_uncertain");
 const j=await r.json();if(j.ref!==UPLOAD_CLAIM||j.object?.sha!==head||j.object?.type!=="commit")throw Error("v2_upload_claim_uncertain");
 return true;
}
export async function runPinnedUpload({env,head,transport,clock=Date.now}){
 if(!UPLOAD_ENABLED)throw Error("v2_upload_disabled");
 if(!env)throw Error("v2_upload_approval_invalid");
 const [command,approvedHead,mode,start,cutoff,checksum,...extra]=(env.APPROVAL??"").split(" ");
 if(command!=="UPLOAD_ONE_V2_VERSION"||approvedHead!==head||env.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||extra.length||mode!=="registration"||start!==UPLOAD_START||cutoff!==UPLOAD_CUTOFF||BUILDS.registration.checksum!==checksum||clock()+120000>=Date.parse(start))throw Error("v2_upload_approval_invalid");
 const account=env.CLOUDFLARE_ACCOUNT_ID,token=env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN;
 const cf=makeCloudflareV2({account,token,transport,clock});
 const base="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers";
 const get=async url=>{const r=await transport(url,{method:"GET",redirect:"error",headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("v2_metadata_failed");const j=await r.json();if(j.success!==true||!j.result)throw Error("v2_metadata_failed");return j.result};
 const before=await cf.traffic();if(before.version!==DISABLED_ACTIVE)throw Error("v2_active_mismatch");await cf.metadata();await cf.verifyRestore();
 const v=await get(base+"/scripts/"+TARGET+"/versions/"+SECRET_SOURCE);
 const dir=env.V2_BUILD_DIR,receipt=JSON.parse(readFileSync(join(dir,"build-receipt.json"),"utf8")),bundle=readFileSync(join(dir,"bundle",BUILDS[mode].entry));
 const plan=pinnedUploadPlan({mode,bundle,receipt,account,secretSource:{version:v.id,bindings:v.resources?.bindings,activeVersion:before.version,traffic:100},start,cutoff,now:clock()});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(before))throw Error("v2_traffic_changed");
 await claimRegistrationUpload({head,token:env.GITHUB_TOKEN,transport});
 if(clock()+60000>=Date.parse(start))throw Error("v2_upload_window_too_close");
 const response=await transport(plan.url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(plan.body)});
 if(!response.ok)throw Error("v2_upload_uncertain_do_not_retry");
 const j=await response.json(),candidate=j.result?.id;if(j.success!==true||!candidate)throw Error("v2_upload_uncertain_do_not_retry");
 const result=verifyV2Receipt({version:await get(base+"/workers/"+TARGET+"/versions/"+candidate+"?include=modules"),plan,candidate});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(before))throw Error("v2_traffic_changed");
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await runPinnedUpload({env:process.env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),transport:fetch})));
