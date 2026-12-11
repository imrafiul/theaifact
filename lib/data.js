import toolsData from "../data/tools.json";
import meta from "../data/meta.json";

export const tools = toolsData;
export const categories = meta.categories;
export const stats = meta.stats;
export const newsletterSubscribers = meta.newsletterSubscribers ?? 0;
export const lastChecked = meta.stats.lastChecked || "2026-11-29";

export const siteUrl = "https://www.theaifact.com";

export function getTool(slug) {
  return tools.find((t) => t.slug === slug) || null;
}

export function getToolsByCategory(category) {
  return tools.filter((t) => t.category === category);
}

export function commercialLabel(tool) {
  return tool.commLabel || "";
}

export function freeLabel(tool) {
  return tool.freeShort || "";
}

export function paidLabel(tool) {
  return tool.paidLabel || "";
}

export function initials(name) {
  return name
    .split(/[\s&]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

export function readingMinutes(text) {
  const words = (text || "").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export function reviewUrl(tool) {
  return `${siteUrl}/${tool.slug}-review/`;
}
