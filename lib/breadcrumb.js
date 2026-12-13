// BreadcrumbList structured data, one builder for every page type.
//
// Google requires every itemListElement entry except the last to carry
// an `item` URL; a missing one is reported in Search Console as
// "Missing field item (in itemListElement)". The final item may omit
// `item`, but we always include the canonical URL so the trail is
// unambiguous. Levels with no real destination page (for example a
// tool category, which has no category page) must not be added here,
// even when the visible breadcrumb shows them as plain text.

export function breadcrumbJsonLd(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("breadcrumbJsonLd needs at least one item");
  }
  const itemListElement = items.map((entry, i) => {
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!name) throw new Error(`breadcrumb item ${i + 1} has no name`);
    const isFinal = i === items.length - 1;
    if (!entry.item && !isFinal) {
      throw new Error(
        `breadcrumb item ${i + 1} (${name}) is not final and has no item URL`
      );
    }
    if (entry.item && !/^https:\/\/www\.theaifact\.com(\/|$)/.test(entry.item)) {
      throw new Error(
        `breadcrumb item ${i + 1} (${name}) item must be an absolute canonical www URL`
      );
    }
    const out = { "@type": "ListItem", position: i + 1, name };
    if (entry.item) out.item = entry.item;
    return out;
  });
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement,
  };
}

// Home plus the current page, the trail most pages on this site have.
export function homeBreadcrumb(siteUrl, name, path) {
  return breadcrumbJsonLd([
    { name: "Home", item: `${siteUrl}/` },
    { name, item: `${siteUrl}${path}` },
  ]);
}
