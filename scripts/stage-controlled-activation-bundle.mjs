// Build-only staging: exact approved source, read-only Cloudflare metadata, no Guesty requests.
import {execFileSync} from "node:child_process";
import {readMetadata} from "./controlled-activation-metadata.mjs";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {prepareActivationArtifact,SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {DISABLED_ACTIVE,GATE_CHANGES} from "./controlled-activation-release-plan.mjs";
import {TARGET,DB,FLAGS,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
import {APPROVED_QUOTE} from "./controlled-booking-identity.mjs";
import {openControlledBookingStore} from "./controlled-booking-record.mjs";
const sourceCommit="ca411bbba3ad34d1dcc1730eaf439caf1d5b89e7";
const source=process.env.APPROVED_SOURCE_DIR,stage=process.env.STAGING_DIR;
if(!source||!stage||execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim()!==sourceCommit)throw Error("source_mismatch");
const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN;
if(!/^[a-f0-9]{32}$/i.test(account??"")||!token)throw Error("missing_read_credentials");
const base="https://api.cloudflare.com/client/v4/accounts/"+account;
async function get(path){return readMetadata({url:base+path,label:path,token,transport:fetch});}
const root="/workers/scripts/"+TARGET;
async function traffic(){const d=await get(root+"/deployments"),rows=Array.isArray(d)?d:d.deployments;const latest=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];if(latest?.versions?.length!==1||latest.versions[0].version_id!==DISABLED_ACTIVE||latest.versions[0].percentage!==100)throw Error("active_changed");return latest.id;}
const before=await traffic();
const db=await get("/d1/database/"+DB);if(db.uuid!==DB||db.name!=="zyenhomes-booking-test")throw Error("database_mismatch");
const secret=await get(root+"/versions/"+SECRET_SOURCE);
for(const id of [DISABLED_ACTIVE,BASELINE_VERSION]){
 const v=await get(root+"/versions/"+id),b=v.resources?.bindings;
 if(v.id!==id||!Array.isArray(b)||b.filter(x=>x.type==="d1").length!==1||!b.some(x=>x.type==="d1"&&x.name==="ISOLATED_BOOKING_DB"&&x.id===DB)||Object.entries(FLAGS).some(([k,val])=>!b.some(x=>x.name===k&&x.type==="plain_text"&&x.text===val)))throw Error("recovery_mismatch");
}
const store=await openControlledBookingStore({account,token,transport:async(url,o)=>{if(o.method==="POST"){const sql=JSON.parse(o.body).sql;if(typeof sql!=="string"||!/^(SELECT|PRAGMA)\b/i.test(sql.trim())||sql.includes(";"))throw Error("read_only_sql_required");}else if(o.method!=="GET")throw Error("read_only_method_required");return fetch(url,o);}});
await store.readPreparedRecord({approvedQuoteId:APPROVED_QUOTE.quoteId,expectedAudit:APPROVED_QUOTE,guest:{email:process.env.CONTROLLED_TEST_EMAIL,phone:process.env.CONTROLLED_TEST_PHONE}});
const audit=await store.inspectInquiryAudit();if(audit.syncStatus!=="pending"||audit.attemptCount!==0||audit.audit.length!==0)throw Error("inquiry_already_attempted");
if(await traffic()!==before)throw Error("deployment_changed");
const now=Date.now(),start=process.env.ACTIVATION_START,cutoff=process.env.ACTIVATION_CUTOFF;
const sources=Object.fromEntries(GATE_CHANGES.map(g=>[g.path,readFileSync(join(source,g.path),"utf8")]));
const artifact=prepareActivationArtifact({releaseInput:{now,start,cutoff,quoteId:APPROVED_QUOTE.quoteId,ratePlanId:APPROVED_QUOTE.ratePlanId,totalCents:APPROVED_QUOTE.totalCents,sourceCommit,activeVersion:DISABLED_ACTIVE,recoveryVersion:BASELINE_VERSION,attemptCount:0},secretSource:{version:secret.id,activeVersion:DISABLED_ACTIVE,traffic:100,bindings:secret.resources?.bindings},sources,template:readFileSync(join(source,"cloudflare/wrangler.nonblocking-activation-plan.toml.template"),"utf8")});
mkdirSync(stage);
for(const [p,s] of Object.entries(artifact.files))writeFileSync(join(stage,p.replaceAll("/","__")),s,{flag:"wx"});
writeFileSync(join(stage,"manifest.json"),JSON.stringify(artifact.manifest,null,2));
console.log("PASS: exact secret source, disabled traffic, recovery, existing record and zero attempts");
console.log("Overlay manifest SHA-256: "+artifact.manifestSha256);
