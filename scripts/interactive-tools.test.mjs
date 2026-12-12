import test from "node:test";
import assert from "node:assert/strict";
import {
  commercialVerdict, commercialSearch, subscriptionCost,
  API_MODELS, apiCost, apiComparison, alternativeFinder,
} from "../lib/interactive-tools.js";

const tool = (over) => ({
  slug: "x", name: "X", category: "Chat & Writing", tagline: "chat",
  commStatus: "na", commLabel: "Unclear", hasFree: true, freeShort: "free",
  paidLabel: "Pro $20/mo", paidNum: 20, cardRequired: false,
  bestFor: "Writing", useCases: ["Drafting"], lastChecked: "2026-12-01",
  officialUrl: "https://example.com/pricing", ...over,
});

test("commercial: unknown is never approval", () => {
  assert.equal(commercialVerdict(tool({ commStatus: "na" })).level, "unknown");
  assert.equal(commercialVerdict(tool({ commStatus: "yes" })).level, "permitted");
  assert.equal(commercialVerdict(tool({ commStatus: "yes-caveat" })).level, "restricted");
  assert.equal(commercialVerdict(tool({ commStatus: "paid" })).level, "restricted");
  assert.equal(commercialVerdict(tool({ commStatus: "no" })).level, "not-permitted");
  const tools = [tool({ slug: "a", commStatus: "yes" }), tool({ slug: "b", commStatus: "na" })];
  assert.deepEqual(commercialSearch(tools, { level: "permitted" }).map((t) => t.slug), ["a"]);
});

test("subscription: seats, annual, free savings", () => {
  const r = subscriptionCost([
    { tool: tool({ slug: "a", paidNum: 20 }), seats: 3, plan: "paid" },
    { tool: tool({ slug: "b", paidNum: 10, hasFree: false }), seats: 1, plan: "paid" },
    { tool: tool({ slug: "c" }), seats: 5, plan: "free" },
  ]);
  assert.equal(r.monthlyTotal, 70);
  assert.equal(r.annualTotal, 840);
  assert.equal(r.freeSavingsMonthly, 60);
  assert.equal(r.allFree, false);
});

test("api: math, comparison order, unsupported marked", () => {
  const luna = API_MODELS.find((m) => m.model === "GPT-5.6 Luna");
  const c = apiCost(luna, { inputTokensPerRequest: 1e6, outputTokensPerRequest: 1e6, requestsPerMonth: 10 });
  assert.equal(c.perRequest, 1.4);
  assert.equal(c.monthly, 14);
  const rows = apiComparison(API_MODELS, { inputTokensPerRequest: 2000, outputTokensPerRequest: 500, requestsPerMonth: 10000 });
  assert.equal(rows[rows.length - 1].supported, false);
  assert.ok(rows[0].monthly <= rows[1].monthly);
  for (const m of API_MODELS) { assert.ok(m.source.startsWith("https://")); assert.ok(m.checked); }
});

test("alternative finder: filters and reasons", () => {
  const tools = [
    tool({ slug: "good", commStatus: "yes" }),
    tool({ slug: "unknown", commStatus: "na" }),
    tool({ slug: "card", commStatus: "yes", cardRequired: true }),
    tool({ slug: "pricey", commStatus: "yes", hasFree: false, paidNum: 99 }),
  ];
  const r = alternativeFinder(tools, { budget: "20", noCard: true, commercial: "permitted" });
  assert.deepEqual(r.map((x) => x.tool.slug), ["good"]);
  assert.ok(r[0].reasons.some((x) => x.includes("Commercial use permitted")));
});
