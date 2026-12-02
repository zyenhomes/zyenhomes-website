// Local staging only. No API calls or credentials. Must be run in a disposable checkout.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {RATE_PLAN_EVIDENCE as e,assertRatePlanEvidence} from "./v2-rate-plan-evidence.mjs";
import {DB,TARGET,FLAGS,ACCOUNT_ID} from "./nonblocking-upload-preflight.mjs";
import {GATE_CHANGES} from "./controlled-activation-release-plan.mjs";
export function stageV2({source,out,head,start,cutoff,mode,now=Date.now()}){
 assertRatePlanEvidence(e,now);
 if(!/^[a-f0-9]{40}$/.test(head??"")||execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim()!==head||!["registration","inquiry","inquiry-worker-oauth"].includes(mode)||!(now<Date.parse(start))||!(Date.parse(cutoff)-Date.parse(start)>=120000&&Date.parse(cutoff)-Date.parse(start)<=900000)||Date.parse(cutoff)>Date.parse(e.expiresAt))throw Error("v2_stage_invalid");
 mkdirSync(out);
 const reg=mode==="registration",entry=reg?"guesty-v2-registration-worker.js":"guesty-nonblocking-isolated-worker-candidate.js";
 const workerOAuth=mode==="inquiry-worker-oauth";
 const changes=reg?[{path:"cloudflare/"+entry,from:"export const REGISTRATION_ENABLED=false;",to:"export const REGISTRATION_ENABLED=true;"}]:[...GATE_CHANGES,...(workerOAuth?[]:[{path:"cloudflare/guesty-v2-ephemeral-auth.js",from:"export const HANDOFF_ENABLED=false;",to:"export const HANDOFF_ENABLED=true;"}])];
 const hashes={};
 for(const g of changes){let s=readFileSync(join(source,g.path),"utf8");if(s.split(g.from).length!==2||s.includes(g.to))throw Error("v2_gate_not_disabled");s=s.replace(g.from,g.to);
 if(!reg&&g.path==="cloudflare/"+entry)s=s.replace('mode:"isolated_candidate",liveWritesEnabled:false,databaseWritesEnabled:false','mode:"controlled_release",liveWritesEnabled:LIVE_EXECUTION_ENABLED&&Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START)<=Date.now()&&Date.now()<Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE),databaseWritesEnabled:LIVE_EXECUTION_ENABLED&&Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START)<=Date.now()&&Date.now()<Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE)');
 writeFileSync(join(out,g.path.replaceAll("/","__")),s,{flag:"wx"});hashes[g.path]=createHash("sha256").update(s).digest("hex");}
 const flags={...FLAGS,GUESTY_ISOLATED_INQUIRY_TEST_ENABLED:reg?"false":"true",GUESTY_TEST_MODE:reg?"disabled":"controlled_live",GUESTY_OPEN_API_AUTH_ENABLED:reg?"false":"true",GUESTY_EXPECTED_ACCOUNT_ID:ACCOUNT_ID,GUESTY_V2_REGISTRATION_ENABLED:reg?"true":"false",...(!reg?{GUESTY_V2_AUTH_MODE:workerOAuth?"worker_oauth":"github_ephemeral"}:{}),GUESTY_CONTROLLED_V2_QUOTE_ID:e.quoteId,GUESTY_CONTROLLED_V2_RATE_PLAN_ID:e.ratePlanId,GUESTY_CONTROLLED_EXECUTION_START:start,GUESTY_CONTROLLED_EXECUTION_DEADLINE:cutoff};
 const config=['name = '+JSON.stringify(TARGET),'main = '+JSON.stringify(entry),'compatibility_date = "2026-10-24"','workers_dev = true','preview_urls = false','keep_vars = true','[[d1_databases]]','binding = "ISOLATED_BOOKING_DB"','database_name = "zyenhomes-booking-test"','database_id = '+JSON.stringify(DB),'[vars]',...Object.entries(flags).map(([k,v])=>k+" = "+JSON.stringify(v))].join("\n")+"\n";
 writeFileSync(join(out,"wrangler.v2.toml"),config,{flag:"wx"});
 const manifest={head,entry,mode,flags,hashes,quoteId:e.quoteId,ratePlanId:e.ratePlanId,uploadAuthorized:false,deployAuthorized:false};
 writeFileSync(join(out,"manifest.json"),JSON.stringify(manifest,null,2),{flag:"wx"});return manifest;
}
