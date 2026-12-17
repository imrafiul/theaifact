import { trimMetaDescription } from "./meta.js";
// Programmatic SEO content engine. Articles are generated only from
// verified catalog fields. Unknown stays unknown. No em dash.
export function selectTools(tools, topic, limit = 8) {
  const kw = (topic.keywords || []).map((k) => k.toLowerCase());
  const scored = tools
    .filter((t) => t.hasFree && topic.categories.includes(t.category))
    .map((t) => {
      const hay = `${t.name} ${t.tagline} ${t.bestFor} ${(t.useCases || []).join(" ")}`.toLowerCase();
      let score = kw.filter((k) => hay.includes(k)).length * 3;
      if (t.cardRequired === false) score += 2;
      if (t.commStatus === "yes") score += 2;
      if (t.commStatus === "yes-caveat") score += 1;
      if (t.logoUrl) score += 1;
      return { t, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.t.paidNum ?? 999) - (b.t.paidNum ?? 999));
  const seen = new Set(); const out = [];
  for (const { t } of scored) { if (!seen.has(t.slug)) { seen.add(t.slug); out.push(t); } if (out.length >= limit) break; }
  return out;
}
export function cardText(t) { return t.cardRequired === true ? "Yes" : t.cardRequired === false ? "No" : "Not stated"; }
export function shouldYouPay(t) {
  return `Start free: ${t.freeShort}. Pay (${t.paidLabel}) only when the free limit blocks real work. Catch: ${t.catchText}`;
}
export function generateArticle(topic, tools, publishDate) {
  const picked = selectTools(tools, topic, topic.count || 8);
  if (picked.length < 3) throw new Error(`Too few verified tools for ${topic.slug}: ${picked.length}`);
  const rows = picked.map((t) => ({
    slug: t.slug, name: t.name, category: t.category, freeShort: t.freeShort,
    paidLabel: t.paidLabel, card: cardText(t), commStatus: t.commStatus,
    commLabel: t.commLabel, catchText: t.catchText, bestFor: t.bestFor,
    useCase: (t.useCases || [])[0] || t.bestFor, officialUrl: t.officialUrl,
    lastChecked: t.lastChecked, logoUrl: t.logoUrl || null,
    shouldYouPay: shouldYouPay(t),
  }));
  return {
    slug: topic.slug, section: topic.section, keyword: topic.keyword,
    intent: topic.intent, audience: topic.audience,
    title: `${picked.length} ${topic.title}`,
    description: trimMetaDescription(`${picked.length} verified free AI tools for ${topic.audience.toLowerCase()}: free limits, card requirements, paid starting prices and commercial use, checked against official pricing.`),
    publishDate, modifiedDate: publishDate,
    intro: `This guide compares ${picked.length} tools with verified free plans for ${topic.audience.toLowerCase()}. Every price, limit and permission below comes from our catalog, checked against official pricing pages. Where a fact is not stated by the vendor, we say so instead of guessing.`,
    quickPicks: rows.slice(0, 3).map((r) => ({ slug: r.slug, name: r.name, why: r.bestFor })),
    methodology: "Tools were selected from the verified catalog by category and keyword relevance, then ranked by confirmed no-card free access, commercial-use permission on free, and lowest paid starting price. No tool paid for placement. We do not claim hands-on testing.",
    tools: rows,
    freeStack: rows.filter((r) => r.card === "No").slice(0, 3).map((r) => r.slug),
    faqs: [
      { q: `Are these tools really free for ${topic.audience.toLowerCase()}?`, a: "Each listed tool has a verified free plan in our catalog. Trials alone do not count as free here." },
      { q: "Do I need a credit card?", a: "The comparison table shows the card requirement per tool. Not stated means the vendor does not publish it, so check before signing up." },
      { q: "Can I use the free plans commercially?", a: "Only where the table says commercial use is permitted. Unknown is never treated as permission." },
    ],
    sources: rows.map((r) => ({ name: r.name, url: r.officialUrl, checked: r.lastChecked })),
  };
}
export function checkCannibalization(queue, existingSlugs) {
  const seen = new Map(); const problems = [];
  for (const q of queue) {
    if (existingSlugs.includes(q.slug)) problems.push(`${q.slug} conflicts with existing page`);
    const key = q.keyword.toLowerCase().trim();
    if (seen.has(key)) problems.push(`duplicate intent: ${key}`);
    seen.set(key, q.slug);
    if (q.volume !== null && q.volume !== undefined) problems.push(`${q.slug} has unverified volume`);
  }
  return problems;
}
