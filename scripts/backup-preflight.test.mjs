// Backup preflight tests (Phase 1, Task 08B, Points 2-3).
// Run: node --test scripts/backup-preflight.test.mjs
// Covers each of the eight preflight checks (pass and fail paths),
// the missing-tools restore path (fake restore scripts, never the
// real system install), and the failed-restore stop path. The live
// end-to-end recovery test (real runner, real tools hidden) is in
// the task08b point2-3 evidence dir, not in this suite. No em dashes
// in this file. Test passwords only; no real credential is used.

import test, { after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  PreflightError,
  EXPECTED_CA_FINGERPRINT,
  WORKSPACE_CLIENT_DIR,
  RESTORE_CLIENT_SCRIPT,
  RESTORE_SERVER_SCRIPT,
  workspaceClientPaths,
  workspaceClientPresent,
  applyWorkspaceClientEnv,
  runRestoreScript,
  checkClient,
  checkServerBinaries,
  systemLibpqPresent,
  serverBinaryRuns,
  checkPgpass,
  checkEncryptionKey,
  checkCa,
  checkConnectivity,
  checkFreeSpace,
  checkLock,
  caFingerprint,
  runPreflight,
} from "./backup-lib/preflight.mjs";
import { buildPgpassContent, writePgpassFile } from "./backup-lib/pgdump.mjs";

const HIDDEN = path.join(os.homedir(), "workspace", "goals", "ai-tools-facts-directory", "hidden_files");
const REAL_CA = path.join(HIDDEN, "backups", "supabase-prod-ca-2021.crt");
const SYSTEM_CA_BUNDLE = "/etc/ssl/certs/ca-certificates.crt";
const FAKE_HOST = "127.0.0.1";
const FAKE_PORT = 54399;
const FAKE_PASSWORD = "test-password-only-not-a-real-credential";
const TEST_KEY_HEX = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

// Environment variables the tests touch, saved and restored around
// every test so one test cannot leak into the next.
const TOUCHED_ENV = [
  "BACKUP_PG_DIRECT_HOST",
  "BACKUP_PG_DIRECT_PORT",
  "BACKUP_PG_SSLROOTCERT",
  "BACKUP_PG_SSLMODE",
  "BACKUP_ENCRYPTION_KEY_FILE",
  "BACKUP_ENCRYPTION_KEY",
  "BACKUP_PG_PASSFILE",
  "BACKUP_PG_CLIENT_DIR",
  "BACKUP_PG_SERVER_DIR",
  "BACKUP_PREFLIGHT_NO_RESTORE",
  "BACKUP_PREFLIGHT_RESTORE_CLIENT_SCRIPT",
  "BACKUP_PREFLIGHT_RESTORE_SERVER_SCRIPT",
  "PATH",
  "LD_LIBRARY_PATH",
];

const savedEnv = {};
beforeEach(() => {
  for (const name of TOUCHED_ENV) savedEnv[name] = process.env[name];
});
afterEach(() => {
  for (const name of TOUCHED_ENV) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
});

// Every temporary directory this file creates is tracked and removed
// by the file-level after hook.
const createdTmpDirs = new Set();
function tmpDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdTmpDirs.add(dir);
  return dir;
}
after(() => {
  for (const dir of createdTmpDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

function writeFile(file, content, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
  if (mode !== undefined) fs.chmodSync(file, mode);
  return file;
}

function makePgpass(dir, { host = FAKE_HOST, port = FAKE_PORT, mode = 0o600 } = {}) {
  const file = path.join(dir, ".pgpass-test");
  const content = buildPgpassContent({ password: FAKE_PASSWORD, host, port });
  writePgpassFile(file, content);
  if (mode !== 0o600) fs.chmodSync(file, mode);
  return file;
}

function makeKeyFile(dir, { hex = TEST_KEY_HEX, mode = 0o600 } = {}) {
  return writeFile(path.join(dir, "test-key.txt"), `${hex}\n`, mode);
}

function useFakeHost() {
  process.env.BACKUP_PG_DIRECT_HOST = FAKE_HOST;
  process.env.BACKUP_PG_DIRECT_PORT = String(FAKE_PORT);
  process.env.BACKUP_PG_SSLROOTCERT = REAL_CA;
}

function makeFakeBin(dir) {
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  return bin;
}

function writeExecutable(file, content) {
  fs.writeFileSync(file, content, "utf8");
  fs.chmodSync(file, 0o755);
  return file;
}

// A fake psql that answers the connectivity probe with a tools count
// and ignores its arguments. Used where the test must not touch the
// network or the real database.
function installFakePsql(bin) {
  return writeExecutable(path.join(bin, "psql"), "#!/bin/sh\necho 494\n");
}

function prependPath(bin) {
  process.env.PATH = [bin, process.env.PATH || ""].filter(Boolean).join(path.delimiter);
}

// A PATH that holds only bash (as a symlink) and the given bin dir:
// the real pg_dump, psql, and pg_restore are hidden, so a test can
// prove the restore path is taken, while the restore scripts can
// still run under bash. The fake scripts use absolute paths for cat
// and chmod because PATH holds nothing else.
function hideSystemClients(bin) {
  fs.symlinkSync("/usr/bin/bash", path.join(bin, "bash"));
  process.env.PATH = bin;
  return bin;
}

test("workspace client: the extracted tree is present and complete", () => {
  assert.equal(workspaceClientPresent(WORKSPACE_CLIENT_DIR), true);
  const p = workspaceClientPaths(WORKSPACE_CLIENT_DIR);
  for (const file of [p.pgDump, p.psql, p.pgRestore]) {
    assert.equal(fs.existsSync(file), true, `missing ${file}`);
  }
  assert.equal(fs.existsSync(path.join(p.lib, "libpq.so.5")), true);
});

test("workspace client: an empty directory is not a client", () => {
  const dir = tmpDir("bkp-preflight-empty-");
  assert.equal(workspaceClientPresent(dir), false);
});

test("applyWorkspaceClientEnv prepends the workspace bin and lib once", () => {
  const beforePath = process.env.PATH || "";
  const beforeLd = process.env.LD_LIBRARY_PATH || "";
  applyWorkspaceClientEnv(WORKSPACE_CLIENT_DIR);
  applyWorkspaceClientEnv(WORKSPACE_CLIENT_DIR);
  const p = workspaceClientPaths(WORKSPACE_CLIENT_DIR);
  const pathParts = (process.env.PATH || "").split(path.delimiter);
  assert.equal(pathParts[0], p.bin);
  assert.equal(pathParts.filter((x) => x === p.bin).length, 1);
  const ldParts = (process.env.LD_LIBRARY_PATH || "").split(path.delimiter);
  assert.equal(ldParts[0], p.lib);
  assert.equal(ldParts.filter((x) => x === p.lib).length, 1);
  void beforePath;
  void beforeLd;
});

test("check 1: the workspace client is preferred when present", () => {
  const client = checkClient({
    restoreClientScript: RESTORE_CLIENT_SCRIPT,
    noRestore: true,
    clientDir: WORKSPACE_CLIENT_DIR,
  });
  assert.equal(client.source, "workspace");
  assert.match(client.version, /17\.12/);
  assert.equal(client.restored, false);
});

test("check 1: falls back to the system client when the workspace client is absent", () => {
  const dir = tmpDir("bkp-preflight-empty-");
  const client = checkClient({
    restoreClientScript: RESTORE_CLIENT_SCRIPT,
    noRestore: true,
    clientDir: dir,
  });
  assert.equal(client.source, "system");
  assert.match(client.version, /17\./);
  assert.equal(client.restored, false);
});

test("check 1: missing tools with restoration disabled fails fast and names the remedy", () => {
  const dir = tmpDir("bkp-preflight-empty-");
  const emptyBin = tmpDir("bkp-preflight-nobin-");
  process.env.PATH = emptyBin;
  assert.throws(
    () =>
      checkClient({
        restoreClientScript: RESTORE_CLIENT_SCRIPT,
        noRestore: true,
        clientDir: dir,
      }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 1);
      assert.match(err.message, /Preflight check 1 failed/);
      assert.match(err.message, /restore-client\.sh/);
      return true;
    }
  );
});

test("check 1: a successful restore makes the client usable and is recorded", () => {
  const dir = tmpDir("bkp-preflight-empty-");
  const work = tmpDir("bkp-preflight-restore-");
  const bin = makeFakeBin(work);
  hideSystemClients(bin);
  const fakeScript = writeExecutable(
    path.join(work, "fake-restore-client.sh"),
    [
      "#!/bin/bash",
      `BIN="${bin}"`,
      "printf '%s\\n' '#!/bin/sh' 'echo \"pg_dump (PostgreSQL) 17.12 (Ubuntu 17.12-1.pgdg24.04+1)\"' > \"$BIN/pg_dump\"",
      "printf '%s\\n' '#!/bin/sh' 'echo 494' > \"$BIN/psql\"",
      "printf '%s\\n' '#!/bin/sh' 'echo \"pg_restore (PostgreSQL) 17.12 (Ubuntu 17.12-1.pgdg24.04+1)\"' > \"$BIN/pg_restore\"",
      "/usr/bin/chmod +x \"$BIN/pg_dump\" \"$BIN/psql\" \"$BIN/pg_restore\"",
      "echo restored",
      "",
    ].join("\n")
  );
  const client = checkClient({
    restoreClientScript: fakeScript,
    noRestore: false,
    clientDir: dir,
  });
  assert.equal(client.source, "system");
  assert.match(client.version, /17\.12/);
  assert.equal(client.restored, true);
});

test("check 1: a failed restore stops the check with the script named", () => {
  const dir = tmpDir("bkp-preflight-empty-");
  const work = tmpDir("bkp-preflight-restore-");
  const bin = makeFakeBin(work);
  hideSystemClients(bin);
  const failingScript = writeExecutable(
    path.join(work, "fake-restore-fail.sh"),
    "#!/bin/bash\necho simulated download failure >&2\nexit 1\n"
  );
  assert.throws(
    () =>
      checkClient({
        restoreClientScript: failingScript,
        noRestore: false,
        clientDir: dir,
      }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 1);
      assert.match(err.message, /restore script exited 1/);
      assert.match(err.message, /fake-restore-fail\.sh/);
      return true;
    }
  );
});

test("check 1: a missing restore script fails with a clear error", () => {
  const dir = tmpDir("bkp-preflight-empty-");
  const work = tmpDir("bkp-preflight-restore-");
  const bin = makeFakeBin(work);
  hideSystemClients(bin);
  assert.throws(
    () =>
      checkClient({
        restoreClientScript: path.join(dir, "does-not-exist.sh"),
        noRestore: false,
        clientDir: dir,
      }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 1);
      assert.match(err.message, /restore script not found/);
      return true;
    }
  );
});

test("runRestoreScript: a script that exits 0 returns its output", () => {
  const work = tmpDir("bkp-preflight-restore-");
  const script = writeExecutable(path.join(work, "ok.sh"), "#!/bin/bash\necho restore-ok\n");
  const out = runRestoreScript(script, "client", { check: 1 });
  assert.match(out, /restore-ok/);
});

test("check 2: the server binaries are present at the default location", () => {
  const found = checkServerBinaries({
    restoreServerScript: RESTORE_SERVER_SCRIPT,
    noRestore: true,
    serverDir: undefined,
    serverDirOverridden: false,
  });
  assert.equal(found.restored, false);
  assert.match(found.bin, /pgserver/);
});

test("check 2: a missing override location fails and is never restored in place", () => {
  const dir = tmpDir("bkp-preflight-noserver-");
  assert.throws(
    () =>
      checkServerBinaries({
        restoreServerScript: RESTORE_SERVER_SCRIPT,
        noRestore: false,
        serverDir: dir,
        serverDirOverridden: true,
      }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 2);
      assert.match(err.message, /BACKUP_PG_SERVER_DIR/);
      return true;
    }
  );
});

test("check 2: missing server binaries with restoration disabled name the script", () => {
  const dir = tmpDir("bkp-preflight-noserver-");
  assert.throws(
    () =>
      checkServerBinaries({
        restoreServerScript: RESTORE_SERVER_SCRIPT,
        noRestore: true,
        serverDir: dir,
        serverDirOverridden: false,
      }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 2);
      assert.match(err.message, /restore-pg-server\.sh/);
      return true;
    }
  );
});

// Stage 2 close-out (5 Dec 2026): the server binaries link against
// the SYSTEM libpq.so.5, not the workspace client's copy. These tests
// cover the two helpers that guarantee it in check 2.
test("check 2: systemLibpqPresent reports the installed system libpq", () => {
  // This VM has the system client installed (libpq5 19.0), so the
  // loader lists libpq.so.5. The negative path (missing libpq) is
  // covered by the live end-to-end recovery test, not here.
  assert.equal(systemLibpqPresent(), true);
});

test("check 2: serverBinaryRuns confirms the default server binaries start", () => {
  const runs = serverBinaryRuns(undefined);
  assert.equal(runs.ok, true);
  assert.match(runs.detail, /initdb and postgres --version both run/);
});

test("check 2: serverBinaryRuns fails clearly for a missing server dir", () => {
  const dir = tmpDir("bkp-preflight-noserver-");
  const runs = serverBinaryRuns(dir);
  assert.equal(runs.ok, false);
  assert.match(runs.detail, /not found/);
});

test("check 3: a valid 0600 .pgpass file with a direct-host entry passes", () => {
  const dir = tmpDir("bkp-preflight-pgpass-");
  useFakeHost();
  const file = makePgpass(dir);
  const result = checkPgpass({ pgpassFile: file, poolerHost: null });
  assert.equal(result.directHost, FAKE_HOST);
  assert.equal(result.directPort, FAKE_PORT);
});

test("check 3: a missing .pgpass file fails", () => {
  const dir = tmpDir("bkp-preflight-pgpass-");
  useFakeHost();
  assert.throws(
    () => checkPgpass({ pgpassFile: path.join(dir, "no-such-file"), poolerHost: null }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 3);
      assert.match(err.message, /pgpass file not found/);
      return true;
    }
  );
});

test("check 3: a .pgpass file with the wrong mode fails", () => {
  const dir = tmpDir("bkp-preflight-pgpass-");
  useFakeHost();
  const file = makePgpass(dir, { mode: 0o640 });
  assert.throws(
    () => checkPgpass({ pgpassFile: file, poolerHost: null }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 3);
      assert.match(err.message, /not mode 0600/);
      return true;
    }
  );
});

test("check 3: a .pgpass file without an entry for the host fails", () => {
  const dir = tmpDir("bkp-preflight-pgpass-");
  useFakeHost();
  const file = makePgpass(dir, { host: "other.example.invalid", port: 5432 });
  assert.throws(
    () => checkPgpass({ pgpassFile: file, poolerHost: null }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 3);
      assert.match(err.message, /has no entry for/);
      return true;
    }
  );
});

test("check 4: a valid 600 key file passes", () => {
  const dir = tmpDir("bkp-preflight-key-");
  const file = makeKeyFile(dir);
  process.env.BACKUP_ENCRYPTION_KEY_FILE = file;
  const result = checkEncryptionKey();
  assert.equal(result.source, "file");
});

test("check 4: a missing key file fails", () => {
  const dir = tmpDir("bkp-preflight-key-");
  process.env.BACKUP_ENCRYPTION_KEY_FILE = path.join(dir, "no-such-key.txt");
  assert.throws(
    () => checkEncryptionKey(),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 4);
      assert.match(err.message, /key file not found/);
      return true;
    }
  );
});

test("check 4: a key file with the wrong mode fails", () => {
  const dir = tmpDir("bkp-preflight-key-");
  const file = makeKeyFile(dir, { mode: 0o644 });
  process.env.BACKUP_ENCRYPTION_KEY_FILE = file;
  assert.throws(
    () => checkEncryptionKey(),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 4);
      assert.match(err.message, /not 0600/);
      return true;
    }
  );
});

test("check 4: a key file with bad content fails without printing the value", () => {
  const dir = tmpDir("bkp-preflight-key-");
  const file = makeKeyFile(dir, { hex: "not-a-key" });
  process.env.BACKUP_ENCRYPTION_KEY_FILE = file;
  assert.throws(
    () => checkEncryptionKey(),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 4);
      assert.doesNotMatch(err.message, /not-a-key/);
      return true;
    }
  );
});

test("check 4: a key from the environment passes without a file", () => {
  delete process.env.BACKUP_ENCRYPTION_KEY_FILE;
  process.env.BACKUP_ENCRYPTION_KEY = TEST_KEY_HEX;
  const result = checkEncryptionKey();
  assert.equal(result.source, "environment");
});

test("check 5: the real Supabase CA fingerprint matches the published one", () => {
  const fingerprints = caFingerprint(REAL_CA);
  assert.ok(fingerprints.includes(EXPECTED_CA_FINGERPRINT));
  const result = checkCa({ sslmode: "verify-full", sslrootcert: REAL_CA });
  assert.equal(result.fingerprint, EXPECTED_CA_FINGERPRINT);
});

test("check 5: a different CA bundle fails the fingerprint match", () => {
  assert.throws(
    () => checkCa({ sslmode: "verify-full", sslrootcert: SYSTEM_CA_BUNDLE }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 5);
      assert.match(err.message, /does not match the published Supabase Root 2021 CA fingerprint/);
      return true;
    }
  );
});

test("check 5: a weaker sslmode skips the fingerprint match and records a warning", () => {
  const result = checkCa({ sslmode: "prefer", sslrootcert: REAL_CA });
  assert.equal(result.fingerprint, null);
  assert.match(result.warning, /not verify-full/);
});

test("check 5: a missing CA file fails", () => {
  assert.throws(
    () => checkCa({ sslmode: "verify-full", sslrootcert: "/nonexistent/ca.crt" }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 5);
      return true;
    }
  );
});

test("check 6: an unreachable database host fails with a clear error", () => {
  const dir = tmpDir("bkp-preflight-conn-");
  process.env.BACKUP_PG_DIRECT_HOST = FAKE_HOST;
  process.env.BACKUP_PG_DIRECT_PORT = "59999";
  process.env.BACKUP_PG_SSLROOTCERT = REAL_CA;
  const pgpassFile = makePgpass(dir, { port: 59999 });
  assert.throws(
    () => checkConnectivity({ pgpassFile, clientDir: WORKSPACE_CLIENT_DIR, poolerHost: null, timeoutMs: 15000 }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 6);
      assert.match(err.message, /Cannot connect to the database as backup_reader/);
      return true;
    }
  );
});

test("check 6: a working psql probe returns the tools count", () => {
  const dir = tmpDir("bkp-preflight-conn-");
  const bin = makeFakeBin(dir);
  installFakePsql(bin);
  prependPath(bin);
  useFakeHost();
  const pgpassFile = makePgpass(dir);
  const result = checkConnectivity({ pgpassFile, clientDir: tmpDir("bkp-preflight-empty-"), poolerHost: null });
  assert.equal(result.host, FAKE_HOST);
  assert.equal(result.label, "direct");
  assert.equal(result.toolsCount, 494);
});

test("check 7: impossible thresholds fail, zero thresholds pass", () => {
  const dir = tmpDir("bkp-preflight-store-");
  assert.throws(
    () => checkFreeSpace({ storeDir: dir, minStoreFreeBytes: Number.MAX_SAFE_INTEGER, minTmpFreeBytes: 0 }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 7);
      assert.match(err.message, /Not enough free space/);
      return true;
    }
  );
  const ok = checkFreeSpace({ storeDir: dir, minStoreFreeBytes: 0, minTmpFreeBytes: 0 });
  assert.ok(ok.storeFreeBytes > 0);
  assert.ok(ok.tmpFreeBytes > 0);
});

test("check 8: no lock file passes", () => {
  const dir = tmpDir("bkp-preflight-lock-");
  const result = checkLock({ storeDir: dir });
  assert.equal(result.status, "no lock");
});

test("check 8: a lock held by this run passes", () => {
  const dir = tmpDir("bkp-preflight-lock-");
  fs.writeFileSync(
    path.join(dir, ".backup.lock"),
    JSON.stringify({ pid: process.pid, created_utc: new Date().toISOString() }, null, 1)
  );
  const result = checkLock({ storeDir: dir });
  assert.equal(result.status, "held by this run");
});

test("check 8: a lock held by a dead process is reported stale, not removed", async () => {
  const dir = tmpDir("bkp-preflight-lock-");
  const child = spawn(process.execPath, ["-e", ""]);
  const deadPid = child.pid;
  await new Promise((resolve) => child.on("exit", resolve));
  fs.writeFileSync(
    path.join(dir, ".backup.lock"),
    JSON.stringify({ pid: deadPid, created_utc: new Date().toISOString() }, null, 1)
  );
  const result = checkLock({ storeDir: dir });
  assert.equal(result.status, "stale lock");
  assert.equal(fs.existsSync(path.join(dir, ".backup.lock")), true);
});

test("check 8: a lock held by a live process refuses the run", async () => {
  const dir = tmpDir("bkp-preflight-lock-");
  const sleeper = spawn("sleep", ["30"]);
  try {
    fs.writeFileSync(
      path.join(dir, ".backup.lock"),
      JSON.stringify({ pid: sleeper.pid, created_utc: new Date().toISOString() }, null, 1)
    );
    assert.throws(
      () => checkLock({ storeDir: dir }),
      (err) => {
        assert.ok(err instanceof PreflightError);
        assert.equal(err.check, 8);
        assert.match(err.message, /Another backup is already running/);
        assert.ok(err.message.includes(String(sleeper.pid)));
        return true;
      }
    );
  } finally {
    sleeper.kill("SIGKILL");
  }
});

test("check 8: a lock with no pid under 60 minutes old refuses the run", () => {
  const dir = tmpDir("bkp-preflight-lock-");
  fs.writeFileSync(
    path.join(dir, ".backup.lock"),
    JSON.stringify({ created_utc: new Date().toISOString() }, null, 1)
  );
  assert.throws(
    () => checkLock({ storeDir: dir }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 8);
      return true;
    }
  );
});

test("runPreflight: all eight checks pass with test doubles (no network, no live database)", () => {
  const dir = tmpDir("bkp-preflight-full-");
  const storeDir = path.join(dir, "store");
  fs.mkdirSync(storeDir, { recursive: true });
  const bin = makeFakeBin(dir);
  installFakePsql(bin);
  prependPath(bin);
  useFakeHost();
  const pgpassFile = makePgpass(dir);
  const keyFile = makeKeyFile(dir);
  process.env.BACKUP_ENCRYPTION_KEY_FILE = keyFile;
  const result = runPreflight({
    pgpassFile,
    poolerHost: null,
    storeDir,
    noRestore: true,
    clientDir: tmpDir("bkp-preflight-empty-"),
  });
  assert.equal(result.ok, true);
  assert.equal(result.checks.length, 8);
  assert.ok(result.checks.every((c) => c.status === "pass"));
  assert.equal(result.connectivity.toolsCount, 494);
  assert.equal(result.client.source, "system");
  assert.match(result.summary, /8\/8 checks passed/);
});

test("runPreflight: a bad .pgpass file fails at check 3 before the key check", () => {
  const dir = tmpDir("bkp-preflight-full-");
  const storeDir = path.join(dir, "store");
  fs.mkdirSync(storeDir, { recursive: true });
  useFakeHost();
  process.env.BACKUP_ENCRYPTION_KEY_FILE = path.join(dir, "no-such-key.txt");
  assert.throws(
    () =>
      runPreflight({
        pgpassFile: path.join(dir, "no-such-pgpass"),
        poolerHost: null,
        storeDir,
        noRestore: true,
        clientDir: tmpDir("bkp-preflight-empty-"),
      }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 3);
      return true;
    }
  );
});

test("runPreflight: missing tools fail at check 1 before any later check", () => {
  const dir = tmpDir("bkp-preflight-full-");
  const storeDir = path.join(dir, "store");
  fs.mkdirSync(storeDir, { recursive: true });
  process.env.PATH = tmpDir("bkp-preflight-nobin-");
  assert.throws(
    () =>
      runPreflight({
        pgpassFile: path.join(dir, "no-such-pgpass"),
        poolerHost: null,
        storeDir,
        noRestore: true,
        clientDir: tmpDir("bkp-preflight-empty-"),
      }),
    (err) => {
      assert.ok(err instanceof PreflightError);
      assert.equal(err.check, 1);
      return true;
    }
  );
});

test("runPreflight: a fake restore makes the whole run pass and records it", () => {
  const dir = tmpDir("bkp-preflight-full-");
  const storeDir = path.join(dir, "store");
  fs.mkdirSync(storeDir, { recursive: true });
  const bin = makeFakeBin(dir);
  hideSystemClients(bin);
  const fakeScript = writeExecutable(
    path.join(dir, "fake-restore-client.sh"),
    [
      "#!/bin/bash",
      `BIN="${bin}"`,
      "printf '%s\\n' '#!/bin/sh' 'echo \"pg_dump (PostgreSQL) 17.12 (Ubuntu 17.12-1.pgdg24.04+1)\"' > \"$BIN/pg_dump\"",
      "printf '%s\\n' '#!/bin/sh' 'echo 494' > \"$BIN/psql\"",
      "printf '%s\\n' '#!/bin/sh' 'echo \"pg_restore (PostgreSQL) 17.12 (Ubuntu 17.12-1.pgdg24.04+1)\"' > \"$BIN/pg_restore\"",
      "/usr/bin/chmod +x \"$BIN/pg_dump\" \"$BIN/psql\" \"$BIN/pg_restore\"",
      "",
    ].join("\n")
  );
  useFakeHost();
  const pgpassFile = makePgpass(dir);
  const keyFile = makeKeyFile(dir);
  process.env.BACKUP_ENCRYPTION_KEY_FILE = keyFile;
  const result = runPreflight({
    pgpassFile,
    poolerHost: null,
    storeDir,
    noRestore: false,
    restoreClientScript: fakeScript,
    clientDir: tmpDir("bkp-preflight-empty-"),
  });
  assert.equal(result.ok, true);
  assert.equal(result.client.restored, true);
  assert.equal(result.checks.length, 8);
});
