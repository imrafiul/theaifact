// Backup engine tests (Phase 1, Task 06).
// Run: node --test scripts/backup.test.mjs
// Uses a local fake Supabase server (plain HTTP on 127.0.0.1) so the CLI is
// tested end to end without touching production. Fixture data is built from
// the real local catalog, so the success path exercises the real 494 tools.
// The CLI is spawned ASYNCHRONOUSLY: a synchronous spawn would block this
// process's event loop, and the fake server could never answer the CLI's
// requests (a deadlock that looks like a 30-second fetch timeout).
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

import { fetchTable } from "./backup-lib/fetch-db.mjs";
import { decryptBuffer, encryptBuffer, loadKeyFromEnv } from "./backup-lib/crypto.mjs";
import { readManifest, verifyManifest, writeManifest, sha256File } from "./backup-lib/manifest.mjs";
import { planRetention } from "./backup-lib/retention.mjs";
import { readProtectedRecoveryPoints } from "./backup-lib/store.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "scripts", "backup.mjs");
const FAKE_KEY = "sb_publishable_TESTKEY0000000000000000000000000000";
// Test-only encryption key. Never used for a real backup. It is a fixed
// fixture value so the default-encryption path can run in tests.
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
  // Map the 25-field local catalog to the 29-column Supabase shape.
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
  return (meta.updates || []).map((u, i) => {
    const name = u.change.split(":")[0];
    return {
      id: i + 1,
      tool_slug: byName.get(name) || null,
      change_text: u.change,
      change_date: u.date,
      created_at: "2026-12-01T00:00:00+00:00",
    };
  });
}

// Fake Supabase server. mode controls the failure injected.
// Modes: ok, tools-42501, incomplete, missing-table, malformed, network-fail,
//        price-42501 (price_changes denied; create must fail because it is required)
function startFakeServer(mode) {
  const tools = supabaseRows();
  const changes = priceChangeRows();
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
    if (mode === "network-fail" && table === "tools") {
      req.socket.destroy();
      return;
    }
    if (table === "tools") {
      if (mode === "tools-42501") return deny("42501");
      if (mode === "malformed") {
        res.setHeader("Content-Type", "application/json");
        res.end("{not json");
        return;
      }
      if (mode === "incomplete") {
        // First page is full; the second page is short while the total stays 494.
        if (offset === 0) return send(ordered(tools).slice(0, limit), tools.length);
        return send(ordered(tools).slice(offset, offset + 100), tools.length);
      }
      return send(ordered(tools).slice(offset, offset + limit), tools.length);
    }
    if (table === "price_changes") {
      if (mode === "missing-table") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ code: "PGRST205", message: "Could not find the table 'public.price_changes' in the schema cache" }));
        return;
      }
      if (mode === "price-42501") return deny("42501");
      return send(ordered(changes).slice(offset, offset + limit), changes.length);
    }
    // Private tables: always denied, as in production.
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

// Async spawn: the fake server lives in this process, so the CLI must run
// without blocking this process's event loop. spawnSync would deadlock.
function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, ...env },
      timeout: 120000,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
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

function snapshotPath(storeDir) {
  return path.join(storeDir, "private-snapshot.json");
}

function stagePrivateSnapshot(storeDir, rows = {}) {
  // Fresh live-read fixture: 2 subscribers, 1 submission, 2 settings.
  // Tests that need different private data pass their own rows.
  fs.mkdirSync(path.join(storeDir, "staging-empty"), { recursive: true });
  const snapshot = {
    read_utc: new Date().toISOString(),
    source: "test fixture: live SQL Editor read",
    tables: {
      newsletter_subscribers: {
        count: rows.subscribers ? rows.subscribers.length : 2,
        rows: rows.subscribers || [
          { id: 1, email: "subscriber-one@example.invalid", source: "homepage", created_at: "2026-12-03T00:00:00+00:00" },
          { id: 2, email: "subscriber-two@example.invalid", source: "footer", created_at: "2026-12-03T01:00:00+00:00" },
        ],
      },
      submissions: {
        count: rows.submissions ? rows.submissions.length : 1,
        rows: rows.submissions || [
          { id: 1, name: "Fixture Tool", url: "https://example.invalid", category: "Productivity", notes: "test", status: "pending", reason: null, created_at: "2026-12-03T00:00:00+00:00" },
        ],
      },
      site_settings: {
        count: 2,
        rows: [
          { key: "ga4_measurement_id", value: "G-TSTM8FKTDH" },
          { key: "gsc_status", value: "verified 2026-12-02, sitemap submitted 1045 pages" },
        ],
      },
    },
    sequences: { price_changes_id_seq: 12, newsletter_subscribers_id_seq: 2, submissions_id_seq: 1 },
  };
  fs.writeFileSync(snapshotPath(storeDir), JSON.stringify(snapshot, null, 1), "utf8");
  return snapshotPath(storeDir);
}

function latestBackupId(storeDir) {
  const pointer = JSON.parse(fs.readFileSync(path.join(storeDir, "latest-verified.json"), "utf8"));
  return pointer.backup_id;
}

test("successful complete backup end to end", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  assert.match(id, /^bkp-/);
  const dir = path.join(store, id);
  const { manifest } = readManifest(dir);
  assert.equal(manifest.verification_status, "verified");
  assert.equal(manifest.database.tables.find((x) => x.table === "tools").rows, 494);
  assert.equal(manifest.database.tables.find((x) => x.table === "price_changes").rows, 12);
  assert.equal(manifest.database.tables.find((x) => x.table === "newsletter_subscribers").rows, 2);
  assert.equal(manifest.database.tables.find((x) => x.table === "submissions").rows, 1);
  assert.equal(manifest.database.tables.find((x) => x.table === "site_settings").rows, 2);
  assert.match(manifest.database.tables.find((x) => x.table === "site_settings").source, /live SQL Editor read/);
  assert.equal(manifest.encryption.enabled, true);
  assert.ok(fs.existsSync(path.join(dir, "database", "tools.json.enc")));
  assert.ok(fs.existsSync(path.join(dir, "database", "newsletter_subscribers.json.enc")));
  assert.equal(manifest.mirror.verified, true);
  assert.ok(fs.existsSync(path.join(mirror, id, "manifest.json")));
  assert.ok(fs.existsSync(path.join(dir, "source", "source-snapshot.tar.gz")));
  const verify = await runCli(["verify", "--latest"], baseEnv(server, store, mirror));
  assert.equal(verify.status, 0, verify.stderr);
  const list = await runCli(["list"], baseEnv(server, store, mirror));
  assert.match(list.stdout, new RegExp(id));
});

test("permission-denied on a required table fails the backup", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("tools-42501");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /42501/);
  assert.equal(fs.existsSync(path.join(store, "latest-verified.json")), false);
});

test("service_role key is refused", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const run = await runCli(
    ["create", "--private-snapshot", snap],
    baseEnv(server, store, mirror, { SUPABASE_ANON_KEY: "sb_secret_FAKEKEY123" })
  );
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /service_role|secret/i);
});

test("network failure during export fails the backup", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("network-fail");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.equal(fs.existsSync(path.join(store, "latest-verified.json")), false);
});

test("incomplete export (Content-Range mismatch) fails the backup", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("incomplete");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /incomplete/i);
  assert.equal(fs.existsSync(path.join(store, "latest-verified.json")), false);
});

test("missing table fails the backup", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("missing-table");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /404|PGRST205/);
});

test("malformed JSON fails the backup", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("malformed");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /malformed JSON/i);
});

test("fetch rejects a Content-Range total that changes between pages", async () => {
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    const total = calls === 1 ? 10 : 11;
    return {
      ok: true,
      text: async () => JSON.stringify([{ slug: "a" }]),
      headers: { get: () => `0-0/${total}` },
    };
  };
  await assert.rejects(
    fetchTable({ supabaseUrl: "http://127.0.0.1:9", anonKey: "x", table: "tools", pageSize: 1, fetchImpl: fakeFetch }),
    /changed between pages/
  );
});

test("corrupted backup file fails verification", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  // Encrypted (the default). --no-encrypt is refused when the private
  // tables hold rows (Task 06C, point 3), so this test corrupts the
  // encrypted file and expects a checksum mismatch.
  assert.equal((await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror))).status, 0);
  const id = latestBackupId(store);
  const file = path.join(store, id, "database", "tools.json.enc");
  const buf = fs.readFileSync(file);
  buf[Math.floor(buf.length / 2)] ^= 0xff;
  fs.writeFileSync(file, buf);
  const verify = await runCli(["verify", "--backup", id], baseEnv(server, store, mirror));
  assert.notEqual(verify.status, 0);
  assert.match(verify.stderr + verify.stdout, /Checksum mismatch|Corrupted JSON/);
});

test("checksum mismatch in the manifest fails verification", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  assert.equal((await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror))).status, 0);
  const id = latestBackupId(store);
  const { manifest } = readManifest(path.join(store, id));
  manifest.files[0].sha256 = "0".repeat(64);
  writeManifest(path.join(store, id), manifest);
  const verify = await runCli(["verify", "--backup", id], baseEnv(server, store, mirror));
  assert.notEqual(verify.status, 0);
  assert.match(verify.stderr + verify.stdout, /Checksum mismatch/);
});

test("concurrent backup execution is refused", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stagePrivateSnapshot(store);
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(
    path.join(store, ".backup.lock"),
    JSON.stringify({ pid: process.pid, created_utc: new Date().toISOString() }),
    "utf8"
  );
  const run = await runCli(["create"], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr + run.stdout, /already running|concurrently/i);
});

test("insufficient storage (file size limit) fails the backup without a success report", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  // Simulate a full disk with a tiny file-size limit (ulimit -f, 512-byte
  // blocks). The CLI runs asynchronously so the fake server can answer.
  const run = await new Promise((resolve, reject) => {
    const child = spawn("bash", ["-c", `ulimit -f 20; exec ${process.execPath} ${CLI} create --private-snapshot ${snap}`], {
      env: { ...process.env, ...baseEnv(server, store, mirror) },
      timeout: 120000,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
  assert.notEqual(run.status, 0);
  assert.equal(fs.existsSync(path.join(store, "latest-verified.json")), false);
  assert.match(run.stderr + run.stdout, /Error|File too large|failed/i);
});

test("encryption round-trips fixture data and a wrong key fails", () => {
  const key = crypto.randomBytes(32);
  const wrongKey = crypto.randomBytes(32);
  const fixture = Buffer.from(
    JSON.stringify([
      { email: "subscriber-one@example.invalid", source: "homepage" },
      { email: "subscriber-two@example.invalid", source: "footer" },
    ]),
    "utf8"
  );
  const bundle = encryptBuffer(fixture, key);
  assert.deepEqual(decryptBuffer(bundle, key), fixture);
  assert.throws(() => decryptBuffer(bundle, wrongKey), /wrong key or corrupted/);
  const tampered = Buffer.from(bundle);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBuffer(tampered, key), /wrong key or corrupted/);
  assert.throws(() => decryptBuffer(Buffer.from("not a bundle"), key), /too short|bad header/);
  assert.throws(() => loadKeyFromEnv({ BACKUP_ENCRYPTION_KEY: "short" }), /64 hex/);
  assert.throws(() => loadKeyFromEnv({}), /not set/);
});

test("encrypted backup is created and verifies", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  const keyHex = crypto.randomBytes(32).toString("hex");
  const run = await runCli(["create", "--encrypt", "--private-snapshot", snap], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: keyHex }));
  assert.equal(run.status, 0, `encrypted create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  assert.ok(fs.existsSync(path.join(store, id, "database", "tools.json.enc")));
  assert.equal(fs.existsSync(path.join(store, id, "database", "tools.json")), false);
  const { manifest } = readManifest(path.join(store, id));
  assert.equal(manifest.database.tables.find((x) => x.table === "tools").encrypted, true);
  // Verify must use the same key the backup was created with: it now
  // decrypts the database files in memory for the count check.
  const verify = await runCli(["verify", "--backup", id], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: keyHex }));
  assert.equal(verify.status, 0, verify.stderr);
});

test("corrupt backup is refused by restore-test", async (t) => {
  const store = tmpDir("bkp-store-");
  const mirror = tmpDir("bkp-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  const snap = stagePrivateSnapshot(store);
  // Encrypted (the default). --no-encrypt is refused when the private
  // tables hold rows (Task 06C, point 3), so this test corrupts the
  // encrypted file and expects a checksum failure.
  assert.equal((await runCli(["create", "--private-snapshot", snap], baseEnv(server, store, mirror))).status, 0);
  const id = latestBackupId(store);
  const copyDir = path.join(store, `${id}-corrupt`);
  fs.cpSync(path.join(store, id), copyDir, { recursive: true });
  const file = path.join(copyDir, "database", "tools.json.enc");
  fs.appendFileSync(file, "garbage");
  const run = await runCli(["restore-test", "--backup", `${id}-corrupt`], baseEnv(server, store, mirror));
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /corrupt|Checksum mismatch|FAILED/i);
});

test("retention keeps the last verified backup and the policy counts", () => {
  const mk = (id, date, status) => ({ backup_id: id, created_utc: date, verification_status: status });
  const backups = [];
  // 40 days of daily backups, newest first in the plan input order.
  for (let d = 0; d < 40; d += 1) {
    const date = new Date(Date.UTC(2026, 10, 3 - d, 4, 0, 0));
    backups.push(mk(`bkp-day-${d}`, date.toISOString(), "verified"));
  }
  const plan = planRetention(backups);
  assert.ok(plan.keep.includes("bkp-day-0"), "newest verified backup is kept");
  assert.equal(plan.prune.includes("bkp-day-0"), false);
  assert.ok(plan.prune.length > 0, "old backups beyond retention are prunable");
  // Only one backup: it is never pruned.
  const single = planRetention([mk("bkp-only", "2026-12-03T04:00:00.000Z", "verified")]);
  assert.deepEqual(single.prune, []);
  // A failed newest backup never replaces the last verified one, and a
  // backup outside every retention window is prunable. The fillers cover
  // the 7 daily days, more than 4 distinct weeks, and the last 3 months
  // (Dec, Nov, Oct), so the September backup is outside all three windows.
  const mixed = [mk("bkp-failed", "2026-12-03T05:00:00.000Z", "failed")];
  mixed.push(mk("bkp-good", "2026-12-03T04:00:00.000Z", "verified"));
  for (const day of ["2026-12-02", "2026-12-01", "2026-11-30", "2026-11-29", "2026-11-28", "2026-11-27", "2026-11-26", "2026-11-19", "2026-11-12", "2026-11-05", "2026-10-29", "2026-10-22"]) {
    mixed.push(mk(`bkp-${day}`, `${day}T04:00:00.000Z`, "verified"));
  }
  mixed.push(mk("bkp-oct", "2026-10-15T04:00:00.000Z", "verified"));
  mixed.push(mk("bkp-old", "2026-09-01T04:00:00.000Z", "verified"));
  const mixedPlan = planRetention(mixed);
  assert.ok(mixedPlan.keep.includes("bkp-good"));
  assert.equal(mixedPlan.prune.includes("bkp-failed"), false, "failed backups are never pruned by retention");
  assert.ok(mixedPlan.prune.includes("bkp-old"), "a backup outside all retention windows is prunable");
});

test("prune command removes only backups beyond retention", async (t) => {
  const store = tmpDir("bkp-store-");
  const mk = (id, date) => {
    const dir = path.join(store, id);
    fs.mkdirSync(dir, { recursive: true });
    writeManifest(dir, {
      format_version: 1,
      backup_id: id,
      created_utc: date,
      verification_status: "verified",
      files: [],
    });
  };
  for (let d = 0; d < 20; d += 1) {
    mk(`bkp-day-${d}`, new Date(Date.UTC(2026, 10, 3 - d, 4, 0, 0)).toISOString());
  }
  const dry = await runCli(["prune", "--dry-run"], { BACKUP_STORE_DIR: store });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /would remove/);
  assert.equal(fs.existsSync(path.join(store, "bkp-day-19")), true, "dry run removes nothing");
  const run = await runCli(["prune"], { BACKUP_STORE_DIR: store });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(fs.existsSync(path.join(store, "bkp-day-0")), true, "newest verified backup survives");
  assert.equal(fs.existsSync(path.join(store, "bkp-day-19")), false, "oldest backup beyond retention is removed");
});

test("readProtectedRecoveryPoints reads the persistent protected list", () => {
  const dir = tmpDir("bkp-protected-");
  // Missing file: no extra protection.
  assert.deepEqual(readProtectedRecoveryPoints(dir, { BACKUP_PROTECTED_POINTS_FILE: path.join(dir, "missing.json") }), []);
  // Valid file: ids returned, duplicates removed, order kept.
  const file = path.join(dir, "protected.json");
  fs.writeFileSync(file, JSON.stringify({ protected_backup_ids: ["bkp-20261204-160032-88d1", "bkp-20261205-032800-c832", "bkp-20261204-160032-88d1"] }), "utf8");
  assert.deepEqual(readProtectedRecoveryPoints(dir, { BACKUP_PROTECTED_POINTS_FILE: file }), ["bkp-20261204-160032-88d1", "bkp-20261205-032800-c832"]);
  // Malformed JSON throws instead of silently unprotecting.
  const badJson = path.join(dir, "bad.json");
  fs.writeFileSync(badJson, "{not json", "utf8");
  assert.throws(() => readProtectedRecoveryPoints(dir, { BACKUP_PROTECTED_POINTS_FILE: badJson }), /not valid JSON/);
  // Wrong shape throws.
  const badShape = path.join(dir, "shape.json");
  fs.writeFileSync(badShape, JSON.stringify({ protected: [] }), "utf8");
  assert.throws(() => readProtectedRecoveryPoints(dir, { BACKUP_PROTECTED_POINTS_FILE: badShape }), /protected_backup_ids array/);
  // An id that is not a backup id throws.
  const badId = path.join(dir, "badid.json");
  fs.writeFileSync(badId, JSON.stringify({ protected_backup_ids: ["not-a-backup"] }), "utf8");
  assert.throws(() => readProtectedRecoveryPoints(dir, { BACKUP_PROTECTED_POINTS_FILE: badId }), /invalid backup id/);
});

test("prune command keeps backups listed in the protected-points file", async (t) => {
  const store = tmpDir("bkp-store-");
  const mk = (id, date) => {
    const dir = path.join(store, id);
    fs.mkdirSync(dir, { recursive: true });
    writeManifest(dir, {
      format_version: 1,
      backup_id: id,
      created_utc: date,
      verification_status: "verified",
      files: [],
    });
  };
  // The oldest backup carries a real-format id, because the protected
  // file only accepts bkp-YYYYMMDD-HHMMSS-xxxx ids.
  const protectedId = "bkp-20261114-040000-a1b2";
  for (let d = 0; d < 20; d += 1) {
    const id = d === 19 ? protectedId : `bkp-day-${d}`;
    mk(id, new Date(Date.UTC(2026, 10, 3 - d, 4, 0, 0)).toISOString());
  }
  // Without the protected file, the oldest backup is prunable.
  const dry = await runCli(["prune", "--dry-run"], { BACKUP_STORE_DIR: store });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, new RegExp(`would remove ${protectedId}`));
  // With the oldest backup in the protected file, a real prune keeps it
  // while still removing another backup beyond retention (bkp-day-17 is
  // outside every keeper set; bkp-day-18 is a weekly keeper).
  const protectedFile = path.join(store, "protected.json");
  fs.writeFileSync(protectedFile, JSON.stringify({ protected_backup_ids: [protectedId] }), "utf8");
  const run = await runCli(["prune"], { BACKUP_STORE_DIR: store, BACKUP_PROTECTED_POINTS_FILE: protectedFile });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, new RegExp(`Protected from retention: ${protectedId}`));
  assert.equal(fs.existsSync(path.join(store, protectedId)), true, "protected backup must survive prune");
  assert.equal(fs.existsSync(path.join(store, "bkp-day-17")), false, "prune still removes other backups beyond retention");
});

test("prune refuses to remove anything when the protected-points file is malformed", async (t) => {
  const store = tmpDir("bkp-store-");
  const mk = (id, date) => {
    const dir = path.join(store, id);
    fs.mkdirSync(dir, { recursive: true });
    writeManifest(dir, {
      format_version: 1,
      backup_id: id,
      created_utc: date,
      verification_status: "verified",
      files: [],
    });
  };
  for (let d = 0; d < 20; d += 1) {
    mk(`bkp-day-${d}`, new Date(Date.UTC(2026, 10, 3 - d, 4, 0, 0)).toISOString());
  }
  const badFile = path.join(store, "protected.json");
  fs.writeFileSync(badFile, "{not json", "utf8");
  const run = await runCli(["prune"], { BACKUP_STORE_DIR: store, BACKUP_PROTECTED_POINTS_FILE: badFile });
  assert.notEqual(run.status, 0, "malformed protection file must fail prune");
  assert.match(run.stderr, /Protected recovery-points file/);
  assert.equal(fs.existsSync(path.join(store, "bkp-day-19")), true, "nothing is removed when protection cannot be read");
  assert.equal(fs.existsSync(path.join(store, "bkp-day-17")), true, "nothing is removed when protection cannot be read");
});

test("prune never touches foreign /tmp entries (sentinel check)", async (t) => {
  const store = tmpDir("bkp-store-");
  const mk = (id, date) => {
    const dir = path.join(store, id);
    fs.mkdirSync(dir, { recursive: true });
    writeManifest(dir, {
      format_version: 1,
      backup_id: id,
      created_utc: date,
      verification_status: "verified",
      files: [],
    });
  };
  for (let d = 0; d < 20; d += 1) {
    mk(`bkp-day-${d}`, new Date(Date.UTC(2026, 10, 3 - d, 4, 0, 0)).toISOString());
  }
  // Sentinels stand in for a concurrent live run's temp files: one with
  // the old live prefix and one with the new live prefix, plus a foreign
  // temp dir. None is created by this file's tmpDir helper, so no
  // cleanup in this suite may delete them.
  const sentinelFile = path.join(os.tmpdir(), `bkp-pgdump-sentinel-${process.pid}.dump`);
  const sentinelLive = path.join(os.tmpdir(), `tif-live-pgdump-sentinel-${process.pid}.dump`);
  const sentinelDir = fs.mkdtempSync(path.join(os.tmpdir(), "bkp-sentinel-"));
  fs.writeFileSync(sentinelFile, "sentinel", "utf8");
  fs.writeFileSync(sentinelLive, "sentinel", "utf8");
  try {
    const run = await runCli(["prune"], { BACKUP_STORE_DIR: store });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(fs.existsSync(sentinelFile), true, "prune must not delete a foreign bkp- temp file");
    assert.equal(fs.existsSync(sentinelLive), true, "prune must not delete a foreign tif-live- temp file");
    assert.equal(fs.existsSync(sentinelDir), true, "prune must not delete a foreign bkp- temp dir");
  } finally {
    try { fs.unlinkSync(sentinelFile); } catch { /* best effort */ }
    try { fs.unlinkSync(sentinelLive); } catch { /* best effort */ }
    try { fs.rmSync(sentinelDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

test("splitSqlStatements respects quotes, comments, and dollar bodies", async () => {
  const { splitSqlStatements } = await import("./backup-lib/sql.mjs");
  const sql = [
    "-- a comment with a ; inside",
    "CREATE TABLE t (a text);",
    "INSERT INTO t VALUES ('has;semicolon');",
    "CREATE OR REPLACE FUNCTION f() RETURNS text LANGUAGE sql AS $$ SELECT 'x;y' $$;",
    "/* block ; comment */",
    "GRANT SELECT ON t TO anon;",
  ].join("\n");
  const parts = splitSqlStatements(sql);
  assert.equal(parts.length, 4);
  assert.match(parts[1], /has;semicolon/);
  assert.match(parts[2], /\$\$ SELECT 'x;y' \$\$/);
  assert.match(parts[3], /GRANT SELECT/);
});

test("verifyManifest catches a missing file", () => {
  const dir = tmpDir("bkp-manifest-");
  fs.writeFileSync(path.join(dir, "a.txt"), "hello", "utf8");
  const manifest = {
    format_version: 1,
    files: [
      { rel: "a.txt", bytes: 5, sha256: sha256File(path.join(dir, "a.txt")) },
      { rel: "gone.txt", bytes: 3, sha256: "a".repeat(64) },
    ],
  };
  const result = verifyManifest(dir, manifest);
  assert.equal(result.ok, false);
  assert.match(result.problems.join(" "), /Missing file: gone\.txt/);
});
