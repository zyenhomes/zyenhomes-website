import assert from "node:assert/strict";
import {createBookingFormApiBridge,BOOKING_FORM_API_SUBMISSION_ENABLED,submitBookingForm} from "../booking-form-api-bridge.mjs";
assert.equal(BOOKING_FORM_API_SUBMISSION_ENABLED,false);
let calls=0;
const bridge=createBookingFormApiBridge({transport:()=>{calls++;throw Error("must not send")}});
const result=await bridge.submit({propertyId:"149-tyrolean",name:"Test"});
assert.deepEqual(result,{submitted:false,reason:"booking_form_api_disabled"});
assert.equal(calls,0);
console.log("PASS: booking form API bridge cannot send while hard-disabled.");

let emails=0;
const openEmail=()=>{emails++;};
const input={propertyId:"149-tyrolean",name:"Test"};
assert.deepEqual(await submitBookingForm({bridge,input,openEmail}),
 {submitted:false,reason:"email_draft_opened"});
assert.equal(emails,1);
const received={submitted:true,requestId:"fixture-received"};
assert.deepEqual(await submitBookingForm({bridge:{submit:async value=>{
 assert.equal(value,input);
 return received;
}},input,openEmail}),received);
const uncertain={submitted:false,reason:"uncertain_manual_review",requestId:"fixture-uncertain"};
assert.deepEqual(await submitBookingForm({bridge:{submit:async()=>uncertain},input,openEmail}),uncertain);
assert.deepEqual(await submitBookingForm({bridge:{submit:async()=>{throw Error("fixture")}},input,openEmail}),
 {submitted:false,reason:"uncertain_manual_review"});
assert.equal(emails,1,"API success and uncertain responses must not open a second submission channel");
console.log("PASS: email-only fallback while disabled, with one awaited API outcome otherwise");
