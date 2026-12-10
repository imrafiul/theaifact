# Phase 2 Task 08: Website and Logo Metadata Automation

Local implementation and isolated testing only. No production database
changes, imports, pushes or deployments were made for Task 08.

## Task 07 final record

- GitHub main commit: 50b48ceb0af3bb4ceae7a1ccfee627cb3192d5e0
- Vercel production deployment: PTU1NocpHLiPTmu9DDmYJvr366vV
- Pre-deployment backup: bkp-20261210-121932-cf40, Drive verified, isolated restore passed
- Post-deployment backup: bkp-20261210-131059-c39b, Drive verified, isolated restore passed with captcha_token_claims
- Browser acceptance: Turnstile widget rendered on the submit form and the homepage newsletter form, submit stayed disabled until verification, the user completed the real check and one synthetic submission was recorded in the database with one captcha claim, then the synthetic row was deleted
- Invalid token rejected with HTTP 400, unapproved OPTIONS origin rejected with HTTP 403
- Remaining verification gaps, not repeated: newsletter successful submission was not tested in production, mobile rendering was not checked because the cloud browser had no viewport control, and production global rate limits were not driven to 60 or 100 requests because that would consume real quota; both limits and HTTP 429 were verified in isolated tests

## Metadata inventory, 673 published tools

Read-only inspection of data/tools.json on 10 December 2026.

- website present: 494, missing: 179
- officialUrl present: 673, missing: 0. It is usually a pricing or evidence page, not the homepage: 450 point at a pricing path, only 86 at the site root
- logoUrl present: 0, missing: 673. Every card currently uses the deterministic initials fallback tile
- Duplicate website hosts: adobe.com, claude.com, devin.ai, huggingface.co, mistral.ai and topazlabs.com each appear twice, which is expected for sibling products from one vendor
- Existing valid metadata is preserved. Nothing was overwritten

## Discovery workflow

scripts/metadata-discovery.mjs, with scripts/metadata-discovery.test.mjs (5 of 5 pass).

- Homepage candidate: existing website first, otherwise the origin of officialUrl. The pricing or documentation URL itself is never recorded as the homepage
- Logo candidates: official homepage icon links, largest declared size first, then /favicon.ico
- SSRF protection: https only, no credentials in URLs, localhost and internal suffixes blocked, DNS resolved and every address checked against private, loopback, link-local, CGNAT and reserved ranges, redirects followed manually with the same checks on every hop, maximum 3 redirects
- Response caps: 512 KiB for HTML and for images, 10 second timeout
- Image validation by magic bytes: PNG with dimensions, JPEG, WebP, GIF with dimensions, ICO, and SVG with script and event-handler rejection
- Each candidate records homepage, homepage source, logo source URL, type, bytes, dimensions where available, SHA-256 for duplicate detection, and verification date
- No paid logo APIs, no invented websites or logos

## Logo management plan

- Prefer locally hosted optimized assets under public/logos/ where usage rights permit, recorded per tool in the manifest before any production step
- Preserve transparency and aspect ratio, fixed 44 by 44 tile with lazy loading already in ToolCard, so no layout shift
- Duplicate detection by SHA-256 in the manifest
- Deterministic initials fallback stays when no reliable logo exists

## Admin integration

A Metadata section was added to the admin dashboard locally. It previews
each candidate logo, homepage, status and verification date, with
Approve and Reject controls. Decisions are local state only in this
pilot. Nothing is written to the database or published. The workflow
plugs into submission review and catalog QA by reusing the same
candidate manifest shape for newly discovered tools.

## Isolated pilot, 20 tools

Exact candidate manifest: docs/task08-pilot-manifest.json
Before and after visual: docs/task08-before-after.png

- Candidate logo found and validated: 15 of 20
- No valid logo: 1 of 20, fallback initials retained
- Fetch failed: 4 of 20, including bot-protected homepages, recorded honestly with no invented logo
- Logo types: 12 PNG, 3 ICO
- Total candidate logo bytes: 410,232, average 27,348 bytes
- Storage estimate at pilot average for 673 tools: about 17.6 MB before optimization, less after resizing to tile size
- Performance: logos are lazy loaded in a fixed-size tile, and local hosting avoids third-party runtime requests

## Restrictions honoured

No paid services. No production changes. No catalog fact changes.
All tools, submissions, price history and recovery points preserved.
Separate production approval is required before any bulk update.
Task 09 not started.

## Full catalog preparation, 10 December 2026

All 673 tools processed with bounded concurrency of 5, one backoff
retry on fetch failure, and checkpoint recovery. The 20 pilot results
were reused, not repeated.

- Candidate validated logo: 483
- Fetch failed: 145
- Homepage unavailable: 34
- No valid logo: 11
- Unresolved total: 190, recorded in docs/task08-unresolved.json, initials fallback retained
- Missing website recovered as homepage candidate: 179 of 179, kept separate from officialUrl evidence
- Logo types: 318 PNG, 103 ICO, 54 SVG, 7 WebP, 1 JPEG
- Candidate logo bytes total: 8,115,969, about 7.7 MiB before optimization
- Unique logo checksums: 477, duplicates: 6, deduplicated by SHA-256
- Exact update manifest with old and new values: docs/task08-update-manifest.json, 514 tools
- Complete candidate manifest: docs/task08-full-manifest.json
- Bandwidth estimate: about 17 KB average per logo before optimization, lazy loaded, fixed tile, no third-party runtime requests after local hosting
- Isolated catalog QA: update manifest applied to a local catalog copy, validateCatalog returned 0 errors after allowing site-relative /logos/ paths in the validator
- Sync allowlist: only website and logoUrl fields in the update manifest are authorized for a future approved stage, no pricing, commercial-use or other fact fields
- Guarded rollback: restore oldWebsite and oldLogoUrl from the update manifest, remove added public/logos assets, redeploy previous commit, verify 673 tools and 12 price records
- No production updates, database changes, pushes or deployments made

Separate approval is requested for a limited production pilot before
any bulk publication. Task 09 not started.
