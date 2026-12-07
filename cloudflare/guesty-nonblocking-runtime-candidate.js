import {V2_ID} from "../scripts/v2-inquiry-identity.mjs";
import {PLATER_JAN10_TEST_BOOKING} from "../scripts/controlled-guesty-quote.mjs";
import {PLATER_JAN10_REQUEST_ID} from "../scripts/controlled-booking-record.mjs";
import {validateHandoff,HANDOFF_MODE,resolveV2AuthMode} from "./guesty-v2-ephemeral-auth.js";
import {requestGuestyOpenApiToken} from "./guesty-open-api-auth.js";
import {authFailure,boundedSignal,retrieveControlledQuote} from "./guesty-controlled-quote-read.js";
import {LIVE_TEST_TRANSPORT_ENABLED} from "./guesty-nonblocking-live-test-candidate.js";
import {EXECUTION_ENABLED} from "./guesty-nonblocking-execution-candidate.js";
// No production binding fallback. Transport must be supplied by reviewed caller.
export function createIsolatedRuntime(env,transport,{handoff=null}={}){
 if(!EXECUTION_ENABLED||!LIVE_TEST_TRANSPORT_ENABLED||env?.GUESTY_ISOLATED_INQUIRY_TEST_ENABLED!=="true")return null;
 const db=env.ISOLATED_BOOKING_DB;
 if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function"||typeof transport!=="function")return null;
 let authMode;
 try{authMode=resolveV2AuthMode(env.GUESTY_V2_AUTH_MODE);}catch{return null;}
 if((authMode===HANDOFF_MODE)!==!!handoff)return null;
 let tokenPromise;
 async function getToken(){
 if(handoff){const approval=JSON.parse(env.GUESTY_ISOLATED_APPROVAL_JSON);return validateHandoff({ ...handoff,approval }).token;}
 tokenPromise??=requestGuestyOpenApiToken({env,transport:(url,options)=>transport(url,{...options,redirect:"error"})});
 const result=await tokenPromise;
 if(!result.ok)throw Error(authFailure(result));
 return result.accessToken;
 }
 async function readQuote(id,expected){return retrieveControlledQuote({id,account:env.GUESTY_EXPECTED_ACCOUNT_ID,getToken,transport,expected,booking:V2_ID.requestId===PLATER_JAN10_REQUEST_ID&&id===V2_ID.quoteId?PLATER_JAN10_TEST_BOOKING:undefined});}
 async function readReservation(id){
  return retrieveV3Reservation({id,getToken,transport});
}
 return {db,getToken,readQuote,readReservation,transport};
}
export function parseV3Reservation(raw, id) {
  if (!/^[a-f0-9]{24}$/i.test(id)) {
    throw Error("invalid_reservation_id");
  }

  if (!Array.isArray(raw) || raw.length !== 1) {
    throw Error("reservation_response_invalid");
  }

  const reservation = raw[0];

  if (reservation?._id !== id) {
    throw Error("reservation_identity_mismatch");
  }

  return reservation;
}
export async function retrieveV3Reservation({id,getToken,transport}) {
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) {
    throw Error("invalid_reservation_id");
  }

  const token = await getToken();

  if (typeof token !== "string" || !token.trim()) {
    throw Error("invalid_access_token");
  }

  const url = "https://open-api.guesty.com/v1/reservations-v3?reservationIds=" +
    encodeURIComponent(id) +
    "&includePaymentsTemplate=false&mergeAccommodationFarePriceComponents=false&applyGuestFacingMerges=false";

  const deadline = boundedSignal(15000);
  try {
    const response = await transport(url, {
      method: "GET",
      redirect: "error",
      signal: deadline.signal,
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json"
      }
    });
    if (!response.ok) {
      throw Error("reservation_read_failed");
    }
    return parseV3Reservation(await response.json(), id);
  } finally {
    deadline.dispose();
  }
}
