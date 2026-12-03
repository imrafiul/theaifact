// Field mapping between Supabase rows (snake_case) and the catalog file
// (camelCase). Adding website and logoUrl is additive only, so existing
// frontend components keep working. created_at and updated_at are server
// metadata and stay out of the catalog file.
//
// mapRow preserves nulls where appropriate and never invents a website, a
// logo, or a missing fact. A missing required value stays null here and is
// caught by validation instead of being silently defaulted.

export const COMM_STATUSES = ["na", "no", "yes", "yes-caveat", "paid"];

// Fields compared against the local catalog when deciding whether a fetched
// row changed a verified fact. Everything the directory publishes, except
// the slug itself (identity) and addedAt (the directory's own record of
// when the tool entered the catalog).
export const VERIFIED_FACT_FIELDS = [
  "paidNum",
  "paidLabel",
  "hasFree",
  "commStatus",
  "commLabel",
  "freeDetail",
  "freeShort",
  "cardRequired",
  "category",
  "name",
  "vendor",
  "tagline",
  "catchText",
  "bestFor",
  "officialUrl",
  "website",
  "logoUrl",
  "freePros",
  "freeCons",
  "paidPros",
  "paidCons",
  "useCases",
  "alternatives",
  "updates",
];

export function mapRow(r) {
  return {
    slug: r.slug ?? null,
    name: r.name ?? null,
    category: r.category ?? null,
    vendor: r.vendor ?? null,
    tagline: r.tagline ?? null,
    freeShort: r.free_short ?? null,
    paidLabel: r.paid_label ?? null,
    paidNum: r.paid_num ?? null,
    commStatus: r.comm_status ?? null,
    commLabel: r.comm_label ?? null,
    cardRequired: r.card_required ?? null,
    hasFree: r.has_free ?? null,
    catchText: r.catch_text ?? null,
    bestFor: r.best_for ?? null,
    officialUrl: r.official_url ?? null,
    lastChecked: r.last_checked ?? null,
    freeDetail: r.free_detail ?? null,
    freePros: r.free_pros ?? null,
    freeCons: r.free_cons ?? null,
    paidPros: r.paid_pros ?? null,
    paidCons: r.paid_cons ?? null,
    useCases: r.use_cases ?? null,
    alternatives: r.alternatives ?? null,
    updates: r.updates ?? null,
    addedAt: r.added_at ?? null,
    website: r.website ?? null,
    logoUrl: r.logo_url ?? null,
  };
}

// Canonical JSON: object keys sorted recursively, so deep equality does not
// depend on key order in the source JSON. A missing key (undefined) counts
// as null, so older catalog files without the website and logoUrl fields
// compare equal to fetched rows that carry null for them.
export function canonical(value) {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

export function deepEqual(a, b) {
  return canonical(a) === canonical(b);
}
