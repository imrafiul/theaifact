// Backup store: directory layout, locking, listing, and the pointer to the
// latest verified backup. A failed backup never updates the pointer, so a
// failed run can never replace the last known good backup.
//
// Layout:
//   <store>/bkp-YYYYMMDD-HHMMSS-xxxx/manifest.json
//   <store>/bkp-YYYYMMDD-HHMMSS-xxxx/database/...
//   <store>/bkp-YYYYMMDD-HHMMSS-xxxx/catalog/...
//   <store>/bkp-YYYYMMDD-HHMMSS-xxxx/source/...
//   <store>/bkp-YYYYMMDD-HHMMSS-xxxx/artifact-catalog/...
//   <store>/latest-verified.json   { backup_id, verified_utc }
//   <store>/.backup.lock           held only while a backup is being created

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function defaultStoreDir(env = process.env) {
  if (env.BACKUP_STORE_DIR) return path.resolve(env.BACKUP_STORE_DIR);
  return path.join(os.homedir(), "workspace", "goals", "ai-tools-facts-directory", "backups");
}

export function defaultMirrorDir(env = process.env) {
  if (env.BACKUP_MIRROR_DIR) return path.resolve(env.BACKUP_MIRROR_DIR);
  return path.join(os.homedir(), "backups", "theaifact");
}

export function newBackupId(now = new Date()) {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace("T", "-")
    .slice(0, 15);
  const rand = Math.random().toString(16).slice(2, 6);
  return `bkp-${stamp}-${rand}`;
}

export function listBackupDirs(storeDir) {
  let names;
  try {
    names = fs.readdirSync(storeDir, { withFileTypes: true });
  } catch {
    return [];
  }
  return names
    .filter((d) => d.isDirectory() && d.name.startsWith("bkp-"))
    .map((d) => path.join(storeDir, d.name))
    .sort();
}

export function readLatestVerified(storeDir) {
  const file = path.join(storeDir, "latest-verified.json");
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function writeLatestVerified(storeDir, backupId, verifiedUtc) {
  const file = path.join(storeDir, "latest-verified.json");
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ backup_id: backupId, verified_utc: verifiedUtc }, null, 1) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

// Separate pointers (Task 06C, point 4). A partial backup must never
// replace the latest complete recoverable backup, so the three kinds of
// backup have their own pointers and their own files:
//   latest-complete.json       the newest verified COMPLETE backup (all
//                              five tables from fresh live data). This
//                              is the last known good backup.
//   latest-partial.json        the newest verified PARTIAL backup (a
//                              catalog backup with private tables NOT
//                              CAPTURED). Never a replacement for the
//                              latest complete backup.
//   latest-drive-verified.json the newest backup whose off-machine
//                              (Drive) copy was independently verified
//                              by download, checksum, decrypt, and
//                              restore test. Carries the Drive file id
//                              and the archive checksum as evidence.
// latest-verified.json keeps its old name and meaning: it points at the
// latest verified COMPLETE backup, the same backup as latest-complete.
// A partial backup never touches it.
const POINTER_FILES = {
  complete: "latest-complete.json",
  partial: "latest-partial.json",
  drive: "latest-drive-verified.json",
};

export function readPointer(storeDir, kind) {
  const file = path.join(storeDir, POINTER_FILES[kind]);
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function writePointer(storeDir, kind, value) {
  const file = path.join(storeDir, POINTER_FILES[kind]);
  if (!file) throw new Error(`Unknown backup pointer kind: ${kind}`);
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1) + "\n", "utf8");
  fs.renameSync(tmp, file);
  return file;
}

export function readLatestComplete(storeDir) {
  return readPointer(storeDir, "complete");
}

export function writeLatestComplete(storeDir, backupId, verifiedUtc) {
  return writePointer(storeDir, "complete", { backup_id: backupId, verified_utc: verifiedUtc });
}

export function readLatestPartial(storeDir) {
  return readPointer(storeDir, "partial");
}

export function writeLatestPartial(storeDir, backupId, verifiedUtc, reason) {
  return writePointer(storeDir, "partial", { backup_id: backupId, verified_utc: verifiedUtc, reason: reason || null });
}

export function readLatestDriveVerified(storeDir) {
  return readPointer(storeDir, "drive");
}

export function writeLatestDriveVerified(storeDir, record) {
  return writePointer(storeDir, "drive", record);
}

// Persistent protected recovery points (Task 08, Stage 1, Correction 5).
// A designated recovery point must survive retention even after it stops
// being the latest complete or latest Drive-verified backup: the
// pre-release point bkp-20261204-160032-88d1 loses its pointer protection
// as soon as the Stage 1 backup advances the pointers, and the Task 08B
// catch-up backup was pruned for the same reason (it had no protection
// at all). The list lives in the workspace, never in /tmp, so it survives
// VM replacements. File shape:
//   { "protected_backup_ids": ["bkp-YYYYMMDD-HHMMSS-xxxx", ...] }
// Resolution: BACKUP_PROTECTED_POINTS_FILE wins when set (tests and
// operator override); otherwise the file sits next to the store, at
// <parent of storeDir>/hidden_files/backups/protected-recovery-points.json.
export function defaultProtectedPointsFile(storeDir, env = process.env) {
  if (env.BACKUP_PROTECTED_POINTS_FILE) return path.resolve(env.BACKUP_PROTECTED_POINTS_FILE);
  return path.join(path.dirname(path.resolve(storeDir)), "hidden_files", "backups", "protected-recovery-points.json");
}

const PROTECTED_ID_RE = /^bkp-\d{8}-\d{6}-[0-9a-z]{4}$/;

// Read the persistent protected list. A missing file means no extra
// protection (the pointers still apply). A file that exists but is
// malformed throws, so a corrupt protection file can never silently
// unprotect a recovery point: callers must fail closed (skip pruning,
// or refuse to prune) instead of pruning without it.
export function readProtectedRecoveryPoints(storeDir, env = process.env) {
  const file = defaultProtectedPointsFile(storeDir, env);
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Protected recovery-points file ${file} is not valid JSON: ${err.message}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.protected_backup_ids)) {
    throw new Error(`Protected recovery-points file ${file} must be an object with a protected_backup_ids array.`);
  }
  const ids = [];
  for (const id of data.protected_backup_ids) {
    if (typeof id !== "string" || !PROTECTED_ID_RE.test(id)) {
      throw new Error(`Protected recovery-points file ${file} holds an invalid backup id: ${JSON.stringify(id)}`);
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

// Exclusive lock. A second concurrent run refuses to start. Stale-lock
// recovery checks whether the owning process is actually alive, by PID,
// never by age alone: a lock whose pid is dead is cleared at once, however
// fresh it is, so a crashed backup never blocks the next one; a lock whose
// pid is alive is never taken, however old it is. When no pid is recorded
// the lock cannot be checked for liveness, so age is the only fallback:
// it is refused while under 60 minutes old and cleared after that.
export function acquireLock(storeDir) {
  fs.mkdirSync(storeDir, { recursive: true });
  const lockFile = path.join(storeDir, ".backup.lock");
  let existing = null;
  try {
    existing = JSON.parse(fs.readFileSync(lockFile, "utf8"));
  } catch {
    existing = null;
  }
  if (existing && typeof existing === "object") {
    const ageMs = Date.now() - Date.parse(existing.created_utc || "");
    let pidAlive = false;
    let pidKnown = false;
    if (typeof existing.pid === "number") {
      pidKnown = true;
      try {
        process.kill(existing.pid, 0);
        pidAlive = true;
      } catch {
        pidAlive = false;
      }
    }
    const stale = pidKnown ? !pidAlive : ageMs >= 60 * 60 * 1000;
    if (!stale) {
      throw new Error(
        `Another backup is already running (lock held by pid ${existing.pid} since ${existing.created_utc}). Refusing to run concurrently.`
      );
    }
    // Stale lock: remove it and continue.
    try {
      fs.unlinkSync(lockFile);
    } catch {
      // Another process may have removed it; the exclusive create below decides.
    }
  }
  const payload = JSON.stringify({ pid: process.pid, created_utc: new Date().toISOString() }, null, 1);
  try {
    fs.writeFileSync(lockFile, payload, { flag: "wx" });
  } catch {
    throw new Error("Another backup started at the same time. Refusing to run concurrently.");
  }
  return lockFile;
}

// Release only a lock this process owns. If the lock file now holds a
// different pid (another backup took over, or this process never owned
// it), the file is left alone: deleting another process's lock would let
// two backups run at once.
export function releaseLock(lockFile, pid = process.pid) {
  try {
    const existing = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    if (existing && typeof existing === "object" && existing.pid !== pid) return false;
  } catch {
    // Unreadable or missing lock: nothing to release, or it is already gone.
    return false;
  }
  try {
    fs.unlinkSync(lockFile);
    return true;
  } catch {
    return false;
  }
}
