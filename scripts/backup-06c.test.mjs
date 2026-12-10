// Backup hardening tests, part 3 (Phase 1, Task 06C).
// Run: node --test scripts/backup-06c.test.mjs
// Covers the Task 06C work: key rotation (new key decrypts, old key
// does not, old-key backups still decrypt with the old key), whole
// archive encryption, separate complete/partial/Drive pointers, the
// --no-encrypt refusal when private tables hold rows, the
// mark-drive-verified evidence binding, sequence restoration from the
// recorded live values, and missing-credential failures.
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

import { planRetention } from "./backup-lib/retention.mjs";
import { readManifest } from "./backup-lib/manifest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "scripts", "backup.mjs");
const RESTORE_SQL = path.join(ROOT, "scripts", "backup-restore-sql.mjs");
const CHECK = path.join(ROOT, "scripts", "backup-check.mjs");
const FAKE_KEY = "sb_publishable_TESTKEY0000000000000000000000000000";
// Test-only encryption keys. Never used for a real backup. KEY_A stands
// for the old (rotated) key, KEY_B for the new key.
const KEY_A = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const KEY_B = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

// Every temporary directory this file creates is tracked and removed by
// the file-level after hook below (Task 06C, point 6).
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

function startFakeServer(mode) {
  const tools = supabaseRows();
  const changes = priceChangeRows();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const table = url.pathname.split("/").pop();
    const limit = Number(url.searchParams.get("limit") || "1000");
    const offset = Number(url.searchParams.get("offset") || "0");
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
      return send(ordered(tools).slice(offset, offset + limit), tools.length);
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
    BACKUP_ENCRYPTION_KEY: KEY_A,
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

function writeSnapshot(storeDir, { subscribers, submissions, settingsCount = 2, sequences } = {}) {
  const subs = subscribers !== undefined ? subscribers : [
    { id: 1, email: "subscriber-one@example.invalid", source: "homepage", created_at: "2026-12-03T00:00:00+00:00" },
    { id: 2, email: "subscriber-two@example.invalid", source: "footer", created_at: "2026-12-03T01:00:00+00:00" },
  ];
  const subsRows = submissions !== undefined ? submissions : [
    { id: 1, name: "Fixture Tool", url: "https://example.invalid", category: "Productivity", notes: "test", status: "pending", reason: null, created_at: "2026-12-03T00:00:00+00:00" },
  ];
  const snapshot = {
    read_utc: new Date().toISOString(),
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
    sequences: sequences || { price_changes_id_seq: 12, newsletter_subscribers_id_seq: subs.length, submissions_id_seq: subsRows.length },
  };
  const file = path.join(storeDir, "private-snapshot.json");
  fs.writeFileSync(file, JSON.stringify(snapshot, null, 1), "utf8");
  return file;
}

function readPointer(storeDir, name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(storeDir, name), "utf8"));
  } catch {
    return null;
  }
}

function latestBackupId(storeDir) {
  return readPointer(storeDir, "latest-verified.json").backup_id;
}

function readDbFile(dir, table, keyHex) {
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

test("new key decrypts a new-key backup; old key does not; old-key backup still decrypts with the old key", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  // Old-key backup (KEY_A). --no-prune on both creates: same-day
  // retention would otherwise prune the older backup before the test
  // can read it back.
  const oldRun = await runCli(["create", "--private-snapshot", snap, "--no-mirror", "--no-prune"], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: KEY_A }));
  assert.equal(oldRun.status, 0, `old-key create failed: ${oldRun.stderr}\n${oldRun.stdout}`);
  const oldId = latestBackupId(store);
  // New-key backup (KEY_B).
  const newRun = await runCli(["create", "--private-snapshot", snap, "--no-mirror", "--no-prune"], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: KEY_B }));
  assert.equal(newRun.status, 0, `new-key create failed: ${newRun.stderr}\n${newRun.stdout}`);
  const newId = latestBackupId(store);
  assert.notEqual(newId, oldId, "the two backups must have different ids");
  // New-key backup decrypts with the new key and not with the old key.
  const newTools = await readDbFile(path.join(store, newId), "tools", KEY_B);
  assert.equal(Array.isArray(newTools), true, "new-key backup must decrypt with the new key");
  assert.equal(newTools.length, 494, "new-key backup must hold 494 tools");
  await assert.rejects(readDbFile(path.join(store, newId), "tools", KEY_A), /Decryption failed/, "new-key backup must not decrypt with the old key");
  // Old-key backup still decrypts with the old key (recovery protection).
  const oldTools = await readDbFile(path.join(store, oldId), "tools", KEY_A);
  assert.equal(Array.isArray(oldTools), true, "old-key backup must still decrypt with the old key");
  assert.equal(oldTools.length, 494, "old-key backup must hold 494 tools");
  // The CLI verify also binds the key: new-key backup verifies with the
  // new key and fails with the old key.
  const verifyNew = await runCli(["verify", "--backup", newId], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: KEY_B }));
  assert.equal(verifyNew.status, 0, `verify with the new key failed: ${verifyNew.stderr}\n${verifyNew.stdout}`);
  const verifyOld = await runCli(["verify", "--backup", newId], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: KEY_A }));
  assert.notEqual(verifyOld.status, 0, "verify with the old key must fail for a new-key backup");
});

test("manifest and archive sidecar record the key fingerprint, not the key", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: KEY_B }));
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  const { keyFingerprint, loadKeyFromEnv } = await import("./backup-lib/crypto.mjs");
  const fpB = keyFingerprint(loadKeyFromEnv({ BACKUP_ENCRYPTION_KEY: KEY_B }));
  const fpA = keyFingerprint(loadKeyFromEnv({ BACKUP_ENCRYPTION_KEY: KEY_A }));
  assert.notEqual(fpB, fpA, "the two keys must have different fingerprints");
  const { manifest } = readManifest(path.join(store, id));
  assert.match(manifest.encryption.key_fingerprint, /^[0-9a-f]{64}$/, "manifest must record a 64-hex key fingerprint");
  assert.equal(manifest.encryption.key_fingerprint, fpB, "manifest fingerprint must be the key that encrypted this backup");
  assert.equal(JSON.stringify(manifest).includes(KEY_B), false, "manifest must not contain the key value");
  assert.equal(JSON.stringify(manifest).includes(KEY_A), false, "manifest must not contain the old key value");
  // The archive sidecar records the same fingerprint.
  const archive = await runCli(["archive", `--backup=${id}`, `--out=${path.join(store, "test-archive.tar.gz.enc")}`], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: KEY_B }));
  assert.equal(archive.status, 0, `archive failed: ${archive.stderr}\n${archive.stdout}`);
  const sidecar = JSON.parse(fs.readFileSync(path.join(store, "test-archive.tar.gz.enc.json"), "utf8"));
  assert.equal(sidecar.key_fingerprint, fpB, "archive sidecar fingerprint must match the key that encrypted it");
  assert.equal(JSON.stringify(sidecar).includes(KEY_B), false, "sidecar must not contain the key value");
});

test("--no-encrypt is refused when private tables have rows, allowed when empty", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  // Private tables with rows: --no-encrypt must be refused.
  const snap = writeSnapshot(store);
  const refused = await runCli(
    ["create", "--private-snapshot", snap, "--no-encrypt", "--no-mirror"],
    baseEnv(server, store, mirror)
  );
  assert.notEqual(refused.status, 0, "create with --no-encrypt and non-empty private tables must fail");
  assert.match(refused.stderr + refused.stdout, /Refusing --no-encrypt/, "the refusal must name --no-encrypt");
  // Private tables empty: --no-encrypt is allowed (no private data).
  const emptySnap = writeSnapshot(store, { subscribers: [], submissions: [], settingsCount: 0 });
  const allowed = await runCli(
    ["create", "--private-snapshot", emptySnap, "--no-encrypt", "--no-mirror"],
    baseEnv(server, store, mirror)
  );
  assert.equal(allowed.status, 0, `create with --no-encrypt and empty private tables failed: ${allowed.stderr}\n${allowed.stdout}`);
  const id = latestBackupId(store);
  const { manifest } = readManifest(path.join(store, id));
  assert.equal(manifest.encryption.enabled, false, "the manifest must record encryption off");
  assert.equal(manifest.completeness, "complete", "a snapshot backup is complete even when unencrypted");
});

test("partial backup cannot replace the latest complete backup", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  // Complete backup first.
  const completeRun = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(completeRun.status, 0, `complete create failed: ${completeRun.stderr}\n${completeRun.stdout}`);
  const completeId = latestBackupId(store);
  const completeManifest = readManifest(path.join(store, completeId)).manifest;
  assert.equal(completeManifest.completeness, "complete", "snapshot backup must be marked complete");
  assert.equal(readPointer(store, "latest-complete.json").backup_id, completeId, "latest-complete must name the complete backup");
  assert.equal(readPointer(store, "latest-verified.json").backup_id, completeId, "latest-verified must name the complete backup");
  // Partial backup next (no snapshot, --allow-missing-private).
  const partialRun = await runCli(["create", "--allow-missing-private", "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(partialRun.status, 0, `partial create failed: ${partialRun.stderr}\n${partialRun.stdout}`);
  const partialId = readPointer(store, "latest-partial.json").backup_id;
  assert.notEqual(partialId, completeId, "the partial backup must have a different id");
  const partialManifest = readManifest(path.join(store, partialId)).manifest;
  assert.equal(partialManifest.completeness, "partial", "allow-missing-private backup must be marked partial");
  // The complete pointers must be untouched by the partial backup.
  assert.equal(readPointer(store, "latest-complete.json").backup_id, completeId, "latest-complete must still name the complete backup");
  assert.equal(readPointer(store, "latest-verified.json").backup_id, completeId, "latest-verified must still name the complete backup");
  assert.equal(readPointer(store, "latest-partial.json").backup_id, partialId, "latest-partial must name the partial backup");
});

test("retention protects the latest complete and latest Drive-verified backups", () => {
  // Fabricated manifests: a complete backup 10 days old, then 8 daily
  // partial backups. Without protection the old complete backup falls
  // out of the 7-day window and would be pruned. With protection it
  // survives, as does the Drive-verified backup.
  const mk = (id, daysAgo, completeness) => ({
    backup_id: id,
    created_utc: new Date(Date.now() - daysAgo * 86400000).toISOString(),
    verification_status: "verified",
    completeness,
  });
  const manifests = [
    mk("bkp-complete-old", 10, "complete"),
    ...Array.from({ length: 8 }, (_, i) => mk(`bkp-partial-${i}`, 8 - i, "partial")),
  ];
  const unprotected = planRetention(manifests);
  assert.equal(unprotected.prune.includes("bkp-complete-old"), true, "without protection the old complete backup is prunable");
  const driveId = "bkp-partial-3";
  const protectedPlan = planRetention(manifests, { protect: ["bkp-complete-old", driveId] });
  assert.equal(protectedPlan.prune.includes("bkp-complete-old"), false, "the latest complete backup must never be pruned");
  assert.equal(protectedPlan.prune.includes(driveId), false, "the latest Drive-verified backup must never be pruned");
  assert.equal(protectedPlan.keep.includes("bkp-complete-old"), true, "the latest complete backup must be kept");
});

test("failed upload preserves the previous verified Drive backup", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const runA = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(runA.status, 0, `create A failed: ${runA.stderr}\n${runA.stdout}`);
  const idA = latestBackupId(store);
  // Archive A and mark it Drive-verified with the real checksum.
  const archiveA = await runCli(["archive", "--backup", idA, "--out", path.join(store, "a.tar.gz.enc")], baseEnv(server, store, mirror));
  assert.equal(archiveA.status, 0, `archive A failed: ${archiveA.stderr}\n${archiveA.stdout}`);
  const sidecarA = JSON.parse(fs.readFileSync(path.join(store, "a.tar.gz.enc.json"), "utf8"));
  const markA = await runCli(
    ["mark-drive-verified", "--backup", idA, "--drive-file", "drive-file-A", "--archive-sha256", sidecarA.archive_sha256, "--archive", path.join(store, "a.tar.gz.enc")],
    baseEnv(server, store, mirror)
  );
  assert.equal(markA.status, 0, `mark-drive-verified A failed: ${markA.stderr}\n${markA.stdout}`);
  assert.equal(readPointer(store, "latest-drive-verified.json").backup_id, idA, "Drive pointer must name A");
  // A newer complete backup B exists, but its upload fails: the wrong
  // checksum must be refused and the pointer must stay on A.
  const runB = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(runB.status, 0, `create B failed: ${runB.stderr}\n${runB.stdout}`);
  const idB = latestBackupId(store);
  const wrongMark = await runCli(
    ["mark-drive-verified", "--backup", idB, "--drive-file", "drive-file-B", "--archive-sha256", "0".repeat(64), "--archive", path.join(store, "a.tar.gz.enc")],
    baseEnv(server, store, mirror)
  );
  assert.notEqual(wrongMark.status, 0, "mark-drive-verified with a wrong archive checksum must fail");
  assert.match(wrongMark.stderr + wrongMark.stdout, /checksum mismatch/i, "the failure must name the checksum");
  assert.equal(readPointer(store, "latest-drive-verified.json").backup_id, idA, "a failed upload must not move the Drive pointer");
  // An unverified backup can never be marked Drive-verified either.
  const { manifest } = readManifest(path.join(store, idB));
  manifest.verification_status = "unverified";
  const { writeManifest } = await import("./backup-lib/manifest.mjs");
  writeManifest(path.join(store, idB), manifest);
  const unverifiedMark = await runCli(
    ["mark-drive-verified", "--backup", idB, "--drive-file", "drive-file-B", "--archive-sha256", sidecarA.archive_sha256],
    baseEnv(server, store, mirror)
  );
  assert.notEqual(unverifiedMark.status, 0, "mark-drive-verified must refuse an unverified backup");
  assert.equal(readPointer(store, "latest-drive-verified.json").backup_id, idA, "the Drive pointer must still name A");
});

test("whole-archive encryption: opaque archive, wrong key fails, verify-archive and restore-test pass", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  const archivePath = path.join(store, "backup.tar.gz.enc");
  const archive = await runCli(["archive", "--backup", id, "--out", archivePath], baseEnv(server, store, mirror));
  assert.equal(archive.status, 0, `archive failed: ${archive.stderr}\n${archive.stdout}`);
  const encBytes = fs.readFileSync(archivePath);
  // The archive is opaque as a whole: it is a BKPE bundle, not a gzip
  // or tar file, and no plaintext filename or JSON is readable in it.
  assert.equal(encBytes.subarray(0, 4).toString("ascii"), "BKPE", "the encrypted archive must carry the bundle header");
  assert.notEqual(encBytes.subarray(0, 2).toString("hex"), "1f8b", "the encrypted archive must not be a plain gzip file");
  assert.equal(encBytes.includes(Buffer.from("tools.json")), false, "the archive must not contain a readable filename");
  const sidecar = JSON.parse(fs.readFileSync(`${archivePath}.json`, "utf8"));
  assert.equal(sidecar.backup_id, id, "the sidecar must name the backup");
  assert.equal(sidecar.archive_sha256, crypto.createHash("sha256").update(encBytes).digest("hex"), "the sidecar checksum must match the archive");
  // verify-archive with the right key passes; with the wrong key it fails.
  const verifyOk = await runCli(["verify-archive", "--archive", archivePath, "--backup", id], baseEnv(server, store, mirror));
  assert.equal(verifyOk.status, 0, `verify-archive failed: ${verifyOk.stderr}\n${verifyOk.stdout}`);
  const verifyWrong = await runCli(["verify-archive", "--archive", archivePath, "--backup", id], baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: KEY_B }));
  assert.notEqual(verifyWrong.status, 0, "verify-archive with the wrong key must fail");
  // A corrupted archive fails too.
  const corruptPath = path.join(store, "corrupt.tar.gz.enc");
  const corrupt = Buffer.from(encBytes);
  corrupt[Math.floor(corrupt.length / 2)] ^= 0xff;
  fs.writeFileSync(corruptPath, corrupt);
  const verifyCorrupt = await runCli(["verify-archive", "--archive", corruptPath, "--backup", id], baseEnv(server, store, mirror));
  assert.notEqual(verifyCorrupt.status, 0, "verify-archive of a corrupted archive must fail");
  // Restore test against the extracted copy (simulates the downloaded
  // Drive copy): verify-archive with --keep-extracted, then
  // restore-test with --store pointing at the extracted directory.
  const verifyKeep = await runCli(["verify-archive", "--archive", archivePath, "--backup", id, "--keep-extracted"], baseEnv(server, store, mirror));
  assert.equal(verifyKeep.status, 0, `verify-archive --keep-extracted failed: ${verifyKeep.stderr}\n${verifyKeep.stdout}`);
  const extractedMatch = verifyKeep.stdout.match(/Extracted directory kept: (\S+)/);
  assert.ok(extractedMatch, "verify-archive must print the extracted directory");
  const extractedDir = path.dirname(extractedMatch[1]);
  const restore = await runCli(
    ["restore-test", "--backup", id, "--store", extractedDir, "--evidence", path.join(store, "evidence")],
    baseEnv(server, store, mirror)
  );
  assert.equal(restore.status, 0, `restore-test against the extracted copy failed: ${restore.stderr}\n${restore.stdout}`);
  // The extracted directory was kept for the restore test; remove it now
  // so the test leaves nothing behind under /tmp.
  fs.rmSync(extractedDir, { recursive: true, force: true });
});

test("sequence restoration uses the recorded live values 14, 13, 18", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store, {
    sequences: { price_changes_id_seq: 14, newsletter_subscribers_id_seq: 13, submissions_id_seq: 18 },
  });
  const run = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const id = latestBackupId(store);
  // The generated restore SQL must set the recorded live values.
  const sqlOut = path.join(store, "restore.sql");
  const sql = await runNode(RESTORE_SQL, ["--backup", id, "--store", store, "--out", sqlOut], baseEnv(server, store, mirror));
  assert.equal(sql.status, 0, `restore-sql failed: ${sql.stderr}\n${sql.stdout}`);
  const sqlText = fs.readFileSync(sqlOut, "utf8");
  assert.match(sqlText, /setval\('public\.price_changes_id_seq', 14\)/, "price_changes sequence must restore to 14");
  assert.match(sqlText, /setval\('public\.newsletter_subscribers_id_seq', 13\)/, "newsletter_subscribers sequence must restore to 13");
  assert.match(sqlText, /setval\('public\.submissions_id_seq', 18\)/, "submissions sequence must restore to 18");
  // The restore test asserts the next ids (15, 14, 19) from the same
  // recorded values.
  const restore = await runCli(
    ["restore-test", "--backup", id, "--evidence", path.join(store, "evidence")],
    baseEnv(server, store, mirror)
  );
  assert.equal(restore.status, 0, `restore-test failed: ${restore.stderr}\n${restore.stdout}`);
  assert.match(restore.stdout, /next id 15 \(expected 15\)/, "price_changes next id must be 15");
});

test("missing encryption key fails create and verify", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const noKeyEnv = baseEnv(server, store, mirror, { BACKUP_ENCRYPTION_KEY: "", BACKUP_ENCRYPTION_KEY_FILE: "" });
  const create = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], noKeyEnv);
  assert.notEqual(create.status, 0, "create without a key must fail when encryption is on");
  assert.match(create.stderr + create.stdout, /BACKUP_ENCRYPTION_KEY/, "the failure must name the missing key");
  // A backup created with a key cannot be verified without one.
  const withKey = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(withKey.status, 0, `create with a key failed: ${withKey.stderr}\n${withKey.stdout}`);
  const id = latestBackupId(store);
  const verify = await runCli(["verify", "--backup", id], noKeyEnv);
  assert.notEqual(verify.status, 0, "verify without a key must fail for an encrypted backup");
});

test("checker reports the separate pointers", async (t) => {
  const store = tmpDir("bkp06c-store-");
  const mirror = tmpDir("bkp06c-mirror-");
  const server = await startFakeServer("ok");
  t.after(() => server.close());
  stageStaging(store);
  const snap = writeSnapshot(store);
  const run = await runCli(["create", "--private-snapshot", snap, "--no-mirror"], baseEnv(server, store, mirror));
  assert.equal(run.status, 0, `create failed: ${run.stderr}\n${run.stdout}`);
  const check = await runNode(CHECK, ["--store", store], baseEnv(server, store, mirror));
  assert.equal(check.status, 1, "the checker must exit 1 while no Drive-verified copy exists");
  assert.match(check.stdout, /latest-complete pointer - latest complete backup is/, "the checker must confirm the latest complete backup");
  assert.match(check.stdout, /latest Drive-verified copy - no independently verified Drive copy/, "the checker must warn that no Drive copy is recorded");
  assert.match(check.stdout, /latest-partial pointer - no partial backup recorded/, "the checker must report no partial backup");
});
