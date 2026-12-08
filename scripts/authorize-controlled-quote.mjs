// Pure quote authorization check. No network or writes.
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
export function authorizeQuote(env,head){
 return authorizeQuoteCommand(env,head,"CREATE_ONE_CONTROLLED_GUESTY_QUOTE");
}
export function authorizeReplacementQuote(env,head){
 return authorizeQuoteCommand(env,head,"CREATE_ONE_REPLACEMENT_CONTROLLED_GUESTY_QUOTE");
}
export function authorizePlaterQuote(env,head){
 return authorizeQuoteCommand(env,head,"CREATE_ONE_PLATER_CONTROLLED_GUESTY_QUOTE");
}
export function authorizePlaterJan10QuoteOnly(env,head){
 return authorizeQuoteCommand(env,head,"CREATE_ONE_PLATER_JAN10_QUOTE_ONLY");
}
export function authorizePlaterJan13QuoteOnly(env,head){
 return authorizeQuoteCommand(env,head,"CREATE_ONE_PLATER_JAN13_QUOTE_ONLY");
}
export function authorizeFreshPlaterJan13QuoteOnly(env,head){
 return authorizeQuoteCommand(env,head,"CREATE_ONE_FRESH_PLATER_JAN13_QUOTE_ONLY");
}
function authorizeQuoteCommand(env,head,command){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||
    env.GITHUB_RUN_ATTEMPT!=="1"||
    env.APPROVAL!==command+" "+head)
  throw Error("quote_approval_required");
 return true;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const git=spawnSync("git",["rev-parse","HEAD"],{encoding:"utf8"});
 if(git.status!==0)throw Error("head_unverified");
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==="--replacement"){
  authorizeReplacementQuote(process.env,git.stdout.trim());
 }else if(args.length===1&&args[0]==="--plater"){
  authorizePlaterQuote(process.env,git.stdout.trim());
 }else if(args.length===1&&args[0]==="--plater-jan10-quote-only"){
  authorizePlaterJan10QuoteOnly(process.env,git.stdout.trim());
 }else if(args.length===1&&args[0]==="--plater-jan13-quote-only"){
  authorizePlaterJan13QuoteOnly(process.env,git.stdout.trim());
 }else if(args.length===1&&args[0]==="--fresh-plater-jan13-quote-only"){
  authorizeFreshPlaterJan13QuoteOnly(process.env,git.stdout.trim());
 }else if(args.length===0){
  authorizeQuote(process.env,git.stdout.trim());
 }else{
  throw Error("quote_approval_required");
 }
 console.log("PASS: exact commit-specific first-attempt quote authorization");
}
