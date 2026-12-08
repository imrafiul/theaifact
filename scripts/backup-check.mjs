// Daily backup checker for theaifact.com (Phase 1, Task 06B).
// Verifies the latest backup each day and reports a failure. It prints
// one line per check and exits 0 only when everything is healthy; any
// FAILURE or WARNING exits 1 so the scheduled job can message the owner.
// It never sends a message itself and never touches production.
//
// Checks:
//   1. A latest-verified backup is recorded and its directory exists.
//   2. Its manifest says verified (a failed or unverified latest is a failure).
//   3. It is fresh: verified within the last 26 hours by default.
//   4. Its checksums still verify (local verification).
//   5. The newest verified COMPLETE backup is no more than 7 days old.
//      A pg_dump backup is complete by itself (all five tables captured
//      in one transactionally consistent export), so it counts without a
//      private snapshot. A REST backup counts only with a full private
//      snapshot (live SQL Editor read). Daily automated backups may run
//      without a fresh private snapshot, so this check is what forces a
//      full backup at least weekly.
//   5b. When the latest verified backup is a pg_dump backup, the pg_dump
//      prerequisites are present: pg_dump 17 or newer, and the 0600
//      .pgpass file with an entry for the direct host. Without them the
//      next daily run fails.
//   6. A failure record newer than the latest verified backup is reported.
//   7. The latest-complete pointer exists and agrees with latest-verified:
//      a partial backup must never replace the latest complete backup.
//   8. The latest-partial pointer is reported (informational only).
//   9. The latest independently verified Drive copy exists and names the
//      latest complete backup (a missing or stale Drive copy is a warning).
// A missing latest-verified pointer does not stop the other checks: the
// full-private-snapshot, failure-record, and pointer checks still run so
// a partial-only store reports everything that is wrong with it.
//
// Usage: node scripts/backup-check.mjs [--store=<dir>] [--max-age-hours=26]
//        [--private-max-age-days=7] [--json]
// Exit codes: 0 healthy, 1 attention needed (failure or warning).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { readManifest, verifyManifest } from "./backup-lib/manifest.mjs";
import { defaultStoreDir, readLatestComplete, readLatestDriveVerified, readLatestPartial, readLatestVerified } from "./backup-lib/store.mjs";
import { validatePgpassFile, resolvePgHosts, PG_DIRECT_HOST, PG_DIRECT_PORT, PG_DATABASE, PG_USER, DEFAULT_PGPASS_FILE } from "./backup-lib/pgdump.mjs";
import { checkClient, RESTORE_CLIENT_SCRIPT } from "./backup-lib/preflight.mjs";

function parseArgs(argv) {
  const opts = { maxAgeHours: 26, privateMaxAgeDays: 7, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--store=")) opts.store = arg.slice("--store=".length);
    else if (arg === "--store") opts.store = argv[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--max-age-hours=")) opts.maxAgeHours = Number(arg.slice("--max-age-hours=".length));
    else if (arg.startsWith("--private-max-age-days=")) opts.privateMaxAgeDays = Number(arg.slice("--private-max-age-days=".length));
    else if (arg === "--json") opts.json = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isFinite(opts.maxAgeHours) || opts.maxAgeHours <= 0) throw new Error("--max-age-hours must be a positive number.");
  if (!Number.isFinite(opts.privateMaxAgeDays) || opts.privateMaxAgeDays <= 0) throw new Error("--private-max-age-days must be a positive number.");
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const storeDir = opts.store ? path.resolve(opts.store) : defaultStoreDir();
  const now = Date.now();
  const lines = [];
  let attention = false;
  const report = (level, name, detail) => {
    lines.push({ level, name, detail });
    if (level !== "OK") attention = true;
  };

  const pointer = readLatestVerified(storeDir);
  const verifiedId = pointer && pointer.backup_id ? pointer.backup_id : null;
  let verifiedMs = NaN;
  let manifest = null;
  if (!verifiedId) {
    report("FAILURE", "latest-verified pointer", "no latest-verified backup is recorded in the store");
  } else {
    const backupDir = path.join(storeDir, verifiedId);
    if (!fs.existsSync(backupDir)) {
      report("FAILURE", "latest-verified backup exists", `backup directory is missing: ${backupDir}`);
    } else {
      const read = readManifest(backupDir);
      manifest = read.manifest;
      if (read.error) {
        report("FAILURE", "latest-verified manifest readable", read.error);
      } else {
        if (manifest.verification_status !== "verified") {
          report("FAILURE", "latest-verified status", `status is ${manifest.verification_status}, not verified`);
        } else {
          report("OK", "latest-verified status", `backup ${verifiedId} is verified`);
        }
        verifiedMs = Date.parse(manifest.verified_utc || manifest.created_utc || "");
        if (Number.isNaN(verifiedMs)) {
          report("FAILURE", "latest-verified freshness", "manifest has no usable verified_utc or created_utc");
        } else {
          const ageHours = (now - verifiedMs) / 3600000;
          if (ageHours > opts.maxAgeHours) {
            report("FAILURE", "latest-verified freshness", `latest verified backup is ${ageHours.toFixed(1)} hours old (limit ${opts.maxAgeHours}h)`);
          } else {
            report("OK", "latest-verified freshness", `latest verified backup is ${ageHours.toFixed(1)} hours old (limit ${opts.maxAgeHours}h)`);
          }
        }
        const check = verifyManifest(backupDir, manifest);
        if (!check.ok) {
          report("FAILURE", "latest-verified checksums", check.problems.slice(0, 5).join("; "));
        } else {
          report("OK", "latest-verified checksums", `${manifest.files.length} files verify`);
        }
      }
    }
  }

  // Newest verified COMPLETE backup. A pg_dump backup is complete by
  // itself (all five tables in one transactionally consistent export),
  // so it counts without a private snapshot. A REST backup counts only
  // with a full private snapshot (live SQL Editor read).
  let newestFull = null;
  let newestFullKind = null;
  try {
    for (const name of fs.readdirSync(storeDir)) {
      const dir = path.join(storeDir, name);
      if (!name.startsWith("bkp-") || !fs.statSync(dir).isDirectory()) continue;
      const { manifest: m } = readManifest(dir);
      if (!m || m.verification_status !== "verified") continue;
      if (m.completeness !== "complete") continue;
      const isPgDump = m.database && m.database.export_method === "pg_dump";
      const readUtc = m.database && m.database.private_snapshot ? m.database.private_snapshot.read_utc : null;
      if (!isPgDump && !readUtc) continue;
      if (!newestFull || m.created_utc > newestFull.created_utc) {
        newestFull = m;
        newestFullKind = isPgDump ? "pg_dump" : "REST with a private snapshot";
      }
    }
  } catch {
    // A store read failure here is reported by the checks above if it matters.
  }
  if (!newestFull) {
    report("WARNING", "full backup", "no verified complete backup exists; take a full backup (pg_dump, or REST with --private-snapshot)");
  } else {
    const ageDays = (now - Date.parse(newestFull.created_utc)) / 86400000;
    if (ageDays > opts.privateMaxAgeDays) {
      report("WARNING", "full backup", `newest complete backup ${newestFull.backup_id} (${newestFullKind}) is ${ageDays.toFixed(1)} days old (limit ${opts.privateMaxAgeDays} days); take a full backup`);
    } else {
      report("OK", "full backup", `newest complete backup ${newestFull.backup_id} (${newestFullKind}) is ${ageDays.toFixed(1)} days old (limit ${opts.privateMaxAgeDays} days)`);
    }
  }

  // pg_dump prerequisites, when the latest verified backup is a pg_dump
  // backup: the client and the .pgpass file the next daily run needs.
  // The hosts are resolved the same way the engine resolves them, so a
  // test override (BACKUP_PG_DIRECT_HOST) is honoured. The client
  // check matches the preflight (Task 08B): the persistent workspace
  // client counts, so a VM replacement that removed the system client
  // does not warn while the backup would still succeed; only when
  // neither client is usable is it a warning, naming the restore.
  if (manifest && manifest.database && manifest.database.export_method === "pg_dump") {
    const pgpassFile = process.env.BACKUP_PG_PASSFILE || DEFAULT_PGPASS_FILE;
    try {
      const client = checkClient({ restoreClientScript: RESTORE_CLIENT_SCRIPT, noRestore: true, clientDir: undefined });
      const { directHost, directPort } = resolvePgHosts({});
      validatePgpassFile({ filePath: pgpassFile, host: directHost, port: directPort, database: PG_DATABASE, user: PG_USER });
      report("OK", "pg_dump prerequisites", `pg_dump ${client.version} (${client.source} client) and the 0600 .pgpass file (${pgpassFile}) are present`);
    } catch (err) {
      report("WARNING", "pg_dump prerequisites", err.message);
    }
  }

  // Failure records newer than the latest verified backup. With no
  // verified backup at all, any failure record is a failure.
  try {
    const failedDir = path.join(storeDir, "failed");
    const records = fs.existsSync(failedDir) ? fs.readdirSync(failedDir).filter((n) => n.endsWith(".json")).sort() : [];
    const latestFailed = records.length > 0 ? JSON.parse(fs.readFileSync(path.join(failedDir, records[records.length - 1]), "utf8")) : null;
    if (latestFailed && (Number.isNaN(verifiedMs) || Date.parse(latestFailed.failed_utc || "") > verifiedMs)) {
      report("FAILURE", "recent backup failure", `backup ${latestFailed.backup_id} failed at ${latestFailed.failed_utc}: ${latestFailed.error}`);
    } else {
      report("OK", "recent backup failure", "no backup failure newer than the latest verified backup");
    }
  } catch {
    // Failure-record reading is best effort; the checks above already cover health.
  }

  // Separate pointers (Task 06C, point 4). The latest complete backup
  // must be the same backup as the latest verified one: a partial
  // backup must never replace it. The latest Drive-verified copy must
  // exist and, when it names a different backup than the latest
  // complete one, the newest complete backup has no independently
  // verified off-machine copy yet.
  const completePointer = readLatestComplete(storeDir);
  if (!completePointer || !completePointer.backup_id) {
    report("FAILURE", "latest-complete pointer", "no latest-complete backup is recorded; a partial backup may have replaced it");
  } else if (verifiedId && completePointer.backup_id !== verifiedId) {
    report("FAILURE", "latest-complete pointer", `latest-complete is ${completePointer.backup_id} but latest-verified is ${verifiedId}; the pointers disagree`);
  } else {
    report("OK", "latest-complete pointer", `latest complete backup is ${completePointer.backup_id}`);
  }
  const partialPointer = readLatestPartial(storeDir);
  if (partialPointer && partialPointer.backup_id) {
    const partialAgeHours = (now - Date.parse(partialPointer.verified_utc || "")) / 3600000;
    report(
      "OK",
      "latest-partial pointer",
      `latest partial backup is ${partialPointer.backup_id}${Number.isFinite(partialAgeHours) ? `, ${partialAgeHours.toFixed(1)} hours old` : ""}; it does not replace the latest complete backup`
    );
  } else {
    report("OK", "latest-partial pointer", "no partial backup recorded");
  }
  const drivePointer = readLatestDriveVerified(storeDir);
  if (!drivePointer || !drivePointer.backup_id) {
    report("WARNING", "latest Drive-verified copy", "no independently verified Drive copy is recorded; upload and verify the latest complete backup");
  } else if (verifiedId && drivePointer.backup_id !== verifiedId) {
    report("WARNING", "latest Drive-verified copy", `Drive-verified copy is ${drivePointer.backup_id}, but the latest complete backup is ${verifiedId}; the newest complete backup has no verified off-machine copy yet`);
  } else if (!verifiedId && completePointer && completePointer.backup_id && drivePointer.backup_id !== completePointer.backup_id) {
    report("WARNING", "latest Drive-verified copy", `Drive-verified copy is ${drivePointer.backup_id}, but the latest complete backup is ${completePointer.backup_id}; the newest complete backup has no verified off-machine copy yet`);
  } else {
    report("OK", "latest Drive-verified copy", `Drive copy of ${drivePointer.backup_id} is verified (file ${drivePointer.drive_file_id || "unknown"})`);
  }

  return finish(lines, attention, opts);
}

function finish(lines, attention, opts) {
  if (opts.json) {
    console.log(JSON.stringify({ checked_utc: new Date().toISOString(), healthy: !attention, checks: lines }, null, 1));
  } else {
    for (const line of lines) {
      console.log(`${line.level} ${line.name} - ${line.detail}`);
    }
    console.log(attention ? "Backup check: ATTENTION NEEDED." : "Backup check: healthy.");
  }
  return attention ? 1 : 0;
}

let code = 0;
try {
  code = main();
} catch (err) {
  console.error(`Backup check error: ${err.message}`);
  code = 1;
}
process.exit(code);
