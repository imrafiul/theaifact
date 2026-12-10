// Prebuild sync: fetch the tools table from Supabase and write
// data/tools.json and data/meta.json, so admin edits reach the live site on
// the next deploy.
//
// Safety model (Phase 1, Task 03):
// - The mode must be given explicitly (--mode or SYNC_MODE). No mode means
//   usage help and exit 2. There is no silent fallback to any mode.
// - dry-run never writes a file. validated writes only after every check
//   passes, and any failure exits non-zero so the build aborts. offline
//   fetches nothing and only validates the local catalog.
// - The fetched dataset is fully validated before any write: pagination,
//   counts, unique slugs, no missing or unexpected slugs, required fields
//   and types, valid JSON arrays, pricing and commercial-status fields,
//   verification timestamps, and unexplained changes to verified facts.
// - Phase 2 Task 02 adds the full-catalog QA gate to offline, dry-run and
//   validated modes: category whitelist, duplicate slugs and names, URL
//   validity, alternative references and the em dash rule. Because prebuild
//   runs validated mode and build:offline runs offline mode, the build
//   pipeline is gated by the same checks.
// - New slugs and deletions need approval in data/sync-approvals.json.
//   Nothing is ever silently removed because it is missing from a response.
// - Writes are staged (temp files, fsync, atomic rename) from one snapshot,
//   with a recoverable backup taken first, a recovery journal entry written
//   before either file is replaced, and a restore on any failure. An
//   interrupted sync is recovered on the next run from the journal.
// - An exclusive lock file prevents overlapping sync processes. The lock is
//   acquired BEFORE the recovery journal is inspected, so a second process
//   sees the live lock and refuses instead of recovering files while the
//   first process is still active. A lock is replaced only when its
//   recorded pid is dead, never because of its age.
// - Dry-run never writes anything: it takes no lock and runs no journal
//   check, so it cannot create a lock file or recover a journal entry. It
//   only reads the local catalog, fetches, validates, and reports.
//
// Exit codes: 0 success, 1 validation/fetch/write failure, 2 usage error.

import path from "node:path";
import { fileURLToPath } from "node:url";

import { getConfig, loadEnvFiles, USAGE } from "./sync-lib/config.mjs";
import { mapRow } from "./sync-lib/mapping.mjs";
import {
  validateStructure,
  validateAgainstLocal,
  validateMeta,
} from "./sync-lib/validate.mjs";
import { validateCatalog } from "./sync-lib/qa-validate.mjs";
import { fetchAllTools, SyncError } from "./sync-lib/fetch.mjs";
import {
  acquireLock,
  releaseLock,
  backupCurrent,
  restoreFromBackup,
  buildMeta,
  writeStaged,
  cleanupTemps,
  loadLocal,
  loadApprovals,
  md5,
  checkJournal,
  writeJournalEntry,
  markJournalComplete,
  markJournalRecovered,
} from "./sync-lib/files.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

function fail(message) {
  console.error(`[sync] FAIL: ${message}`);
}

function reportErrors(errors, warnings) {
  for (const w of warnings) console.warn(`[sync] warning: ${w}`);
  for (const e of errors) fail(e);
}

function qaCategories(meta) {
  return Array.isArray(meta?.categories) &&
    meta.categories.length > 0 &&
    meta.categories.every((c) => typeof c === "string" && c.trim() !== "")
    ? meta.categories
    : undefined;
}

async function main() {
  loadEnvFiles(root);
  let config;
  try {
    config = getConfig({ argv: process.argv.slice(2), env: process.env, root });
  } catch (err) {
    if (err.code === "USAGE") {
      console.error(USAGE);
      console.error(`\n[sync] ${err.message}`);
      process.exitCode = 2;
      return;
    }
    console.error(USAGE);
    fail(err.message);
    process.exitCode = err.code === "CONFIG" ? 1 : 2;
    return;
  }
  if (config.help) {
    console.log(USAGE);
    return;
  }

  const { dataDir, mode } = config;

  // Dry-run never writes anything, so it takes no lock and runs no journal
  // check: acquiring a lock would create a lock file, and recovering a
  // journal would rewrite the catalog. Both are writes, so dry-run skips
  // them entirely and only reads, fetches, validates, and reports. A live
  // lock held by another process does not block a dry-run, and an
  // incomplete journal entry is left untouched for the next real run.
  const dryRun = mode === "dry-run";

  let lockFile = null;
  if (!dryRun) {
    try {
      lockFile = acquireLock(dataDir, mode);
    } catch (err) {
      fail(err.message);
      process.exitCode = 1;
      return;
    }
  }

  try {
    // Recovery journal check, AFTER acquiring the lock: an interrupted
    // earlier sync may have left tools.json and meta.json inconsistent.
    // Recovery restores both from the pre-sync backup recorded in the
    // journal. A missing or corrupt backup fails here with a clear error
    // and writes nothing. The lock is held for this whole block and is
    // released by the finally below, including on this failure path, so
    // a second process can never recover files while this run is active.
    if (!dryRun) {
      try {
        const recovered = checkJournal(dataDir);
        for (const entry of recovered) {
          console.log(
            `[sync] Recovered from interrupted sync (snapshot ${entry.snapshotId}): ` +
              `tools.json and meta.json restored from ${entry.backupDir}.`
          );
        }
      } catch (err) {
        fail(err.message);
        process.exitCode = 1;
        return;
      }
    }

    let local;
    try {
      local = loadLocal(dataDir);
    } catch (err) {
      fail(`Could not read the local catalog in ${dataDir}: ${err.message}`);
      process.exitCode = 1;
      return;
    }

    if (mode === "offline") {
      const { errors, warnings } = validateStructure(local.tools, "local");
      const metaErrors = validateMeta(local.meta, local.tools);
      const qa = validateCatalog(local.tools, { categories: qaCategories(local.meta) });
      const allErrors = [...errors, ...metaErrors, ...qa.errors];
      reportErrors(allErrors, [...warnings, ...qa.warnings]);
      if (allErrors.length > 0) {
        fail(`Offline validation failed with ${allErrors.length} error(s).`);
        process.exitCode = 1;
        return;
      }
      console.log(
        `[sync] Offline validation passed: ${local.tools.length} tools, stats match meta.json, QA gate passed. No fetch was made.`
      );
      return;
    }

    // dry-run and validated both need the remote data.
    let fetched;
    try {
      const { rows } = await fetchAllTools({
        supabaseUrl: config.supabaseUrl,
        anonKey: config.anonKey,
        pageSize: config.pageSize,
        timeoutMs: config.timeoutMs,
      });
      fetched = rows;
    } catch (err) {
      if (err instanceof SyncError) fail(err.message);
      else fail(`Fetch failed: ${err.message}`);
      process.exitCode = 1;
      return;
    }

    const tools = fetched.map(mapRow);
    const approvals = loadApprovals(dataDir);

    const structure = validateStructure(tools, "fetched");
    const against = validateAgainstLocal(tools, local.tools, approvals);
    const qa = validateCatalog(tools, { categories: qaCategories(local.meta) });
    const errors = [...structure.errors, ...against.errors, ...qa.errors];
    const warnings = [...structure.warnings, ...against.warnings, ...qa.warnings];
    reportErrors(errors, warnings);
    if (errors.length > 0) {
      fail(`Validation failed with ${errors.length} error(s). No files were changed.`);
      process.exitCode = 1;
      return;
    }

    const newMeta = buildMeta(local.meta, tools);
    const toolsText = `${JSON.stringify(tools, null, 1)}\n`;
    const metaText = `${JSON.stringify(newMeta, null, 2)}\n`;

    const { summary } = against;
    const changedCount = summary.changedRows.length;
    const adoptedCount = Object.keys(summary.adoptedFields).length;
    console.log(
      `[sync] Validation passed: ${tools.length} tools fetched, ` +
        `${summary.newSlugs.length} new, ${summary.deletedSlugs.length} deleted, ` +
        `${changedCount} row(s) with documented fact changes` +
        (adoptedCount > 0 ? `, ${adoptedCount} row(s) adopting new website/logoUrl fields` : "") +
        `.`
    );

    if (mode === "dry-run") {
      if (summary.newSlugs.length > 0) {
        console.log(`[sync] New slugs that would be added: ${summary.newSlugs.join(", ")}`);
      }
      if (summary.deletedSlugs.length > 0) {
        console.log(`[sync] Slugs that would be removed: ${summary.deletedSlugs.join(", ")}`);
      }
      for (const row of summary.changedRows) {
        const detail = row.fields
          .map((f) => `${f} via ${row.fieldAcceptanceDetail?.[f] ?? row.fieldAcceptance?.[f] ?? row.acceptedVia}`)
          .join(", ");
        console.log(`[sync] ${row.slug}: fact changes accepted (${detail}).`);
      }
      console.log("[sync] Dry run complete. No files were modified.");
      return;
    }

    // validated mode: write only if the content actually changes.
    if (toolsText === local.toolsText && metaText === local.metaText) {
      console.log("[sync] Local catalog is already in sync. No files were modified.");
      return;
    }

    const backupDir = backupCurrent(dataDir);
    console.log(`[sync] Backup written to ${backupDir}.`);
    let journalFile = null;
    try {
      journalFile = writeJournalEntry(dataDir, {
        operation: "validated-sync",
        snapshotId: path.basename(backupDir),
        backupDir,
        stagedChecksums: { tools: md5(toolsText), meta: md5(metaText) },
      });
      if (config.testMode && config.testCrashAfterJournal) {
        // TEST HOOK: simulate a real crash (no cleanup, no restore, lock
        // and journal left behind) after the journal write but before any
        // rename. The next run must recover via the journal.
        process.kill(process.pid, "SIGKILL");
      }
      writeStaged(dataDir, tools, newMeta, config);
      markJournalComplete(journalFile);
      journalFile = null;
    } catch (err) {
      try {
        restoreFromBackup(dataDir, backupDir);
        console.error(`[sync] Write failed (${err.message}); originals restored from ${backupDir}.`);
        if (journalFile) {
          try {
            markJournalRecovered(journalFile);
          } catch {
            // Journal entry stays in place; the next run recovers from it.
          }
          journalFile = null;
        }
      } catch (restoreErr) {
        console.error(
          `[sync] Write failed (${err.message}) AND restore failed (${restoreErr.message}). ` +
            `Originals are in ${backupDir}; the journal entry is left in place for recovery on the next run. Restore them manually.`
        );
      }
      fail("Validated sync failed. Original files were restored.");
      process.exitCode = 1;
      return;
    } finally {
      cleanupTemps(dataDir);
    }
    console.log(
      `[sync] Synced ${tools.length} tools from Supabase ` +
        `(backup in ${backupDir}). tools.json md5 ${md5(toolsText)}, meta.json md5 ${md5(metaText)}.`
    );
  } finally {
    releaseLock(lockFile);
  }
}

main().catch((err) => {
  fail(`Unexpected error: ${err.message}`);
  process.exitCode = 1;
});
