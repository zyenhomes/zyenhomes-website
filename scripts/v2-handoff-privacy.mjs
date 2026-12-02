// Fail-closed verification of explicitly disabled observability and tail consumers.
// Settings are read only. Unknown/missing provider fields do not establish privacy.
export function verifyHandoffPrivacy(settings){
 const o=settings?.observability;
 if(o?.enabled!==false||o?.logs?.enabled!==false||o?.traces?.enabled!==false||!Array.isArray(settings?.tail_consumers)||settings.tail_consumers.length!==0||!Array.isArray(settings?.logpush)||settings.logpush.length!==0)throw Error("v2_handoff_privacy_unverified");
 return true;
}
export function maskGitHubToken(token,write=console.log){
 if(typeof token!=="string"||! /^[A-Za-z0-9._~+\/-]{16,4096}={0,2}$/.test(token))throw Error("v2_handoff_mask_invalid");
 write("::add-mask::"+token);
}
