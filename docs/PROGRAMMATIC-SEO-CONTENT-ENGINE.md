# Programmatic SEO Content Engine

Local implementation, 12 December 2026. Not deployed. No paid tools, no invented search volume.

## Architecture
- Keyword queue: data/content-queue.json, 28 topics (14 Best For, 14 Free by Job),
  each with keyword, intent, audience, title, categories, evidence note, conflict check,
  status and publish offset. Search volume is null (unknown, not measured) for all.
- Generator: lib/content-engine.js selects verified free tools from the catalog by
  category and keyword relevance, ranked by confirmed no-card access, commercial-use
  permission and paid starting price. Articles use catalog fields only.
- Batch generation: scripts/generate-content-batch.mjs writes data/articles.json.
- Routes: /best-for/[slug]/ and /free-ai-tools-for/[slug]/, www canonical,
  BreadcrumbList JSON-LD, internal links to reviews, alternatives, stack builder
  and commercial use checker. Sitemap inclusion automatic from articles.json.
- Each article: intro, quick picks, comparison table, methodology, per-tool
  use case, free limits, card, paid price, commercial use, Should You Pay,
  free stack, FAQs, official sources with checked dates.

## Initial batch
28 articles, 8 tools each, publish dates staggered 2+2 per day over 7 days
starting 2026-12-14 in the manifest. Cannibalization check passes against
existing audience and job slugs. One intent, one URL.

## Scheduling design
Weekly batch approval: prepare 28, present one manifest, publish 2+2 per day
by manifest date after approval. Editorial scheduling is separate from catalog
auto-publish, which stays disabled. Skip any article failing QA.
Dynamic data: articles reference catalog slugs; regenerate after approved
catalog changes and flag changed recommendations for review before deploy.

## QA
scripts/content-engine.test.mjs 3/3 pass: uniqueness, real catalog tools,
field equality with catalog, no em dash, no invented volume, date staggering.
Offline build passes. Local sitemap 1,535 URLs (production 1,407 plus 100 from
the Day 1 tool batch plus 28 articles), pending separate approvals.

## Monitoring
Track per section in monthly growth report: published, indexed, impressions,
clicks, CTR, sessions, newsletter conversions, verification freshness.
Actual data only.

## Limitations
Keyword evidence is catalog-based; GSC/Bing query data not yet available locally.
Titles avoid year claims. Production approval required before deploy.
