// Read-only version-specific module verification. Never upload or deploy.
import {createHash} from "node:crypto";
import {readFileSync,readdirSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {TARGET} from "./nonblocking-upload-preflight.mjs";
import {EXISTING_CANDIDATE} from "./verify-nonblocking-uploaded-version.mjs";
export const SOURCE_COMMIT="49e7065f33e9d16c4c41b8bdb3924c09f02f27df";
export const ENTRY="guesty-nonblocking-isolated-worker-candidate.js";
const sha=b=>createHash("sha256").update(b).digest("hex");
export async function verifyCode({account,token,candidate,sourceCommit,local,transport=fetch,report=console.log}={}){
 if(candidate!==EXISTING_CANDIDATE||sourceCommit!==SOURCE_COMMIT||!Buffer.isBuffer(local)||!local.length)throw Error("invalid_provenance_input");
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token)throw Error("missing_configuration");
 const url="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/workers/"+TARGET+"/versions/"+candidate+"?include=modules";
 const r=await transport(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(20000),headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
 if(!r.ok)throw Error("version_modules_http_"+r.status);
 const j=await r.json();
 const v=j.result;
 if(j.success!==true||v?.id!==candidate||v.main_module!==ENTRY||!Array.isArray(v.modules)||v.modules.length!==1)throw Error("version_module_manifest_mismatch");
 const m=v.modules[0];
 if(m.name!==ENTRY||m.content_type!=="application/javascript+module"||typeof m.content_base64!=="string")throw Error("version_module_manifest_mismatch");
 const remote=Buffer.from(m.content_base64,"base64");
 if(remote.toString("base64")!==m.content_base64||!remote.equals(local))throw Error("uploaded_bundle_mismatch");
 report("PASS: exact inactive candidate module matches approved source dry-run bundle SHA-256 "+sha(local));
 return {candidate,sourceCommit,sha256:sha(local)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir=process.env.PROOF_BUNDLE_DIR;
 if(!dir)throw Error("missing_bundle");
 // Fail closed if extra executable modules or unexpected artifacts are present.
 const files=readdirSync(dir,{withFileTypes:true});
 if(files.some(f=>!f.isFile()||![ENTRY,ENTRY+".map","README.md"].includes(f.name))||!files.some(f=>f.name===ENTRY))throw Error("unexpected_local_bundle_manifest");
 await verifyCode({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,candidate:process.env.APPROVED_CANDIDATE_VERSION,sourceCommit:process.env.PROOF_SOURCE_COMMIT,local:readFileSync(dir+"/"+ENTRY)});
}
