# Phase 2 Task 10: Growth and Email Readiness

Date: 11 December 2026. Local only. No production change, DNS change, email sending, migration, push or deployment.

## Implemented and tested (existing production)

- Newsletter form with Turnstile CAPTCHA, server validation, duplicate prevention, per-IP and per-email rate limits and global 100 per hour limit (Task 07).
- Subscriber data private: anonymous SELECT denied, admin-only access.
- GA4 G-TSTM8FKTDH and Vercel Analytics in layout.
- Daily new-tool watch and monthly refresh workflows with official-source verification.

## Proposed (needs production approval)

- Unsubscribe and suppression: signed unsubscribe link per subscriber, suppression table checked before any send, one-click List-Unsubscribe header.
- Weekly template: subject with week date, three sections (new tools, price changes, one free stack pick), plain-text alternative, physical sender identity, unsubscribe footer. No sending until a provider is approved.
- Free delivery options to evaluate at approval time: provider free tiers with verified limits checked on official pricing pages. No paid service, no activation in this task.
- DNS requirements prepared, not applied: SPF record authorising the chosen provider only, DKIM CNAME or TXT from provider, DMARC starting at p=none with aggregate reports, then quarantine, then reject after clean reports.

## KPIs

Organic sessions and indexed pages (GSC), tool page views, outbound official-site clicks, newsletter conversion rate per landing page, returning visitor share, price-change page views. Review weekly; no vanity targets invented.

## Deferred

Email sending, provider activation, DNS changes, premium packages, Phase 3.

Baseline preserved: 673 tools, 473 logos, 1,403 sitemap URLs, 12 price records, genuine submissions.

Task 11 Google Indexing Recovery is the mandatory next P0. Request separate production approval for Task 10 items.
