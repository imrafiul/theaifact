# Phase 2 Task 02: Catalog QA Validator Integration

Date: 9 December 2026

Status: local implementation and isolated testing complete. Production deployment remains blocked until Task 01 scheduled acceptance passes on the genuine 10 December 2026 backup and health-check runs and Task 02 receives separate deployment approval.

Task 01 manual recovery was accepted by the owner and was not repeated. Final Task 01 scheduled acceptance remains open.

## Scope completed

- Integrated the existing QA validator into the sync pipeline.
- Verified the current 558-tool approved baseline.
- Preserved exact-slug and exact-match approval controls.
- Implemented a data-only backup runner catalog alignment mechanism tied to the approved published catalog commit.
- Tested stale runner data, interrupted synchronization, checksum mismatches and invalid catalog records.
- No production database change, GitHub push, website deployment, catalog import or schedule change was made.
- Task 03 was not started.

## QA gate integration

`scripts/sync-lib/qa-validate.mjs` now exports `validateCatalog`, a full-catalog QA gate. It checks every record for:

- category whitelist membership;
- slug format and case;
- duplicate slugs, including case-insensitive duplicates;
- duplicate normalized names;
- official URL presence, validity, protocol, host and placeholder rules;
- website and logo URL validity when present;
- duplicate normalized official URLs;
- alternative references, including target existence, self-reference, duplicate alternatives, target name match and target category match;
- future added dates;
- em dash characters in any field.

`scripts/sync-from-supabase.mjs` runs this gate in offline, dry-run and validated modes. The existing build pipeline therefore inherits it without a separate build hook: `prebuild` runs validated sync and `build:offline` runs offline sync before `next build`.

Unauthorized catalog changes remain controlled by the existing sync validator and approval file:

- new slugs require exact `allowNewSlugs` entries;
- deletions require exact `allowDeleteSlugs` entries;
- unexplained fact changes require exact-match approval entries or a qualifying documented history entry;
- legacy string approval forms still authorize nothing.

The only QA warnings allowed in the approved baseline are the three documented legacy duplicate official URL groups, matched by exact normalized URL and exact slug set:

- `https://claude.com/pricing`: claude, claude-code.
- `https://devin.ai/pricing`: devin, windsurf.
- `https://huggingface.co/pricing`: hugging-face, huggingchat.

An expanded or changed duplicate group is an error again. No other QA error is downgraded.

## Approved baseline verification

Approved published commit: `bd3f8c523833361d0931ca488d6ad7bbbc19e36c`.

The scheduled backup runner catalog was checked read-only against the new manifest. It matches the approved commit and all three file checksums verified:

- `data/tools.json`: 1,449,257 bytes, SHA-256 `ae046a4a6a3bbdb2027cbc07b7d93d73889821b4be6b16e92819e26ace8436c7`.
- `data/meta.json`: 6,231 bytes, SHA-256 `191a8b7fb7f0c63120807da868f6a7431137a9c2ee5dc07ef8c139c784edfd68`.
- `data/sync-approvals.json`: 2,057 bytes, SHA-256 `ffcf68a8e8f1bdba68d104cdd69d77fd82fb367e8b7e98737e79d0363cd115d4`.

Parsed baseline summary:

- Tools: 558.
- Unique slugs: 558.
- With free access: 403.
- No free access: 155.
- Commercial blocked: 42.
- Sync approvals: empty.
- QA errors: 0.
- QA warnings: the 3 documented legacy duplicate official URL groups only.

The release worktree was initially stale at 494 tools and the read-only check correctly reported it. On 9 December 2026, before eventual deployment, the worktree was reconciled locally to the approved 558-tool baseline using the inert runner bundle. Previous files were preserved under `data/backups/runner-catalog-2026-12-09T04-07-17-517Z-1866/`, and the final check verifies all three approved checksums. The scheduled runner catalog was not rewritten.

## Backup runner catalog alignment mechanism

New manifest: `data/published-catalog-manifest.json`.

The manifest records:

- manifest version;
- repository `imrafiul/theaifact`;
- approved commit `bd3f8c523833361d0931ca488d6ad7bbbc19e36c`;
- exact byte size and SHA-256 for `tools.json`, `meta.json` and `sync-approvals.json`;
- expected tool, free, no-free and commercial-blocked counts;
- whether sync approvals must be empty.

New library: `scripts/sync-lib/runner-catalog.mjs`.

New command: `scripts/align-backup-runner-catalog.mjs`.

Supported modes:

- `--check`: read-only stale check against the manifest.
- `--bundle=<dir>`: align from an inert local bundle containing exactly the three JSON files.
- `--fetch-raw`: download only the three fixed JSON data files from the manifest repository and approved commit as inert bytes.

Safety properties:

- Only `tools.json`, `meta.json` and `sync-approvals.json` are read or written.
- Repository code is never executed. No checkout, dependency installation or build script is performed.
- Manifest parsing rejects bad commits, bad repositories, missing files, extra files and malformed checksums or expected counts.
- Source byte sizes and SHA-256 checksums are verified before replacement.
- Parsed source data must pass the full QA gate, meta statistics validation, unique slug validation, expected count validation and sync approval validation before any target file changes.
- A checksum mismatch or invalid record changes nothing.
- Alignment takes the existing sync lock so it cannot overlap a sync.
- Previous runner files and alignment state are preserved before replacement.
- A recovery journal is written before the first rename.
- Replacement files are staged in the target data directory, flushed, checksum verified and renamed atomically.
- Final runner files are verified against the manifest after replacement.
- An interrupted alignment leaves an incomplete journal. Check mode reports it as a failure. The next align run restores the preserved files first, marks the journal recovered, then proceeds.
- Alignment state records the approved commit, repository, file checksums, summary and alignment time in `.runner-catalog-alignment.json` in the target data directory.
- Backup validation was not weakened. The backup engine and health checker were not changed in Task 02.

Package scripts added:

- `test:qa`
- `runner-catalog:check`
- `runner-catalog:align`
- `runner-catalog:write-manifest`
- `test:runner-catalog`

## Test evidence

New and updated isolated tests passed:

- `scripts/qa-validate.test.mjs`
- `scripts/catalog-qa-integration.test.mjs`
- `scripts/runner-catalog.test.mjs`

Combined result after future-publication manifest generation and backup-lock hardening: 22 passed, 0 failed.

Covered cases include:

- valid offline catalog passes the QA gate;
- invalid category and broken alternative reference fail offline sync;
- unauthorized catalog change fails dry-run sync;
- unapproved new slug fails and exact-slug approved new slug passes dry-run sync;
- full catalog gate rejects invalid category, duplicate slug, duplicate name, invalid URL and broken alternative reference;
- exact documented legacy duplicate official URL group stays a warning and an expanded group fails;
- stale runner catalog fails check and alignment fixes it;
- checksum mismatch changes nothing;
- invalid catalog record is rejected before replacement;
- interrupted alignment after the first rename is recovered on the next align run;
- raw fetch requests only the three fixed data files at the approved commit;
- manifest parser rejects an unapproved file and bad commit;
- a future publication manifest is generated from its own approved commit and validated bundle, and an invalid bundle is rejected;
- an active backup lock refuses alignment with no file changes, and alignment holds the backup lock during replacement.

Existing sync regression suite result after fixture updates for QA-valid synthetic records:

- `scripts/sync.test.mjs`: 54 passed, 0 failed.

The fixture updates did not weaken production validation. Synthetic clones now use unique official URLs, website and logo fixtures use non-placeholder hosts, and the approved rename fixture uses a tool with no incoming alternative references so alternative name matching remains valid.

## Files changed locally

- `package.json`
- `scripts/sync-from-supabase.mjs`
- `scripts/sync.test.mjs`
- `scripts/sync-lib/qa-validate.mjs`
- `scripts/sync-lib/runner-catalog.mjs`
- `scripts/align-backup-runner-catalog.mjs`
- `scripts/qa-validate.test.mjs`
- `scripts/catalog-qa-integration.test.mjs`
- `scripts/runner-catalog.test.mjs`
- `data/published-catalog-manifest.json`
- `docs/PHASE-2-TASK-02-CATALOG-QA-VALIDATOR-INTEGRATION.md`

## Deployment gate

This work is local only. Do not deploy, push or activate it in production until:

1. Task 01 scheduled acceptance passes on the genuine 10 December 2026 backup and health-check runs.
2. Task 02 receives separate deployment approval.

Before any future catalog publication acceptance, update the published catalog manifest to the newly approved commit and checksums, run the runner catalog check, align the scheduled backup runner from inert data if needed, then verify the trusted backup and health checker. Scheduled outcomes and manual recovery outcomes must remain recorded separately.

## Future publication manifest update

The manifest is not tied permanently to the current commit. A local generator was added before deployment review:

- Library function: `createPublishedCatalogManifest` in `scripts/sync-lib/runner-catalog.mjs`.
- CLI mode: `--write-manifest` with either `--bundle=<dir>` or `--fetch-raw`, plus required `--approved-commit=<sha>`.
- Optional `--repository=<owner/name>`, `--manifest-out=<file>` and `--replace-manifest`.
- Replacing an existing manifest requires the explicit `--replace-manifest` flag and preserves the previous manifest as `.previous`.
- The generator derives byte sizes, SHA-256 checksums, expected counts and empty-approval state from the inert three-file bundle, then runs the same QA, meta, count and approval validation used for runner alignment before writing.
- Raw mode downloads only the three fixed JSON files from the newly approved commit. It does not execute repository code.

Required future publication sequence:

1. Publish the approved catalog and record its exact catalog commit.
2. Generate a fresh manifest from that commit using `--write-manifest --fetch-raw --approved-commit=<sha> --replace-manifest`.
3. Commit or otherwise preserve the generated manifest as the new published baseline record. The manifest names the catalog commit it describes, so a later manifest-only commit does not invalidate it.
4. Run `--check` against the scheduled backup runner data directory.
5. If stale, run alignment from the new manifest, then verify the trusted backup and corrected health checker before publication acceptance.

Local verification on 9 December 2026 regenerated the current manifest from the aligned runner bundle and approved commit. The regenerated JSON was semantically identical to `data/published-catalog-manifest.json`. The runner-catalog test suite then passed 8 of 8, including generation from a different future commit and active-backup refusal.

## Backup overlap and partial replacement protection

Alignment now acquires the standard backup store lock before the catalog sync lock and holds both for the full replacement. If a backup is active, alignment refuses before changing files. If alignment starts first, a backup starting during replacement refuses on the same backup lock. Sync and build readers using the catalog lock are also excluded. Staged files are checksum verified before atomic renames, the recovery journal is written before the first rename, and interrupted alignment is recovered before the next alignment proceeds.

The sync regression fixtures were made baseline-independent after worktree reconciliation. The final local results are 22 of 22 QA, integration and runner-catalog tests and 54 of 54 sync tests, for 76 of 76 total.

## Tri-state card requirement release plan

Task 05 approved manifest readiness check, 9 December 2026: production `public.tools.card_required` is boolean, nullable, default false, verified read-only. No migration is needed for explicit NULL unknown values. Task 02 deployment must include tri-state handling: null displays as Not stated, sync validation accepts boolean or null, database mapping preserves null, admin add form offers Not stated/Yes/No, and confirmed no-card scoring or filtering matches only false. Backup dump and restore comparison preserve card_required including null. Production import remains blocked pending Task 01 scheduled acceptance and Task 02 deployment.
