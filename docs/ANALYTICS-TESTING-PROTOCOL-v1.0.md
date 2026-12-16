# TheAIFact.com — Muse Analytics Testing Protocol v1.0

**Date:** 16 December 2026 (Asia/Dhaka)  
**Status:** Proposed standing operating instruction; not deployed  
**Scope:** TheAIFact.com only — website, admin, previews, frontend, Supabase, automated tests, release verification and analytics.  
**Instruction to Muse/Codex:** Read and follow this protocol before every TheAIFact browser visit, development test, deployment smoke test or automated monitoring run. It supplements the project's existing instructions; do not replace them without approval.

## 1. Objective and non-negotiable rules

Protect genuine audience analytics from contamination by project-owned automated and manual QA. Keep all legitimate production visitors measurable under the site's existing analytics and privacy settings. Distinguish audience traffic, vendor traffic, known internal QA, verified crawlers and unresolved suspicious activity.

- Never disable GA4 sitewide, change the existing production Measurement ID, introduce geographic restrictions or exclude any country.
- Do not classify users as bots solely from country, city, Chrome, Linux, Macintosh, screen resolution, Direct Traffic, engagement time or a landing page.
- Do not block real users, submissions, ChatGPT referrals, tool owners or verified search crawlers based on these audit signals.
- Do not activate permanent GA4 data filters, modify tracking, deploy code, touch security controls or change production data without explicit authorization.
- Do not circumvent existing privacy choices, publish test credentials, send personal information or tokens to analytics, or fabricate engagement, page views, clicks or conversions.
- Never treat lower traffic as proof of successful isolation. Prove that QA is separated and normal tracking still works.

## 2. Evidence that triggered this protocol

Baseline audit: GA4 exports, 18 November–15 December 2026 (28 days). Confirm the GA reporting timezone before future comparisons.

| Observation | Baseline |
|---|---:|
| Total users | 277 |
| Sessions | 468 |
| Page views | 783 |
| Events | 2,366 |
| Engaged sessions | 287 (61.3%) |
| Direct sessions | 414 (88.5%) |
| Submit-a-tool landing sessions | 315 |
| Direct sessions landing on submit-a-tool | 314 |
| Google organic sessions | 5 |
| ChatGPT-attributed sessions | 36, including 2 admin landings |
| 1280×900 / US / Macintosh profile | 79 active users; 7.15 sec average engagement per active user |
| Singapore submit-a-tool landings | 63 sessions; 3.4 sec average engagement per session |
| Observed hostname | www.theaifact.com |

A shared fingerprint is not an individual identity. Counts across multiple dimensions can overlap or differ slightly from headline totals. These are suspicious patterns, not proof of bots or Muse ownership. Tool vendors may be genuine visitors. The precise share of project-owned traffic remains unknown without test history and server/database evidence. Preserve historical data; identify this period as a potentially contaminated baseline rather than verified human traffic.

A confirmation-token query parameter was observed in a GA4 export. Do not reproduce its value.

## 3. Mandatory preflight before every task

1. Record task purpose, target environment (local/staging/production), expected pages and actions, QA run ID, runner, and UTC start time with Asia/Dhaka display time.
2. Prefer local/staging for QA, including browser, tool search, filters, comparisons, admin, newsletter and forms.
3. Inspect the current repository/configuration read-only. Locate GA4/GTM browser tags, first-party analytics proxies, server or Measurement Protocol senders, tracking initialization, SPA navigation events and monitoring jobs. Do not assume the stack.
4. Identify the production analytics destination and the separate QA destination, if any. Do not create or change properties without authorization.
5. Decide and verify how this QA context will be isolated before opening production pages.
6. If reliable isolation is unavailable, use staging or source/read-only HTTP diagnostics that do not execute browser analytics. If insufficient, report the blocker and request approval for a minimal explicitly logged live check.

## 4. Default testing matrix

| Task | Default execution | Production GA4 treatment |
|---|---|---|
| Code review, build, unit tests | Local/CI | No browser analytics |
| Responsive, visual and functional UI QA | Local/staging | No production GA events |
| Catalog import, backup, health | Backend/CLI | No artificial frontend traffic |
| SEO availability, status, sitemap | Read-only HTTP; restrained rate | No browser analytics; verify server-side senders |
| Tool submission, newsletter | Staging/sandbox with synthetic records | No live writes or GA events |
| Tag and event-schema verification | Separate QA analytics property | QA-only destination |
| Necessary production visual smoke test | Isolated QA browser | Prevent collection from this QA context only |
| Necessary live measurement validation | Explicitly approved minimal controlled test | Label and reconcile; not organic growth |

Do not automate clicks on ads, third-party promotional links or real conversion endpoints unnecessarily. Avoid repeated reloads where a static check suffices.

## 5. QA isolation — preferred order

### Mode A — Staging or dedicated QA analytics (default)
Use local/staging builds with production analytics disabled for ordinary functional QA. For measurement QA, route events exclusively to a dedicated QA GA4 property (not merely another stream in the same production property), after approval. Do not send a test event to both destinations. Use anonymized synthetic fixtures.

### Mode B — Test-runner-only collection isolation
For necessary live browsing, use a dedicated disposable QA browser context. Configure the authorized test runner to prevent outbound analytics collection from that QA context only. Inspect the actual measurement destinations first and cover applicable production GA collection paths, including any first-party proxy and server-side events generated by the test. Do not globally block application endpoints or change firewall, tag-manager, public browser or sitewide settings.

Verify through browser network evidence and applicable controlled backend telemetry before the full QA run. Browser request blocking alone does not prove backend events are isolated. If interception/verification is unavailable, do not claim zero production events: fall back to A or obtain approval for a minimal logged live test. Close the QA context after the run, without copying QA settings into normal browser profiles.

### Mode C — Dedicated developer tagging (explicit approval required)
If live measurement testing is necessary, propose a privileged QA-only mode with short-lived authenticated or signed authorization and explicit test context. Do not activate it through a public URL flag alone, an untrusted header, broad cookie, device profile, or country. Never put authorization tokens in URLs or analytics payloads. Prevent cache leakage and verify clean browser behavior.

Prefer an independent QA property over permanent filtering. If a GA4 Developer Traffic filter is needed, propose it in **Testing** state first. Enable debug mode only in the authorized developer context and inspect the test-filter dimension after processing (allow approximately 24–36 hours or observed reporting delay). Debug mode alone does not guarantee exclusion from standard reports.

Never activate an exclusion filter until the owner has explicitly approved the evidence. Active exclusions permanently discard affected future data; they cannot repair historical analytics. If activation is not approved, keep raw data and use report filters/segments for analysis. Do not exclude shared cloud IP ranges, public browsers or geographic areas. A UTM tag or custom QA parameter is a label, not automatic exclusion.

## 6. TheAIFact-specific safeguards

- **/submit-a-tool:** Test UI on staging and use an authorized sandbox/mock or separate test database. Confirm validation and success callbacks. Never create artificial tool records, spam a live form, send real confirmation emails or inflate submission metrics. A production submission test needs explicit permission and documented cleanup.
- **/admin:** Avoid unnecessary live admin visits. Do not assume every admin landing is Muse activity unless the visit is reconciled to authorized test history. Separate admin testing from audience reporting.
- **Supabase:** Use local/staging fixtures for submit-tool, newsletter-signup, moderation and database writes. Use read-only aggregates for production checks. Avoid service-role keys, private contact details and session/confirmation tokens in evidence.
- **/confirm:** A token was collected in GA4. Request a separate authorized investigation of expiry, prior exposure and use. Redact the secret from future reports; propose web-stream data redaction for the token query key with a fake test value. Audit page-location, referrer and server-side payloads. Client-side redaction does not erase existing data or necessarily cover Measurement Protocol. Do not modify production settings without approval.
- **Catalog and releases:** Run schema, sitemap, feed and indexing validation without unnecessary live browser loops. Limit and log production smoke checks. Protect GA4, Search Console, Bing, SEO tags, site features and database integrity.
- **Scheduled jobs and monitors:** Identify browser-based checks. Prefer restrained HTTP/health checks where suitable; use isolated browser execution when necessary. Do not alter schedules without authority.

## 7. Mandatory QA evidence and run log

Store one durable entry per run alongside the authorized project test artifacts/status record. Do not include secrets, private IDs or full query strings.

| Field | Requirement |
|---|---|
| run_id | theaifact-qa-YYYYMMDD-001 or unique equivalent |
| actor | Muse / Codex / owner testing / CI / monitoring |
| started_at_utc / ended_at_utc | ISO 8601 |
| display_timezone | Asia/Dhaka |
| environment | local/staging/production |
| purpose | functional QA, release verification, analytics validation |
| pages | sanitized path list |
| isolation_mode | A/B/C |
| analytics_destination | QA label or production label; never secret |
| collection_evidence | sanitized network and applicable backend evidence |
| qa_events_observed / production_hits_observed | measured counts or UNKNOWN |
| production_changes | none or separately approved change ID |
| result | PASS / FAIL / BLOCKED / PARTIAL |
| follow_up | mitigation and remaining uncertainty |

Do not mark a run PASS when the relevant collection path cannot be observed. If a production hit occurred, preserve evidence, flag the affected time window and notify the owner; never quietly erase evidence or claim historical Muse visits are known when run records are missing.

## 8. Acceptance tests before declaring this protocol active

| Test | Required result |
|---|---|
| Local/staging navigation | No production GA4 collection |
| QA event-generation | QA destination receives expected events; no production duplication |
| Authorized production QA browser | Zero observed production analytics hits from the isolated context across identified senders; limitations documented |
| Ordinary representative clean browser | Existing production tag and normal authorized tracking work |
| Mobile/desktop and privacy behavior | Existing behavior preserved; no new regional/device restrictions |
| SPA navigation, if applicable | No duplicate page_view; QA isolation persists across routes |
| Tool submission | Sandbox only; success matches approved event schema |
| Confirmation token | Dummy query value absent from intended GA payload after approved redaction; normal confirmation works |
| Leak check | Ordinary browser has no QA marker, isolation or cache contamination |
| Rollback | Only authorized QA-specific changes revert; normal GA4 preserved |

Log any approved controlled live measurement visit separately so it is not presented as organic growth. Do not generate unnecessary fake conversions. If unintended collection or a production write occurs, stop further live QA, preserve sanitized evidence, report the incident and move to staging. Approved changes require a reversible plan and before/after evidence.

## 9. Seven-day clean-traffic observation plan

Start only after isolation is implemented and acceptance tests are proven. This document does not schedule or start monitoring.

For seven complete days in the confirmed GA reporting timezone, with corresponding Asia/Dhaka dates:

1. Record sessions, users, engaged sessions, views and source/medium by date.
2. Monitor submit-a-tool landing sessions, country/device/browser/resolution patterns, hourly distribution and actual successful submissions.
3. Reconcile logged Muse/Codex/CI runs with analytics windows; retain unresolved traffic for investigation.
4. Compare Search Console and Bing clicks and pages, allowing for metric definitions and processing delays.
5. Compare available hosting/CDN logs and Supabase submission timestamps, outcomes and status codes; raw requests are not human sessions.
6. Preserve raw GA4 data and build a separate analytical view: known internal QA, known controlled measurement tests, plausible genuine audience, tool-vendor traffic, suspected automation and unresolved traffic. Label evidence confidence; do not subtract overlapping groups twice.
7. On Day 7, compare daily rates with the historical baseline. Document change, confidence, exclusions and unknowns. A specific percentage reduction is not required; accurate evidence is the objective.

Daily report columns: date, sessions, Google organic, AI referral, direct, submit-page landing sessions, successful submissions, QA runs, verified QA hits, suspicious patterns, data-quality notes.

## 10. Implementation handoff — instruction to Muse

Begin in **read-only discovery** and return:
- Current analytics architecture and destinations, excluding credentials.
- Existing jobs/workflows that can trigger production hits and any relevant historical run logs.
- A QA isolation design suited to the actual application and runner.
- Minimal file/configuration change list, risk assessment, acceptance tests and rollback plan.
- Separate proposal for the token exposure.
- Any steps requiring owner approval.

Do not claim this protocol is active until authorized implementation, acceptance tests and recorded proof are complete. Update the project current-status record only when authorized. Do not independently enable Active GA4 filters, delete analytics data, submit fake live forms, alter real visitor analytics or deploy production changes.

**Owner-facing acceptance:** Normal users remain measurable, project QA is isolated when technically possible and always auditable, and unverified automation is honestly reported, never silently removed.

## Official references

- Google Analytics Help — Data filters: https://support.google.com/analytics/answer/13296761
- Google Analytics Help — Filter developer traffic: https://support.google.com/analytics/answer/13296662
- Google Analytics Help — Filter internal traffic: https://support.google.com/analytics/answer/10104470
- Google Analytics Help — Data redaction: https://support.google.com/analytics/answer/13544947
- Google Analytics Help — Known bot traffic exclusion: https://support.google.com/analytics/answer/9888366
- Google Analytics Help — Direct traffic: https://support.google.com/analytics/answer/15258820

## Version history
- v1.0 (2026-12-16): Drafted from the owner's GA4 audit; defines QA isolation, production safety, evidence, acceptance tests and observation. No production change was made by creating this document.
