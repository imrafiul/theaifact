import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DiscoveryQueue } from "./discovery-queue.mjs";
import { buildFactSheet, toCatalogCandidate, UNKNOWN } from "./fact-sheet.mjs";
import { detectChanges } from "./pricing-detector.mjs";
import { buildVerificationQueue, RetryQueue, confidenceFor } from "./verification-scheduler.mjs";
import { buildPublicationManifest, publish } from "./publishing-pipeline.mjs";
import { aggregateDashboard } from "./dashboard.mjs";
import { buildNewsletterDraft } from "./newsletter-draft.mjs";

const catalog = [
  { slug: "alpha", name: "Alpha", category: "Productivity", officialUrl: "https://alpha.example/pricing", website: "https://alpha.example", logoUrl: "/logos/alpha.svg", hasFree: true, paidNum: 10, paidLabel: "Pro $10/mo", freeShort: "Free tier", cardRequired: false, commStatus: "allowed", lastChecked: "2026-11-01" },
  { slug: "beta", name: "Beta", category: "Research", officialUrl: "https://beta.example/pricing", website: null, logoUrl: null, hasFree: false, paidNum: 20, paidLabel: "Pro $20/mo", freeShort: "No free plan", cardRequired: true, commStatus: "na", lastChecked: "2026-12-10" },
];

test("discovery dedupe by slug, name and domain, with persistence", async () => {
  const q = new DiscoveryQueue();
  assert.equal(q.add({ name: "Gamma", website: "https://gamma.example" }, catalog).status, "discovered");
  assert.equal(q.add({ name: "Alpha Clone", website: "https://www.alpha.example/x" }, catalog).status, "duplicate");
  assert.equal(q.add({ name: "beta" }, catalog).status, "duplicate");
  assert.equal(q.add({ name: "Gamma", website: "https://other.example" }, catalog).status, "duplicate");
  q.setStatus("gamma", "pending-verification");
  const dir = await mkdtemp(join(tmpdir(), "cg-"));
  const path = join(dir, "queue.json");
  await q.save(path);
  const loaded = await DiscoveryQueue.load(path);
  assert.equal(loaded.list("pending-verification").length, 1);
});

test("fact sheet keeps unverified facts unknown and requires source plus date", () => {
  const sheet = buildFactSheet({ slug: "gamma", name: "Gamma", category: "Research", officialUrl: "https://gamma.example/pricing",
    source: "https://gamma.example/pricing", checkedAt: "2026-12-12", sourceType: "official",
    facts: { hasFree: true, paidNum: { value: 15, source: null, checkedAt: null } } });
  assert.equal(sheet.facts.hasFree.value, true);
  assert.equal(sheet.facts.paidNum.value, 15); // inherits sheet source and date
  assert.equal(sheet.facts.cardRequired.value, UNKNOWN);
  const bare = buildFactSheet({ slug: "x", name: "X", facts: { hasFree: true } });
  assert.equal(bare.facts.hasFree.value, UNKNOWN);
  assert.ok(bare.warnings.length >= 1);
  const { candidate, blockers } = toCatalogCandidate(sheet);
  assert.equal(candidate.cardRequired, null);
  assert.deepEqual(blockers, []);
});

test("pricing detector separates confirmed changes from source failures", () => {
  const out = detectChanges(catalog, [
    { slug: "alpha", ok: true, sourceType: "official", source: "https://alpha.example/pricing", checkedAt: "2026-12-12", fields: { paidNum: 12, hasFree: true } },
    { slug: "beta", ok: false, error: "timeout", checkedAt: "2026-12-12" },
  ]);
  assert.equal(out.confirmed.length, 1);
  assert.deepEqual(out.confirmed[0].changes, [{ field: "paidNum", from: 10, to: 12 }]);
  assert.equal(out.failures.length, 1);
  assert.equal(out.failures[0].confirmed, false);
});

test("verification queue prioritises old and frequently changing records", () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  const queue = buildVerificationQueue(catalog, { now, intervalDays: 30, changeCounts: { alpha: 2 } });
  assert.deepEqual(queue.map((q) => q.slug), ["alpha"]);
  assert.equal(confidenceFor("official"), "high");
  const retries = new RetryQueue();
  const item = retries.fail("alpha", "timeout", now);
  assert.equal(item.attempts, 1);
  assert.ok(Date.parse(item.nextRetryAt) > now);
  retries.succeed("alpha");
  assert.equal(retries.items.length, 0);
});

test("pipeline manifest has QA gate, approval gate, rollback and no auto publish", () => {
  const candidate = { slug: "gamma", name: "Gamma", category: "Research", officialUrl: "https://gamma.example/pricing", hasFree: true, freeShort: "Free tier", paidLabel: "Pro $15/mo", paidNum: 15, cardRequired: null, commStatus: "na", catchText: "Free tier is limited to a small monthly allowance.", lastChecked: "2026-12-12" };
  const pending = buildPublicationManifest({ catalog, candidates: [candidate] });
  assert.equal(pending.status, pending.qaErrors.length ? "blocked-qa" : "awaiting-approval");
  assert.deepEqual(pending.rollback.removeSlugs, ["gamma"]);
  assert.equal(pending.autoPublishEnabled, false);
  assert.throws(() => publish(pending), /disabled/);
  const approved = buildPublicationManifest({ catalog, candidates: [candidate], approvals: ["gamma"] });
  if (!approved.qaErrors.length) assert.equal(approved.status, "ready");
  assert.match(approved.checksum, /^[a-f0-9]{64}$/);
});

test("dashboard aggregation counts", () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  const dash = aggregateDashboard({ catalog, now,
    queue: [{ status: "discovered" }, { status: "pending-verification" }, { status: "duplicate" }],
    pricing: { confirmed: [{}], unconfirmed: [], failures: [{}] },
    retries: [{ exhausted: true }], publicationQueue: [{}], health: { status: "ok" } });
  assert.equal(dash.publishedTools, 2);
  assert.equal(dash.discovered, 1);
  assert.equal(dash.detectedPricingChanges, 1);
  assert.equal(dash.missingLogo, 1);
  assert.equal(dash.automationHealth.status, "ok");
});

test("newsletter draft includes verified data only", () => {
  const draft = buildNewsletterDraft({
    newTools: [{ slug: "gamma", name: "Gamma", freeShort: "Free tier", verified: true }, { slug: "delta", name: "Delta", verified: false }],
    pricingChanges: [{ slug: "alpha", confirmed: true, checkedAt: "2026-12-12", changes: [{ field: "paidNum", from: 10, to: 12 }] },
      { slug: "beta", confirmed: false, changes: [{ field: "paidNum", from: 20, to: 25 }] }],
  });
  assert.equal(draft.status, "draft-pending-editorial-approval");
  assert.deepEqual(draft.includedTools, ["gamma"]);
  assert.deepEqual(draft.includedChanges, ["alpha"]);
  assert.ok(!draft.body.includes("Delta"));
});
