// Small shared constants safe for client components. Importing lib/data
// from a client component bundles the full catalog JSON into the page
// JavaScript, so client code must import from here instead.
import meta from "../data/meta.json";

export const siteUrl = "https://www.theaifact.com";
export const lastChecked = meta.stats.lastChecked || "2026-11-29";

export function initials(name) {
  return name
    .split(/[\s&]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}
