import toolsData from "../data/tools.json";
import meta from "../data/meta.json";
import { siteUrl, lastChecked, initials } from "./shared";
import { categorySlug, categoryPath, trimMetaDescription } from "./meta";

export { siteUrl, lastChecked, initials, categorySlug, categoryPath, trimMetaDescription };

export const tools = toolsData;
export const categories = meta.categories;
// Every category that appears in the catalog gets a listing page, even
// if meta.json ever lags behind a newly added category.
export const allCategories = [
  ...categories,
  ...[...new Set(toolsData.map((t) => t.category))].filter(
    (c) => c && !categories.includes(c)
  ),
];
export const stats = meta.stats;
export const newsletterSubscribers = meta.newsletterSubscribers ?? 0;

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

export function readingMinutes(text) {
  const words = (text || "").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export function reviewUrl(tool) {
  return `${siteUrl}/${tool.slug}-review/`;
}

// Slim catalog for client components. Passing full records embeds the
// whole catalog (pros, cons, free detail, alternatives, updates) in the
// HTML of every interactive page. Only fields the client UI reads are
// kept; visible content is unchanged.
const SLIM_FIELDS = [
  "slug", "name", "category", "tagline", "freeShort", "paidLabel",
  "paidNum", "commStatus", "commLabel", "cardRequired", "hasFree",
  "catchText", "bestFor", "lastChecked", "logoUrl",
];

export function slimTool(tool) {
  const out = {};
  for (const f of SLIM_FIELDS) out[f] = tool[f] ?? null;
  return out;
}

export const slimTools = tools.map(slimTool);

// Per-page variants: each interactive page only receives the fields it
// reads, so no page embeds more of the catalog than it displays.
export function slimToolsFor(fields) {
  return tools.map((tool) => {
    const out = {};
    for (const f of fields) out[f] = tool[f] ?? null;
    return out;
  });
}

export const pickerTools = slimToolsFor(["slug", "name"]);
export const subscriptionTools = slimToolsFor([
  "slug", "name", "paidLabel", "paidNum", "hasFree", "freeShort",
]);
export const commercialTools = slimToolsFor([
  "slug", "name", "category", "tagline", "commStatus", "commLabel",
  "lastChecked", "officialUrl",
]);
export const finderTools = slimToolsFor([
  "slug", "name", "category", "bestFor", "tagline", "useCases",
  "hasFree", "paidNum", "paidLabel", "cardRequired", "commStatus",
  "freeShort", "lastChecked",
]);
export const stackTools = slimToolsFor([
  "slug", "name", "category", "hasFree", "commStatus", "commLabel",
  "freeShort", "paidLabel",
]);
export const quizTools = slimToolsFor([
  "slug", "name", "category", "hasFree", "commStatus", "paidNum",
  "bestFor", "catchText", "commLabel", "freeShort", "paidLabel",
]);
export const audienceTools = slimToolsFor([
  "slug", "name", "category", "hasFree", "paidNum", "cardRequired",
  "commStatus", "commLabel", "freeShort", "paidLabel",
]);
