import test from "node:test";
import assert from "node:assert/strict";
import { quizPool, stackSummary, comparePath, parseShortlist, toggleShortlist, reviewDecision, directoryFilter } from "../lib/product.js";

const T = (slug, over = {}) => ({ slug, name: slug, category: "Chat & Writing", hasFree: true, paidNum: 20, paidLabel: "$20/mo", commStatus: "yes", ...over });

test("quiz sell filter excludes banned, unknown and paid-only commercial", () => {
  const tools = [T("a"), T("b", { commStatus: "yes-caveat" }), T("c", { commStatus: "no" }), T("d", { commStatus: "na" }), T("e", { commStatus: "paid" })];
  assert.deepEqual(quizPool(tools, { category: "Chat & Writing", sell: true, budget: "free" }).map((t) => t.slug), ["a", "b"]);
});

test("quiz budget hard filters", () => {
  const tools = [T("a"), T("b", { hasFree: false, paidNum: 15 }), T("c", { hasFree: false, paidNum: 50 })];
  assert.deepEqual(quizPool(tools, { category: "Chat & Writing", sell: false, budget: "free" }).map((t) => t.slug), ["a"]);
  assert.deepEqual(quizPool(tools, { category: "Chat & Writing", sell: false, budget: "cheap" }).map((t) => t.slug), ["a", "b"]);
});

test("stack $0 only when complete and all free", () => {
  assert.equal(stackSummary([T("a"), T("b")]).allFree, true);
  const empty = stackSummary([T("a"), null]);
  assert.equal(empty.allFree, false);
  assert.match(empty.totalLine, /not complete/);
  const paid = stackSummary([T("a"), T("b", { hasFree: false })]);
  assert.match(paid.totalLine, /not \$0\. Paid members: b/);
  assert.equal(stackSummary([]).totalLine, "Add tools to your stack.");
  assert.equal(stackSummary([T("a", { commStatus: "na" })]).unknownCommMembers.length, 1);
});

test("compare path shareable and validated", () => {
  assert.equal(comparePath("a", "b", ""), "/compare/custom/?a=a&b=b");
  assert.equal(comparePath("a", "b", "c"), "/compare/custom/?a=a&b=b&c=c");
  assert.equal(comparePath("a", "a", ""), null);
  assert.equal(comparePath("a", "b", "a"), "/compare/custom/?a=a&b=b");
});

test("shortlist parse and toggle", () => {
  assert.deepEqual(parseShortlist('["a","a","Bad Slug",1]'), ["a"]);
  assert.deepEqual(parseShortlist("nope"), []);
  assert.deepEqual(toggleShortlist(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggleShortlist(["a", "b"], "a"), ["b"]);
});

test("review decision uses verified fields, unknown stays unknown", () => {
  const d = reviewDecision({ slug: "x", name: "X", bestFor: "Writing", hasFree: true, freeShort: "10 credits", paidLabel: "$9/mo", catchText: "Credits expire.", cardRequired: null, commStatus: "na", commLabel: "Not stated.", officialUrl: "https://x.example/pricing", lastChecked: "2026-12-01" });
  assert.equal(d.cardRequired, "Not stated");
  assert.equal(d.commercialClear, false);
  assert.match(d.whoShouldAvoidPaying, /10 credits/);
  assert.equal(d.alternativesPath, "/alternatives/x/");
  const paid = reviewDecision({ slug: "y", name: "Y", bestFor: "Video", hasFree: false, freeShort: "No free plan", paidLabel: "$12/mo", catchText: "Trial only.", cardRequired: true, commStatus: "paid", commLabel: "Paid plans only.", officialUrl: "https://y.example/pricing", lastChecked: "2026-12-01" });
  assert.match(paid.whoShouldAvoidPaying, /no free plan/);
  assert.equal(paid.cardRequired, "Yes");
});

test("directory filters: no-card excludes unknown, sorts work", () => {
  const tools = [
    T("b", { cardRequired: false, paidNum: 30, lastChecked: "2026-11-01" }),
    T("a", { cardRequired: null, paidNum: 5, lastChecked: "2026-12-01" }),
    T("c", { cardRequired: true, paidNum: 0, lastChecked: "2026-10-01", hasFree: false }),
  ];
  assert.deepEqual(directoryFilter(tools, { noCard: true }).map((t) => t.slug), ["b"]);
  assert.deepEqual(directoryFilter(tools, { freeOnly: true }).map((t) => t.slug), ["b", "a"]);
  assert.deepEqual(directoryFilter(tools, { sort: "name" }).map((t) => t.slug), ["a", "b", "c"]);
  assert.deepEqual(directoryFilter(tools, { sort: "cheapest" }).map((t) => t.slug), ["a", "b", "c"]);
  assert.deepEqual(directoryFilter(tools, { sort: "checked" }).map((t) => t.slug), ["a", "b", "c"]);
});
