import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE} from "./controlled-booking-identity.mjs";
import {PLATER_JAN13_TEST_BOOKING as booking} from "./controlled-guesty-quote.mjs";
import {OPEN_API_TOKEN_ENDPOINT,requestGuestyOpenApiToken} from "../cloudflare/guesty-open-api-auth.js";
import {v3ReservationReadUrl} from "../cloudflare/guesty-nonblocking-contract.js";
import {retrieveV3Reservation} from "../cloudflare/guesty-nonblocking-runtime-candidate.js";

export const RESERVATION_ID="6b182317349b18b97bf09bb0";
export const VERIFY_COMMAND="VERIFY_PLATER_JAN13_RESERVATION_READ_ONLY";

// Run 48129467609 confirmed the top-level quoteId. Its response did not
// expose inquiryId. Guesty API Support (Mac) confirmed that linkage separately.
export const SOURCE_QUOTE_ID = "6b180d028203a8bff00558ed";

function referenceEvidence(id, expectedId) {
  if (id == null || id === "") return "missing";
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id)) return "invalid";
  return id === expectedId ? "match" : "mismatch";
}

export async function verifyPlaterReservation({env,head,transport}={}){
  if(typeof transport!=="function"||!/^[a-f0-9]{40}$/.test(head??"")||
     env?.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||
     env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||
     env.APPROVAL!==VERIFY_COMMAND+" "+head+" "+RESERVATION_ID)
    throw Error("reservation_read_approval_required");

  const auth=await requestGuestyOpenApiToken({env,transport:(url,options)=>{
    if(url!==OPEN_API_TOKEN_ENDPOINT||options.method!=="POST")throw Error("reservation_auth_transport_denied");
    return transport(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
  }});
  if(!auth.ok)throw Error("reservation_auth_failed");
  const reservation=await retrieveV3Reservation({id:RESERVATION_ID,getToken:async()=>auth.accessToken,
    transport:(url,options)=>{
      if(url!==v3ReservationReadUrl(RESERVATION_ID)||options.method!=="GET"||
         options.redirect!=="error"||options.body!==undefined)throw Error("reservation_read_transport_denied");
      return transport(url,options);
    }
  });
  const stay=Array.isArray(reservation.stay)&&reservation.stay.length===1?reservation.stay[0]:null;
  const inquiryLink = referenceEvidence(reservation.inquiryId, APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId);
  const quoteLink = referenceEvidence(reservation.quoteId, SOURCE_QUOTE_ID);
  return Object.freeze({
    reservationId:RESERVATION_ID,
    inquiry:reservation.status==="inquiry",
    accountMatches:reservation.accountId===booking.accountId,
    apiInquiryIdMatches:inquiryLink==="match",
    apiInquiryLink:inquiryLink,
    supportConfirmedInquiryId:APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId,
    apiQuoteMatches:quoteLink==="match",
    apiQuoteLink:quoteLink,
    listingMatches:stay?.unitTypeId===booking.listingId,
    datesMatch:stay?.checkInDateLocalized===booking.checkIn&&stay?.checkOutDateLocalized===booking.checkOut,
    guestCountMatches:stay?.guestsCount===booking.guests
  });
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const head=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
    const report=await verifyPlaterReservation({env:process.env,head,transport:fetch});
    console.log(JSON.stringify(report));
    if(Object.values(report).includes(false))process.exitCode=1;
  }catch(error){
    const safe=["reservation_read_approval_required","reservation_auth_failed",
      "reservation_read_failed","reservation_response_invalid","reservation_identity_mismatch"];
    console.error(safe.includes(error?.message)?error.message:"reservation_verification_failed");
    process.exitCode=1;
  }
}
