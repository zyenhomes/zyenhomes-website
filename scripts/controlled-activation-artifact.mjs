// Pure offline artifact preparation. No filesystem writes, subprocess or network.
import {createHash} from "node:crypto";
import {planRestrictedRelease,verifyDisabledSources,GATE_CHANGES,DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {DB,FLAGS,ACCOUNT_ID,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
export const SECRET_SOURCE="2b658b0a-0251-4054-a8ad-af0e12c18398";
const secretNames=["GUESTY_AUTH_TEST_ADMIN_TOKEN","GUESTY_BOOKING_ENGINE_CLIENT_ID","GUESTY_BOOKING_ENGINE_CLIENT_SECRET","GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN","GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET","GUESTY_QUOTE_DIAGNOSTIC_ACCESS_TOKEN"];
const sha=s=>createHash("sha256").update(s).digest("hex");
export function verifySecretSource({version,activeVersion,traffic,bindings}={}){
 if(version!==SECRET_SOURCE||activeVersion!==DISABLED_ACTIVE||traffic!==100||!Array.isArray(bindings))throw Error("secret_source_mismatch");
 const m=new Map(bindings.map(b=>[b.name,b]));
 if(m.size!==bindings.length||bindings.some(b=>!["secret_text","plain_text","d1"].includes(b.type)))throw Error("unsafe_binding");
 const db=bindings.filter(b=>b.type==="d1");
 if(db.length!==1||db[0].name!=="ISOLATED_BOOKING_DB"||db[0].id!==DB)throw Error("wrong_database");
 for(const [name,value] of Object.entries({...FLAGS,GUESTY_EXPECTED_ACCOUNT_ID:ACCOUNT_ID,GUESTY_OPEN_API_AUTH_ENABLED:"true"}))
  if(m.get(name)?.type!=="plain_text"||m.get(name)?.text!==value)throw Error("unsafe_source_flag");
 if(bindings.filter(b=>b.type==="secret_text").map(b=>b.name).sort().join(",")!==[...secretNames].sort().join(","))throw Error("secret_binding_mismatch");
 return true;
}
export function prepareActivationArtifact({releaseInput,secretSource,sources,template}={}){
 const plan=planRestrictedRelease(releaseInput);
 verifySecretSource(secretSource);
 verifyDisabledSources(sources);
 if(typeof template!=="string"||template.split("__APPROVED_UTC_START__").length!==2||template.split("__APPROVED_UTC_CUTOFF__").length!==2)throw Error("template_mismatch");
 const config=template.replace("__APPROVED_UTC_START__",plan.start).replace("__APPROVED_UTC_CUTOFF__",plan.cutoff);
 const expected=['name = "'+plan.worker+'"','main = "guesty-nonblocking-isolated-worker-candidate.js"','compatibility_date = "2026-10-24"','workers_dev = true','preview_urls = false','keep_vars = true','[[d1_databases]]','binding = "ISOLATED_BOOKING_DB"','database_name = "zyenhomes-booking-test"','database_id = "'+DB+'"','[vars]',...Object.entries(plan.flags).map(([k,v])=>k+' = "'+v+'"')].sort();
 const actual=config.split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith("#")).sort();
 if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error("artifact_config_mismatch");
 const files=Object.fromEntries(GATE_CHANGES.map(g=>[g.path,sources[g.path].replace(g.from,g.to)]));
 // Root response must not claim writes are disabled while the temporary window is active.
 const entry=GATE_CHANGES[0].path;
 const old='mode:"isolated_candidate",liveWritesEnabled:false,databaseWritesEnabled:false';
 if(files[entry].split(old).length!==2)throw Error("entry_status_mismatch");
 files[entry]=files[entry].replace(old,'mode:"controlled_release",liveWritesEnabled:LIVE_EXECUTION_ENABLED&&env?.GUESTY_ISOLATED_INQUIRY_TEST_ENABLED==="true"&&Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START)<=Date.now()&&Date.now()<Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE),databaseWritesEnabled:LIVE_EXECUTION_ENABLED&&env?.GUESTY_ISOLATED_INQUIRY_TEST_ENABLED==="true"&&Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START)<=Date.now()&&Date.now()<Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE)');
 files["cloudflare/wrangler.nonblocking-activation-artifact.toml"]=config;
 const hashes=Object.freeze(Object.fromEntries(Object.entries(files).map(([p,s])=>[p,sha(s)])));
 const manifest=Object.freeze({sourceCommit:plan.sourceCommit,secretSourceVersion:SECRET_SOURCE,restoreVersion:DISABLED_ACTIVE,historicalRecovery:BASELINE_VERSION,quoteId:plan.quoteId,totalCents:plan.totalCents,start:plan.start,cutoff:plan.cutoff,hashes,uploadAuthorized:false,deployAuthorized:false,inquiryAuthorized:false});
 return Object.freeze({files:Object.freeze(files),manifest,manifestSha256:sha(JSON.stringify(manifest))});
}
