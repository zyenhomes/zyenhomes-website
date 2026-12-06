import assert from "node:assert/strict";
import { createGithubPrivacyStore } from "./isolated-privacy-github-store.mjs";
import { createPrivacyRecovery } from "./isolated-privacy-recovery.mjs";
import {createFreshInquiryRecovery} from "./fresh-inquiry-recovery.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";

const baseSha = "a".repeat(40);
const tree = { sha: "b".repeat(40) };
const accountId = "c".repeat(32);
const key = "dd".repeat(32);
const branch = "ops/isolated-privacy-recovery";
const prefix = "https://api.github.com/repos/zyenhomes/zyenhomes-website/git";
const commits = new Map([[baseSha, { sha: baseSha, tree }]]);
let head;
let sequence = 0;
let loseAcknowledge = false;
const response = (status, value) => ({ status, ok: status < 300, json: async () => structuredClone(value) });
async function request(url, options) {
  assert.ok(url.startsWith(prefix + "/"));
  assert.equal(options.redirect, "error");
  const path = url.slice(prefix.length);
  const body = options.body && JSON.parse(options.body);
  if (path === "/ref/heads/" + branch) {
    assert.equal(options.method, "GET");
    return head ? response(200, { object: { sha: head } }) : response(404);
  }
  if (path.startsWith("/commits/")) {
    assert.equal(options.method, "GET");
    return response(200, commits.get(path.split("/").at(-1)));
  }
  if (path === "/commits") {
    assert.equal(options.method, "POST");
    assert.equal(body.tree, tree.sha);
    assert.match(body.message, /^isolated-privacy-recovery-v1 /);
    assert.ok(!body.message.includes("PRIVATE_DESTINATION"));
    const sha = (++sequence).toString(16).padStart(40, "0");
    commits.set(sha, { sha, tree, message: body.message, parents: body.parents.map(sha => ({ sha })) });
    return response(201, { sha });
  }
  if (path === "/refs") {
    assert.equal(options.method, "POST");
    assert.equal(body.ref, "refs/heads/" + branch);
    assert.equal(head, undefined);
  } else {
    assert.equal(path, "/refs/heads/" + branch);
    assert.equal(options.method, "PATCH");
    assert.equal(body.force, false);
    if (commits.get(body.sha).parents[0].sha !== head) return response(409);
  }
  head = body.sha;
  if (loseAcknowledge) throw Error("simulated lost response");
  return response(201, { object: { sha: head } });
}
const store = (override = {}) => createGithubPrivacyStore({ request, key, baseSha, accountId, ...override });
const checkpoint = { schema: 1, target: TARGET, accountId, observability: { destination: "PRIVATE_DESTINATION" } };

await assert.rejects(store().save("100", checkpoint), /ref_missing/);
await store().initialize();
await assert.rejects(store().initialize(), /already_exists/);

let applied = false;
let recoverable = false;
const settings = {
  async temporarilyDisable({ saveCheckpoint }) {
    await saveCheckpoint(checkpoint);
    applied = true;
    throw Error("simulated original runner failure");
  },
  async restore(record) {
    assert.deepEqual(record, checkpoint);
    if (!recoverable) throw Error("simulated restoration failure");
    applied = false;
  }
};
const openRunner = () => createPrivacyRecovery({ settings, store: store() });
await assert.rejects(openRunner().exercise("100"), /original runner failure/);
assert.equal(applied, true);
await assert.rejects(openRunner().recover("100"), /restoration failure/);
await assert.rejects(openRunner().recover("101"), /run_mismatch/);
await assert.rejects(openRunner().exercise("101"), /checkpoint_pending/);
await assert.rejects(store({ key: "ef".repeat(32) }).load(), /unreadable/);
await assert.rejects(store({ accountId: "ef".repeat(16) }).load(), /unreadable/);
recoverable = true;
assert.equal(await openRunner().recover("100"), true);
assert.equal(applied, false);
assert.equal(await openRunner().recover("100"), false);

const writes = await Promise.allSettled([store().save("200", checkpoint), store().save("201", checkpoint)]);
assert.equal(writes.filter(result => result.status === "fulfilled").length, 1);
const winningRecord = await store().load();
assert.equal(await openRunner().recover(winningRecord.runId), true);
await assert.rejects(store().clear(winningRecord), /ref_changed/);

loseAcknowledge = true;
await assert.rejects(openRunner().exercise("300"), /github_request_failed/);
assert.equal(applied, false);
assert.equal((await store().load()).runId, "300");
loseAcknowledge = false;
assert.equal(await openRunner().recover("300"), true);

await store().save("400", checkpoint);
const saved = commits.get(head);
commits.set(head, { ...saved, message: saved.message.replace(/.$/, last => last === "A" ? "g" : "A") });
await assert.rejects(store().load(), /unreadable/);
commits.set(head, saved);
head = undefined;
await assert.rejects(openRunner().recover("400"), /ref_missing/);
console.log("PASS: encrypted Git checkpoint, independent recovery, competing writes, and fail-closed restart");

head=saved.sha;
commits.set(head,saved);
assert.equal(await openRunner().recover("400"),true);
const inquiry={
 candidate:"bcad4d2f-98a9-4c18-a336-2a1006edcb42",checksum:"7".repeat(64),restoreVersion:DISABLED_ACTIVE,
 flags:{GUESTY_CONTROLLED_V2_QUOTE_ID:VERIFIED_FRESH_QUOTE.quoteId,
  GUESTY_CONTROLLED_V2_RATE_PLAN_ID:VERIFIED_FRESH_QUOTE.ratePlanId,
  GUESTY_V2_AUTH_MODE:"worker_oauth",GUESTY_V2_REGISTRATION_ENABLED:"false"}
};
const steps=[];
let repaired=false;
const openInquiryRunner=()=>createFreshInquiryRecovery({
 accountId,store:store(),settings:{
  async temporarilyDisable({saveCheckpoint,operation}){
   await saveCheckpoint({...checkpoint,schema:2});
   steps.push("privacy disabled");
   return operation();
  },
  async restore(record){
   assert.deepEqual(record.inquiry,inquiry);
   steps.push("privacy restored");
  }
 },operations:{
  async recover(candidate){
   steps.push("traffic checked");
   assert.deepEqual(candidate,inquiry);
   return repaired;
  }
 }
});
await assert.rejects(()=>openInquiryRunner().execute({runId:"500",candidate:inquiry,
 operation:async()=>{steps.push("candidate active");throw Error("simulated runner loss");}}),/runner loss/);
assert.equal((await store().load()).runId,"500");
await assert.rejects(()=>openInquiryRunner().recover("501"),/checkpoint_mismatch/);
await assert.rejects(()=>openInquiryRunner().recover("500"),/traffic_restore_unverified/);
assert.deepEqual(steps,["privacy disabled","candidate active","traffic checked"]);
assert.equal((await store().load()).runId,"500");
repaired=true;
assert.equal(await openInquiryRunner().recover("500"),true);
assert.deepEqual(steps.slice(-2),["traffic checked","privacy restored"]);
assert.equal(await store().load(),null);
console.log("PASS: separate runner restores inquiry traffic and then privacy from an encrypted checkpoint");
