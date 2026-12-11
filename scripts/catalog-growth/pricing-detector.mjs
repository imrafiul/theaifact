// Pricing intelligence: diff observed facts against the catalog.
// A failed source fetch is never treated as a change.
export const TRACKED_FIELDS = ["hasFree", "paidNum", "paidLabel", "freeShort", "cardRequired", "commStatus"];

export function diffTool(tool, observation) {
  if (!observation || observation.ok !== true) {
    return { slug: tool.slug, kind: "source-failure", confirmed: false, changes: [],
      reason: observation?.error || "source unavailable", checkedAt: observation?.checkedAt || null };
  }
  const changes = [];
  for (const field of TRACKED_FIELDS) {
    if (!(field in (observation.fields || {}))) continue;
    const next = observation.fields[field];
    if (next === "unknown" || next === undefined) continue;
    if (tool[field] !== next) changes.push({ field, from: tool[field] ?? null, to: next });
  }
  const confirmed = changes.length > 0 && observation.sourceType === "official" && Boolean(observation.checkedAt);
  return {
    slug: tool.slug,
    kind: changes.length ? "change-detected" : "unchanged",
    confirmed, changes,
    source: observation.source || null, checkedAt: observation.checkedAt || null,
  };
}

export function detectChanges(catalog, observations) {
  const bySlug = new Map(catalog.map((t) => [t.slug, t]));
  const results = observations.filter((o) => bySlug.has(o.slug)).map((o) => diffTool(bySlug.get(o.slug), o));
  return {
    results,
    confirmed: results.filter((r) => r.confirmed),
    unconfirmed: results.filter((r) => r.kind === "change-detected" && !r.confirmed),
    failures: results.filter((r) => r.kind === "source-failure"),
    unchanged: results.filter((r) => r.kind === "unchanged"),
  };
}
