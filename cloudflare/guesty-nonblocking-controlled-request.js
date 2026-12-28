// Parse only after authentication and the compile-time gates pass.
import {assertControlledApproval,assertControlledCutoff} from "./guesty-nonblocking-controlled-guard.js";
export async function parseControlledApprovalRequest(request,env,now=Date.now()){
 const type=(request.headers.get("content-type")??"").split(";")[0].trim().toLowerCase();
 if(type!=="application/json"||!request.body)throw Error("invalid_approval_body");
 const length=request.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>4096))
   throw Error("invalid_approval_body");
 const reader=request.body.getReader();
 const chunks=[];let size=0;
 try{
   for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     size+=value.byteLength;
     if(size>4096){await reader.cancel();throw Error("invalid_approval_body");}
     chunks.push(value);
   }
 }finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 const a=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
 const keys=["approved","requestId","attemptId","claimToken","propertyId","checkIn","checkOut",
  "guests","accountId","listingId","quoteId","quoteExpiresAt","ratePlanId","currency","totalCents",
  "guestEmail","guestPhone","issuedAt","expiresAt"];
 if(!a||typeof a!=="object"||Array.isArray(a)||Object.keys(a).length!==keys.length||
    Object.keys(a).some(k=>!keys.includes(k)))throw Error("invalid_approval_body");
 assertControlledApproval(a,now);
 assertControlledCutoff(env,a,now);
 return Object.freeze(a);
}
