// Newsletter draft generation from verified data only. Delivery always
// requires editorial approval; this module never sends.
export function buildNewsletterDraft({ newTools = [], pricingChanges = [], generatedAt = new Date().toISOString() } = {}) {
  const verifiedTools = newTools.filter((t) => t.verified === true);
  const confirmed = pricingChanges.filter((c) => c.confirmed === true && c.changes?.length);
  const lines = ["# The AI Fact weekly digest (draft)", ""];
  if (verifiedTools.length) {
    lines.push("## New verified tools", "");
    for (const t of verifiedTools) lines.push(`- ${t.name}: ${t.freeShort || "free plan details on the review page"}`);
    lines.push("");
  }
  if (confirmed.length) {
    lines.push("## Pricing changes", "");
    for (const c of confirmed) {
      for (const ch of c.changes) lines.push(`- ${c.slug}: ${ch.field} changed from ${ch.from} to ${ch.to} (checked ${c.checkedAt})`);
    }
    lines.push("");
  }
  if (!verifiedTools.length && !confirmed.length) lines.push("No verified changes this week.", "");
  return {
    status: "draft-pending-editorial-approval",
    generatedAt,
    subject: "New free AI tools and pricing changes",
    body: lines.join("\n"),
    includedTools: verifiedTools.map((t) => t.slug),
    includedChanges: confirmed.map((c) => c.slug),
  };
}
