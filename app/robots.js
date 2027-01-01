// robots.txt for theaifact.com, generated at build time. Points crawlers
// at the sitemap. No em dash anywhere in this file.

import { siteUrl } from "../lib/data";

export const dynamic = "force-static";

export default function robots() {
  return {
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: [
      `${siteUrl}/sitemap.xml`,
      `${siteUrl}/sitemap/reviews.xml`,
      `${siteUrl}/sitemap/alternatives.xml`,
      `${siteUrl}/sitemap/compare.xml`,
      `${siteUrl}/sitemap/articles.xml`,
      `${siteUrl}/sitemap/sections.xml`,
    ],
  };
}
