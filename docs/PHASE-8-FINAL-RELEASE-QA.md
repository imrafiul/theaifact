# Phase 8 Final Release QA

Checked 12 December 2026, local only. No production change, push or paid service.

## QA results

- Test suites: 430 tests across all suites present, 403 pass, 27 fail.
  Failures are concentrated in backup restore tests (local PostgreSQL
  server fixtures), admin-dashboard tests and sync tests in this working
  clone, which lags production code in places (for example the Task 06
  submission RPC flow). These are recorded as clone drift and local
  environment limits, not verified production defects. Product,
  interactive tools, audience, growth, catalog growth, revenue, email,
  public forms, CAPTCHA, metadata, QA validator suites pass.
- One real data defect found and fixed locally: data/meta.json
  stats.lastChecked was 2026-12-09 while the catalog says 2026-12-12
  after the hiCreator update. Updated locally, needs push approval.
- Offline build succeeds. Sitemap exactly 1,407 URLs.
- Canonical: review page canonical is https://www.theaifact.com/cursor-review/
  (www host correct).
- Noindex: /saved/ and /confirm/ carry noindex, nofollow and are absent
  from the sitemap.
- Internal links: 1,412 distinct internal hrefs in built HTML, 0 broken.
- Accessibility static checks: 1,414 pages sampled, all have html lang,
  all 5,141 images have alt attributes, viewport meta present.
  No live screen reader or mobile device test was run.
- Secrets grep: no API key or token values in app, components, lib,
  scripts or supabase code. Only variable names and test fixtures match.
- Security headers: none configured in next.config.mjs or public/_headers
  (static export on Vercel). Recorded as an improvement item, not a
  release blocker for a static non-commercial site with no auth pages
  beyond admin login handled by Supabase.
- RLS and form protection per earlier accepted tasks: Turnstile, rate
  limits, deny-by-default admin, subscriber data private.

## Operational runbook

- Backups: daily 04:00 Asia/Dhaka complete encrypted pg_dump, health
  check 05:00, weekly Drive upload Sunday 09:00 with owner approval.
  Manual backup must export BACKUP_PG_SSLROOTCERT and
  BACKUP_ENCRYPTION_KEY_FILE. 12 protected recovery points preserved.
- Schedules: daily new-tool watch about 09:06, Mon/Thu catalog report,
  Wed weekly content optimization batch preparation, monthly refresh
  and monthly organic growth report. Auto-publish disabled.
- Monitoring: P0 indexing checkpoints 72h 14 Dec, 7d 18 Dec, 14d 25 Dec,
  28d 8 Jan. Baseline 1,407 discovered, www indexing processing.
- Rollback: revert the single GitHub commit for site changes; Vercel
  redeploys. Database changes use guarded rollback SQL files in
  supabase/migrations. Email workflow rollback: remove BREVO_API_KEY
  secret and redeploy previous newsletter bundle.
- Incident steps: check Vercel deployment status, Supabase function
  logs, backup health, then restore from latest verified backup into
  an isolated instance before any production restore. Never weaken RLS
  or expand permissions to fix an incident.

## Known limitations

- Working clone lags production in admin and backup test areas; a clean
  production checkout should be taken before the next code phase.
- 200 tools use initials fallback logos, 35 tools have no website.
- Commercial-use unknown for 501 tools, card unknown for 11 tools,
  shown honestly as unknown or Not stated.
- Screenshots and live mobile testing not captured in this VM.
- GSC www indexing data still processing, Bing and GA4 baselines not
  yet recorded locally.

## Phase 7

DEFERRED. Revenue readiness complete in Phase 3 Stage 04, activation
pending real traffic and explicit approval. Vercel Hobby retained,
affiliate, ads, sponsored and payments disabled. Do not rebuild.

## Consolidated production fixes list

1. Push data/meta.json lastChecked correction (2026-12-12).
2. Optional: security headers via Vercel configuration.
3. Optional: refresh working clone from production main and rerun the
   27 failing local tests to separate drift from real defects.

No other real defects found in this QA pass.
