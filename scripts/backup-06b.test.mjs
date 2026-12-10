// Backup engine hardening tests (Phase 1, Task 06B).
// Run: node --test scripts/backup-06b.test.mjs
// Covers the Task 06B hardening: encryption by default, the private-table
// snapshot input (fresh live reads only, no substitution), credential
// exclusion from source snapshots, PID-based lock recovery, atomic
// manifests, unexpected-file detection, failed-backup cleanup, the
// consistency probe, mirror retention, the daily checker, and decrypt
// support in verify, restore-test, and restore-sql.
// No em dashes in this file.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { acquireLock, releaseLock, writeLatestDriveVerified } from "./backup-lib/store.mjs";
import { readManifest, verifyManifest, writeManifest } from "./backup-lib/manifest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "scripts", "backup.mjs");
const RESTORE_TEST = path.join(ROOT, "scripts", "backup-restore-test.mjs");
const RESTORE_SQL = path.join(ROOT, "scripts", "backup-restore-sql.mjs");
const CHECK = path.join(ROOT, "scripts", "backup-check.mjs");
const FAKE_KEY = "sb_publishable_TESTKEY0000000000000000000000000000";
// Test-only encryption key. Never used for a real backup.
const TEST_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

// Every temporary directory this file creates is tracked and removed
// by the file-level after hook below (Task 06C, point 6). Repeated runs
// used to leak about 30 dirs and 150 MB under /tmp per full run until
// the 512 MB tmpfs filled up and broke later runs with ENOSPC.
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
  createdTmpDirs.clear();
});

function localTools() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "data", "tools.json"), "utf8"));
}

function supabaseRows() {
  return localTools().map((t) => ({
    slug: t.slug,
    name: t.name,
    category: t.category,
    vendor: t.vendor ?? null,
    website: t.officialUrl ? new URL(t.officialUrl).origin : null,
    tagline: t.tagline ?? null,
    free_detail: t.freeDetail ?? null,
    free_short: t.freeShort ?? null,
    paid_label: t.paidLabel ?? null,
    paid_num: t.paidNum ?? null,
    comm_status: t.commStatus ?? null,
    comm_label: t.commLabel ?? null,
    card_required: t.cardRequired ?? null,
    has_free: !!t.hasFree,
    catch_text: t.catchText ?? null,
    best_for: t.bestFor ?? null,
    official_url: t.officialUrl ?? null,
    logo_url: null,
    free_pros: t.freePros ?? [],
    free_cons: t.freeCons ?? [],
    paid_pros: t.paidPros ?? [],
    paid_cons: t.paidCons ?? [],
    use_cases: t.useCases ?? [],
    alternatives: t.alternatives ?? [],
    updates: t.updates ?? [],
    added_at: t.addedAt ?? null,
    last_checked: t.lastChecked ?? null,
    created_at: "2026-12-02T00:00:00+00:00",
    updated_at: "2026-12-02T00:00:00+00:00",
  }));
}

function priceChangeRows() {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "meta.json"), "utf8"));
  const tools = localTools();
  const byName = new Map(tools.map((t) => [t.name, t.slug]));
  return (meta.updates || []).map((u, i) => ({
    id: i + 1,
    tool_slug: byName.get(u.change.split(":")[0]) || null,
    change_text: u.change,
    change_date: u.date,
    created_at: "2026-12-01T00:00:00+00:00",
  }));
}

// Fake Supabase server. Modes: ok, tools-42501, price-42501, changing
// (the tools table changes between the export fetch and the probe fetch).
function startFakeServer(mode) {
  const tools = supabaseRows();
  const changes = priceChangeRows();
  let toolRequests = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const table = url.pathname.split("/").pop();
    const limit = Number(url.searchParams.get("limit") || "1000");
    const offset = Number(url.searchParams.get("offset") || "0");
    // Honor the order parameter, as PostgREST does: the export asks for
    // slug.asc / id.asc and the backup file must hold that order.
    const ordered = (rows) => {
      const [key, dir] = (url.searchParams.get("order") || "").split(".");
      if (!key || rows.length === 0 || !(key in rows[0])) return rows;
      const sorted = [...rows].sort((a, b) => {
        const av = a[key];
        const bv = b[key];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        if (typeof av === "number" && typeof bv === "number") return av - bv;
        return String(av) < String(bv) ? -1 : 1;
      });
      return dir === "desc" ? sorted.reverse() : sorted;
    };
    const send = (rows, total) => {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Range", `${offset}-${offset + rows.length - 1}/${total}`);
      res.end(JSON.stringify(rows));
    };
    const deny = (code) => {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code, message: "permission denied for table " + table, hint: "", details: null }));
    };
    if (table === "tools") {
      if (mode === "tools-42501") return deny("42501");
      toolRequests += 1;
      let rows = ordered(tools).slice(offset, offset + limit);
      if (mode === "changing" && toolRequests > 3) {
        // The consistency probe re-fetches: same count, one changed row.
        rows = rows.map((r, i) => (offset === 0 && i === 0 ? { ...r, name: `${r.name} CHANGED` } : r));
      }
      return send(rows, tools.length);
    }
    if (table === "price_changes") {
      if (mode === "price-42501") return deny("42501");
      return send(ordered(changes).slice(offset, offset + limit), changes.length);
    }
    return deny("42501");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const close = () =>
        new Promise((done) => {
          server.closeAllConnections();
          server.close(() => done());
        });
      resolve({ server, port: server.address().port, close });
    });
  });
}

function runNode(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, ...env }, timeout: 120000 });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function runCli(args, env) {
  return runNode(CLI, args, env);
}

function baseEnv(server, storeDir, mirrorDir, extra = {}) {
  return {
    SUPABASE_URL: `http://127.0.0.1:${server.port}`,
    SUPABASE_ANON_KEY: FAKE_KEY,
    BACKUP_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    BACKUP_STORE_DIR: storeDir,
    BACKUP_MIRROR_DIR: mirrorDir,
    BACKUP_PAGE_SIZE: "200",
    BACKUP_SKIP_REMOTE_CHECK: "1",
    BACKUP_ARTIFACT_STAGING: path.join(storeDir, "staging-empty"),
    ...extra,
  };
}

function stageStaging(storeDir) {
  fs.mkdirSync(path.join(storeDir, "staging-empty"), { recursive: true });
}

function writeSnapshot(storeDir, { readUtc, subscribers, submissions, settingsCount = 2 } = {}) {
  const subs = subscribers || [
    { id: 1, email: "subscriber-one@example.invalid", source: "homepage", created_at: "2026-12-03T00:00:00+00:00" },
    { id: 2, email: "subscriber-two@example.invalid", source: "footer", created_at: "2026-12-03T01:00:00+00:00" },
  ];
  const subsRows = submissions || [
    { id: 1, name: "Fixture Tool", url: "https://example.invalid", category: "Productivity", notes: "test", status: "pending", reason: null, created_at: "2026-12-03T00:00:00+00:00" },
  ];
  const snapshot = {
    read_utc: readUtc || new Date().toISOString(),
    source: "test fixture: live SQL Editor read",
    tables: {
      newsletter_subscribers: { count: subs.length, rows: subs },
      submissions: { count: subsRows.length, rows: subsRows },
      site_settings: {
        count: settingsCount,
        rows: [
          { key: "ga4_measurement_id", value: "G-TSTM8FKTDH" },
          { key: "gsc_status", value: "verified 2026-12-02, sitemap submitted 1045 pages" },
        ].slice(0, settingsCount),
      },
    },
    sequences: { price_changes_id_seq: 12, newsletter_subscribers_id_seq: subs.length, submissions_id_seq: subsRows.length },
  };
  const file = path.join(storeDir, "private-snapshot.json");
  fs.writeFileSync(file, JSON.stringify(snapshot, null, 1), "utf8");
  return file;
}

function latestBackupId(storeDir) {
  const pointer = JSON.parse(fs.readFileSync(path.join(storeDir, "latest-verified.json"), "utf8"));
  return pointer.backup_id;
}

// A partial backup advances only the latest-partial pointer (Task 06C,
// point 4), so a partial-only store has no latest-verified.json.
function latestPartialBackupId(storeDir) {
  const pointer = JSON.parse(fs.readFileSync(path.join(storeDir, "latest-partial.json"), "utf8"));
  return pointer.backup_id;
}

function readDbFile(dir, table, keyHex) {
  // Test helper: read a database file, decrypting in memory when needed.
  const plain = path.join(dir, "database", `${table}.json`);
  const enc = `${plain}.enc`;
  if (fs.existsSync(enc)) {
    return runNodeDecrypt(enc, keyHex);
  }
  return JSON.parse(fs.readFileSync(plain, "utf8"));
}

async function runNodeDecrypt(encFile, keyHex) {
  const { decryptBuffer, loadKeyFromEnv } = await import("./backup-lib/crypto.mjs");
  const key = loadKeyFromEnv({ BACKUP_ENCRYPTION_KEY: keyHex });
  return JSON.parse(decryptBuffer(fs.readFileSync(encFile), key).toString("utf8"));
}

test("encryption is the default; --no-encrypt records the reason", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `default create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  const dir = path.join(store, id);
  assert.equal(fs.existsSync(path.join(dir, "database", "tools.json.enc")), true);
  assert.equal(fs.existsSync(path.join(dir, "database", "tools.json")), false);
  assert.equal(fs.existsSync(path.join(dir, "database", "newsletter_subscribers.json.enc")), true);
  assert.equal(fs.existsSync(path.join(dir, "database", "site_settings.json.enc")), true);
  const { manifest } = readManifest(dir);
  assert.equal(manifest.encryption.enabled, true);
  assert.equal(manifest.encryption.algorithm, "AES-256-GCM");

  const store2 = tmpDir("bkp06b-store-");
  const mirror2 = tmpDir("bkp06b-mirror-");
  stageStaging(store2);
  // --no-encrypt is refused when the private tables hold rows (Task 06C,
  // point 3), so the opt-out create uses an empty private snapshot.
  const snap2 = writeSnapshot(store2, { subscribers: [], submissions: [], settingsCount: 0 });
  const run2 = await runCli(["create", "--private-snapshot", snap2, "--no-encrypt"], baseEnv(server, store2, mirror2));
  assert.equal(run2.status, 0, `opt-out create failed: ${run2.stderr}\n${run2.stdout}`);
  const id2 = latestBackupId(store2);
  const dir2 = path.join(store2, id2);
  assert.equal(fs.existsSync(path.join(dir2, "database", "tools.json")), true);
  assert.equal(fs.existsSync(path.join(dir2, "database", "tools.json.enc")), false);
  const { manifest: manifest2 } = readManifest(dir2);
  assert.equal(manifest2.encryption.enabled, false);
  assert.match(manifest2.encryption.reason, /--no-encrypt/);
});

test("private snapshot is required; missing, stale, incomplete, and mismatched snapshots fail", async (t) => {
  const server = await startFakeServer("ok");
  t.after(() => server.close());

  // No snapshot and no flag: fails, partial dir removed, failure recorded.
  const storeA = tmpDir("bkp06b-store-");
  const mirrorA = tmpDir("bkp06b-mirror-");
  stageStaging(storeA);
  const runA = await runCli(["create"], baseEnv(server, storeA, mirrorA));
  assert.notEqual(runA.status, 0);
  assert.match(runA.stderr + runA.stdout, /--private-snapshot/);
  assert.equal(fs.readdirSync(storeA).filter((n) => n.startsWith("bkp-")).length, 0, "partial backup dir must be removed");
  assert.equal(fs.existsSync(path.join(storeA, "latest-verified.json")), false);
  const failuresA = fs.readdirSync(path.join(storeA, "failed"));
  assert.equal(failuresA.length, 1);
  assert.match(fs.readFileSync(path.join(storeA, "failed", failuresA[0]), "utf8"), /private-snapshot/);

  // Stale snapshot (25 hours old): fails.
  const storeB = tmpDir("bkp06b-store-");
  const mirrorB = tmpDir("bkp06b-mirror-");
  stageStaging(storeB);
  const stale = writeSnapshot(storeB, { readUtc: new Date(Date.now() - 25 * 3600000).toISOString() });
  const runB = await runCli(["create", "--private-snapshot", stale], baseEnv(server, storeB, mirrorB));
  assert.notEqual(runB.status, 0);
  assert.match(runB.stderr + runB.stdout, /older than 24 hours/);

  // Snapshot missing a table: fails.
  const storeC = tmpDir("bkp06b-store-");
  const mirrorC = tmpDir("bkp06b-mirror-");
  stageStaging(storeC);
  const snapC = writeSnapshot(storeC);
  const parsedC = JSON.parse(fs.readFileSync(snapC, "utf8"));
  delete parsedC.tables.submissions;
  fs.writeFileSync(snapC, JSON.stringify(parsedC), "utf8");
  const runC = await runCli(["create", "--private-snapshot", snapC], baseEnv(server, storeC, mirrorC));
  assert.notEqual(runC.status, 0);
  assert.match(runC.stderr + runC.stdout, /missing table submissions/);

  // Count does not match rows: fails.
  const storeD = tmpDir("bkp06b-store-");
  const mirrorD = tmpDir("bkp06b-mirror-");
  stageStaging(storeD);
  const snapD = writeSnapshot(storeD);
  const parsedD = JSON.parse(fs.readFileSync(snapD, "utf8"));
  parsedD.tables.newsletter_subscribers.count = 99;
  fs.writeFileSync(snapD, JSON.stringify(parsedD), "utf8");
  const runD = await runCli(["create", "--private-snapshot", snapD], baseEnv(server, storeD, mirrorD));
  assert.notEqual(runD.status, 0);
  assert.match(runD.stderr + runD.stdout, /does not match its rows/);
});

test("--allow-missing-private records tables as NOT CAPTURED, never as 0 rows", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const run = await runCli(["create", "--allow-missing-private"], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestPartialBackupId(store);
  const { manifest } = readManifest(path.join(store, id));
  for (const table of ["newsletter_subscribers", "submissions", "site_settings"]) {
    const entry = manifest.database.tables.find((x) => x.table === table);
    assert.equal(entry.rows, null, `${table} rows must be null, not 0`);
    assert.match(entry.source, /NOT CAPTURED/);
  }
  const subs = await readDbFile(path.join(store, id), "newsletter_subscribers", TEST_ENCRYPTION_KEY);
  assert.equal(subs.count, null);
  assert.equal(subs.rows, null);
  assert.match(subs.note, /NOT CAPTURED/);
  const verify = await runCli(["verify", "--backup", id], baseEnv(server, store, mirror));
  assert.equal(verify.status, 0, verify.stderr);
});

test("changed subscriber data is captured by a fresh snapshot", async (t) => {
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  stageStaging(store);
  const snapA = writeSnapshot(store, {
    subscribers: [{ id: 1, email: "first@example.invalid", source: "homepage", created_at: "2026-12-03T00:00:00+00:00" }],
  });
  assert.equal((await runCli(["create", "--private-snapshot", snapA, "--no-mirror"], baseEnv(server, store, mirror))).status, 0);
  const idA = latestBackupId(store);
  const subsA = await readDbFile(path.join(store, idA), "newsletter_subscribers", TEST_ENCRYPTION_KEY);
  assert.deepEqual(subsA.rows.map((r) => r.email), ["first@example.invalid"]);

  const snapB = writeSnapshot(store, {
    subscribers: [
      { id: 1, email: "first@example.invalid", source: "homepage", created_at: "2026-12-03T00:00:00+00:00" },
      { id: 2, email: "second@example.invalid", source: "footer", created_at: "2026-12-03T02:00:00+00:00" },
      { id: 3, email: "third@example.invalid", source: "footer", created_at: "2026-12-03T03:00:00+00:00" },
    ],
  });
  assert.equal((await runCli(["create", "--private-snapshot", snapB, "--no-mirror"], baseEnv(server, store, mirror))).status, 0);
  const idB = latestBackupId(store);
  assert.notEqual(idB, idA);
  const subsB = await readDbFile(path.join(store, idB), "newsletter_subscribers", TEST_ENCRYPTION_KEY);
  assert.equal(subsB.count, 3);
  assert.deepEqual(subsB.rows.map((r) => r.email), ["first@example.invalid", "second@example.invalid", "third@example.invalid"]);
});

test("credential files are excluded from the source snapshot", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  // Fixture source tree (Task 06C, point 6). The credential-exclusion
  // test must never touch the real repo root: an earlier version wrote
  // a fake .env.local into the repo root and deleted it in t.after,
  // which overwrote and deleted the real .env.local. The engine
  // snapshots the tree named by BACKUP_SOURCE_ROOT instead of the repo
  // root, so the fake credential files live only inside this temporary
  // fixture, and the real .env.local is never touched.
  const fixture = tmpDir("bkp06b-fixture-");
  fs.mkdirSync(path.join(fixture, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(fixture, "scripts", "backup.mjs"), "// fixture source file\n", "utf8");
  fs.writeFileSync(path.join(fixture, "README.md"), "# fixture\n", "utf8");
  const fakes = [
    [".env.local", "BACKUP_ENCRYPTION_KEY=deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef\n"],
    ["deploy-key.pem", "-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n"],
    ["backup-credentials.json", JSON.stringify({ token: "FAKE" })],
  ];
  for (const [name, content] of fakes) fs.writeFileSync(path.join(fixture, name), content, "utf8");
  const run = await runCli(
    ["create", "--private-snapshot", snap, "--no-mirror"],
    baseEnv(server, store, mirror, { BACKUP_SOURCE_ROOT: fixture })
  );
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  const { execFileSync } = await import("node:child_process");
  const listing = execFileSync("tar", ["-tzf", path.join(store, id, "source", "source-snapshot.tar.gz")], { encoding: "utf8" });
  for (const [name] of fakes) assert.equal(listing.includes(name), false, `${name} must not be in the snapshot`);
  assert.equal(listing.includes(".env.example"), false, ".env.example must not be in the snapshot");
  assert.equal(listing.includes("scripts/backup.mjs"), true, "ordinary source files must still be in the snapshot");
});

test("stale-lock recovery checks PID liveness, not age alone", async (t) => {
  const store = tmpDir("bkp06b-lock-");
  fs.mkdirSync(store, { recursive: true });
  // Live pid, 2 hours old: refused, however old it is.
  fs.writeFileSync(
    path.join(store, ".backup.lock"),
    JSON.stringify({ pid: process.pid, created_utc: new Date(Date.now() - 2 * 3600000).toISOString() }),
    "utf8"
  );
  assert.throws(() => acquireLock(store), /already running/);
  // Dead pid, seconds old: cleared at once, however fresh it is.
  const deadPid = 999999;
  try { process.kill(deadPid, 0); t.fail("pid 999999 unexpectedly exists"); } catch { /* expected: no such process */ }
  fs.writeFileSync(
    path.join(store, ".backup.lock"),
    JSON.stringify({ pid: deadPid, created_utc: new Date().toISOString() }),
    "utf8"
  );
  const lockFile = acquireLock(store);
  assert.equal(lockFile, path.join(store, ".backup.lock"));
  // releaseLock removes only a lock this process owns.
  fs.writeFileSync(
    path.join(store, ".backup.lock"),
    JSON.stringify({ pid: 12345, created_utc: new Date().toISOString() }),
    "utf8"
  );
  assert.equal(releaseLock(path.join(store, ".backup.lock")), false, "another process's lock must survive");
  assert.equal(fs.existsSync(path.join(store, ".backup.lock")), true);
  assert.equal(releaseLock(path.join(store, ".backup.lock"), 12345), true);
  assert.equal(fs.existsSync(path.join(store, ".backup.lock")), false);
  releaseLock(lockFile);
});

test("manifest writes are atomic and verification flags unexpected files", async (t) => {
  const dir = tmpDir("bkp06b-manifest-");
  fs.writeFileSync(path.join(dir, "a.txt"), "hello", "utf8");
  const manifest = {
    format_version: 1,
    files: [{ rel: "a.txt", bytes: 5, sha256: (await import("./backup-lib/manifest.mjs")).sha256File(path.join(dir, "a.txt")) }],
  };
  writeManifest(dir, manifest);
  assert.equal(fs.readdirSync(dir).filter((n) => n.includes(".tmp-")).length, 0, "no temp file left behind");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).files, manifest.files);
  const ok = verifyManifest(dir, manifest);
  assert.equal(ok.ok, true);
  fs.writeFileSync(path.join(dir, "stray.txt"), "not in the manifest", "utf8");
  const bad = verifyManifest(dir, manifest);
  assert.equal(bad.ok, false);
  assert.match(bad.problems.join(" "), /Unexpected file not listed in the manifest: stray\.txt/);
});

test("failed backup removes the partial directory and writes a failure record", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("tools-42501");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /42501/);
  assert.equal(fs.readdirSync(store).filter((n) => n.startsWith("bkp-")).length, 0);
  assert.equal(fs.existsSync(path.join(store, "latest-verified.json")), false);
  const failures = fs.readdirSync(path.join(store, "failed"));
  assert.equal(failures.length, 1);
  const record = JSON.parse(fs.readFileSync(path.join(store, "failed", failures[0]), "utf8"));
  assert.match(record.error, /42501/);
  assert.equal(record.backup_id, failures[0].replace(".json", ""));
});

test("corrupted encrypted archive and wrong or missing key fail verification", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  assert.equal((await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror))).status, 0);
  const id = latestBackupId(store);
  const encFile = path.join(store, id, "database", "tools.json.enc");
  const buf = fs.readFileSync(encFile);
  buf[Math.floor(buf.length / 2)] ^= 0xff;
  fs.writeFileSync(encFile, buf);
  // Verify with the right key fails on the tampered ciphertext.
  const verifyBad = await runCli(["verify", "--backup", id], baseEnv(server, store, mirror));
  assert.notEqual(verifyBad.status, 0);
  assert.match(verifyBad.stderr + verifyBad.stdout, /Checksum mismatch|Decryption failed/);
  // Restore the file, then verify without any key: must fail, not pass.
  assert.equal((await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror))).status, 0);
  const id2 = latestBackupId(store);
  const noKeyEnv = baseEnv(server, store, mirror);
  delete noKeyEnv.BACKUP_ENCRYPTION_KEY;
  const verifyNoKey = await runCli(["verify", "--backup", id2], noKeyEnv);
  assert.notEqual(verifyNoKey.status, 0);
  assert.match(verifyNoKey.stderr + verifyNoKey.stdout, /without a key/);
  // Wrong key fails too.
  const wrongKeyEnv = baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex") });
  const verifyWrongKey = await runCli(["verify", "--backup", id2], wrongKeyEnv);
  assert.notEqual(verifyWrongKey.status, 0);
  assert.match(verifyWrongKey.stderr + verifyWrongKey.stdout, /Decryption failed/);
});

test("consistency probe fails the backup when live data changes mid-export", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("changing");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /Consistency probe failed|changed during the export window/);
  assert.equal(fs.existsSync(path.join(store, "latest-verified.json")), false);
});

test("restore-test decrypts and restores non-empty private tables with sequences", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  assert.equal((await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror))).status, 0);
  const id = latestBackupId(store);
  const evidence = tmpDir("bkp06b-evidence-");
  const run = await runNode(RESTORE_TEST, ["--backup", id, "--store", store, "--evidence", evidence], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `restore-test failed: ${run.stdout}\n${run.stderr}`);
  const result = JSON.parse(fs.readFileSync(path.join(evidence, `restore-test-${id}.json`), "utf8"));
  assert.equal(result.failed, 0, JSON.stringify(result.results.filter((r) => !r.ok)));
  const seqCheck = result.results.find((r) => r.name === "record IDs and sequences correct");
  assert.ok(seqCheck && seqCheck.ok);
  assert.match(seqCheck.detail, /newsletter_subscribers next id 3/);
  assert.match(seqCheck.detail, /submissions next id 2/);
  const countCheck = result.results.find((r) => r.name === "table counts match the manifest");
  assert.ok(countCheck && countCheck.ok);
  assert.match(countCheck.detail, /"newsletter_subscribers":2/);
});

test("restore-test without the key fails on an encrypted backup", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  assert.equal((await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror))).status, 0);
  const id = latestBackupId(store);
  const evidence = tmpDir("bkp06b-evidence-");
  const noKeyEnv = baseEnv(server, store, mirror);
  delete noKeyEnv.BACKUP_ENCRYPTION_KEY;
  const run = await runNode(RESTORE_TEST, ["--backup", id, "--store", store, "--evidence", evidence], noKeyEnv);
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /without a key/);
});

test("restore-sql decrypts and emits private-table inserts", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  assert.equal((await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror))).status, 0);
  const id = latestBackupId(store);
  const outPath = path.join(tmpDir("bkp06b-sql-"), "restore.sql");
  const run = await runNode(RESTORE_SQL, ["--backup", id, "--store", store, "--out", outPath], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `restore-sql failed: ${run.stdout}\n${run.stderr}`);
  const sql = fs.readFileSync(outPath, "utf8");
  assert.match(sql, /INSERT INTO public\.newsletter_subscribers \(id, email, source, created_at\)/);
  assert.match(sql, /subscriber-one@example\.invalid/);
  assert.match(sql, /INSERT INTO public\.submissions \(id, name, url, category, notes, status, reason, created_at\)/);
  // Sequences use the recorded live last_values from the snapshot
  // (Task 06B completion: the restore reproduces the exact live
  // sequence positions, not MAX(id)).
  assert.match(sql, /SELECT setval\('public\.price_changes_id_seq', 12\);/);
  assert.match(sql, /SELECT setval\('public\.newsletter_subscribers_id_seq', 2\);/);
  assert.match(sql, /SELECT setval\('public\.submissions_id_seq', 1\);/);
});

test("mirror retention keeps verified history and never ends with zero verified copies", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  // Seed the mirror with 20 fabricated verified backups over 40 days.
  for (let d = 0; d < 20; d += 1) {
    const id = `bkp-202610${String(25 - d).padStart(2, "0")}-040000-x${d}`;
    const dir = path.join(mirror, id);
    fs.mkdirSync(dir, { recursive: true });
    writeManifest(dir, {
      format_version: 1,
      backup_id: id,
      created_utc: new Date(Date.UTC(2026, 9, 25 - d, 4, 0, 0)).toISOString(),
      verification_status: "verified",
      files: [],
    });
  }
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  assert.ok(fs.existsSync(path.join(mirror, id, "manifest.json")), "the new backup must be mirrored");
  const remaining = fs.readdirSync(mirror).filter((n) => n.startsWith("bkp-"));
  assert.ok(remaining.length >= 2, "the mirror must keep more than the newest backup alone");
  assert.ok(remaining.length < 21, "old mirror backups beyond retention must be pruned");
  // The newest seeded mirror backup (Oct 25) is inside the retention
  // windows and must survive.
  assert.ok(remaining.includes("bkp-20261025-040000-x0"), "the newest seeded mirror backup must survive");
  // Every remaining mirror backup is verified.
  for (const name of remaining) {
    const { manifest } = readManifest(path.join(mirror, name));
    assert.equal(manifest.verification_status, "verified");
  }
});

test("backup-check reports healthy, stale, failed, and missing-private states", async (t) => {
  const server = await startFakeServer("ok");
  t.after(() => server.close());

  // Healthy: fresh verified backup with a full private snapshot, plus a
  // Drive-verified copy. (Task 06C, point 4: the checker warns when no
  // independently verified Drive copy exists, so a healthy store needs
  // one recorded.)
  const storeHealthy = tmpDir("bkp06b-store-");
  const mirrorHealthy = tmpDir("bkp06b-mirror-");
  stageStaging(storeHealthy);
  const snap = writeSnapshot(storeHealthy);
  assert.equal((await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, storeHealthy, mirrorHealthy))).status, 0);
  const healthyId = latestBackupId(storeHealthy);
  writeLatestDriveVerified(storeHealthy, {
    backup_id: healthyId,
    drive_file_id: "test-drive-file-id",
    archive_sha256: "0".repeat(64),
    checks: ["download", "checksum", "decrypt", "restore-test"],
    verified_utc: new Date().toISOString(),
  });
  const checkHealthy = await runNode(CHECK, ["--store", storeHealthy], {});
  assert.equal(checkHealthy.status, 0, checkHealthy.stdout);
  assert.match(checkHealthy.stdout, /healthy/);

  // Stale: the same backup with verified_utc moved 30 hours back.
  const storeStale = tmpDir("bkp06b-store-");
  const mirrorStale = tmpDir("bkp06b-mirror-");
  stageStaging(storeStale);
  const snapStale = writeSnapshot(storeStale);
  assert.equal((await runCli(["create", "--private-snapshot", snapStale, "--no-mirror"], baseEnv(server, storeStale, mirrorStale))).status, 0);
  const idStale = latestBackupId(storeStale);
  const dirStale = path.join(storeStale, idStale);
  const { manifest: manifestStale } = readManifest(dirStale);
  manifestStale.verified_utc = new Date(Date.now() - 30 * 3600000).toISOString();
  writeManifest(dirStale, manifestStale);
  const checkStale = await runNode(CHECK, ["--store", storeStale], {});
  assert.notEqual(checkStale.status, 0);
  assert.match(checkStale.stdout, /FAILURE latest-verified freshness/);

  // Missing private snapshot: warns and exits 1.
  const storePartial = tmpDir("bkp06b-store-");
  const mirrorPartial = tmpDir("bkp06b-mirror-");
  stageStaging(storePartial);
  assert.equal((await runCli(["create", "--allow-missing-private", "--no-mirror"], baseEnv(server, storePartial, mirrorPartial))).status, 0);
  const checkPartial = await runNode(CHECK, ["--store", storePartial], {});
  assert.notEqual(checkPartial.status, 0);
  assert.match(checkPartial.stdout, /WARNING full backup/);

  // Failure record newer than the latest verified backup: fails.
  const storeFailed = tmpDir("bkp06b-store-");
  const mirrorFailed = tmpDir("bkp06b-mirror-");
  stageStaging(storeFailed);
  const snapFailed = writeSnapshot(storeFailed);
  assert.equal((await runCli(["create", "--private-snapshot", snapFailed, "--no-mirror"], baseEnv(server, storeFailed, mirrorFailed))).status, 0);
  fs.mkdirSync(path.join(storeFailed, "failed"), { recursive: true });
  fs.writeFileSync(
    path.join(storeFailed, "failed", "bkp-20261203-235959-ffff.json"),
    JSON.stringify({ backup_id: "bkp-20261203-235959-ffff", created_utc: new Date().toISOString(), failed_utc: new Date().toISOString(), error: "simulated failure" }),
    "utf8"
  );
  const checkFailed = await runNode(CHECK, ["--store", storeFailed], {});
  assert.notEqual(checkFailed.status, 0);
  assert.match(checkFailed.stdout, /FAILURE recent backup failure/);
});

test("encryption key file is accepted for create and verify", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const keyFile = path.join(tmpDir("bkp06b-key-"), "key.txt");
  fs.writeFileSync(keyFile, `${TEST_ENCRYPTION_KEY}\n`, "utf8");
  const env = baseEnv(server, store, mirror);
  delete env.BACKUP_ENCRYPTION_KEY;
  env.BACKUP_ENCRYPTION_KEY_FILE = keyFile;
  const run = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], env);
  assert.equal(run.status, 0, `create with key file failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  assert.ok(fs.existsSync(path.join(store, id, "database", "tools.json.enc")));
  const verify = await runCli(["verify", "--backup", id], env);
  assert.equal(verify.status, 0, verify.stderr);
});

test("permission-denied on price_changes fails the backup", async (t) => {
  const store = tmpDir("bkp06b-store-");
  const mirror = tmpDir("bkp06b-mirror-");
  const server = await startFakeServer("price-42501");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /42501/);
  assert.equal(fs.existsSync(path.join(store, "latest-verified.json")), false);
});
