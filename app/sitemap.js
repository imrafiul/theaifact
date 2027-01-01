// Sitemaps for theaifact.com, generated at build time from the verified
// catalog in data/tools.json. Split by page type (Phase 1, 1 Jan 2027)
// so Search Console reports indexation per template: reviews,
// alternatives, compare, articles, sections. /sitemap.xml is the index.
// lastModified is honest: a page claims only the newest fact-check date
// of the tools it actually lists. Section pages use a fixed date that
// changes only when their content changes. No priority or
// changeFrequency: Google ignores both. No em dash anywhere in this file.

import { tools, siteUrl, stats, allCategories, categoryPath } from "../lib/data";
import { COMPARE_PAIRS, COMPARE_TRIPLES, JOBS, jobTools } from "../lib/derived";
import articles from "../data/articles.json";

export const dynamic = "force-static";

// Fixed date for static section pages. Bump only when section content
// really changes, not when the catalog grows.
const SECTION_LAST_MODIFIED = "2027-01-01";

const SECTION_PAGES = [
  "/new-tools/",
  "/top-5-new-tools/",
  "/price-changes/",
  "/compare/",
  "/free-ai-tools/",
  "/category/",
  "/stack-builder/",
  "/tool-finder/",
  "/commercial-use-checker/",
  "/subscription-cost-calculator/",
  "/api-cost-calculator/",
  "/alternative-finder/",
  "/submit-a-tool/",
  "/best-free-ai-tools-for-bloggers/",
  "/best-free-ai-tools-for-developers-and-tool-builders/",
  "/best-free-ai-tools-for-marketers-and-small-teams/",
  "/best-free-ai-tools-for-students/",
  "/best-free-ai-tools-for-video-creators/",
];

const bySlug = new Map(tools.map((t) => [t.slug, t]));

function newestChecked(list) {
  const dates = list.map((t) => t && t.lastChecked).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : stats.lastChecked;
}

export async function generateSitemaps() {
  return [
    { id: "reviews" },
    { id: "alternatives" },
    { id: "compare" },
    { id: "articles" },
    { id: "sections" },
  ];
}

export default async function sitemap({ id }) {
  if (id === "reviews") {
    return tools.map((tool) => ({
      url: `${siteUrl}/${tool.slug}-review/`,
      lastModified: tool.lastChecked || stats.lastChecked,
    }));
  }

  if (id === "alternatives") {
    return tools.map((tool) => ({
      url: `${siteUrl}/alternatives/${tool.slug}/`,
      lastModified: tool.lastChecked || stats.lastChecked,
    }));
  }

  if (id === "compare") {
    return [...COMPARE_PAIRS, ...COMPARE_TRIPLES].map((group) => ({
      url: `${siteUrl}/compare/${group.join("-vs-")}/`,
      lastModified: newestChecked(group.map((slug) => bySlug.get(slug))),
    }));
  }

  if (id === "articles") {
    const today = new Date().toISOString().slice(0, 10);
    return articles
      .filter((a) => a.published || a.publishDate <= today)
      .map((a) => {
        const base = a.section === "best-for" ? "best-for" : "free-ai-tools-for";
        return {
          url: `${siteUrl}/${base}/${a.slug}/`,
          lastModified: a.modifiedDate,
        };
      });
  }

  // sections: homepage, category listings, free-by-job listings and the
  // static section pages. Category and job dates come from the tools
  // they list; static pages keep the fixed section date.
  const entries = [
    { url: `${siteUrl}/`, lastModified: newestChecked(tools) },
  ];
  for (const category of allCategories) {
    entries.push({
      url: `${siteUrl}${categoryPath(category)}`,
      lastModified: newestChecked(tools.filter((t) => t.category === category)),
    });
  }
  for (const job of JOBS) {
    entries.push({
      url: `${siteUrl}/free-ai-tools/${job.slug}/`,
      lastModified: newestChecked(jobTools(tools, job)),
    });
  }
  for (const path of SECTION_PAGES) {
    entries.push({
      url: `${siteUrl}${path}`,
      lastModified: SECTION_LAST_MODIFIED,
    });
  }
  return entries;
}
