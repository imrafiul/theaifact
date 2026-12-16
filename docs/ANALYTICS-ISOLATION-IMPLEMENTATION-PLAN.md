# Analytics Isolation Implementation Plan (16 Dec 2026, read-only discovery)

Protocol adopted: docs/ANALYTICS-TESTING-PROTOCOL-v1.0.md. Not yet active. No production change, filter, or country exclusion made.

## Current architecture (verified in clone)
- GA4 hardcoded in app/layout.jsx: gtag.js, Measurement ID G-TSTM8FKTDH, plain config, no GTM, no consent mode code, no first-party proxy, no Measurement Protocol sender found.
- Vercel Analytics component in layout; data flow unconfirmed (dashboard enablement unverified).
- Custom events via window.gtag in lib/interactive-tools.js and lib/audience.js, event names only, no personal data.
- Admin settings store a GA4 ID copy in site_settings, unread by the site.
- /confirm page exists; token arrives by query string, so GA4 page_location can capture it. This matches the protocol token observation.

## Contamination sources
- Cloud browser QA visits to production (admin, submit-a-tool, review pages) execute GA4 and Vercel Analytics: likely main internal source, consistent with Direct, Macintosh 1280x900, Singapore patterns. Share unproven.
- Scheduled jobs: daily article publish and indexing checkpoints use browser or live HTTP checks; curl sitemap checks do not execute GA4. Backup and catalog jobs are backend, no frontend hits.
- Owner manual testing and vendor visits cannot be separated retroactively.

## Plan (needs approval per step)
1. Mode A default: local/staging QA, production analytics absent. No code change needed for local builds if GA tag is gated by environment; propose gating gtag and Vercel Analytics behind a build-time flag defaulting on in production, off locally. One file: app/layout.jsx.
2. Mode B: QA browser context with analytics domains blocked at runner level (googletagmanager, google-analytics, Vercel insights), verified by network evidence before live smoke tests. No site change.
3. Optional Mode C / QA GA4 property and Developer Traffic filter in Testing state: owner approval required, never Active without evidence review.
4. Token proposal: GA4 web-stream data redaction for the confirm token query key, tested with a dummy value; also strip token from URL client-side after read on /confirm (small code change, approval required). Investigate expiry and prior exposure separately; never reproduce the value.
5. QA run log: docs/qa-run-log.csv with protocol fields, one row per live run.

## Acceptance and rollback
Protocol section 8 tests. Rollback: revert layout flag commit; GA4 settings changes are reversible except Active filter discards, which stay unapproved. Seven-day observation starts only after acceptance passes.

## Approvals needed
Layout env gating deploy; GA4 redaction setting; optional QA property and Testing filter; confirm-page token strip.
