// Credential-free local build runner. No Cloudflare or Guesty operations.
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,mkdirSync,readdirSync,copyFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {stageV2} from "./stage-v2-artifact.mjs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {RATE_PLAN_EVIDENCE as e} from "./v2-rate-plan-evidence.mjs";
const sha=b=>createHash("sha256").update(b).digest("hex");
export function verifyLocalBundle({dir,manifest}){
 const entries=readdirSync(dir,{withFileTypes:true});
 if(!entries.some(x=>x.isFile()&&x.name===manifest.entry)||entries.some(x=>!x.isFile()||![manifest.entry,manifest.entry+".map","README.md"].includes(x.name)))throw Error("v2_bundle_modules_invalid");
 const bytes=readFileSync(join(dir,manifest.entry));if(!bytes.length)throw Error("v2_bundle_empty");
 return Object.freeze({...manifest,checksum:sha(bytes),byteLength:bytes.length,uploadAuthorized:false,deployAuthorized:false});
}
// Archive only Worker code and its shared scripts, directly to disk; no buffered website assets.
export function archiveWorkerSources({source,head,stage,archive}){
 if(!/^[a-f0-9]{40}$/.test(head??"")||execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim()!==head)throw Error("v2_archive_source_mismatch");
 execFileSync("git",["-C",source,"archive","--format=tar","--output="+archive,head,"cloudflare","scripts"],{stdio:["ignore","ignore","inherit"]});
 execFileSync("tar",["-xf",archive,"-C",stage],{stdio:["ignore","ignore","inherit"]});
}
export function buildV2Local({source,work,head,wrangler,mode}){
 // Fixed historical fixture window verifies reproducible code even after quote expiry.
 // It is deliberately not usable for live deployment after that window.
 const now=mode==="plater-inquiry-worker-oauth"?Date.parse(APPROVED_FRESH_PLATER_JAN13_QUOTE.expiresAt)-3600000
  :mode==="fresh-inquiry-worker-oauth"
  ?Date.parse(VERIFIED_FRESH_QUOTE.expiresAt)-3600000
  :Date.parse(e.verifiedAt)+1000;
 const start=new Date(now+60000).toISOString(),cutoff=new Date(now+960000).toISOString();
 if(["CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY","CLOUDFLARE_ACCOUNT_ID","GUESTY_OPEN_API_CLIENT_SECRET"].some(k=>process.env[k]))throw Error("v2_build_credentials_present");
 const overlay=join(work,"overlay"),stage=join(work,"source"),bundle=join(work,"bundle");
 mkdirSync(work);mkdirSync(stage);
 archiveWorkerSources({source,head,stage,archive:join(work,"worker-source.tar")});
 const manifest=stageV2({source,out:overlay,head,start,cutoff,mode,now});
 for(const [path,hash] of Object.entries(manifest.hashes)){const file=join(overlay,path.replaceAll("/","__"));if(sha(readFileSync(file))!==hash)throw Error("v2_overlay_hash_invalid");copyFileSync(file,join(stage,path));}
 copyFileSync(join(overlay,"wrangler.v2.toml"),join(stage,"cloudflare","wrangler.v2.toml"));
 execFileSync(wrangler.endsWith(".js")?process.execPath:wrangler,[...(wrangler.endsWith(".js")?[wrangler]:[]),"versions","upload","--dry-run","--config","cloudflare/wrangler.v2.toml","--outdir",bundle],{cwd:stage,env:{...process.env,WRANGLER_SEND_METRICS:"false"},stdio:"inherit"});
 const result=verifyLocalBundle({dir:bundle,manifest});writeFileSync(join(work,"build-receipt.json"),JSON.stringify(result,null,2),{flag:"wx"});return result;
}
if(process.argv[2]==="build"){const [source,work,head,wrangler,mode]=process.argv.slice(3);console.log(JSON.stringify(buildV2Local({source:resolve(source),work:resolve(work),head,wrangler:resolve(wrangler),mode})));}
