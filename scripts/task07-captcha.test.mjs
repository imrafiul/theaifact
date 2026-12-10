import test from "node:test"; import assert from "node:assert/strict";
import { handleSubmitTool, handleNewsletterSignup } from "../supabase/functions/_shared/public-forms-server.ts";
const now=new Date("2026-12-10T12:00:00Z"); const old=new Date(now-10000).toISOString();
const headers=new Headers({"x-forwarded-for":"203.0.113.1"});
function db(globalOk=true){const claimed=new Set();return{inserts:0,async insertSubmission(){this.inserts++;return{ok:true}},async insertNewsletter(){this.inserts++;return{ok:true}},async checkRateLimit(a){return a.scope==="global"?globalOk:true},async claimCaptchaToken(h){if(claimed.has(h))return false;claimed.add(h);return true}}}
const ok=async()=>({success:true,hostname:"www.theaifact.com",action:"submit-tool",challenge_ts:now.toISOString()});
const body={name:"X",url:"https://x.example.com",honeypot:"",rendered_at:old,turnstile_token:"tok"};
test("valid token accepted",async()=>{const d=db();assert.equal((await handleSubmitTool(body,headers,d,{now,verifyTurnstile:ok})).status,200);assert.equal(d.inserts,1)});
test("missing invalid expired wrong host action rejected",async()=>{
 for(const v of [undefined,async()=>({success:false}),async()=>({success:true,hostname:"www.theaifact.com",action:"submit-tool",challenge_ts:new Date(now-600000).toISOString()}),async()=>({success:true,hostname:"evil.example",action:"submit-tool",challenge_ts:now.toISOString()}),async()=>({success:true,hostname:"www.theaifact.com",action:"other",challenge_ts:now.toISOString()})]){
  const d=db();const r=await handleSubmitTool(v?body:{...body,turnstile_token:""},headers,d,{now,verifyTurnstile:v});assert.notEqual(r.status,200);assert.equal(d.inserts,0)}});
test("replay and concurrency: one claim wins",async()=>{const d=db();const rs=await Promise.all([handleSubmitTool(body,headers,d,{now,verifyTurnstile:ok}),handleSubmitTool(body,headers,d,{now,verifyTurnstile:ok})]);assert.equal(rs.filter(r=>r.status===200).length,1);assert.equal(d.inserts,1)});
test("global limit and outage fail closed",async()=>{
 assert.equal((await handleSubmitTool(body,headers,db(false),{now,verifyTurnstile:ok})).status,429);
 assert.equal((await handleSubmitTool(body,headers,db(),{now,verifyTurnstile:async()=>{throw new Error("down")}})).status,503);
 assert.equal((await handleNewsletterSignup({email:"a@b.com",honeypot:"",rendered_at:old,turnstile_token:"t"},headers,db(false),{now,verifyTurnstile:async()=>({success:true,hostname:"theaifact.com",action:"newsletter-signup",challenge_ts:now.toISOString()})})).status,429)});
import { createPublicFormHandler } from "../supabase/functions/_shared/public-forms-server.ts";
test("CORS preflight and oversized body", async () => {
  const h = createPublicFormHandler(handleSubmitTool, () => db(), { now, verifyTurnstile: ok });
  const pre = await h(new Request("https://x.example", { method: "OPTIONS", headers: { origin: "https://www.theaifact.com" } }));
  assert.equal(pre.status, 200); assert.equal(pre.headers.get("access-control-allow-origin"), "https://www.theaifact.com");
  const bad = await h(new Request("https://x.example", { method: "OPTIONS", headers: { origin: "https://evil.example" } }));
  assert.equal(bad.status, 403);
  const big = await h(new Request("https://x.example", { method: "POST", headers: { origin: "https://www.theaifact.com", "content-type": "application/json" }, body: JSON.stringify({ pad: "x".repeat(17000) }) }));
  assert.equal(big.status, 413);
  const good = await h(new Request("https://x.example", { method: "POST", headers: { origin: "https://www.theaifact.com", "content-type": "application/json", "x-forwarded-for": "203.0.113.1" }, body: JSON.stringify(body) }));
  assert.equal(good.status, 200);
});
