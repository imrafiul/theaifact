// Pure product logic for quiz, stack builder, compare and shortlist.
// No network, no storage access here so it can be unit tested.

export function quizPool(tools, { category, sell, budget }) {
  let pool = tools.filter((t) => t.category === category);
  if (budget === "free") pool = pool.filter((t) => t.hasFree);
  if (budget === "cheap")
    pool = pool.filter((t) => t.hasFree || (t.paidNum > 0 && t.paidNum <= 20));
  if (sell) {
    // Unknown or unstated commercial rights are never treated as permission.
    pool = pool.filter(
      (t) => t.commStatus === "yes" || t.commStatus === "yes-caveat"
    );
  }
  return pool;
}

export function stackSummary(members) {
  const filled = members.filter(Boolean);
  const emptyCount = members.length - filled.length;
  const paidMembers = filled.filter((t) => !t.hasFree);
  const blockedMembers = filled.filter((t) => t.commStatus === "no");
  const unknownCommMembers = filled.filter(
    (t) => t.hasFree && !["yes", "yes-caveat", "no"].includes(t.commStatus)
  );
  const allFree =
    members.length > 0 && emptyCount === 0 && paidMembers.length === 0;
  let totalLine;
  if (filled.length === 0) totalLine = "Add tools to your stack.";
  else if (allFree)
    totalLine = "Total: $0 a month. Every tool in this stack has a free plan.";
  else if (paidMembers.length > 0)
    totalLine =
      "Total: not $0. Paid members: " +
      paidMembers.map((t) => `${t.name} (${t.paidLabel})`).join(", ") +
      ". Free members cost $0." +
      (emptyCount > 0 ? ` ${emptyCount} slot(s) still empty.` : "");
  else
    totalLine = `Total: $0 for the tools chosen so far, but ${emptyCount} slot(s) are still empty, so the stack is not complete.`;
  return { filled, emptyCount, paidMembers, blockedMembers, unknownCommMembers, allFree, totalLine };
}

export function comparePath(a, b, c) {
  if (!a || !b || a === b) return null;
  const parts = c && c !== a && c !== b ? [a, b, c] : [a, b];
  // Curated pairs are static pages; arbitrary picks use the shareable
  // custom page so static export never 404s.
  const q = parts.map((s, i) => `${"abc"[i]}=${encodeURIComponent(s)}`).join("&");
  return `/compare/custom/?${q}`;
}

export const SHORTLIST_KEY = "theaifact-shortlist-v1";
export const SHORTLIST_MAX = 20;

export function parseShortlist(raw) {
  try {
    const v = JSON.parse(raw || "[]");
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((s) => typeof s === "string" && /^[a-z0-9-]+$/.test(s)))].slice(0, SHORTLIST_MAX);
  } catch {
    return [];
  }
}

export function toggleShortlist(list, slug) {
  if (list.includes(slug)) return list.filter((s) => s !== slug);
  if (list.length >= SHORTLIST_MAX) return list;
  return [...list, slug];
}

// Decision summary for review pages, built only from verified fields.
// Unknown values stay unknown: card null is Not stated, unclear
// commercial rights are never presented as permission.
export function reviewDecision(tool) {
  const card =
    tool.cardRequired === null || tool.cardRequired === undefined
      ? "Not stated"
      : tool.cardRequired
        ? "Yes"
        : "No";
  const commercialClear =
    tool.commStatus === "yes" || tool.commStatus === "yes-caveat";
  return {
    // Phase 1 decision lines: decide, do not restate the sections.
    payWhen: tool.hasFree
      ? `Pay when your workload regularly passes the free limit (${tool.freeShort}) and the first paid plan (${tool.paidLabel}) removes that limit.`
      : `Pay only if you accept there is no free plan and the first paid plan (${tool.paidLabel}) fits your budget from day one.`,
    stayFreeIf: tool.hasFree
      ? `Stay free while your workload fits ${tool.freeShort}${tool.cardRequired === false ? ", with no card required to start" : ""}.`
      : `There is no free option to stay on. Trial or refund terms, if any, are on the official pricing page.`,
    avoidPayingIf:
      tool.commStatus === "no"
        ? `Avoid relying on free output for paid work: commercial use is banned on free. Pay, or pick an alternative that allows it.`
        : tool.commStatus === "na" || !tool.commStatus
          ? `Do not assume commercial rights: the official page does not state them for free use. Confirm before selling output.`
          : `Avoid paying before checking the catch: ${tool.catchText}`,
    whoShouldUse: tool.bestFor,
    whoShouldAvoidPaying: tool.hasFree
      ? `Anyone whose real workload fits the free plan: ${tool.freeShort}. Pay only when you hit that limit regularly.`
      : `Anyone who needs a free plan first. ${tool.name} has no free plan, so check the catch below before paying: ${tool.catchText}`,
    freeVsPaid: `Free: ${tool.freeShort}. First paid plan: ${tool.paidLabel}.`,
    limitsAndCatch: tool.catchText,
    cardRequired: card,
    commercialUse: tool.commLabel,
    commercialClear,
    pricingUrl: tool.officialUrl,
    alternativesPath: `/alternatives/${tool.slug}/`,
    lastChecked: tool.lastChecked,
  };
}

// Directory search and filters. Client side only, so filter
// combinations never become indexable pages.
export function directoryFilter(tools, { query = "", category = "All", freeOnly = false, commercialOk = false, noCard = false, sort = "default" } = {}) {
  const q = query.trim().toLowerCase();
  const out = tools.filter((t) => {
    if (category !== "All" && t.category !== category) return false;
    if (freeOnly && !t.hasFree) return false;
    if (commercialOk && !(t.commStatus === "yes" || t.commStatus === "yes-caveat")) return false;
    // Only a confirmed no-card free plan passes; unknown is excluded.
    if (noCard && t.cardRequired !== false) return false;
    if (q && !`${t.name} ${t.tagline} ${t.bestFor} ${t.category}`.toLowerCase().includes(q)) return false;
    return true;
  });
  if (sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === "cheapest")
    out.sort((a, b) => (a.paidNum > 0 ? a.paidNum : Infinity) - (b.paidNum > 0 ? b.paidNum : Infinity));
  else if (sort === "checked")
    out.sort((a, b) => String(b.lastChecked).localeCompare(String(a.lastChecked)));
  return out;
}
