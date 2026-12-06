// Preparation only. No network, no execution, no database changes.
import {APPROVED_QUOTE} from "./authorize-controlled-booking.mjs";
import {EXISTING_CANDIDATE} from "./verify-nonblocking-uploaded-version.mjs";
import {BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function authorizeInquiry(env,head,now=Date.now()){
 const parts=env.APPROVAL?.split(" ");
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||
    env.GITHUB_RUN_ATTEMPT!=="1"||parts?.length!==6||parts[0]!=="EXECUTE_ONE_CONTROLLED_INQUIRY"||
    parts[1]!==head||!uuid.test(parts[2])||[EXISTING_CANDIDATE,BASELINE_VERSION].includes(parts[2].toLowerCase())||
    parts[3]!==APPROVED_QUOTE.quoteId||parts[4]!==APPROVED_QUOTE.ratePlanId||
    parts[5]!==String(APPROVED_QUOTE.totalCents)||!Number.isFinite(now)||Date.parse(APPROVED_QUOTE.expiresAt)<=now)
  throw Error("explicit_inquiry_approval_required");
 return Object.freeze({candidate:parts[2],quoteId:parts[3],ratePlanId:parts[4],totalCents:APPROVED_QUOTE.totalCents});
}
export function assertPreparedInquiry(record,now=Date.now()){
 if(!Number.isFinite(now)||!record||record.quoteId!==APPROVED_QUOTE.quoteId||
    record.ratePlanId!==APPROVED_QUOTE.ratePlanId||record.currency!==APPROVED_QUOTE.currency||
    record.totalCents!==APPROVED_QUOTE.totalCents||record.expiresAt!==APPROVED_QUOTE.expiresAt||
    Date.parse(record.expiresAt)<=now)throw Error("prepared_inquiry_mismatch");
 return true;
}
