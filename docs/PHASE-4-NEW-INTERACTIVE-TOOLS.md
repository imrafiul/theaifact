# Phase 4: New Interactive Tools

Local implementation and isolated testing only. No production change, push,
deployment, paid service or API call. Checked 12 December 2026.

## Tools built

1. `/commercial-use-checker/` Search and filter all 673 catalog tools by
   commercial-use status and category. Statuses: permitted on free plan
   (62 tools), restricted (yes-caveat 45 plus paid-only 16), not permitted
   on free (49), unknown (501). Unknown is labelled "Unknown, not verified.
   Do not assume permission" and is never treated as approval. Each result
   shows the verified commLabel, checked date and official source link.
2. `/subscription-cost-calculator/` Multiple tools, seats per tool, free or
   paid plan per row. Monthly and annual totals, per-tool lines with the
   verified paid label, and potential savings from switching paid rows that
   have a free plan to free. Annual is 12 x monthly; annual billing
   discounts are not verified per tool and are not assumed. Links to the
   existing $0 Stack Builder instead of duplicating it.
3. `/api-cost-calculator/` Input tokens, output tokens and requests per
   month, compared across 9 models. Prices per 1M tokens, standard tier,
   checked 2026-12-12 against official provider pages: OpenAI GPT-5.6 Luna
   $0.20/$1.20, Terra $2/$12, Sol $4/$20 (official page noted promotional
   pricing until 30 Nov 2026, flagged in UI); Anthropic Claude Haiku 4.5
   $1/$5, Sonnet 5 $2/$10, Opus 5 $5/$25; Google Gemini 2.5 Flash
   $0.30/$2.50, Gemini 3.8 Flash $0.75/$3.75 (rate reported to double
   1 Jan 2027, flagged in UI). Gemini 2.5 Pro is listed as not calculated
   because its pricing is tiered by prompt length. Batch, cache, audio,
   image and tool-call pricing are not modelled and are stated as such.
   Calculation is local in the browser; no API calls.
4. `/alternative-finder/` Filters: category, budget (free only, up to
   $10, up to $20), no card required (only confirmed false passes),
   commercial status, use-case keyword. Each result lists reasons drawn
   from verified fields only. Ranking uses free plan, commercial
   permission and card requirement; no monetisation input.

## Shared implementation

- Pure logic in `lib/interactive-tools.js`, client components in
  `components/InteractiveTools.jsx`, reusing catalog data and the existing
  design system (hero, search-row, card, btn classes).
- Each page is a static indexable landing page with title, description,
  www canonical (`https://www.theaifact.com/<slug>/`, verified in built
  HTML) and internal links to the other tools, Stack Builder and Compare.
  Nav Decide menu links added. No parameter combinations are generated;
  all filtering is client-side state.
- Analytics: GA4 event names only (commercial_use_checker_search,
  subscription_cost_calculator_use, api_cost_calculator_use,
  alternative_finder_use). No personal data, no query text sent.
- Accessibility: labelled inputs and selects, semantic cards and lists.

## Tests and build

- `scripts/interactive-tools.test.mjs`: 4 tests, one per tool, covering
  unknown never approval, seats/annual/savings math, API math plus
  unsupported marking plus source/date presence, finder filters and
  reasons. Combined with product tests: 11 pass, 0 fail.
- Offline build succeeds. All four routes prerender static.
- Sitemap grows by exactly 4: 1,403 to 1,407 URLs. This needs the
  production approval to accept the new count.
- No em dash in new files (grep verified).

## Screenshots

Not captured: Playwright is installed but its Chromium binary is not
present in this VM and downloading it was not attempted. Limitation
recorded; verify visually at production acceptance.

## Limitations

- Commercial status is plan-level from the catalog, not per-plan terms
  text; 501 of 673 tools are unknown, which the checker shows honestly.
- Subscription annual totals ignore unverified annual discounts and
  per-seat versus flat pricing differences beyond the verified paidNum.
- API pricing set is small and dated 2026-12-12; two entries carry
  recheck flags (Sol promotion end, Gemini Flash January rise).
- Finder use-case matching is keyword based on verified fields.

## Production release plan

1. Verified backup before push.
2. Push exact file list below, Vercel deploy.
3. Verify four pages live, canonicals, sitemap 1,407, mobile rendering,
   GA4 events firing with no personal data.
4. Resubmit sitemap in GSC only with approval; keep indexing monitoring.
5. Rollback: revert the single commit; no database change involved.

## Exact push file list

```
lib/interactive-tools.js
components/InteractiveTools.jsx
app/commercial-use-checker/page.jsx
app/subscription-cost-calculator/page.jsx
app/api-cost-calculator/page.jsx
app/alternative-finder/page.jsx
app/sitemap.js
app/layout.jsx
scripts/interactive-tools.test.mjs
docs/PHASE-4-NEW-INTERACTIVE-TOOLS.md
```

Note: app/layout.jsx and app/sitemap.js in this clone may also carry
earlier deployed changes; push current file content, do not revert.
