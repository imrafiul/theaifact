# Phase 3 Stage 05: Product Depth and Existing Feature Improvements

Date: 12 December 2026. Local implementation and isolated testing only.
No production change, push, deployment, database change or paid service.
Monetization and auto-publish remain disabled. Vercel Hobby retained.

## Feature inventory

| Feature | Status | Notes |
| --- | --- | --- |
| Directory search, category, free and commercial filters | Improve, done locally | Card filter and sorting were missing; added below |
| Tool review pages (673) | Improve, done locally | Decision section was a 10-page pilot; extended to all tools below |
| Curated compare pages | Complete | Static pairs and triples with fact table, verdict, FAQs |
| Compare picker | Broken, fixed locally | Offered any tools but static export only prerenders curated pairs, so arbitrary picks would 404; now routes to shareable custom compare |
| Custom comparison | Missing, added locally | Noindex /compare/custom/?a=&b=&c= for any two or three tools |
| Alternatives pages | Complete | Per tool, canonical tags fixed in Stage 01 |
| Free-by-job pages | Complete | Per job, canonical tags fixed in Stage 01 |
| Best-for guides | Complete | Five audience guides |
| $0 Stack Builder | Improve, done locally | Empty slot produced a broken total line; $0 now claimed only for a complete all-free stack, unclear commercial rights warned |
| Tool Finder Quiz | Broken, fixed locally | Sell answer only removed banned tools, so unclear commercial rights could pass as safe; now only clear yes or yes-caveat free commercial tools pass, FAQ corrected |
| Price changes feed | Complete | Verified history only: 12 records in data/meta.json, rendered at /price-changes/; per-tool fact-change history on 34 review pages. No fictional history generated |
| New tools and Top 5 | Complete | Monthly lists from catalog data |
| Newsletter signup | Complete | Stage 02 double opt-in live; not changed here |
| Tool submission and admin review | Complete | Turnstile, rate limits, review history; not changed here |
| Saved shortlist | Missing, added locally | Save button on tool cards, browser localStorage only, max 20; no dedicated shortlist page yet |
| Affiliate, ads, sponsored | Incomplete by decision | Stage 04 readiness only, all disabled on Vercel Hobby |

## Improvements implemented locally

1. Review decision section for all 673 tools, extending the Stage 01
   Should You Pay pilot. Built by reviewDecision() in lib/product.js
   from verified fields only: who should use it (bestFor), who should
   avoid paying (free limit, or no free plan warning), free versus
   paid (freeShort, paidLabel), limits and hidden costs (catchText),
   card required (null shown as Not stated, 11 tools), commercial use
   (commLabel, unclear rights never presented as permission), official
   pricing evidence link, alternatives link, facts checked date.
   Field completeness checked across all 673 tools before wiring in:
   freeShort, paidLabel, commLabel, catchText, bestFor, officialUrl
   and lastChecked are present for every tool. No hands-on testing or
   unsupported claim is fabricated.
2. Directory filters and sorting: directoryFilter() in lib/product.js
   now powers DirectoryBrowser. Added No card required filter (only a
   confirmed cardRequired false passes; the 11 unknown tools are
   excluded, never assumed no-card) and sorting by name, cheapest
   paid plan and recently checked. All filtering is client side, so
   no new indexable filter combinations are created.
3. Quiz sell hard filter, Stack Builder $0 correctness, shareable
   custom comparison and saved shortlist, as in the earlier Stage 05
   local work.
4. Internal linking check: all alternative links in the catalog
   resolve to real tool slugs (0 broken); 36 tools have an empty
   alternatives list but still link to their /alternatives/<slug>/
   page from the review decision section and alternatives block.
   Homepage links to directory, compare, guides, free-by-job, quiz,
   stack builder, new tools, top 5 and price changes verified in code.
5. Pricing history display verified, not rebuilt: /price-changes/
   renders the 12 verified records; review pages render per-tool
   fact-change history where records exist (34 tools).

## Screenshots

After screenshots captured locally from the offline build with
Playwright: docs/stage05-review-after.png (Cursor review with the new
decision section) and docs/stage05-directory-after.png (directory
with card filter and sort controls). Before screenshots were not
captured in the earlier local session, so no before images are
claimed; the before state is described in the inventory table.

## Tests

- scripts/product.test.mjs: 7 of 7 pass (quiz sell and budget hard
  filters, stack $0 correctness including empty slots, compare path
  validation, shortlist parse and toggle, review decision unknown
  handling, directory no-card filter and sorting).
- scripts/public-forms.test.mjs plus scripts/qa-validate.test.mjs:
  58 of 58 pass.
- Offline build succeeds. Sitemap still exactly 1,403 URLs; custom
  compare is noindex and absent from the sitemap. Decision section
  verified in built HTML for pilot and non-pilot tools.
- Catalog preserved: 673 tools, no catalog data file changed by
  Stage 05, no em dash in changed files.

## Limitations

- Shortlist has no dedicated page yet; saved state shows on cards.
- Custom comparison is client rendered and noindex by design.
- Strict quiz sell filter may return zero matches in some categories;
  the empty state explains this.
- 36 tools have no curated alternatives list; their alternatives
  page still exists and is linked.
- Before screenshots not captured (see above).

## Production release plan

1. Verified backup before deploy (existing backup workflow).
2. Push exactly the Stage 05 files listed in the handover, nothing
   else from the dirty working clone. Note app/[reviewSlug]/page.jsx
   and components/DirectoryBrowser.jsx diffs against the clone base
   also contain earlier already-deployed Stage 01 and canonical work
   because the clone lags production; push current file contents,
   which include that work, and do not revert them.
3. Vercel deploy, then verify live: decision section on a pilot and
   a non-pilot review, directory no-card filter count, sorting,
   quiz sell results, stack empty slot wording, custom compare for
   a non-curated pair, shortlist persistence, mobile rendering.
4. Confirm sitemap stays 1,403, www canonicals unchanged, indexing
   P0 and content pilot monitoring continue.
5. Rollback: revert the Stage 05 commit; no database change is
   involved, so rollback is code only.
