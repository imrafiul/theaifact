// Pure helpers for category listing URLs and meta descriptions.
// No catalog or meta.json import, so node scripts and tests can use
// this file directly. No em dash anywhere in this file.

// Category listing pages live at /category/<slug>/. One slug rule for
// every category name in the catalog, including Productivity, so review
// breadcrumbs, cards, the homepage and the sitemap all link to the same
// listing page for a category.
export function categorySlug(category) {
  return String(category || "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function categoryPath(category) {
  return `/category/${categorySlug(category)}/`;
}

// Meta descriptions are trimmed to 160 characters at a word boundary.
// Longer generated text (for example a review quick answer) stays in
// full on the page itself; only the meta description is shortened.
export function trimMetaDescription(text, max = 160) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 3);
  const lastSpace = cut.lastIndexOf(" ");
  const base = (lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).replace(
    /[\s,;:.\-]+$/,
    ""
  );
  return `${base}...`;
}
