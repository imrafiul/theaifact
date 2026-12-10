// Data-only backup runner catalog alignment (Phase 2 Task 02).
//
// Purpose: prevent a published catalog from leaving the scheduled backup
// runner on a stale local catalog, as happened with the 494-versus-558
// mismatch. The approved published catalog version is identified by a
// manifest carrying the approved commit, exact byte sizes and SHA-256
// checksums for the three catalog data files, and expected counts.
//
// Safety model:
// - Only three inert JSON files are ever read or written: tools.json,
//   meta.json and sync-approvals.json. Repository code is never executed,
//   no checkout is performed, and no dependency or build script is run.
// - Source bytes are verified against the manifest checksums before they
//   are parsed for replacement, then QA validated before any target file
//   changes. A checksum mismatch or invalid record changes nothing.
// - Replacement preserves the previous three files, writes a recovery
//   journal before the first rename, stages temp files with fsync, renames
//   atomically, and verifies final checksums. An interrupted alignment is
//   recovered on the next align run by restoring the preserved files.
// - Check mode is read-only and reports stale runner data as a failure.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import { validateCatalog } from "./qa-validate.mjs";
import { validateMeta, computeStats } from "./validate.mjs";
import { acquireLock, releaseLock } from "./files.mjs";
import {
  acquireLock as acquireBackupLock,
  releaseLock as releaseBackupLock,
  defaultStoreDir,
} from "../backup-lib/store.mjs";

export const CATALOG_FILES = ["tools.json", "meta.json", "sync-approvals.json"];
export const ALIGNMENT_STATE_FILE = ".runner-catalog-alignment.json";
export const ALIGNMENT_JOURNAL_DIR = ".runner-catalog-journal";

const COMMIT_RE = /^[0-9a-f]{40}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const REPOSITORY_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseManifest(raw) {
  const errors = [];
  if (!isPlainObject(raw)) return { manifest: null, errors: ["manifest must be a JSON object."] };
  if (raw.version !== 1) errors.push("manifest version must be 1.");
  if (typeof raw.approvedCommit !== "string" || !COMMIT_RE.test(raw.approvedCommit)) {
    errors.push("manifest approvedCommit must be a full 40 character lowercase commit hash.");
  }
  if (typeof raw.repository !== "string" || !REPOSITORY_RE.test(raw.repository)) {
    errors.push("manifest repository must be in owner/name form.");
  }
  if (!isPlainObject(raw.files)) {
    errors.push("manifest files must be an object.");
  } else {
    for (const file of CATALOG_FILES) {
      const entry = raw.files[file];
      if (!isPlainObject(entry)) {
        errors.push(`manifest files.${file} is missing.`);
        continue;
      }
      if (!Number.isInteger(entry.bytes) || entry.bytes <= 0) {
        errors.push(`manifest files.${file}.bytes must be a positive integer.`);
      }
      if (typeof entry.sha256 !== "string" || !SHA256_RE.test(entry.sha256)) {
        errors.push(`manifest files.${file}.sha256 must be a lowercase SHA-256 hash.`);
      }
    }
    for (const file of Object.keys(raw.files)) {
      if (!CATALOG_FILES.includes(file)) errors.push(`manifest files.${file} is not an approved catalog file.`);
    }
  }
  if (!isPlainObject(raw.expected)) {
    errors.push("manifest expected must be an object.");
  } else {
    for (const key of ["tools", "withFree", "noFreeAtAll", "commercialBlocked"]) {
      if (!Number.isInteger(raw.expected[key]) || raw.expected[key] < 0) {
        errors.push(`manifest expected.${key} must be a non-negative integer.`);
      }
    }
    if (typeof raw.expected.emptySyncApprovals !== "boolean") {
      errors.push("manifest expected.emptySyncApprovals must be a boolean.");
    }
  }
  return { manifest: errors.length === 0 ? raw : null, errors };
}

function parseJsonBuffer(buffer, file, errors) {
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch (err) {
    errors.push(`${file} is not valid JSON: ${err.message}`);
    return null;
  }
}

// Verify source buffers against the manifest, then parse and QA validate.
// Returns { errors, warnings, summary, parsed }. Nothing is written here.
export function validateCatalogBundle(buffers, manifest, options = {}) {
  const errors = [];
  const warnings = [];
  for (const file of CATALOG_FILES) {
    const buffer = buffers?.[file];
    if (!Buffer.isBuffer(buffer)) {
      errors.push(`${file} source bytes are missing.`);
      continue;
    }
    const expected = manifest.files[file];
    if (buffer.length !== expected.bytes) {
      errors.push(`${file} byte size ${buffer.length} does not match manifest ${expected.bytes}.`);
    }
    const actual = sha256(buffer);
    if (actual !== expected.sha256) {
      errors.push(`${file} SHA-256 ${actual} does not match manifest ${expected.sha256}.`);
    }
  }
  if (errors.length > 0) return { errors, warnings, summary: null, parsed: null };

  const tools = parseJsonBuffer(buffers["tools.json"], "tools.json", errors);
  const meta = parseJsonBuffer(buffers["meta.json"], "meta.json", errors);
  const approvals = parseJsonBuffer(buffers["sync-approvals.json"], "sync-approvals.json", errors);
  if (errors.length > 0) return { errors, warnings, summary: null, parsed: null };
  if (!Array.isArray(tools)) errors.push("tools.json must contain a JSON array.");
  if (!isPlainObject(meta)) errors.push("meta.json must contain a JSON object.");
  if (!isPlainObject(approvals)) errors.push("sync-approvals.json must contain a JSON object.");
  if (errors.length > 0) return { errors, warnings, summary: null, parsed: null };

  const categories =
    Array.isArray(meta.categories) && meta.categories.every((c) => typeof c === "string")
      ? meta.categories
      : undefined;
  const qa = validateCatalog(tools, { categories, today: options.today });
  errors.push(...qa.errors);
  warnings.push(...qa.warnings);
  errors.push(...validateMeta(meta, tools));

  const slugs = tools.map((t) => t?.slug);
  const uniqueSlugs = new Set(slugs).size;
  if (uniqueSlugs !== tools.length) {
    errors.push(`tools.json has ${tools.length} records but only ${uniqueSlugs} unique slugs.`);
  }
  const stats = computeStats(tools);
  const expected = manifest.expected;
  if (stats.total !== expected.tools) {
    errors.push(`tool count ${stats.total} does not match manifest expected ${expected.tools}.`);
  }
  if (stats.withFree !== expected.withFree) {
    errors.push(`withFree count ${stats.withFree} does not match manifest expected ${expected.withFree}.`);
  }
  if (stats.noFreeAtAll !== expected.noFreeAtAll) {
    errors.push(`noFreeAtAll count ${stats.noFreeAtAll} does not match manifest expected ${expected.noFreeAtAll}.`);
  }
  if (stats.commercialBlocked !== expected.commercialBlocked) {
    errors.push(
      `commercialBlocked count ${stats.commercialBlocked} does not match manifest expected ${expected.commercialBlocked}.`
    );
  }
  for (const key of ["allowNewSlugs", "allowDeleteSlugs", "allowUnexplainedFactChanges"]) {
    if (!Array.isArray(approvals[key])) {
      errors.push(`sync-approvals.json ${key} must be an array.`);
    } else if (expected.emptySyncApprovals && approvals[key].length !== 0) {
      errors.push(`sync-approvals.json ${key} must be empty for the approved published baseline.`);
    }
  }

  return {
    errors,
    warnings,
    summary: { ...stats, uniqueSlugs },
    parsed: { tools, meta, approvals },
  };
}

// Create a new published catalog manifest for a future approved
// publication. The source bundle must already be inert downloaded data;
// this function derives checksums and expected counts from it, then runs
// the same bundle validation used for runner alignment. The manifest is
// therefore not tied permanently to one commit: each approved publication
// generates a fresh manifest naming its own approved catalog commit.
export function createPublishedCatalogManifest(buffers, { repository, approvedCommit, today } = {}) {
  const errors = [];
  const parsed = {};
  for (const file of CATALOG_FILES) {
    if (!Buffer.isBuffer(buffers?.[file])) {
      errors.push(`${file} source bytes are missing.`);
    } else {
      parsed[file] = parseJsonBuffer(buffers[file], file, errors);
    }
  }
  if (errors.length > 0) return { manifest: null, errors, warnings: [] };
  const tools = parsed["tools.json"];
  const approvals = parsed["sync-approvals.json"];
  if (!Array.isArray(tools)) errors.push("tools.json must contain a JSON array.");
  if (!isPlainObject(approvals)) errors.push("sync-approvals.json must contain a JSON object.");
  if (errors.length > 0) return { manifest: null, errors, warnings: [] };

  const stats = computeStats(tools);
  const raw = {
    version: 1,
    repository,
    approvedCommit,
    files: Object.fromEntries(
      CATALOG_FILES.map((file) => [
        file,
        { bytes: buffers[file].length, sha256: sha256(buffers[file]) },
      ])
    ),
    expected: {
      tools: stats.total,
      withFree: stats.withFree,
      noFreeAtAll: stats.noFreeAtAll,
      commercialBlocked: stats.commercialBlocked,
      emptySyncApprovals: ["allowNewSlugs", "allowDeleteSlugs", "allowUnexplainedFactChanges"].every(
        (key) => Array.isArray(approvals[key]) && approvals[key].length === 0
      ),
    },
  };
  const parsedManifest = parseManifest(raw);
  if (parsedManifest.errors.length > 0) {
    return { manifest: null, errors: parsedManifest.errors, warnings: [] };
  }
  const validation = validateCatalogBundle(buffers, parsedManifest.manifest, { today });
  if (validation.errors.length > 0) {
    return { manifest: null, errors: validation.errors, warnings: validation.warnings };
  }
  return {
    manifest: parsedManifest.manifest,
    errors: [],
    warnings: validation.warnings,
    summary: validation.summary,
  };
}

export function readCatalogBundleDir(bundleDir) {
  const buffers = {};
  for (const file of CATALOG_FILES) {
    buffers[file] = fs.readFileSync(path.join(bundleDir, file));
  }
  return buffers;
}

// Fetch only the three fixed data files from the approved commit as inert
// bytes. The URL is constructed from the validated manifest repository and
// commit plus fixed paths; no other repository content is requested.
export async function fetchApprovedCatalogFiles(manifest, fetchImpl = fetch) {
  const buffers = {};
  for (const file of CATALOG_FILES) {
    const url = `https://raw.githubusercontent.com/${manifest.repository}/${manifest.approvedCommit}/data/${file}`;
    const response = await fetchImpl(url, { redirect: "follow" });
    if (!response.ok) {
      throw new Error(`Raw catalog download failed for ${file}: HTTP ${response.status}.`);
    }
    buffers[file] = Buffer.from(await response.arrayBuffer());
  }
  return buffers;
}

function fileState(dataDir, file) {
  const full = path.join(dataDir, file);
  if (!fs.existsSync(full)) return { file, exists: false, bytes: null, sha256: null };
  const buffer = fs.readFileSync(full);
  return { file, exists: true, bytes: buffer.length, sha256: sha256(buffer) };
}

function incompleteJournalEntries(dataDir) {
  const dir = path.join(dataDir, ALIGNMENT_JOURNAL_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json") && !name.endsWith(".complete.json") && !name.endsWith(".recovered.json"))
    .sort()
    .map((name) => path.join(dir, name));
}

// Read-only stale check. Fails when any target file differs from the
// approved manifest or an interrupted alignment journal is present.
export function checkRunnerCatalog({ targetDataDir, manifest }) {
  const errors = [];
  const files = CATALOG_FILES.map((file) => {
    const state = fileState(targetDataDir, file);
    const expected = manifest.files[file];
    const matches = state.exists && state.bytes === expected.bytes && state.sha256 === expected.sha256;
    if (!state.exists) {
      errors.push(`${file} is missing from the backup runner catalog.`);
    } else if (!matches) {
      errors.push(
        `${file} is stale or modified: runner has ${state.bytes} bytes SHA-256 ${state.sha256}, approved commit ${manifest.approvedCommit} requires ${expected.bytes} bytes SHA-256 ${expected.sha256}.`
      );
    }
    return { ...state, expectedBytes: expected.bytes, expectedSha256: expected.sha256, matches };
  });
  const incomplete = incompleteJournalEntries(targetDataDir);
  if (incomplete.length > 0) {
    errors.push(
      `interrupted runner catalog alignment journal present (${incomplete.map((f) => path.basename(f)).join(", ")}); run alignment to recover before relying on the runner catalog.`
    );
  }
  let alignmentState = null;
  const stateFile = path.join(targetDataDir, ALIGNMENT_STATE_FILE);
  if (fs.existsSync(stateFile)) {
    try {
      alignmentState = JSON.parse(fs.readFileSync(stateFile, "utf8"));
    } catch {
      errors.push(`${ALIGNMENT_STATE_FILE} is not valid JSON.`);
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    files,
    approvedCommit: manifest.approvedCommit,
    alignmentState,
  };
}

function writeFileSyncAndFlush(file, buffer) {
  const fd = fs.openSync(file, "w");
  try {
    fs.writeFileSync(fd, buffer);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function preserveCurrent(dataDir, stamp) {
  const backupDir = path.join(dataDir, "backups", `runner-catalog-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });
  const preserved = {};
  for (const file of [...CATALOG_FILES, ALIGNMENT_STATE_FILE]) {
    const source = path.join(dataDir, file);
    if (fs.existsSync(source)) {
      const buffer = fs.readFileSync(source);
      writeFileSyncAndFlush(path.join(backupDir, file), buffer);
      preserved[file] = { bytes: buffer.length, sha256: sha256(buffer) };
    } else {
      preserved[file] = null;
    }
  }
  return { backupDir, preserved };
}

function restorePreserved(dataDir, backupDir, preserved) {
  for (const file of [...CATALOG_FILES, ALIGNMENT_STATE_FILE]) {
    const target = path.join(dataDir, file);
    if (preserved[file]) {
      const buffer = fs.readFileSync(path.join(backupDir, file));
      if (sha256(buffer) !== preserved[file].sha256) {
        throw new Error(`Preserved ${file} checksum mismatch in ${backupDir}; refusing to restore.`);
      }
      const tmp = path.join(dataDir, `.${file}.restore.tmp`);
      writeFileSyncAndFlush(tmp, buffer);
      fs.renameSync(tmp, target);
    } else if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  }
}

function markJournal(journalFile, suffix) {
  const marked = journalFile.replace(/\.json$/, `.${suffix}.json`);
  fs.renameSync(journalFile, marked);
  return marked;
}

function recoverIncompleteAlignments(dataDir) {
  const recovered = [];
  for (const journalFile of incompleteJournalEntries(dataDir)) {
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(journalFile, "utf8"));
    } catch (err) {
      throw new Error(`Interrupted alignment journal ${path.basename(journalFile)} is unreadable: ${err.message}`);
    }
    if (!entry.backupDir || !isPlainObject(entry.preserved)) {
      throw new Error(`Interrupted alignment journal ${path.basename(journalFile)} lacks recovery data.`);
    }
    restorePreserved(dataDir, entry.backupDir, entry.preserved);
    markJournal(journalFile, "recovered");
    recovered.push(entry);
  }
  return recovered;
}

// Align the target runner catalog from verified inert source buffers.
// options.testHooks may throw at named points for isolated interruption
// tests; an error with simulateCrash leaves the journal incomplete, exactly
// as a killed process would, for the next align run to recover.
export function alignRunnerCatalog({
  targetDataDir,
  manifest,
  buffers,
  testHooks = {},
  today,
  backupStoreDir = defaultStoreDir(),
}) {
  const validation = validateCatalogBundle(buffers, manifest, { today });
  if (validation.errors.length > 0) {
    return { ok: false, errors: validation.errors, warnings: validation.warnings, changed: false };
  }

  fs.mkdirSync(targetDataDir, { recursive: true });
  // Hold the backup lock for the whole alignment. An active backup makes
  // alignment refuse before any file changes, and a backup starting during
  // alignment refuses on the same lock, so backup readers never observe a
  // partially replaced three-file catalog set. The sync lock below also
  // excludes sync and build readers that use the catalog lock.
  let backupLockFile;
  try {
    backupLockFile = acquireBackupLock(backupStoreDir);
  } catch (err) {
    return {
      ok: false,
      errors: [`Runner catalog alignment refused: ${err.message}`],
      warnings: validation.warnings,
      changed: false,
    };
  }
  let lockFile;
  try {
    lockFile = acquireLock(targetDataDir, "runner-catalog-alignment");
  } catch (err) {
    releaseBackupLock(backupLockFile);
    throw err;
  }
  try {
    const recovered = recoverIncompleteAlignments(targetDataDir);
    const before = checkRunnerCatalog({ targetDataDir, manifest });
    if (before.ok) {
      return {
        ok: true,
        errors: [],
        warnings: validation.warnings,
        changed: false,
        recovered: recovered.length,
        summary: validation.summary,
        approvedCommit: manifest.approvedCommit,
      };
    }

    const stamp = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`;
    const { backupDir, preserved } = preserveCurrent(targetDataDir, stamp);
    const journalDir = path.join(targetDataDir, ALIGNMENT_JOURNAL_DIR);
    fs.mkdirSync(journalDir, { recursive: true });
    const journalFile = path.join(journalDir, `align-${stamp}.json`);
    writeFileSyncAndFlush(
      journalFile,
      Buffer.from(
        `${JSON.stringify(
          {
            operation: "runner-catalog-alignment",
            approvedCommit: manifest.approvedCommit,
            backupDir,
            preserved,
            stagedChecksums: Object.fromEntries(
              CATALOG_FILES.map((file) => [file, manifest.files[file].sha256])
            ),
            startedAt: new Date().toISOString(),
          },
          null,
          2
        )}\n`
      )
    );

    const staged = [];
    try {
      testHooks.afterJournal?.();
      for (const file of CATALOG_FILES) {
        const tmp = path.join(targetDataDir, `.${file}.align.tmp`);
        writeFileSyncAndFlush(tmp, buffers[file]);
        if (sha256(fs.readFileSync(tmp)) !== manifest.files[file].sha256) {
          throw new Error(`Staged ${file} checksum mismatch; refusing to replace runner catalog.`);
        }
        staged.push(tmp);
      }
      CATALOG_FILES.forEach((file, index) => {
        fs.renameSync(staged[index], path.join(targetDataDir, file));
        if (index === 0) testHooks.afterFirstRename?.();
      });
      const state = {
        approvedCommit: manifest.approvedCommit,
        repository: manifest.repository,
        alignedAt: new Date().toISOString(),
        files: manifest.files,
        summary: validation.summary,
      };
      const stateTmp = path.join(targetDataDir, `.${ALIGNMENT_STATE_FILE}.align.tmp`);
      writeFileSyncAndFlush(stateTmp, Buffer.from(`${JSON.stringify(state, null, 2)}\n`));
      fs.renameSync(stateTmp, path.join(targetDataDir, ALIGNMENT_STATE_FILE));

      const after = checkRunnerCatalog({ targetDataDir, manifest });
      // The journal is still incomplete at this point by design, so ignore
      // only that specific check result and verify file matches directly.
      const fileErrors = after.files.filter((f) => !f.matches);
      if (fileErrors.length > 0) {
        throw new Error(
          `Runner catalog verification failed after alignment: ${fileErrors.map((f) => f.file).join(", ")}.`
        );
      }
      markJournal(journalFile, "complete");
      return {
        ok: true,
        errors: [],
        warnings: validation.warnings,
        changed: true,
        recovered: recovered.length,
        backupDir,
        summary: validation.summary,
        approvedCommit: manifest.approvedCommit,
      };
    } catch (err) {
      for (const tmp of staged) {
        try {
          if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
        } catch {
          // Best effort cleanup; recovery journal remains authoritative.
        }
      }
      if (err?.simulateCrash) throw err;
      restorePreserved(targetDataDir, backupDir, preserved);
      markJournal(journalFile, "recovered");
      return {
        ok: false,
        errors: [`Runner catalog alignment failed and previous files were restored: ${err.message}`],
        warnings: validation.warnings,
        changed: false,
        recovered: recovered.length,
        backupDir,
      };
    }
  } finally {
    releaseLock(lockFile);
    releaseBackupLock(backupLockFile);
  }
}
