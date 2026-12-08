// Safe local file handling for the sync: exclusive lock, recoverable
// backups, staged atomic replacement, restore on failure, and a recovery
// journal so an interrupted sync can never leave tools.json and meta.json
// inconsistent. tools.json and meta.json are always written from the same
// validated snapshot.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { computeStats } from "./validate.mjs";
import { deepEqual } from "./mapping.mjs";

export const TOOLS_FILE = "tools.json";
export const META_FILE = "meta.json";
export const APPROVALS_FILE = "sync-approvals.json";
export const LOCK_FILE = ".sync.lock";
export const BACKUPS_DIR = "backups";
export const JOURNAL_DIR = ".sync-journal";
export const TOOLS_TMP = ".tools.json.tmp";
export const META_TMP = ".meta.json.tmp";

export function md5(text) {
  return crypto.createHash("md5").update(text, "utf8").digest("hex");
}

export function toolsPath(dataDir) {
  return path.join(dataDir, TOOLS_FILE);
}

export function metaPath(dataDir) {
  return path.join(dataDir, META_FILE);
}

export function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function loadLocal(dataDir) {
  const toolsFile = toolsPath(dataDir);
  const metaFile = metaPath(dataDir);
  const toolsText = fs.readFileSync(toolsFile, "utf8");
  const metaText = fs.readFileSync(metaFile, "utf8");
  return {
    tools: JSON.parse(toolsText),
    meta: JSON.parse(metaText),
    toolsText,
    metaText,
  };
}

export function loadApprovals(dataDir) {
  const file = path.join(dataDir, APPROVALS_FILE);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return raw;
  } catch (err) {
    if (err.code === "ENOENT") {
      return { allowNewSlugs: [], allowDeleteSlugs: [], allowUnexplainedFactChanges: [] };
    }
    throw new Error(`Could not parse ${APPROVALS_FILE}: ${err.message}`);
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

// Exclusive lock, created with 'wx' so two syncs can never both hold it.
// A lock is NEVER replaced based on its age. It is replaced only when its
// recorded pid is dead. If the pid is alive, the run is refused. If the
// pid is missing, unparseable, or the lock file is corrupt, the run is
// refused and manual intervention is required: the lock is never replaced
// on a guess.
export function acquireLock(dataDir, mode) {
  const lockFile = path.join(dataDir, LOCK_FILE);
  const content = JSON.stringify({ pid: process.pid, mode, startedAt: new Date().toISOString() });
  try {
    fs.writeFileSync(lockFile, content + "\n", { flag: "wx" });
    return lockFile;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    let existing = null;
    let parseFailed = false;
    try {
      existing = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    } catch {
      parseFailed = true;
    }
    if (parseFailed || !existing || !Number.isInteger(existing.pid) || existing.pid <= 0) {
      throw new Error(
        `Sync lock ${LOCK_FILE} is unreadable or has no usable pid ` +
          `(${parseFailed ? "corrupt lock file" : "missing or unparseable pid"}). ` +
          `Refusing to proceed: manual intervention is needed. Inspect the lock file, ` +
          `confirm no sync is running, then remove it and retry.`
      );
    }
    if (pidAlive(existing.pid)) {
      throw new Error(
        `Another sync is running (lock ${LOCK_FILE} held by pid ${existing.pid}). ` +
          `If no sync is running, remove the lock file and retry.`
      );
    }
    console.warn(`[sync] Replacing stale lock (pid ${existing.pid} is not alive).`);
    fs.unlinkSync(lockFile);
    fs.writeFileSync(lockFile, content + "\n", { flag: "wx" });
    return lockFile;
  }
}

export function releaseLock(lockFile) {
  if (!lockFile) return;
  try {
    fs.unlinkSync(lockFile);
  } catch {
    // Lock already gone; nothing to do.
  }
}

export function backupCurrent(dataDir) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(dataDir, BACKUPS_DIR, `sync-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of [TOOLS_FILE, META_FILE]) {
    fs.copyFileSync(path.join(dataDir, file), path.join(dir, file));
  }
  return dir;
}

export function restoreFromBackup(dataDir, backupDir) {
  for (const file of [TOOLS_FILE, META_FILE]) {
    fs.copyFileSync(path.join(backupDir, file), path.join(dataDir, file));
  }
}

export function journalDir(dataDir) {
  return path.join(dataDir, JOURNAL_DIR);
}

export function backupChecksums(backupDir) {
  return {
    tools: md5(fs.readFileSync(path.join(backupDir, TOOLS_FILE), "utf8")),
    meta: md5(fs.readFileSync(path.join(backupDir, META_FILE), "utf8")),
  };
}

// Recovery journal (Task 05B, point 6b). Before either catalog file is
// replaced in validated mode, a journal entry is written recording the
// operation, the snapshot id (the backup dir name), the pre-sync backup
// location, and the staged snapshot checksums. The entry is marked
// complete and removed once both files are written and verified. If the
// process dies mid-write, the next run finds the incomplete entry and
// restores BOTH files from the pre-sync backup, never only one.
export function writeJournalEntry(dataDir, { operation, snapshotId, backupDir, stagedChecksums }) {
  const dir = journalDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `sync-${stamp}.json`);
  const entry = {
    operation,
    snapshotId,
    backupDir,
    stagedChecksums,
    backupChecksums: backupChecksums(backupDir),
    status: "incomplete",
    createdAt: new Date().toISOString(),
  };
  writeFileSyncAndFlush(file, `${JSON.stringify(entry, null, 2)}\n`);
  return file;
}

export function listIncompleteJournalEntries(dataDir) {
  let names;
  try {
    names = fs.readdirSync(journalDir(dataDir));
  } catch {
    return [];
  }
  return names
    .filter(
      (n) =>
        n.startsWith("sync-") &&
        n.endsWith(".json") &&
        !n.endsWith(".complete.json") &&
        !n.endsWith(".recovered.json")
    )
    .map((n) => path.join(journalDir(dataDir), n))
    .sort();
}

function removeJournalFile(journalFile, suffix) {
  const marked = journalFile.replace(/\.json$/, suffix);
  try {
    fs.renameSync(journalFile, marked);
  } catch (err) {
    if (err.code === "ENOENT") return;
    throw err;
  }
  try {
    fs.unlinkSync(marked);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
}

// Mark a journal entry complete (both files written and verified) and
// remove it.
export function markJournalComplete(journalFile) {
  removeJournalFile(journalFile, ".complete.json");
}

// Mark a journal entry recovered (both files restored from the pre-sync
// backup) and remove it.
export function markJournalRecovered(journalFile) {
  removeJournalFile(journalFile, ".recovered.json");
}

// Recover from any incomplete journal entry left by an interrupted sync.
// The caller (scripts/sync-from-supabase.mjs) holds the sync lock before
// calling this, so no second process can recover files while a sync is
// still active. Dry-run never calls this: it takes no lock and performs
// no recovery. Restores BOTH tools.json and meta.json from the pre-sync
// backup recorded in the journal, verifies the restored files match the
// backup checksums, then marks the entry recovered. If the backup is
// missing or corrupt, throws and writes nothing: manual intervention is
// required. Returns the list of recovered entries (empty when there was
// nothing to recover).
export function checkJournal(dataDir) {
  const recovered = [];
  for (const file of listIncompleteJournalEntries(dataDir)) {
    const name = path.basename(file);
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      throw new Error(
        `Incomplete sync journal entry ${name} is corrupt (${err.message}). ` +
          `Manual intervention is needed: inspect data/${JOURNAL_DIR}/ and restore ` +
          `tools.json and meta.json from a backup before retrying. No files were changed.`
      );
    }
    if (
      !entry ||
      typeof entry !== "object" ||
      typeof entry.backupDir !== "string" ||
      typeof entry.snapshotId !== "string" ||
      !entry.backupChecksums ||
      typeof entry.backupChecksums.tools !== "string" ||
      typeof entry.backupChecksums.meta !== "string"
    ) {
      throw new Error(
        `Incomplete sync journal entry ${name} is missing its backup location or checksums. ` +
          `Manual intervention is needed: inspect data/${JOURNAL_DIR}/ and restore ` +
          `tools.json and meta.json from a backup before retrying. No files were changed.`
      );
    }
    let backupDir = entry.backupDir;
    if (!fs.existsSync(backupDir)) {
      const fallback = path.join(dataDir, BACKUPS_DIR, entry.snapshotId);
      if (fs.existsSync(fallback)) backupDir = fallback;
    }
    let backupTools;
    let backupMeta;
    try {
      backupTools = fs.readFileSync(path.join(backupDir, TOOLS_FILE), "utf8");
      backupMeta = fs.readFileSync(path.join(backupDir, META_FILE), "utf8");
    } catch (err) {
      throw new Error(
        `Incomplete sync journal entry ${name}: the pre-sync backup is missing ` +
          `(${entry.backupDir}): ${err.message}. Manual intervention is needed: restore ` +
          `tools.json and meta.json from a backup before retrying. No files were changed.`
      );
    }
    if (
      md5(backupTools) !== entry.backupChecksums.tools ||
      md5(backupMeta) !== entry.backupChecksums.meta
    ) {
      throw new Error(
        `Incomplete sync journal entry ${name}: the pre-sync backup is corrupt ` +
          `(checksum mismatch in ${backupDir}). Manual intervention is needed: restore ` +
          `tools.json and meta.json from a known-good backup before retrying. No files were changed.`
      );
    }
    restoreFromBackup(dataDir, backupDir);
    const restoredTools = fs.readFileSync(toolsPath(dataDir), "utf8");
    const restoredMeta = fs.readFileSync(metaPath(dataDir), "utf8");
    if (
      md5(restoredTools) !== entry.backupChecksums.tools ||
      md5(restoredMeta) !== entry.backupChecksums.meta
    ) {
      throw new Error(
        `Incomplete sync journal entry ${name}: the restore did not match the backup ` +
          `checksums. Manual intervention is needed: restore tools.json and meta.json ` +
          `from ${backupDir} before retrying.`
      );
    }
    markJournalRecovered(file);
    recovered.push({ journalFile: file, snapshotId: entry.snapshotId, backupDir });
  }
  return recovered;
}

// Recompute stats from the snapshot and preserve every other meta key
// exactly, in its original order. The stats object keeps its existing key
// order so a no-change sync writes byte-identical meta.json.
export function buildMeta(existingMeta, tools) {
  const stats = computeStats(tools);
  const meta = { ...existingMeta };
  const oldStats = isPlainObject(existingMeta.stats) ? existingMeta.stats : {};
  const nextStats = {};
  for (const key of Object.keys(oldStats)) {
    nextStats[key] = key in stats ? stats[key] : oldStats[key];
  }
  for (const key of Object.keys(stats)) {
    if (!(key in nextStats)) nextStats[key] = stats[key];
  }
  meta.stats = nextStats;
  return meta;
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function serializeTools(tools) {
  return `${JSON.stringify(tools, null, 1)}\n`;
}

export function serializeMeta(meta) {
  return `${JSON.stringify(meta, null, 2)}\n`;
}

function writeFileSyncAndFlush(file, text) {
  const fd = fs.openSync(file, "w");
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

// Write both files from one snapshot via temp files and atomic renames.
// Any failure before the renames leaves the originals untouched; a failure
// between the renames is repaired by restoreFromBackup in the caller, and a
// real crash between the renames is repaired by the recovery journal on the
// next run. Test hooks (honored only when config.testMode is true) let the
// test suite force a failure at each stage and prove the rollback works.
export function writeStaged(dataDir, tools, meta, config) {
  const toolsText = serializeTools(tools);
  const metaText = serializeMeta(meta);
  const toolsTmp = path.join(dataDir, TOOLS_TMP);
  const metaTmp = path.join(dataDir, META_TMP);
  const toolsFile = toolsPath(dataDir);
  const metaFile = metaPath(dataDir);

  if (config.testMode && config.testFailAfterBackup) {
    throw new Error("TEST HOOK: simulated failure after backup, before writing.");
  }
  writeFileSyncAndFlush(toolsTmp, toolsText);
  writeFileSyncAndFlush(metaTmp, metaText);

  // Verify the staged files parse and match the validated snapshot before
  // either rename happens.
  const stagedTools = JSON.parse(fs.readFileSync(toolsTmp, "utf8"));
  const stagedMeta = JSON.parse(fs.readFileSync(metaTmp, "utf8"));
  if (!deepEqual(stagedTools, tools) || !deepEqual(stagedMeta, meta)) {
    throw new Error("Staged files do not match the validated snapshot; refusing to replace.");
  }

  fs.renameSync(toolsTmp, toolsFile);
  if (config.testMode && config.testFailBetweenRenames) {
    throw new Error("TEST HOOK: simulated failure between the two renames.");
  }
  if (config.testMode && config.testCrashAfterToolsRename) {
    // TEST HOOK: simulate a real crash (no cleanup, no restore, lock and
    // journal left behind) after the tools.json rename but before the
    // meta.json rename. The next run must recover via the journal.
    process.kill(process.pid, "SIGKILL");
  }
  fs.renameSync(metaTmp, metaFile);

  // Verify the written files match the snapshot.
  const written = loadLocal(dataDir);
  if (!deepEqual(written.tools, tools) || !deepEqual(written.meta, meta)) {
    throw new Error("Written files do not match the validated snapshot after rename.");
  }
  return { toolsText, metaText };
}

export function cleanupTemps(dataDir) {
  for (const tmp of [TOOLS_TMP, META_TMP]) {
    try {
      fs.unlinkSync(path.join(dataDir, tmp));
    } catch {
      // Temp file was renamed away already, or never created.
    }
  }
}
