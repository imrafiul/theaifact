import test from "node:test";
import assert from "node:assert/strict";
import {
  savedTools, parseSavedComparisons, addSavedComparison, comparisonPath,
  parseAlertPrefs, matchAlerts, parseTopicPrefs, weeklyDigest,
  recommend, retentionDashboard, RETENTION_EVENTS,
} from "../lib/audience.js";

const tools = [
  { slug: "a", name: "A", category: "Coding", hasFree: true, freeShort: "free tier", paidNum: 10, cardRequired: false, commStatus: "yes", commLabel: "allowed" },
  { slug: "b", name: "B", category: "Coding", hasFree: false, freeShort: "none", paidNum: 30, cardRequired: null, commStatus: "na", commLabel: "unclear" },
  { slug: "c", name: "C", category: "Writing", hasFree: true, freeShort: "free tier", paidNum: 5, cardRequired: false, commStatus: "yes-caveat", commLabel: "allowed with credit" },
];

test("task01 watchlist and saved comparisons", () => {
  assert.deepEqual(savedTools(tools, ["a", "missing", "BAD SLUG"]).map((t) => t.slug), ["a"]);
  let list = addSavedComparison([], ["a", "b"]);
  list = addSavedComparison(list, ["a", "b"]);
  assert.equal(list.length, 1);
  assert.equal(comparisonPath(["a", "b"]), "/compare/custom/?a=a&b=b");
  assert.deepEqual(parseSavedComparisons("not json"), []);
});

test("task02 alerts only from confirmed verified changes", () => {
  const prefs = parseAlertPrefs(JSON.stringify({ enabled: true, fields: ["paidNum"], slugs: ["a"] }));
  const results = [
    { slug: "a", kind: "change-detected", confirmed: true, checkedAt: "2026-12-12", changes: [{ field: "paidNum", from: 10, to: 12 }, { field: "freeShort", from: "x", to: "y" }] },
    { slug: "a", kind: "source-failure", confirmed: false, changes: [] },
    { slug: "b", kind: "change-detected", confirmed: true, changes: [{ field: "paidNum", from: 30, to: 25 }] },
    { slug: "a", kind: "change-detected", confirmed: false, changes: [{ field: "paidNum", from: 10, to: 9 }] },
  ];
  const alerts = matchAlerts(prefs, results);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].changes.length, 1);
  assert.equal(matchAlerts({ enabled: false, fields: ["paidNum"], slugs: [] }, results).length, 0);
});

test("task03 newsletter topics and verified digest", () => {
  assert.deepEqual(parseTopicPrefs('["new-tools","bogus"]'), ["new-tools"]);
  const d = weeklyDigest({
    newTools: [{ slug: "x", name: "X", verified: true, freeShort: "free" }, { slug: "y", name: "Y", verified: false }],
    pricingChanges: [{ slug: "a", confirmed: true, checkedAt: "2026-12-12", changes: [{ field: "paidNum", from: 10, to: 12 }] },
                     { slug: "b", confirmed: false, changes: [{ field: "paidNum", from: 1, to: 2 }] }],
    topics: ["new-tools", "pricing-changes"],
  });
  assert.deepEqual(d.includedTools, ["x"]);
  assert.deepEqual(d.includedChanges, ["a"]);
  assert.equal(d.status, "draft-pending-editorial-approval");
  assert.equal(d.sendingBudgetPerDay, 250);
});

test("task04 personalized discovery explains reasons, respects budget", () => {
  const recs = recommend(tools, { savedSlugs: ["a"], interests: ["Writing"], budget: "free" });
  assert.ok(recs.every((r) => r.tool.hasFree && r.tool.slug !== "a"));
  assert.equal(recs[0].tool.slug, "c");
  assert.ok(recs[0].reasons.length >= 2);
});

test("task05 retention dashboard uses actual inputs only", () => {
  const empty = retentionDashboard({});
  assert.equal(empty.returningVisitorRate, null);
  assert.equal(empty.watchlistAdoption, null);
  const d = retentionDashboard({ visitors: 100, returningVisitors: 25, newsletterSignups: 5, watchlistUsers: 10 });
  assert.equal(d.returningVisitorRate, 0.25);
  assert.equal(d.newsletterConversionRate, 0.05);
  assert.ok(RETENTION_EVENTS.includes("alert_opt_in"));
});
