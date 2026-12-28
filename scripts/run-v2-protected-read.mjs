// Protected read-only CLI; disabled by source and workflow until separately approved.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {makeV2ReadSession} from "./v2-concrete-transports.mjs";
import {claimV2Read} from "./claim-v2-rate-plan.mjs";
export const V2_READ_ENABLED=false;
export async function runV2Read({env,head,transport,clock=Date.now}){
 if(!V2_READ_ENABLED)throw Error("v2_read_disabled");
 const {verified}=await makeV2ReadSession({env,head,transport,githubTransport:transport,clock,claim:()=>claimV2Read({env,head,transport})})();
 return {quoteId:verified.quoteId,ratePlanId:verified.ratePlanId,expiresAt:verified.expiresAt,totalCents:verified.totalCents,currency:verified.currency,writeAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await runV2Read({env:process.env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),transport:fetch})));
