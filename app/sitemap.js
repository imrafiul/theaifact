// Sitemap for theaifact.com, generated at build time from the verified
// catalog in data/tools.json. Every URL listed is a real page in the
// static export. No em dash anywhere in this file.

import { tools, siteUrl, stats, allCategories, categoryPath } from "../lib/data";
import { COMPARE_PAIRS, COMPARE_TRIPLES, JOBS } from "../lib/derived";
import articles from "../data/articles.json";

export const dynamic = "force-static";

// Static section pages (all exist as routes in app/).
const SECTION_PAGES = [
  { path: "/new-tools/", priority: 0.8 },
  { path: "/top-5-new-tools/", priority: 0.8 },
  { path: "/price-changes/", priority: 0.7 },
  { path: "/compare/", priority: 0.7 },
  { path: "/free-ai-tools/", priority: 0.8 },
  { path: "/category/", priority: 0.8 },
  { path: "/stack-builder/", priority: 0.7 },
  { path: "/tool-finder/", priority: 0.7 },
  { path: "/commercial-use-checker/", priority: 0.8 },
  { path: "/subscription-cost-calculator/", priority: 0.8 },
  { path: "/api-cost-calculator/", priority: 0.8 },
  { path: "/alternative-finder/", priority: 0.8 },
  { path: "/submit-a-tool/", priority: 0.5 },
  { path: "/best-free-ai-tools-for-bloggers/", priority: 0.7 },
  { path: "/best-free-ai-tools-for-developers-and-tool-builders/", priority: 0.7 },
  { path: "/best-free-ai-tools-for-marketers-and-small-teams/", priority: 0.7 },
  { path: "/best-free-ai-tools-for-students/", priority: 0.7 },
  { path: "/best-free-ai-tools-for-video-creators/", priority: 0.7 },
];

export default function sitemap() {
  const entries = [
    {
      url: `${siteUrl}/`,
      lastModified: stats.lastChecked,
      changeFrequency: "daily",
      priority: 1,
    },
  ];

  for (const tool of tools) {
    const lastModified = tool.lastChecked || stats.lastChecked;
    entries.push({
      url: `${siteUrl}/${tool.slug}-review/`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.8,
    });
    entries.push({
      url: `${siteUrl}/alternatives/${tool.slug}/`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.6,
    });
  }

  for (const pair of [...COMPARE_PAIRS, ...COMPARE_TRIPLES]) {
    entries.push({
      url: `${siteUrl}/compare/${pair.join("-vs-")}/`,
      lastModified: stats.lastChecked,
      changeFrequency: "monthly",
      priority: 0.6,
    });
  }

  for (const category of allCategories) {
    entries.push({
      url: `${siteUrl}${categoryPath(category)}`,
      lastModified: stats.lastChecked,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  for (const job of JOBS) {
    entries.push({
      url: `${siteUrl}/free-ai-tools/${job.slug}/`,
      lastModified: stats.lastChecked,
      changeFrequency: "monthly",
      priority: 0.7,
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  for (const a of articles.filter((x) => x.published || x.publishDate <= today)) {
    const base = a.section === "best-for" ? "best-for" : "free-ai-tools-for";
    entries.push({ url: `${siteUrl}/${base}/${a.slug}/`, lastModified: a.modifiedDate, changeFrequency: "monthly", priority: 0.7 });
  }

  for (const page of SECTION_PAGES) {
    entries.push({
      url: `${siteUrl}${page.path}`,
      lastModified: stats.lastChecked,
      changeFrequency: "weekly",
      priority: page.priority,
    });
  }

  return entries;
}
