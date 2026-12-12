# Phase 6 Authority and Organic Growth

Local research and implementation only. No production change, push,
deployment, paid service, outreach or invented metric. Checked
12 December 2026.

## Indexing baseline (known evidence)

- Apex property old data (7 December 2026): 1 indexed, 98 not indexed
  (96 page with redirect, 2 crawled currently not indexed).
- www property: sitemap Success, 1,407 discovered after 12 December
  resubmission; indexing counts still processing at the 24h checkpoint.
- Checkpoints continue: 72h, 7d, 14d, 28d. No canonical or sitemap
  audit repeated; that work is complete.

## Internal linking audit (scripts/growth-audit.mjs)

Modelled from catalog structure: directory links every review, each
review links its alternatives page and listed alternative reviews.

- 673 review pages, 673 alternatives pages, 1,772 alternative edges.
- Orphan reviews: 0. Weak reviews (directory link only): 363.
- Empty alternatives lists: 36. Average inbound links 3.63, max 55.
- Finding: long-tail tools depend on the directory alone. Category and
  interactive-tool contextual links are the safe strengthening path.

Local improvement implemented: every review decision section now links
the Commercial Use Checker, Subscription Calculator and Alternative
Finder, and carries WebPage plus BreadcrumbList JSON-LD with no ratings
or invented facts. Build verified, sitemap unchanged at 1,407.

## Content optimization queue

Scored by staleness, missing logo or website, unknown commercial use,
card not stated, thin catch text and empty alternatives. Distribution:
score 7: 3 tools, 6: 18, 5: 4, 4: 126, 3: 33, 2: 385, 1: 10, 0: 94.

Next 20-page batch prepared locally in docs/phase6-next20-batch.json
(blogseo, clousd, uscale, aera, arcdemo, autx, earmark, fayna, gomind,
hicreator, holr, localhero-ai, mareel-ai, mimiczip, rootkey-mcp,
scichat-ai, storylink, wick, willow, wondering). Each needs official
source re-verification before any fact changes. Nothing published.
The 10-page Should You Pay pilot decision section already runs on all
reviews from verified fields; no fabricated testing anywhere.

## Keyword intelligence framework

Intent clusters mapped to existing URLs in lib/growth.js
(KEYWORD_CLUSTERS): discovery to directory and free-by-job, decision
to checker and calculators, comparison to alternative finder,
retention to price changes, profession guides to best-for pages.
Volume is null (unknown) for every cluster; no measured GSC or Bing
query data was available locally, so no metric is estimated.
Cannibalization rule: one intent cluster owns one URL; new pages only
where measured demand exists and no existing URL serves the intent.
Shared URLs serve related decision intents and are listed by
cannibalizationCheck for review at each checkpoint.

## Topical clusters

Priority order by existing assets and user value: free AI tools,
no-card tools, commercial-use permissions, pricing comparisons,
alternatives, API costs, profession guides, subscription savings.
Each cluster already has a hub page; growth is depth and internal
links, not new thin pages.

## Brand authority and backlinks (strategy only, no outreach)

Linkable assets from verified catalog data: annual free-plan
intelligence report (482 free, 191 no free, 49 commercial blocked at
last baseline), commercial-use research (unknown never approval),
pricing-change feed, interactive calculators. Digital PR only with
original data, relevant publications, no paid links, no bulk outreach,
no fake reviews. Execution needs separate approval.

## AI search visibility checklist

- Structured data: added WebPage and BreadcrumbList JSON-LD locally;
  no aggregate ratings, no invented offers.
- Factual clarity: quick answer, checked date and official evidence
  link already on every review.
- Source attribution: official pricing page linked per tool.
- Crawlability: www canonicals, 1,407 sitemap URLs, robots unchanged.
- No unsupported AI ranking claims; measure AI referrals in GA4 only
  where actually recorded.

## Organic growth dashboard and KPIs

growthDashboard in lib/growth.js aggregates actual inputs only;
missing metrics stay null, CTR computed only from measured clicks and
impressions. Baseline: 1,407 discovered, apex 1 indexed (old data),
www counts pending. KPIs per checkpoint: indexed pages, impressions,
clicks, ranking keywords from GSC, organic sessions, tool usage
events, newsletter conversions, referring domains, AI referrals.

30 days: checkpoints, deploy approved internal-link and JSON-LD
change, optimize next 20 batch after re-verification, weekly digest
drafts. 60 days: second batch, free-plan research report, keyword
refresh from measured queries. 90 days: commercial-use research
asset, cluster depth only on measured demand, retention review.

## Tests

- scripts/growth.test.mjs 5/5 (link audit, queue, no invented volume,
  dashboard nulls, JSON-LD without ratings).
- Combined with product, interactive-tools and audience suites:
  21 pass, 0 fail.
- Offline build succeeds; built sitemap exactly 1,407 URLs; JSON-LD
  and contextual links verified in built review HTML.

## Limitations

No live GSC or Bing query export available locally, so keyword volume
and ranking data are unknown, not estimated. Link audit models catalog
structure, not a full crawl. Screenshots not captured (Playwright
Chromium missing in VM). Next-20 batch facts not yet re-verified.

## Deployment plan (needs consolidated production approval)

1. Verified backup before push.
2. Push exact file list below, Vercel deploy.
3. Verify review JSON-LD, contextual links, sitemap 1,407, mobile.
4. Continue 72h/7d/14d/28d checkpoints unchanged.
5. Rollback: revert the single commit; no database change involved.

## Exact push file list

```
lib/growth.js
scripts/growth-audit.mjs
scripts/growth.test.mjs
app/[reviewSlug]/page.jsx
docs/PHASE-6-AUTHORITY-ORGANIC-GROWTH.md
docs/phase6-next20-batch.json
```

Note: app/[reviewSlug]/page.jsx in this clone may also carry earlier
deployed changes; push current file content, do not revert.

## Phase 6 completion addendum (12 December 2026)

### 20-page batch verification
All 20 tools rechecked against official pricing or listing pages on 12 December 2026. Exact manifest: docs/phase6-next20-manifest.json. Result: 19 of 20 paid labels confirmed unchanged; 1 change proposed (hicreator paidLabel Plus $59/mo to Light $19/mo, the cheapest paid plan on the official pricing page). Free, card and commercial fields confirmed as recorded; commercial use remains unknown for all 20 and stays unknown. Mareel AI pricing page returned no readable text, recorded as source failure, no change. Website and logo remain null for all 20 (initials fallback); decision section is already live for all tools, so no content publish is needed beyond the one manifest field change, which needs catalog approval before production.

### Baselines (12 December 2026)
- GSC www: sitemap Success, 1,407 discovered, indexing report still processing at 24h checkpoint, no manual action or security issues.
- GSC apex (old data): 1 indexed, 98 not indexed.
- Bing: unknown, no data recorded locally.
- GA4: unknown locally, no export available in this workspace.
- Subscribers: 2 confirmed. Catalog: 673 tools, 473 logos, 12 price-history records.

### Weekly content optimization workflow (proposal, cron not created here)
Weekly, Monday 11:30 Asia/Dhaka, report-only: take next 20 from growth queue, reverify against official sources, produce exact manifest, request consolidated approval, never auto-publish. Cron body proposal: "theaifact weekly content optimization: run growth audit, pick next 20 weak pages, verify free/paid/card/commercial/website/logo against official sources, write manifest with source and date, unknown stays unknown, report for approval. No production changes, no paid tools."

### Gaps and deferred
- Keyword volume, Bing and GA4 baselines unavailable locally.
- 363 weak-linked reviews, 36 empty alternatives lists, 200 logo fallbacks remain.
- Backlink, topical and AI search strategies are queues, not outcomes.
- Next-20 website/logo metadata still missing.

### Phase 7
DEFERRED. Revenue readiness complete (Phase 3 Stage 04), activation pending sufficient traffic and explicit approval. Vercel Hobby unchanged, affiliate, ads, sponsored, payments and auto-publish disabled.
