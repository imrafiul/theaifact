// Phase 1 indexing helpers (1 Jan 2027 plan). Pure functions built only
// from verified catalog fields. Unknowns stay unknown: card null is
// "Not stated" and unclear commercial rights are never permission.
// No em dash anywhere in this file.

import { scoreTool, COMPARE_PAIRS, COMPARE_TRIPLES } from "./derived.js";

export function cardLabel(tool) {
  if (tool.cardRequired === null || tool.cardRequired === undefined)
    return "Not stated";
  return tool.cardRequired ? "Yes" : "No";
}

export function commercialShort(tool) {
  switch (tool.commStatus) {
    case "yes":
      return "Allowed on free";
    case "yes-caveat":
      return "Allowed on free with caveats";
    case "no":
      return "Banned on free";
    case "paid":
      return "Paid plans only";
    default:
      return "Not stated";
  }
}

function shorten(text, max) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return (at > 20 ? cut.slice(0, at) : cut).replace(/[,;:]$/, "");
}

// Fact-led title suffix: differs by substance (free limit, first paid
// price, commercial catch), not only by tool name. Every number and
// limit comes from the verified record.
export function factTitle(tool) {
  const paid = shorten(tool.paidLabel, 44);
  if (!tool.hasFree) return `No Free Plan, First Paid: ${paid}`;
  if (tool.commStatus === "no")
    return `Free Plan Bans Commercial Use, Paid: ${paid}`;
  const free = shorten(tool.freeShort, 46);
  if (!tool.paidNum || tool.paidNum === 0)
    return `Free: ${free}`;
  return `Free: ${free}, Paid: ${paid}`;
}

// Category context computed from the catalog at build time. Rank and
// median use first paid price (paidNum) among category tools that
// publish one above zero; transaction-only and custom-pricing records
// are counted separately and never ranked as cheap.
export function categoryContext(tool, tools) {
  const peers = tools.filter((t) => t.category === tool.category);
  const priced = peers
    .filter((t) => t.paidNum && t.paidNum > 0)
    .sort((a, b) => a.paidNum - b.paidNum || a.name.localeCompare(b.name));
  const prices = priced.map((t) => t.paidNum);
  const median = prices.length
    ? prices.length % 2
      ? prices[(prices.length - 1) / 2]
      : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2
    : null;
  const rank =
    tool.paidNum && tool.paidNum > 0
      ? priced.filter((t) => t.paidNum < tool.paidNum).length + 1
      : null;
  return {
    category: tool.category,
    total: peers.length,
    withFree: peers.filter((t) => t.hasFree).length,
    commercialBanned: peers.filter((t) => t.commStatus === "no").length,
    pricedCount: priced.length,
    medianPaid: median,
    rank,
    cheaperCount: rank === null ? null : rank - 1,
  };
}

export function money(n) {
  if (n === null || n === undefined) return "Not stated";
  return `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

const byScore = (a, b) =>
  scoreTool(b) - scoreTool(a) || a.name.localeCompare(b.name);

// Alternatives for a page: recorded alternatives first, then tools
// that recorded this tool (reciprocal link), then same-category
// candidates by the existing scoreTool rule, up to five. This also
// populates the zero-alternative pages from verified same-category
// records instead of leaving them thin.
export function alternativesFor(tool, tools, limit = 5) {
  const bySlug = new Map(tools.map((t) => [t.slug, t]));
  const seen = new Set([tool.slug]);
  const out = [];
  const add = (t, source) => {
    if (!t || seen.has(t.slug) || out.length >= limit) return;
    seen.add(t.slug);
    out.push({ tool: t, source });
  };
  for (const a of tool.alternatives || []) add(bySlug.get(a.slug), "recorded");
  const incoming = tools
    .filter((t) => (t.alternatives || []).some((a) => a.slug === tool.slug))
    .sort(byScore);
  for (const t of incoming) add(t, "reciprocal");
  const sameCategory = tools
    .filter((t) => t.category === tool.category)
    .sort(byScore);
  for (const t of sameCategory) add(t, "category");
  return out;
}

// One line on why an alternative is listed, from its verified fields.
export function pickReason(tool, alt, source) {
  const bits = [];
  if (source === "reciprocal")
    bits.push(`Lists ${tool.name} as an alternative`);
  else if (source === "category")
    bits.push(`Same category: ${alt.category}`);
  bits.push(alt.hasFree ? `Free: ${shorten(alt.freeShort, 60)}` : "No free plan");
  bits.push(`First paid: ${shorten(alt.paidLabel, 60)}`);
  bits.push(`Commercial use on free: ${commercialShort(alt).toLowerCase()}`);
  return bits.join(". ") + ".";
}

// Switch if / Stay if, derived only from verified differences.
export function switchStay(tool, alts) {
  const list = alts.map((a) => a.tool || a);
  const switchIf = [];
  const stayIf = [];
  const freeAlts = list.filter((t) => t.hasFree);
  if (!tool.hasFree && freeAlts.length)
    switchIf.push(
      `You need a free plan first: ${freeAlts.map((t) => t.name).join(", ")} ${freeAlts.length === 1 ? "has" : "have"} one, ${tool.name} does not.`
    );
  const cheaper = list.filter(
    (t) => t.paidNum > 0 && tool.paidNum > 0 && t.paidNum < tool.paidNum
  );
  if (cheaper.length) {
    const best = [...cheaper].sort((a, b) => a.paidNum - b.paidNum)[0];
    switchIf.push(
      `First paid price matters most: ${best.name} starts at ${best.paidLabel}, below ${tool.name} at ${tool.paidLabel}.`
    );
  }
  const commercialOk = list.filter(
    (t) => t.commStatus === "yes" || t.commStatus === "yes-caveat"
  );
  if (tool.commStatus === "no" && commercialOk.length)
    switchIf.push(
      `You sell your output: ${tool.name} bans commercial use on free, while ${commercialOk.map((t) => t.name).join(", ")} allow${commercialOk.length === 1 ? "s" : ""} it on free.`
    );
  if (tool.cardRequired === true) {
    const noCard = list.filter((t) => t.hasFree && t.cardRequired === false);
    if (noCard.length)
      switchIf.push(
        `You do not want to hand over a card to start: ${noCard.map((t) => t.name).join(", ")} ${noCard.length === 1 ? "starts" : "start"} free with no card.`
      );
  }
  if (!switchIf.length)
    switchIf.push(
      `None of these alternatives beats ${tool.name} on the verified facts above. Switch only if a listed free limit or first paid price fits your workload better.`
    );
  if (tool.hasFree)
    stayIf.push(
      `Your workload fits the free plan: ${tool.freeShort}. Pay only when you hit that limit regularly.`
    );
  else
    stayIf.push(
      `You are ready to pay from day one: first paid plan is ${tool.paidLabel}, and no free plan is recorded.`
    );
  if (tool.commStatus === "yes" || tool.commStatus === "yes-caveat")
    stayIf.push("You need commercial use on free and it is allowed here.");
  if (tool.cardRequired === false && tool.hasFree)
    stayIf.push("You want to start free with no card required.");
  stayIf.push(`It matches your job: best for ${String(tool.bestFor || "").replace(/\.$/, "").toLowerCase()}.`);
  return { switchIf, stayIf };
}

// Related tools module for review pages: same category, excluding the
// tool and its listed alternatives, so the link graph widens beyond
// the alternatives lists. Tools that recorded this tool come first so
// the relationship links back.
export function relatedTools(tool, tools, limit = 6) {
  const altSlugs = new Set((tool.alternatives || []).map((a) => a.slug));
  const incoming = tools.filter(
    (t) =>
      t.slug !== tool.slug &&
      !altSlugs.has(t.slug) &&
      (t.alternatives || []).some((a) => a.slug === tool.slug)
  );
  const seen = new Set([tool.slug, ...altSlugs]);
  const out = [];
  for (const t of [...incoming].sort(byScore)) {
    if (seen.has(t.slug) || out.length >= limit) continue;
    seen.add(t.slug);
    out.push(t);
  }
  const sameCategory = tools
    .filter((t) => t.category === tool.category)
    .sort(byScore);
  for (const t of sameCategory) {
    if (seen.has(t.slug) || out.length >= limit) continue;
    seen.add(t.slug);
    out.push(t);
  }
  return out;
}

// Curated compare page that includes this tool, if one exists.
export function comparePathFor(tool) {
  const group = [...COMPARE_PAIRS, ...COMPARE_TRIPLES].find((g) =>
    g.includes(tool.slug)
  );
  return group ? `/compare/${group.join("-vs-")}/` : null;
}
