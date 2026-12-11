# Phase 2 Task 11: Google Indexing Recovery

Date: 11 December 2026. Read-only diagnostics only. No production SEO change made.

## GSC evidence (11 December 2026)

- Property https://theaifact.com/, indexing data last updated 7 December 2026.
- Indexed: 1. Not indexed: 98 (96 Page with redirect, 2 Crawled currently not indexed).
- Sitemap /sitemap.xml submitted 2 December, last read 6 December, Success, 1,045 discovered pages. Live sitemap now 1,403 URLs.
- Crawl stats last updated 9 December: 1,156 requests, average response 44 ms, host no problems, 100 percent of responses Moved permanently (301), 97 percent discovery.

## Root cause (verified)

Sitemap URLs use the apex host https://theaifact.com/, and robots.txt points to the apex sitemap. The apex returns 301 to www. Every sitemap URL therefore redirects, matching the 96 redirect pages and 100 percent 301 crawl responses. Google is being told the canonical host is apex while the server insists on www.

## Recovery plan (needs separate production approval)

1. Choose one canonical host. Recommended: www, matching current serving. Update sitemap generation, canonical tags, robots.txt sitemap line and internal absolute URLs to https://www.theaifact.com/.
   Alternative: make apex primary in Vercel domain settings and redirect www to apex, keeping current sitemap.
2. Verify representative URLs return 200 with self-referencing canonical, no redirect chain.
3. Resubmit sitemap in GSC after deployment, request indexing for homepage and a small set of key pages only. No bulk indexing exploits, no paid services, no Indexing API misuse.
4. Monitor at 7, 14 and 28 days: indexed count, redirect reason count, discovered pages against 1,403, crawl response mix.
5. Content quality follow-up after host fix: review crawled-not-indexed pages and thin alternatives pages with evidence.

Task 10 closed without production deployment: documentation and plans only, plus a local stale-test-fixture correction (public-forms tests 53 of 53 pass after adding Turnstile expectations). No Phase 3.
