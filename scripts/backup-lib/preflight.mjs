// Backup environment preflight (Phase 1, Task 08B, Points 2-3).
// Dependency-free Node (same style as pgdump.mjs). Runs before every
// pg_dump backup and fails fast with a clear error naming the failed
// check, so a backup never starts in a broken environment. When the
// PostgreSQL tools are missing it restores them with the verified
// scripts (restore-client.sh, restore-pg-server.sh) when the runner
// has permission; when restoration is not possible it stops the backup
// instead of claiming the backup is self-healing.
//
// Check order (fail fast, first failure stops the run):
//   1. PostgreSQL client (pg_dump, psql, pg_restore present; pg_dump
//      major version 17 or newer). The workspace client is preferred:
//      the verified client .debs are extracted into persistent
//      workspace storage, so the binaries survive a VM replacement.
//      The system PATH is the fallback. When neither has the tools,
//      restore-client.sh is run (root only) and the check is retried.
//   2. Isolated-server binaries (initdb, postgres, pg_ctl at the
//      expected location). When missing at the default location,
//      restore-pg-server.sh is run (root only) and the check is
//      retried. A BACKUP_PG_SERVER_DIR override is never restored
//      in place: a missing override location fails with a clear error.
//      The server binaries link against the SYSTEM libpq.so.5, so
//      this check also guarantees the system libpq before restoring
//      (or accepting) them: when it is missing, restore-client.sh
//      runs first (it installs libpq5), and the binary is run
//      (`postgres --version` as pgtest) to prove it loads.
//   3. Protected credential file (the .pgpass file exists, mode 0600,
//      holds a valid entry for the direct host, and for the pooler
//      host when one is configured).
//   4. Encryption key availability (the key file exists, mode 600,
//      loads as 32 bytes; or BACKUP_ENCRYPTION_KEY loads as 32 bytes).
//   5. TLS certificate verification (the CA file exists and its
//      SHA-256 fingerprint matches the published Supabase Root 2021
//      CA fingerprint). Only enforced when the sslmode is verify-full
//      or verify-ca; a weaker sslmode (isolated test servers only) is
//      recorded, not treated as a pass for the fingerprint.
//   6. Database connectivity (a live connection as backup_reader
//      succeeds; a read-only count of the tools table).
//   7. Available storage (free space on the backup store and on /tmp).
//   8. Backup lock status (no live lock held by another process; a
//      stale lock is reported, not removed: acquireLock clears it).
//
// The password never appears in any argument, environment variable,
// log line, error message, or file written by this module: it travels
// only inside the 0600 .pgpass file, which libpq reads through
// PGPASSFILE. No em dashes in this file.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadKeyFromEnv } from "./crypto.mjs";
import {
  PG_DATABASE,
  PG_USER,
  PG_SERVER_USER,
  DEFAULT_PGPASS_FILE,
  checkPgDumpVersion,
  validatePgpassFile,
  resolvePgHosts,
  resolvePgTls,
  checkCaBundle,
  findPgServerBinaries,
} from "./pgdump.mjs";
import { defaultStoreDir } from "./store.mjs";

// Published SHA-256 fingerprint of the Supabase Root 2021 CA
// (supabase-prod-ca-2021.crt). Verified 5 Dec 2026 with openssl
// against the workspace copy: subject C = US, ST = Delware,
// L = New Castle, O = Supabase Inc, CN = Supabase Root 2021 CA,
// valid 28 Apr 2021 to 26 Apr 2031.
export const EXPECTED_CA_FINGERPRINT =
  "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA";

// Storage thresholds. Grounded 5 Dec 2026: a complete backup is about
// 6 MB in the store (plus a 6 MB mirror copy), the raw dump is about
// 305 KB, and an isolated PostgreSQL data directory is about 39 MB
// in /tmp. The thresholds leave roughly 5x headroom on both sides.
export const MIN_STORE_FREE_BYTES = 100 * 1024 * 1024;
export const MIN_TMP_FREE_BYTES = 256 * 1024 * 1024;

// A restore downloads .debs and runs dpkg; ten minutes is generous
// for the 2.3 MB client and the 17 MB server package on this VM.
export const RESTORE_TIMEOUT_MS = 10 * 60 * 1000;

const HIDDEN_BACKUPS = path.join(
  os.homedir(),
  "workspace",
  "goals",
  "ai-tools-facts-directory",
  "hidden_files",
  "backups"
);

// The verified, checksum-verified reinstall procedures (Task 06C,
// Point 2 revision, 4 Dec 2026). The preflight invokes these scripts
// as-is; it never writes a new installer and never downloads different
// packages. Their SHA-256 checks on the downloaded .debs stay intact.
export const RESTORE_CLIENT_SCRIPT = path.join(
  HIDDEN_BACKUPS,
  "task06c-point2-revision-2026-12-04",
  "restore-client.sh"
);
export const RESTORE_SERVER_SCRIPT = path.join(
  HIDDEN_BACKUPS,
  "task06c-point2-revision-2026-12-04",
  "restore-pg-server.sh"
);

// The persistent workspace client: the verified client .debs
// (libpq5 19.0, postgresql-client-common 297, postgresql-client-17
// 17.12) extracted with dpkg-deb -x into workspace storage, which
// survives a VM replacement. The .debs themselves are cached in
// pg-client-debs/ with their SHA-256 values verified against
// restore-client.sh, so the extracted tree can be rebuilt offline.
export const WORKSPACE_CLIENT_DIR = path.join(HIDDEN_BACKUPS, "pg-client-17");
export const WORKSPACE_CLIENT_DEBS_DIR = path.join(HIDDEN_BACKUPS, "pg-client-debs");

export class PreflightError extends Error {
  constructor(check, message) {
    super(`Preflight check ${check} failed: ${message}`);
    this.name = "PreflightError";
    this.check = check;
  }
}

// Convert any error from a delegated check into a PreflightError
// for the given check number, so every failure names its check.
// A PreflightError passes through unchanged.
function asPreflight(check, fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof PreflightError) throw err;
    throw new PreflightError(check, err.message);
  }
}

function resolveFromEnv(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

export function resolveWorkspaceClientDir(env = process.env) {
  return env.BACKUP_PG_CLIENT_DIR
    ? path.resolve(env.BACKUP_PG_CLIENT_DIR)
    : WORKSPACE_CLIENT_DIR;
}

// The real client binaries inside an extracted .deb tree. /usr/bin
// holds only pg_wrapper symlinks (a Perl dispatcher that reads cluster
// configuration), so the preflight uses the real ELF binaries under
// /usr/lib/postgresql/17/bin directly.
export function workspaceClientPaths(clientDir) {
  const bin = path.join(clientDir, "usr", "lib", "postgresql", "17", "bin");
  const lib = path.join(clientDir, "usr", "lib", "x86_64-linux-gnu");
  return {
    bin,
    lib,
    pgDump: path.join(bin, "pg_dump"),
    psql: path.join(bin, "psql"),
    pgRestore: path.join(bin, "pg_restore"),
  };
}

export function workspaceClientPresent(clientDir) {
  const p = workspaceClientPaths(clientDir);
  return (
    fs.existsSync(p.pgDump) &&
    fs.existsSync(p.psql) &&
    fs.existsSync(p.pgRestore) &&
    fs.existsSync(path.join(p.lib, "libpq.so.5"))
  );
}

// Point this process (and every child it spawns) at the workspace
// client: its bin directory first on PATH, its libpq directory first
// on LD_LIBRARY_PATH. The system paths stay as fallbacks. This only
// affects processes spawned after the call; it does not reload
// anything in the current Node process.
export function applyWorkspaceClientEnv(clientDir) {
  const p = workspaceClientPaths(clientDir);
  const pathParts = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  if (!pathParts.includes(p.bin)) {
    process.env.PATH = [p.bin, ...pathParts].join(path.delimiter);
  }
  const ldParts = (process.env.LD_LIBRARY_PATH || "").split(path.delimiter).filter(Boolean);
  if (!ldParts.includes(p.lib)) {
    process.env.LD_LIBRARY_PATH = [p.lib, ...ldParts].join(path.delimiter);
  }
  return p;
}

function childEnvWithWorkspaceLib(clientDir) {
  if (!clientDir) return { ...process.env };
  const p = workspaceClientPaths(clientDir);
  const ldParts = (process.env.LD_LIBRARY_PATH || "").split(path.delimiter).filter(Boolean);
  const libPath = ldParts.includes(p.lib)
    ? process.env.LD_LIBRARY_PATH
    : [p.lib, ...ldParts].join(path.delimiter);
  return { ...process.env, LD_LIBRARY_PATH: libPath };
}

// Run one of the verified restore scripts. Returns the combined
// output (trimmed). Throws a PreflightError for the given check when
// the script is missing, cannot be started, times out, or exits
// non-zero. The scripts need root (dpkg -i for the client; useradd
// and chown for the server), so a non-root runner fails here with the
// exact permission named instead of a misleading install error.
export function runRestoreScript(scriptPath, label, { check = 0, timeoutMs = RESTORE_TIMEOUT_MS, extraEnv = {} } = {}) {
  if (typeof process.getuid === "function" && process.getuid() !== 0) {
    throw new PreflightError(
      check,
      `${label} restore needs root (the runner runs as uid ${process.getuid()}, not root). ` +
        `The restore script ${scriptPath} runs dpkg and, for the server, useradd and chown, which all need root. ` +
        `Run the backup as root, or restore the tools by hand with: bash ${scriptPath}`
    );
  }
  if (!fs.existsSync(scriptPath)) {
    throw new PreflightError(
      check,
      `${label} restore script not found: ${scriptPath}. The verified restore procedure is missing; restore the tools by hand.`
    );
  }
  const result = spawnSync("bash", [scriptPath], {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...extraEnv },
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`.trim().slice(-2000);
  if (result.error) {
    throw new PreflightError(
      check,
      `${label} restore failed to run (${scriptPath}): ${result.error.message}. Output: ${output || "(none)"}`
    );
  }
  if (result.status !== 0) {
    throw new PreflightError(
      check,
      `${label} restore script exited ${result.status} (${scriptPath}). The tools were not restored; the backup stops here. Output: ${output || "(none)"}`
    );
  }
  return output;
}

// Check 1: PostgreSQL client availability and version. Prefers the
// workspace client, falls back to the system PATH, and restores the
// system client with restore-client.sh when neither has the tools
// (unless restoration is disabled). Returns
// { source, version, binDir, restored } and points the process at the
// chosen binaries. Throws a PreflightError naming check 1.
export function checkClient({ restoreClientScript, noRestore, clientDir = resolveWorkspaceClientDir() }) {
  // Preferred path: the persistent workspace client.
  if (workspaceClientPresent(clientDir)) {
    const p = applyWorkspaceClientEnv(clientDir);
    const v = asPreflight(1, () => checkPgDumpVersion(p.pgDump));
    return { source: "workspace", version: v.raw, binDir: p.bin, restored: false };
  }
  // Fallback: the system client on PATH.
  try {
    const v = checkPgDumpVersion();
    return { source: "system", version: v.raw, binDir: null, restored: false };
  } catch (err) {
    // Not present, not runnable, or too old: the verified restore
    // replaces it. A too-old client is unusable the same way a
    // missing one is (a pg_dump 16 client aborts on the PostgreSQL
    // 17 server), so it goes through the same restore path.
  }
  if (noRestore) {
    throw new PreflightError(
      1,
      "pg_dump, psql, and pg_restore are not available (checked the workspace client and the system PATH), and automatic restoration is disabled (BACKUP_PREFLIGHT_NO_RESTORE=1). " +
        `Restore the client by hand with: bash ${restoreClientScript}`
    );
  }
  // The client .debs are downloaded into the workspace cache, so the
  // download survives a VM replacement and the next restore can reuse
  // the verified files.
  runRestoreScript(restoreClientScript, "client", {
    check: 1,
    extraEnv: { WORK: WORKSPACE_CLIENT_DEBS_DIR },
  });
  // Re-check after the restore: the script must have produced usable tools.
  try {
    const v = checkPgDumpVersion();
    return { source: "system", version: v.raw, binDir: null, restored: true };
  } catch (err) {
    throw new PreflightError(
      1,
      `The client restore script finished but pg_dump is still not usable afterwards: ${err.message}. The backup stops here.`
    );
  }
}

// Check 2: isolated-server binaries (initdb, postgres, pg_ctl) at the
// expected location. When missing at the default location, restores
// them with restore-pg-server.sh (root only) and re-checks. A
// BACKUP_PG_SERVER_DIR override is never restored in place: the
// script always restores to the default location, so a missing
// override location fails with a clear error.
//   libpq dependency (Stage 2 close-out, 5 Dec 2026): the server
//   binaries are dynamically linked against the SYSTEM libpq.so.5
//   (installed by the libpq5 .deb), not the workspace client's copy.
//   They run via `su pgtest`, which does not inherit the preflight's
//   LD_LIBRARY_PATH, so the workspace lib directory cannot satisfy
//   them. Check 1 can pass via the workspace client while the system
//   libpq is still missing, so this check guarantees the system libpq
//   before it restores (or accepts) the server binaries; otherwise
//   restore-pg-server.sh fails at its own `postgres --version` step
//   (exit 127, libpq.so.5 missing) and the backup stops. Existence
//   alone is not accepted: the binary is also run (`postgres
//   --version` as pgtest) to prove it can load its libraries.

// The loader's own view of whether the system libpq.so.5 is
// available: ldconfig -p lists it exactly when a dynamically linked
// binary can load it.
export function systemLibpqPresent() {
  const result = spawnSync("ldconfig", ["-p"], { encoding: "utf8", timeout: 10000 });
  if (result.error || result.status !== 0) return false;
  return /(^|\s)libpq\.so\.5(\s|$)/.test(result.stdout || "");
}

// Run the server binaries as pgtest and confirm they start (print
// their version). This is the ground truth that the binaries can load
// their shared libraries. Existence alone (findPgServerBinaries)
// does not prove this. Both initdb and postgres are checked: initdb
// is the libpq-sensitive one (it links libpq.so.5, so a missing
// system libpq makes `initdb --version` fail with exit 127), while
// postgres itself does not link libpq. Returns { ok, detail } where
// detail is the version line on success or the failure output on
// failure. `su` is invoked by absolute path (/usr/bin/su) so a PATH
// that hides the system tools (as the preflight tests do) does not
// make this check fail spuriously.
export function serverBinaryRuns(serverDir) {
  let found;
  try {
    found = findPgServerBinaries(serverDir);
  } catch (err) {
    return { ok: false, detail: err.message };
  }
  const su = fs.existsSync("/usr/bin/su") ? "/usr/bin/su" : "su";
  for (const name of ["initdb", "postgres"]) {
    const binary = found[name];
    const result = spawnSync(su, [PG_SERVER_USER, "-c", `"${binary}" --version`], {
      encoding: "utf8",
      timeout: 30000,
    });
    if (result.error) return { ok: false, detail: `${name}: ${result.error.message}` };
    if (result.status !== 0) {
      return { ok: false, detail: `${name}: ${(result.stderr || result.stdout || "").trim().slice(0, 300) || `exit ${result.status}`}` };
    }
  }
  return { ok: true, detail: "initdb and postgres --version both run" };
}

// Restore the system client (which installs the system libpq5) as
// part of check 2. The client restore script needs root, like the
// server restore, and it reuses the verified .debs.
function restoreClientForCheck2({ restoreClientScript, noRestore }) {
  if (noRestore) {
    throw new PreflightError(
      2,
      "The PostgreSQL 17 server binaries cannot load the system libpq.so.5, and automatic restoration is disabled (BACKUP_PREFLIGHT_NO_RESTORE=1). " +
        `Restore the client by hand with: bash ${restoreClientScript}`
    );
  }
  runRestoreScript(restoreClientScript, "client", {
    check: 2,
    extraEnv: { WORK: WORKSPACE_CLIENT_DEBS_DIR },
  });
}

export function checkServerBinaries({ restoreServerScript, restoreClientScript, noRestore, serverDir, serverDirOverridden }) {
  // Binaries present: verify they RUN, not just exist. A missing
  // system libpq makes them fail with exit 127 even though the files
  // are present; that must be caught here, not later at the isolated
  // restore. When the failure names libpq, restore the system client
  // (which installs libpq5) and re-verify once.
  try {
    const found = findPgServerBinaries(serverDir);
    const runs = serverBinaryRuns(serverDir);
    if (runs.ok) return { bin: found.bin, restored: false };
    if (!/libpq/.test(runs.detail)) {
      throw new PreflightError(
        2,
        `PostgreSQL 17 server binary ${found.postgres} does not run: ${runs.detail}. Restore the server by hand with: bash ${restoreServerScript}`
      );
    }
    restoreClientForCheck2({ restoreClientScript, noRestore });
    const retry = serverBinaryRuns(serverDir);
    if (!retry.ok) {
      throw new PreflightError(
        2,
        `The client restore finished but the server binary still does not run: ${retry.detail}. The backup stops here.`
      );
    }
    return { bin: found.bin, restored: false, clientRestored: true };
  } catch (err) {
    if (err instanceof PreflightError) throw err;
    // findPgServerBinaries threw: the binaries are missing.
  }
  if (serverDirOverridden) {
    throw new PreflightError(
      2,
      `PostgreSQL 17 server binaries are missing at the overridden BACKUP_PG_SERVER_DIR=${serverDir}. ` +
        "The restore script always restores to the default location (/home/pgtest/pgserver), so it cannot repair an override. " +
        "Point BACKUP_PG_SERVER_DIR at the restored location, or unset it."
    );
  }
  if (noRestore) {
    throw new PreflightError(
      2,
      "PostgreSQL 17 server binaries are missing at /home/pgtest/pgserver, and automatic restoration is disabled (BACKUP_PREFLIGHT_NO_RESTORE=1). " +
        `Restore the server by hand with: bash ${restoreServerScript}`
    );
  }
  // Binaries missing: the server restore script itself runs
  // `postgres --version` as pgtest, which needs the system libpq.
  // Install the system client first when libpq is missing, so the
  // server restore does not fail at its own version check (exit 127).
  let clientRestored = false;
  if (!systemLibpqPresent()) {
    restoreClientForCheck2({ restoreClientScript, noRestore });
    clientRestored = true;
  }
  runRestoreScript(restoreServerScript, "server", { check: 2 });
  try {
    const found = findPgServerBinaries(serverDir);
    const runs = serverBinaryRuns(serverDir);
    if (!runs.ok) {
      throw new PreflightError(
        2,
        `The server restore script finished but the server binary does not run: ${runs.detail}. The backup stops here.`
      );
    }
    return { bin: found.bin, restored: true, clientRestored };
  } catch (err) {
    if (err instanceof PreflightError) throw err;
    throw new PreflightError(
      2,
      `The server restore script finished but the server binaries are still missing at ${serverDir}: ${err.message}. The backup stops here.`
    );
  }
}

// Check 3: the .pgpass file exists, is mode 0600, and holds an entry
// for the direct host (and the pooler host when one is configured).
export function checkPgpass({ pgpassFile, poolerHost }) {
  const { directHost, directPort } = resolvePgHosts({ poolerHost });
  asPreflight(3, () => {
    validatePgpassFile({ filePath: pgpassFile, host: directHost, port: directPort, database: PG_DATABASE, user: PG_USER });
    if (poolerHost) {
      validatePgpassFile({ filePath: pgpassFile, host: poolerHost, port: directPort, database: PG_DATABASE, user: PG_USER });
    }
  });
  return { pgpassFile, directHost, directPort, poolerHost: poolerHost || null };
}

// Check 4: the encryption key loads as 32 bytes. When
// BACKUP_ENCRYPTION_KEY_FILE is set, the file must also exist with
// mode 600. The key value is never logged.
export function checkEncryptionKey() {
  const keyFile = process.env.BACKUP_ENCRYPTION_KEY_FILE;
  if (keyFile) {
    let stat;
    try {
      stat = fs.statSync(keyFile);
    } catch {
      throw new PreflightError(4, `Encryption key file not found: ${keyFile}. Set BACKUP_ENCRYPTION_KEY_FILE at a file holding 64 hex characters.`);
    }
    if (!stat.isFile()) throw new PreflightError(4, `Encryption key path is not a regular file: ${keyFile}.`);
    const mode = stat.mode & 0o777;
    if (mode !== 0o600) {
      throw new PreflightError(4, `Encryption key file ${keyFile} has mode ${mode.toString(8)}, not 0600. Run: chmod 600 ${keyFile}`);
    }
  }
  let key;
  try {
    key = loadKeyFromEnv();
  } catch (err) {
    throw new PreflightError(4, `Encryption key does not load as 32 bytes: ${err.message}`);
  }
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new PreflightError(4, "Encryption key does not load as 32 bytes.");
  }
  return { source: keyFile ? "file" : "environment", keyFile: keyFile || null };
}

// SHA-256 fingerprint of a PEM certificate file, formatted as
// colon-separated uppercase hex (the openssl -fingerprint format).
// Every certificate in the file is checked; the file matches when any
// of them matches the expected fingerprint.
export function caFingerprint(filePath) {
  const text = fs.readFileSync(filePath, "utf8");
  const blocks = [...text.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)];
  if (blocks.length === 0) throw new Error(`No PEM certificate found in ${filePath}.`);
  return blocks.map((m) => {
    const der = Buffer.from(m[1].replace(/\s+/g, ""), "base64");
    const hex = crypto.createHash("sha256").update(der).digest("hex").toUpperCase();
    return hex.replace(/(..)(?=..)/g, "$1:");
  });
}

// Check 5: TLS certificate verification. The CA file must exist, and
// when the sslmode is verify-full or verify-ca its fingerprint must
// match the published Supabase Root 2021 CA fingerprint. A weaker
// sslmode (isolated test servers only) skips the fingerprint match
// and is recorded as a warning, never as a pass for the fingerprint.
export function checkCa({ sslmode, sslrootcert }) {
  asPreflight(5, () => checkCaBundle(sslrootcert));
  if (sslmode === "verify-full" || sslmode === "verify-ca") {
    let fingerprints;
    try {
      fingerprints = caFingerprint(sslrootcert);
    } catch (err) {
      throw new PreflightError(5, `Cannot read a certificate from the CA file ${sslrootcert}: ${err.message}`);
    }
    if (!fingerprints.includes(EXPECTED_CA_FINGERPRINT)) {
      throw new PreflightError(
        5,
        `CA file ${sslrootcert} does not match the published Supabase Root 2021 CA fingerprint (${EXPECTED_CA_FINGERPRINT}); got ${fingerprints.join(", ")}. ` +
          "Refusing to connect with an unverified CA."
      );
    }
    return { sslmode, sslrootcert, fingerprint: EXPECTED_CA_FINGERPRINT };
  }
  return { sslmode, sslrootcert, fingerprint: null, warning: `sslmode=${sslmode} is not verify-full; fingerprint match skipped (isolated test servers only)` };
}

// Check 6: database connectivity. A live connection as backup_reader
// succeeds and reads the tools table (read-only count). The password
// is never in the arguments or the environment: libpq reads it from
// the 0600 .pgpass file through PGPASSFILE. Tries the direct host,
// then the session pooler when one is configured.
export function checkConnectivity({ pgpassFile, clientDir, poolerHost, timeoutMs = 30000 }) {
  const { directHost, directPort } = resolvePgHosts({ poolerHost });
  const tls = resolvePgTls();
  const psql = clientDir && workspaceClientPresent(clientDir)
    ? workspaceClientPaths(clientDir).psql
    : "psql";
  const hosts = [{ host: directHost, label: "direct" }];
  if (poolerHost) hosts.push({ host: poolerHost, label: "session pooler" });
  let lastError = null;
  for (const attempt of hosts) {
    const result = spawnSync(
      psql,
      ["-h", attempt.host, "-p", String(directPort), "-U", PG_USER, "-d", PG_DATABASE, "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", "SELECT count(*) FROM public.tools"],
      {
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...childEnvWithWorkspaceLib(clientDir),
          PGPASSFILE: pgpassFile,
          PGSSLMODE: tls.sslmode,
          PGSSLROOTCERT: tls.sslrootcert,
        },
      }
    );
    if (result.error) {
      lastError = `psql failed to start: ${result.error.message}`;
      continue;
    }
    if (result.status === 0) {
      const count = Number((result.stdout || "").trim());
      if (!Number.isInteger(count) || count < 0) {
        throw new PreflightError(6, `Connectivity probe returned an unusable tools count on ${attempt.host}: ${JSON.stringify(result.stdout || "")}.`);
      }
      return { host: attempt.host, label: attempt.label, toolsCount: count };
    }
    lastError = `psql on ${attempt.host} (${attempt.label}) exited ${result.status}: ${(result.stderr || "").trim().slice(0, 300)}`;
    // An authentication or permission failure would fail the same way
    // on the pooler, so stop at once instead of retrying it.
    if (/password authentication failed|permission denied|role .* does not exist/i.test(lastError)) break;
  }
  throw new PreflightError(6, `Cannot connect to the database as ${PG_USER}: ${lastError || "unknown error"}.`);
}

// Check 7: available storage. Returns the free bytes on the backup
// store and on /tmp. Throws when either is below its threshold.
export function checkFreeSpace({ storeDir, minStoreFreeBytes = MIN_STORE_FREE_BYTES, minTmpFreeBytes = MIN_TMP_FREE_BYTES }) {
  const storeStat = fs.statfsSync(storeDir);
  const storeFree = storeStat.bfree * storeStat.bsize;
  const tmpStat = fs.statfsSync(os.tmpdir());
  const tmpFree = tmpStat.bfree * tmpStat.bsize;
  const problems = [];
  if (storeFree < minStoreFreeBytes) {
    problems.push(`backup store ${storeDir} has ${(storeFree / 1048576).toFixed(0)} MB free, below the ${minStoreFreeBytes / 1048576} MB threshold`);
  }
  if (tmpFree < minTmpFreeBytes) {
    problems.push(`/tmp has ${(tmpFree / 1048576).toFixed(0)} MB free, below the ${minTmpFreeBytes / 1048576} MB threshold (the isolated restore needs about 39 MB)`);
  }
  if (problems.length > 0) {
    throw new PreflightError(7, `Not enough free space: ${problems.join("; ")}.`);
  }
  return { storeDir, storeFreeBytes: storeFree, tmpDir: os.tmpdir(), tmpFreeBytes: tmpFree };
}

// Check 8: backup lock status. A lock held by a live process refuses
// the run (another backup is running). A stale lock (dead pid, or no
// pid and over 60 minutes old) is reported and left alone:
// acquireLock clears it when the backup proceeds. A lock held by this
// process itself passes: the preflight runs inside the backup command
// after the lock is taken in some paths.
export function checkLock({ storeDir }) {
  const lockFile = path.join(storeDir, ".backup.lock");
  let existing = null;
  try {
    existing = JSON.parse(fs.readFileSync(lockFile, "utf8"));
  } catch {
    return { status: "no lock", detail: "no lock file present" };
  }
  if (!existing || typeof existing !== "object") {
    return { status: "unreadable lock", detail: "lock file is not a JSON object; acquireLock will decide" };
  }
  if (typeof existing.pid === "number") {
    if (existing.pid === process.pid) {
      return { status: "held by this run", detail: `lock held by this process (pid ${existing.pid})` };
    }
    let alive = false;
    try {
      process.kill(existing.pid, 0);
      alive = true;
    } catch {
      alive = false;
    }
    if (alive) {
      throw new PreflightError(
        8,
        `Another backup is already running (lock held by pid ${existing.pid} since ${existing.created_utc || "unknown"}). Refusing to run concurrently.`
      );
    }
    return { status: "stale lock", detail: `lock held by dead pid ${existing.pid} since ${existing.created_utc || "unknown"}; acquireLock will clear it` };
  }
  const ageMs = Date.now() - Date.parse(existing.created_utc || "");
  if (Number.isFinite(ageMs) && ageMs < 60 * 60 * 1000) {
    throw new PreflightError(
      8,
      `Another backup may already be running (lock with no pid, ${Math.round(ageMs / 60000)} minutes old). Refusing to run concurrently.`
    );
  }
  return { status: "stale lock", detail: "lock has no pid and is over 60 minutes old; acquireLock will clear it" };
}

// Run all eight checks in order, fail fast on the first failure.
// Options (all optional; environment defaults apply):
//   pgpassFile, poolerHost, storeDir, noRestore,
//   restoreClientScript, restoreServerScript,
//   clientDir (workspace client override; BACKUP_PG_CLIENT_DIR),
//   serverDir (BACKUP_PG_SERVER_DIR override for findPgServerBinaries).
// Returns { ok: true, checks, client, server, pgpass, key, ca,
// connectivity, storage, lock, summary }. Throws PreflightError.
export function runPreflight(opts = {}) {
  const pgpassFile = opts.pgpassFile || resolveFromEnv("BACKUP_PG_PASSFILE", DEFAULT_PGPASS_FILE);
  const poolerHost = opts.poolerHost || null;
  const storeDir = opts.storeDir || defaultStoreDir();
  const noRestore =
    opts.noRestore !== undefined
      ? opts.noRestore
      : process.env.BACKUP_PREFLIGHT_NO_RESTORE === "1";
  const restoreClientScript =
    opts.restoreClientScript || resolveFromEnv("BACKUP_PREFLIGHT_RESTORE_CLIENT_SCRIPT", RESTORE_CLIENT_SCRIPT);
  const restoreServerScript =
    opts.restoreServerScript || resolveFromEnv("BACKUP_PREFLIGHT_RESTORE_SERVER_SCRIPT", RESTORE_SERVER_SCRIPT);
  const clientDir = opts.clientDir || resolveWorkspaceClientDir();
  const serverDirOverridden = Boolean(process.env.BACKUP_PG_SERVER_DIR);
  const serverDir = opts.serverDir || process.env.BACKUP_PG_SERVER_DIR || undefined;

  const checks = [];
  const record = (number, name, detail, extra = {}) => {
    const entry = { number, name, status: "pass", detail, ...extra };
    checks.push(entry);
    console.log(`Preflight ${number}/8 ${name}: pass (${detail})`);
    return entry;
  };

  // 1. PostgreSQL client.
  const client = checkClient({ restoreClientScript, noRestore, clientDir });
  record(
    1,
    "PostgreSQL client",
    `${client.source} pg_dump ${client.version}${client.restored ? "; restored by restore-client.sh" : ""}`
  );

  // 2. Isolated-server binaries.
  const server = checkServerBinaries({ restoreServerScript, restoreClientScript, noRestore, serverDir, serverDirOverridden });
  record(2, "isolated-server binaries", `${server.bin}${server.restored ? "; restored by restore-pg-server.sh" : ""}${server.clientRestored ? "; system client restored first (libpq.so.5 was missing)" : ""}`);

  // 3. Protected credential file.
  const pgpass = checkPgpass({ pgpassFile, poolerHost });
  record(3, ".pgpass file", `${pgpass.pgpassFile} (mode 0600, entry for ${pgpass.directHost}:${pgpass.directPort})`);

  // 4. Encryption key.
  const key = checkEncryptionKey();
  record(4, "encryption key", key.source === "file" ? `key file ${key.keyFile} (mode 600, 32 bytes)` : "BACKUP_ENCRYPTION_KEY (32 bytes)");

  // 5. TLS certificate verification.
  const tls = resolvePgTls();
  const ca = checkCa({ sslmode: tls.sslmode, sslrootcert: tls.sslrootcert });
  record(5, "TLS CA", ca.warning || `${ca.sslrootcert} (fingerprint matches the published Supabase Root 2021 CA)`);

  // 6. Database connectivity.
  const connectivity = checkConnectivity({ pgpassFile, clientDir, poolerHost });
  record(6, "database connectivity", `${connectivity.label} host ${connectivity.host} as ${PG_USER}; tools count ${connectivity.toolsCount}`);

  // 7. Available storage.
  const storage = checkFreeSpace({ storeDir });
  record(
    7,
    "available storage",
    `store ${(storage.storeFreeBytes / 1048576).toFixed(0)} MB free, /tmp ${(storage.tmpFreeBytes / 1048576).toFixed(0)} MB free`
  );

  // 8. Backup lock status.
  const lock = checkLock({ storeDir });
  record(8, "backup lock", lock.detail);

  const summary = `8/8 checks passed (client: ${client.source} ${client.version}; tools count ${connectivity.toolsCount}; store ${(storage.storeFreeBytes / 1048576).toFixed(0)} MB free, /tmp ${(storage.tmpFreeBytes / 1048576).toFixed(0)} MB free)`;
  return {
    ok: true,
    checks,
    client,
    server,
    pgpass: { file: pgpass.pgpassFile, host: pgpass.directHost, port: pgpass.directPort },
    key: { source: key.source },
    ca: { sslmode: ca.sslmode, sslrootcert: ca.sslrootcert, fingerprint: ca.fingerprint },
    connectivity,
    storage: {
      storeDir: storage.storeDir,
      storeFreeBytes: storage.storeFreeBytes,
      tmpDir: storage.tmpDir,
      tmpFreeBytes: storage.tmpFreeBytes,
    },
    lock: { status: lock.status },
    summary,
  };
}
