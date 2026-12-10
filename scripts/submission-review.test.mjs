import test from "node:test";
import assert from "node:assert/strict";
import { statusCounts, filterQueue, detectDuplicates, validateSubmittedUrl, buildFactSheet, validateFactSheet, transitionSubmission, saveCandidateEdits, displayStatus } from "../lib/submission-review.js";
import { validateCatalog } from "./sync-lib/qa-validate.mjs";

const tools = [{ slug: "chatgpt", name: "ChatGPT", official_url: "https://chatgpt.com/pricing", website: "https://chatgpt.com" }];
const subs = [
  { id: 1, name: "NewTool", url: "https://newtool.example.com/", category: "Chat & Writing", status: "pending", notes: "hi" },
  { id: 2, name: "ChatGPT", url: "https://chatgpt.com/pricing/?utm_source=x", status: "pending" },
  { id: 3, name: "Done", url: "https://done.example.com", status: "approved", published_slug: "done" },
];
function mockDb(rows) {
  return { async rpc(name, args) { const r = rows.find((x) => x.id === args.p_submission_id && (x.review_version ?? 1) === args.p_expected_version); if (!r) return { data: null, error: { message: "Concurrent review conflict" } }; r.status = args.p_to_status; r.review_version = (r.review_version ?? 1) + 1; return { data: [{ id: r.id, status: r.status, review_version: r.review_version }], error: null }; }, from() { let patch, filters = {}; const q = {
    update(p) { patch = p; return q; }, eq(k, v) { filters[k] = v; return q; },
    async select() { const r = rows.find((x) => x.id === filters.id && x.status === filters.status);
      if (!r) return { data: [], error: null }; Object.assign(r, patch); return { data: [{ id: r.id, status: r.status }], error: null }; } };
    return q; } };
}
test("counts and published derivation", () => {
  assert.equal(displayStatus(subs[2]), "published");
  assert.deepEqual(statusCounts(subs), { pending: 2, under_review: 0, needs_information: 0, duplicate: 0, rejected: 0, approved: 0, published: 1 });
});
test("search and filters", () => {
  assert.equal(filterQueue(subs, { q: "newtool" }).length, 1);
  assert.equal(filterQueue(subs, { status: "published" }).length, 1);
});
test("duplicate name slug and normalized URL", () => {
  assert.ok(detectDuplicates(subs[1], tools, subs).length >= 1);
  assert.ok(detectDuplicates({ id: 9, name: "Other", url: "https://chatgpt.com/pricing" }, tools, []).some((d) => d.type === "url"));
});
test("invalid and malicious URLs rejected", () => {
  for (const u of ["javascript:alert(1)", "https://user:pass@example.com", "http://127.0.0.1/admin", "not a url"]) assert.equal(validateSubmittedUrl(u).ok, false, u);
  assert.equal(validateSubmittedUrl("https://example.com/pricing").ok, true);
});
test("fact sheet preserves unknown card as null and QA gate", () => {
  const f = buildFactSheet(subs[0], { sourceVerified: true });
  assert.equal(f.cardRequired, null);
  assert.equal(validateFactSheet(f, tools, subs, subs[0]).ok, true);
  assert.equal(validateFactSheet(buildFactSheet(subs[0]), tools, subs, subs[0]).ok, false);
});
test("catalog QA validator integration rejects duplicate slug candidate", () => {
  const base = { slug: "chatgpt", name: "ChatGPT Clone", category: "Chat & Writing", vendor: "X", tagline: "t", freeShort: "f", paidLabel: "p", paidNum: 1, commStatus: "na", commLabel: "c", cardRequired: null, hasFree: true, catchText: "c", bestFor: "b", officialUrl: "https://clone.example.com", lastChecked: "2026-12-10", freeDetail: "f", freePros: [], freeCons: [], paidPros: [], paidCons: [], useCases: [], alternatives: [], updates: [], addedAt: "2026-12-10", website: null, logoUrl: null };
  const r = validateCatalog([base, { ...base, name: "Other" }]);
  assert.ok((r.errors || r).length > 0);
});
test("status transitions, reason requirement, history", async () => {
  const rows = [{ id: 1, status: "pending" }];
  assert.equal((await transitionSubmission(mockDb(rows), rows[0], "rejected", "")).ok, false);
  const ok = await transitionSubmission(mockDb(rows), { id: 1, status: "pending" }, "under_review");
  assert.equal(ok.ok, true); assert.equal(ok.row.status, "under_review");
  assert.equal((await transitionSubmission(mockDb(rows), { id: 1, status: "under_review" }, "published")).ok, false);
});
test("concurrent review conflict and rollback readiness", async () => {
  const rows = [{ id: 1, status: "rejected", review_version: 2 }];
  const r = await transitionSubmission(mockDb(rows), { id: 1, status: "pending" }, "under_review");
  assert.equal(r.ok, false); assert.match(r.error, /Concurrent/);
  assert.equal(rows[0].status, "rejected");
});
test("candidate edits sanitized and validated", async () => {
  const rows = [{ id: 1, status: "pending", name: "A", url: "https://a.example.com" }];
  const r = await saveCandidateEdits(mockDb(rows), rows[0], { name: "<b>B</b>", url: "https://b.example.com", notes: "<script>x</script>note" });
  assert.equal(r.ok, true); assert.equal(rows[0].name, "B");
  assert.equal((await saveCandidateEdits(mockDb(rows), rows[0], { url: "javascript:alert(1)" })).ok, false);
});
test("authorization boundary is documented in code path", async () => {
  const denied = { rpc: async () => ({ data: null, error: { message: "42501 permission denied" } }), from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: "42501 permission denied" } }) }) }) }) }) };
  const r = await transitionSubmission(denied, { id: 1, status: "pending" }, "under_review");
  assert.equal(r.ok, false); assert.match(r.error, /42501/);
});
