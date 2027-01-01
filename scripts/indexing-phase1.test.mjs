// Phase 1 indexing template tests. No em dash anywhere in this file.
import test from "node:test";
import assert from "node:assert/strict";
import {
  factTitle,
  categoryContext,
  alternativesFor,
  switchStay,
  relatedTools,
  cardLabel,
  commercialShort,
} from "../lib/indexing.js";
import { attractiveTitle, toolFaqs } from "../lib/derived.js";
import { reviewDecision } from "../lib/product.js";

const T = (slug, over = {}) => ({
  slug,
  name: slug,
  category: "Chat & Writing",
  tagline: "Writes things.",
  bestFor: "Writers",
  hasFree: true,
  freeShort: "10 credits a month",
  paidLabel: "Pro $10/mo",
  paidNum: 10,
  commStatus: "na",
  commLabel: "Not stated.",
  cardRequired: null,
  catchText: "Credits expire.",
  alternatives: [],
  lastChecked: "2027-01-01",
  officialUrl: "https://example.com/pricing",
  ...over,
});

test("fact title differs by substance, unknowns stay honest", () => {
  assert.match(factTitle(T("a")), /Free: 10 credits/);
  assert.match(factTitle(T("b", { hasFree: false })), /No Free Plan/);
  assert.match(
    factTitle(T("c", { commStatus: "no" })),
    /Bans Commercial Use/
  );
  assert.equal(attractiveTitle(T("a")), factTitle(T("a")));
  assert.equal(cardLabel(T("a")), "Not stated");
  assert.equal(commercialShort(T("a")), "Not stated");
});

test("category context rank and median exclude zero and null prices", () => {
  const tools = [
    T("a", { paidNum: 10 }),
    T("b", { paidNum: 20 }),
    T("c", { paidNum: 30, hasFree: false }),
    T("d", { paidNum: 0 }),
    T("e", { paidNum: null, commStatus: "no" }),
    T("f", { category: "Other", paidNum: 1 }),
  ];
  const ctx = categoryContext(tools[1], tools);
  assert.equal(ctx.total, 5);
  assert.equal(ctx.withFree, 4);
  assert.equal(ctx.commercialBanned, 1);
  assert.equal(ctx.pricedCount, 3);
  assert.equal(ctx.medianPaid, 20);
  assert.equal(ctx.rank, 2);
  assert.equal(ctx.cheaperCount, 1);
  assert.equal(categoryContext(tools[3], tools).rank, null);
});

test("alternatives fill to five, recorded first, reciprocal included", () => {
  const tools = [
    T("a", { alternatives: [{ slug: "b", name: "b", category: "Chat & Writing" }] }),
    T("b"),
    T("c", { alternatives: [{ slug: "a", name: "a", category: "Chat & Writing" }] }),
    T("d"),
    T("e"),
    T("f"),
    T("g", { category: "Other" }),
  ];
  const alts = alternativesFor(tools[0], tools);
  assert.equal(alts.length, 5);
  assert.equal(alts[0].tool.slug, "b");
  assert.equal(alts[0].source, "recorded");
  assert.ok(alts.some((x) => x.tool.slug === "c" && x.source === "reciprocal"));
  assert.ok(!alts.some((x) => x.tool.slug === "g"));
  // Zero recorded alternatives still gets a full page.
  assert.equal(alternativesFor(tools[3], tools).length, 5);
});

test("switch and stay lines derive from verified differences only", () => {
  const tool = T("a", { commStatus: "no", paidNum: 20, paidLabel: "Pro $20/mo" });
  const alts = [{ tool: T("b", { commStatus: "yes", paidNum: 5, paidLabel: "Lite $5/mo", cardRequired: false }) }];
  const { switchIf, stayIf } = switchStay(tool, alts);
  assert.ok(switchIf.some((l) => /bans commercial use/.test(l)));
  assert.ok(switchIf.some((l) => /Lite \$5\/mo/.test(l)));
  assert.ok(stayIf.some((l) => /fits the free plan/.test(l)));
  const unknown = switchStay(T("x"), [{ tool: T("y", { paidNum: 99 }) }]);
  assert.ok(!unknown.switchIf.join(" ").includes("allow"));
});

test("related tools exclude self and listed alternatives", () => {
  const tools = [
    T("a", { alternatives: [{ slug: "b", name: "b", category: "Chat & Writing" }] }),
    T("b"),
    T("c"),
    T("d"),
  ];
  const related = relatedTools(tools[0], tools);
  assert.ok(!related.some((t) => t.slug === "a" || t.slug === "b"));
  assert.equal(related.length, 2);
});

test("decision and FAQs decide instead of restating sections", () => {
  const d = reviewDecision(T("a"));
  assert.match(d.payWhen, /passes the free limit/);
  assert.match(d.avoidPayingIf, /Do not assume commercial rights/);
  const faqs = toolFaqs(T("a"));
  assert.equal(faqs.length, 3);
  assert.ok(!faqs.some((f) => /have a free plan\?$/.test(f.q)));
});
