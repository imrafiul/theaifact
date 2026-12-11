// Structured fact sheets. A known value requires an official source and a
// verification date; anything else is recorded as unknown, never invented.
export const FACT_FIELDS = [
  "hasFree", "freeShort", "paidLabel", "paidNum", "usageLimits",
  "cardRequired", "commStatus", "trialLimits", "platforms", "website", "logoUrl",
];
export const UNKNOWN = "unknown";

export function buildFactSheet(input) {
  const warnings = [];
  const facts = {};
  for (const field of FACT_FIELDS) {
    const raw = input.facts?.[field];
    const value = raw && typeof raw === "object" && "value" in raw ? raw.value : raw;
    const source = (raw && raw.source) || input.source || null;
    const checkedAt = (raw && raw.checkedAt) || input.checkedAt || null;
    if (value === undefined || value === null || value === UNKNOWN) {
      facts[field] = { value: UNKNOWN, source: null, checkedAt: null, confidence: "none" };
    } else if (!source || !checkedAt) {
      warnings.push(`${field}: value dropped, source and verification date are required`);
      facts[field] = { value: UNKNOWN, source: null, checkedAt: null, confidence: "none" };
    } else {
      facts[field] = { value, source, checkedAt, confidence: input.sourceType === "official" ? "high" : "medium" };
    }
  }
  return {
    slug: input.slug, name: input.name, category: input.category || null,
    officialUrl: input.officialUrl || null, facts, warnings,
    generatedAt: input.generatedAt || new Date().toISOString(),
  };
}

export function factSheetCompleteness(sheet) {
  const known = FACT_FIELDS.filter((f) => sheet.facts[f].value !== UNKNOWN);
  return { known: known.length, total: FACT_FIELDS.length, unknown: FACT_FIELDS.filter((f) => !known.includes(f)) };
}

// Map to a catalog candidate. Unknown card requirement stays null so the
// site displays Not stated; unknown free access blocks publication.
export function toCatalogCandidate(sheet) {
  const v = (f) => sheet.facts[f].value;
  const blockers = [];
  if (v("hasFree") === UNKNOWN) blockers.push("hasFree is unknown");
  if (!sheet.officialUrl) blockers.push("officialUrl missing");
  return {
    blockers,
    candidate: {
      slug: sheet.slug, name: sheet.name, category: sheet.category,
      officialUrl: sheet.officialUrl,
      website: v("website") === UNKNOWN ? null : v("website"),
      logoUrl: v("logoUrl") === UNKNOWN ? null : v("logoUrl"),
      hasFree: v("hasFree") === UNKNOWN ? null : v("hasFree"),
      freeShort: v("freeShort") === UNKNOWN ? null : v("freeShort"),
      paidLabel: v("paidLabel") === UNKNOWN ? null : v("paidLabel"),
      paidNum: v("paidNum") === UNKNOWN ? null : v("paidNum"),
      cardRequired: v("cardRequired") === UNKNOWN ? null : v("cardRequired"),
      commStatus: v("commStatus") === UNKNOWN ? "na" : v("commStatus"),
      lastChecked: sheet.facts.hasFree.checkedAt,
    },
  };
}
