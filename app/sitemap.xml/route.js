// Sitemap index for theaifact.com. Next.js generates the per-type child
// sitemaps from app/sitemap.js but no index file in static export, so
// this route serves /sitemap.xml pointing at the five children.
// No em dash anywhere in this file.

import { siteUrl, stats } from "../../lib/data";

export const dynamic = "force-static";

const CHILDREN = ["reviews", "alternatives", "compare", "articles", "sections"];

export function GET() {
  const lastmod = stats.lastChecked;
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...CHILDREN.map(
      (id) =>
        `  <sitemap><loc>${siteUrl}/sitemap/${id}.xml</loc><lastmod>${lastmod}</lastmod></sitemap>`
    ),
    "</sitemapindex>",
    "",
  ].join("\n");
  return new Response(body, {
    headers: { "Content-Type": "application/xml" },
  });
}
