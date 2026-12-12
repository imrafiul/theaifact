import { test } from "node:test";
import assert from "node:assert/strict";
import { linkAudit, contentQueue, nextBatch, growthDashboard, cannibalizationCheck, reviewJsonLd, KEYWORD_CLUSTERS } from "../lib/growth.js";

const tools = [
  { slug: "a", name: "A", category: "X", lastChecked: "2026-11-01", commStatus: "na", cardRequired: null, catchText: "short", alternatives: [{ slug: "b" }] },
  { slug: "b", name: "B", category: "X", lastChecked: "2026-12-10", commStatus: "yes", cardRequired: false, catchText: "x".repeat(200), logoUrl: "/l.svg", website: "https://b.example", alternatives: [] },
];

test("link audit counts edges and weak pages", () => {
  const r = linkAudit(tools);
  assert.equal(r.alternativeEdges, 1);
  assert.equal(r.emptyAlternativeLists, 1);
  assert.equal(r.orphanReviews, 0);
  assert.equal(r.weakReviews, 1);
});

test("content queue prioritises stale unknown records", () => {
  const q = contentQueue(tools);
  assert.equal(q[0].slug, "a");
  assert.ok(q[0].reasons.includes("commercial use unknown"));
  assert.equal(nextBatch(tools, 1).length, 1);
});

test("keyword clusters have no invented volume", () => {
  assert.ok(KEYWORD_CLUSTERS.every((c) => c.volume === null));
  assert.deepEqual(cannibalizationCheck().duplicateClusters, []);
});

test("dashboard keeps missing metrics null", () => {
  const d = growthDashboard({});
  assert.equal(d.impressions, null);
  assert.equal(d.ctr, null);
  assert.equal(d.sitemapDiscovered, 1407);
  assert.equal(growthDashboard({ impressions: 100, clicks: 5 }).ctr, 0.05);
});

test("json-ld has no ratings", () => {
  const j = reviewJsonLd(tools[0], "https://www.theaifact.com");
  assert.equal(j["@type"], "WebPage");
  assert.ok(!JSON.stringify(j).includes("aggregateRating"));
});
