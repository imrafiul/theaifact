# Phase 5: Audience and Retention

Local implementation and isolated testing only. No production change,
push, database change, campaign sending or paid service. Checked
12 December 2026.

## Implemented

1. Saved tools and watchlist: `/saved/` page (noindex, excluded from
   sitemap), account-free localStorage reusing the existing shortlist
   key and logic. Saved comparisons (up to 10, 2 to 3 tools) linking
   to the shareable custom compare page, Stack Builder link, remove
   controls. Nav gains a Saved link.
2. Intelligent alerts: opt-in preference model (enabled flag, tracked
   fields, saved slugs) stored locally. Alert matcher consumes
   catalog-growth pricing-detector results and only matches confirmed
   official-source changes on opted-in fields and tools. Source
   failures and unconfirmed changes never alert. Matched alerts are
   marked pending editorial approval. Nothing is sent.
3. Newsletter and audience growth: footer placement added sitewide
   plus inline placement on the saved page, reusing the existing
   Brevo-backed NewsletterBox with Turnstile, no popups. Topic
   preferences model (new tools, pricing changes, free-plan changes,
   commercial use, API costs) stored locally. Weekly digest generator
   extends the catalog-growth draft: verified tools and confirmed
   changes only, draft pending editorial approval, 250/day sending
   budget recorded, safeguards listed (double opt-in, unsubscribe,
   suppression check, editorial approval).
4. Personalized discovery: recommendations from saved-tool categories
   plus explicitly selected interests and budget, each with reasons
   citing verified fields (free plan, confirmed no-card, commercial
   status). Local only, no tracking inputs.
5. Retention analytics: GA4 event name definitions only (watchlist
   add/remove, saved comparison open, stack save, alert opt-in,
   newsletter signup, interactive tool use, recommendation click),
   fired through window.gtag with no personal data. Dashboard
   aggregator computes returning visitor and newsletter conversion
   rates only from actual measured inputs; missing inputs stay null,
   never estimated or fabricated.

Pure logic lives in `lib/audience.js`; UI in
`components/AudienceClient.jsx` and `app/saved/page.jsx`.

## Tests and build

- `scripts/audience.test.mjs`: 5 tests, one per task, all pass.
- Combined with product and interactive-tools suites: 16 pass, 0 fail.
- Offline build succeeds; `/saved/` prerendered static with noindex;
  sitemap unchanged at 1,407 URLs and contains no `/saved/` entry.
- Screenshots not captured: Playwright Chromium binary missing in
  this VM (same limitation as Phase 4).

## Privacy safeguards

- Watchlist, comparisons, alert and topic preferences and interests
  stay in the visitor browser localStorage. No account, no server
  copy, no personal data in analytics events.
- Subscriber data handling unchanged: Brevo double opt-in,
  unsubscribe and suppression from Phase 3 Stage 02.
- Alerts and digests require editorial approval before any sending;
  auto-publish and monetization remain disabled.

## Resource requirements

No new services. Brevo Free 250/day budget unchanged. localStorage
only on the client. GA4 existing property.

## Limitations

- Alert and topic preferences are local until a production step wires
  them to subscriber records with consent; no alert emails are sent.
- Retention dashboard needs real GA4/Brevo exports as inputs; it
  shows nulls until then.
- Footer newsletter placement adds the form to every page; verify
  mobile layout and Turnstile rendering at deploy time.

## Production activation plan

1. Verified backup before push.
2. Push exact file list below; Vercel deploy.
3. Verify `/saved/` live with noindex, sitemap still 1,407, footer
   form and Turnstile on desktop and mobile, watchlist persistence,
   recommendations, GA4 events firing with no personal data.
4. Later, with separate approval: persist alert/topic preferences
   against confirmed subscribers and enable alert sending within the
   250/day budget.
5. Rollback: revert the single commit; no database change involved.

## Exact push file list

```
lib/audience.js
components/AudienceClient.jsx
app/saved/page.jsx
app/layout.jsx
scripts/audience.test.mjs
docs/PHASE-5-AUDIENCE-RETENTION.md
```

Note: app/layout.jsx in this clone may also carry earlier deployed
changes; push current file content, do not revert.
