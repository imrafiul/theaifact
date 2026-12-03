// Safe local file handling for the sync: exclusive lock, recoverable
// backups, staged atomic replacement, and restore on failure. tools.json
// and meta.json are always written from the same validated snapshot, so
// they can never be left inconsistent by a failed sync.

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
export const TOOLS_TMP = ".tools.json.tmp";
export const META_TMP = ".meta.json.tmp";

const LOCK_MAX_AGE_MS = 10 * 60 * 1000;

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
// A lock is stale only when its pid is dead or it is older than 10 minutes.
export function acquireLock(dataDir, mode) {
  const lockFile = path.join(dataDir, LOCK_FILE);
  const content = JSON.stringify({ pid: process.pid, mode, startedAt: new Date().toISOString() });
  try {
    fs.writeFileSync(lockFile, content + "\n", { flag: "wx" });
    return lockFile;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    let existing = null;
    try {
      existing = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    } catch {
      existing = null;
    }
    let stale = false;
    let reason = "unreadable";
    if (existing && Number.isInteger(existing.pid)) {
      if (!pidAlive(existing.pid)) {
        stale = true;
        reason = `pid ${existing.pid} is not alive`;
      }
    }
    try {
      const age = Date.now() - fs.statSync(lockFile).mtimeMs;
      if (age > LOCK_MAX_AGE_MS) {
        stale = true;
        reason = `lock is ${Math.round(age / 1000)}s old`;
      }
    } catch {
      // If the lock vanished, retry once below.
    }
    if (!stale) {
      throw new Error(
        `Another sync is running (lock ${LOCK_FILE} held by pid ${existing?.pid ?? "unknown"}). ` +
          `If no sync is running, remove the lock file and retry.`
      );
    }
    console.warn(`[sync] Replacing stale lock (${reason}).`);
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
// between the renames is repaired by restoreFromBackup in the caller.
// Test hooks (honored only when config.testMode is true) let the test suite
// force a failure at each stage and prove the rollback works.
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
