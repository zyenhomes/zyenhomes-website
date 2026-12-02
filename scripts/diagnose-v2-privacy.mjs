// Exact isolated script only. GET requests exclusively; output fixed classifications, never provider payloads.
import {TARGET} from "./nonblocking-upload-preflight.mjs";
import {verifyHandoffPrivacy} from "./v2-handoff-privacy.mjs";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
const bool=v=>v===undefined?"omitted":v===null?"null":v===true?"enabled":v===false?"disabled":"malformed";
const list=v=>v===undefined?"omitted":v===null?"null":Array.isArray(v)?v.length?"nonempty":"empty":"malformed";
const obj=v=>v===undefined?"omitted":v===null?"null":typeof v==="object"&&!Array.isArray(v)?"present":"malformed";
export function classifySettings(s){
 const o=s?.observability;
 let strictPass=false;try{strictPass=verifyHandoffPrivacy(s)===true}catch{}
 return {observability_shape:obj(o),observability:bool(o?.enabled),logs_shape:obj(o?.logs),logs:bool(o?.logs?.enabled),invocation_logs:bool(o?.logs?.invocation_logs),traces_shape:obj(o?.traces),traces:bool(o?.traces?.enabled),logpush:bool(s?.logpush),tail_consumers:list(s?.tail_consumers),log_destinations:list(o?.logs?.destinations),trace_destinations:list(o?.traces?.destinations),agents:bool(o?.agents?.enabled),issues:bool(o?.issues?.enabled),strictPass};
}
export async function diagnosePrivacy({env,head,transport}){
 if(!env||! /^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.APPROVAL!=="DIAGNOSE_V2_PRIVACY "+head||! /^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID??"")||!env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN||typeof transport!=="function")throw Error("v2_privacy_diagnostic_not_authorized");
 const base="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+TARGET;
 const result={};
 for(const [label,suffix] of [["script_settings","/script-settings"],["script_and_version_settings","/settings"]]){
  try{
   const r=await transport(base+suffix,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN,Accept:"application/json"}});
   const status=Number.isInteger(r?.status)?r.status:null;
   let j;try{j=await r.json()}catch{result[label]={status,response:"invalid_json"};continue;}
   if(!r.ok||j?.success!==true||!j.result||typeof j.result!=="object"||Array.isArray(j.result)){
    result[label]={status,response:"unverified",codes:(Array.isArray(j?.errors)?j.errors:[]).map(x=>x?.code).filter(Number.isSafeInteger).slice(0,5)};continue;
   }
   result[label]={status,settings:classifySettings(j.result)};
  }catch{result[label]={response:"transport_failure"};}
 }
 return {readOnly:true,writeAuthorized:false,...result};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await diagnosePrivacy({env:process.env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),transport:fetch}),null,2));
