import { breadcrumbJsonLd } from "./breadcrumb.js";
import { categoryPath } from "./meta.js";
// Phase 6 authority and organic growth logic. Pure functions over verified
// catalog data. No invented keyword metrics, no fabricated engagement.
// No em dash anywhere in this file.

export const GSC_BASELINE = {
  apexIndexed: 1,
  apexNotIndexed: 98,
  apexDataDate: "2026-12-07",
  wwwStatus: "processing, counts not yet populated at 24h checkpoint",
  sitemapDiscovered: 1407,
  sitemapChecked: "2026-12-12",
};

// Intent clusters mapped to existing URLs only. Volume is unknown unless a
// measured source is supplied later; never estimate here.
export const KEYWORD_CLUSTERS = [
  { cluster: "free ai tools", intent: "discovery", url: "/", volume: null, source: "unknown" },
  { cluster: "free ai tools by job", intent: "discovery", url: "/free-ai-tools/", volume: null, source: "unknown" },
  { cluster: "ai tools no credit card", intent: "decision", url: "/commercial-use-checker/", volume: null, source: "unknown" },
  { cluster: "ai commercial use rights", intent: "decision", url: "/commercial-use-checker/", volume: null, source: "unknown" },
  { cluster: "ai subscription cost", intent: "decision", url: "/subscription-cost-calculator/", volume: null, source: "unknown" },
  { cluster: "ai api pricing calculator", intent: "decision", url: "/api-cost-calculator/", volume: null, source: "unknown" },
  { cluster: "ai tool alternatives", intent: "comparison", url: "/alternative-finder/", volume: null, source: "unknown" },
  { cluster: "ai tool pricing changes", intent: "retention", url: "/price-changes/", volume: null, source: "unknown" },
  { cluster: "best free ai tools for students", intent: "discovery", url: "/best-free-ai-tools-for-students/", volume: null, source: "unknown" },
  { cluster: "best free ai tools for bloggers", intent: "discovery", url: "/best-free-ai-tools-for-bloggers/", volume: null, source: "unknown" },
];

export function cannibalizationCheck(clusters = KEYWORD_CLUSTERS) {
  const byUrl = new Map();
  for (const c of clusters) {
    if (!byUrl.has(c.url)) byUrl.set(c.url, []);
    byUrl.get(c.url).push(c.cluster);
  }
  // One URL may serve related intents; flag only exact duplicate clusters.
  const seen = new Set(); const duplicates = [];
  for (const c of clusters) {
    if (seen.has(c.cluster)) duplicates.push(c.cluster);
    seen.add(c.cluster);
  }
  return { urlsMapped: byUrl.size, duplicateClusters: duplicates, sharedUrls: [...byUrl].filter(([, v]) => v.length > 1).map(([url, v]) => ({ url, clusters: v })) };
}

// Internal link graph model from catalog structure:
// homepage directory links every review; each review links its alternatives
// page and listed alternative reviews; alternatives pages link back.
export function linkAudit(tools) {
  const inbound = new Map(tools.map((t) => [t.slug, 1])); // directory
  let altEdges = 0; let emptyAltLists = 0;
  for (const t of tools) {
    const alts = t.alternatives || [];
    if (!alts.length) emptyAltLists++;
    for (const a of alts) {
      if (inbound.has(a.slug)) { inbound.set(a.slug, inbound.get(a.slug) + 1); altEdges++; }
    }
  }
  const weak = [...inbound].filter(([, n]) => n <= 1).map(([slug]) => slug);
  const counts = [...inbound.values()];
  return {
    tools: tools.length,
    reviewPages: tools.length,
    alternativesPages: tools.length,
    alternativeEdges: altEdges,
    emptyAlternativeLists: emptyAltLists,
    orphanReviews: 0, // directory links all reviews
    weakReviews: weak.length,
    weakSample: weak.slice(0, 20),
    maxInbound: Math.max(...counts),
    avgInbound: +(counts.reduce((a, b) => a + b, 0) / counts.length).toFixed(2),
  };
}

// Content optimization queue: score by staleness, missing metadata,
// unknown commercial/card facts, thin catch text. Higher = sooner.
export function contentQueue(tools, today = "2026-12-12") {
  const scored = tools.map((t) => {
    let score = 0; const reasons = [];
    const ageDays = Math.max(0, (Date.parse(today) - Date.parse(t.lastChecked || today)) / 86400000);
    if (ageDays > 30) { score += 3; reasons.push("stale check date"); }
    else if (ageDays > 14) { score += 1; reasons.push("ageing check date"); }
    if (!t.logoUrl) { score += 2; reasons.push("no logo"); }
    if (!t.website) { score += 2; reasons.push("no website"); }
    if (t.commStatus === "na" || !t.commStatus) { score += 2; reasons.push("commercial use unknown"); }
    if (t.cardRequired === null || t.cardRequired === undefined) { score += 1; reasons.push("card requirement not stated"); }
    if ((t.catchText || "").length < 120) { score += 1; reasons.push("thin catch text"); }
    if (!(t.alternatives || []).length) { score += 1; reasons.push("empty alternatives list"); }
    return { slug: t.slug, name: t.name, score, reasons, lastChecked: t.lastChecked || null };
  });
  return scored.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
}

export function nextBatch(tools, size = 20) {
  return contentQueue(tools).slice(0, size);
}

// Organic dashboard: actual inputs only, missing stays null.
export function growthDashboard(inputs = {}) {
  const pick = (k) => (typeof inputs[k] === "number" ? inputs[k] : null);
  const impressions = pick("impressions"); const clicks = pick("clicks");
  return {
    indexedPages: pick("indexedPages"),
    sitemapDiscovered: pick("sitemapDiscovered") ?? GSC_BASELINE.sitemapDiscovered,
    impressions, clicks,
    ctr: impressions && clicks !== null ? +(clicks / impressions).toFixed(4) : null,
    rankingKeywords: pick("rankingKeywords"),
    organicSessions: pick("organicSessions"),
    toolUsageEvents: pick("toolUsageEvents"),
    newsletterConversions: pick("newsletterConversions"),
    referringDomains: pick("referringDomains"),
    aiReferralSessions: pick("aiReferralSessions"),
    baseline: GSC_BASELINE,
  };
}

// Structured data without ratings or invented facts.
export function reviewJsonLd(tool, siteUrl) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${tool.name} Review`,
    url: `${siteUrl}/${tool.slug}-review/`,
    dateModified: tool.lastChecked || undefined,
    about: { "@type": "SoftwareApplication", name: tool.name, applicationCategory: tool.category },
    // Category level links to the category listing page, so every
    // non-final breadcrumb item carries an item URL.
    breadcrumb: breadcrumbJsonLd([
      { name: "Home", item: `${siteUrl}/` },
      { name: tool.category, item: `${siteUrl}${categoryPath(tool.category)}` },
      { name: `${tool.name} Review`, item: `${siteUrl}/${tool.slug}-review/` },
    ]),
  };
}

export const PLAN_30_60_90 = [
  { window: "30 days", actions: ["72h/7d/14d/28d GSC checkpoints", "optimize next 20-page batch locally then deploy on approval", "internal links from reviews to interactive tools", "weekly digest draft from verified changes"] },
  { window: "60 days", actions: ["second 20-page batch by queue score", "publish original free-plan research report from catalog data", "keyword mapping refresh from measured GSC queries only"] },
  { window: "90 days", actions: ["commercial-use research asset for digital PR", "cluster pages only where measured demand exists", "retention review from actual GA4 and Brevo inputs"] },
];
