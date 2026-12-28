// Offline-prepared, memory-only V2 access token handoff. No implicit network.
import {V2_ID} from "../scripts/v2-inquiry-identity.mjs";
export const HANDOFF_HEADER="X-Zyen-Guesty-Access";
export const HANDOFF_MODE="github_ephemeral";
export const WORKER_OAUTH_MODE="worker_oauth";
export const HANDOFF_ENABLED=false;
export function validateHandoff({token,expiresAt,approval,now=Date.now()}){
 if(approval?.requestId!==V2_ID.requestId||approval.quoteId!==V2_ID.quoteId||!Number.isFinite(now)||typeof token!=="string"||! /^[A-Za-z0-9._~+\/-]{16,4096}={0,2}$/.test(token)||!Number.isSafeInteger(expiresAt)||expiresAt<=now+120000||expiresAt>Date.parse(approval.expiresAt)||expiresAt>Date.parse(V2_ID.expiresAt))throw Error("v2_handoff_invalid");
 return Object.freeze({token,expiresAt});
}
export function resolveV2AuthMode(mode){
 if(mode===undefined||mode===WORKER_OAUTH_MODE)return WORKER_OAUTH_MODE;
 if(mode===HANDOFF_MODE)return HANDOFF_MODE;
 throw Error("v2_inquiry_auth_mode_invalid");
}
export function parseHandoff({request,env,approval,now=Date.now(),enabled=HANDOFF_ENABLED}){
 const token=request.headers.get(HANDOFF_HEADER),raw=request.headers.get("X-Zyen-Guesty-Access-Expires");
 if(resolveV2AuthMode(env.GUESTY_V2_AUTH_MODE)!==HANDOFF_MODE){if(token!==null||raw!==null)throw Error("v2_handoff_unexpected");return null;}
 if(!enabled||token===null||! /^\d{13}$/.test(raw??""))throw Error("v2_handoff_disabled_or_missing");
 return validateHandoff({token,expiresAt:Number(raw),approval,now});
}
