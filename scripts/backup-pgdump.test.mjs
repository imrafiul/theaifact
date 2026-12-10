// Backup pg_dump tests (Phase 1, Task 06C, Point 2, Phase B1).
// Run: node --test scripts/backup-pgdump.test.mjs
// Covers the pg_dump path: .pgpass format and escaping, pg_dump argument
// building (including --enable-row-security and certificate-verified
// TLS), the pg_dump version check, the pg_dump create flow against an
// isolated PostgreSQL 17 server, the session-pooler fallback, the
// build-pgpass command, and the checker for pg_dump backups.
// The isolated server runs as the pgtest user (PostgreSQL refuses to run
// as root) from the extracted server binaries; it holds only test data
// and is stopped and deleted afterwards. No em dashes in this file.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  PG_TABLES, PG_DIRECT_HOST, PG_DIRECT_PORT, PG_DATABASE, PG_USER,
  PG_FUNCTIONS, PG_EXTRA_TABLES,
  PgDumpError,
  escapePgpassField, buildPgpassLine, parsePgpassLine, writePgpassFile,
  validatePgpassFile, buildPgpassContent, buildPgpassFromPasswordFile,
  pgDumpVersion, checkPgDumpVersion, checkCaBundle, buildPgDumpArgs,
  runPgDump, verifyDumpFile, probePublicObjects, fingerprintTable, restoreDumpToIsolated,
  compareToolRows, resolvePgHosts, resolvePgTls,
  sameScalar, normalizeTimestampValue, normalizeDateValue,
} from "./backup-lib/pgdump.mjs";
import { readManifest } from "./backup-lib/manifest.mjs";
import { readLatestVerified, readLatestComplete, writeLatestDriveVerified } from "./backup-lib/store.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "scripts", "backup.mjs");
const CHECK = path.join(ROOT, "scripts", "backup-check.mjs");
const FAKE_KEY = "sb_publishable_TESTKEY0000000000000000000000000000";
const TEST_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const HIDDEN = path.join(os.homedir(), "workspace", "goals", "ai-tools-facts-directory", "hidden_files");
const SCHEMA_SQL = path.join(HIDDEN, "supabase-schema-task04.sql");
const SEED_SQL = path.join(HIDDEN, "supabase-seed-tools.sql");
const MIGRATION_SQL = path.join(HIDDEN, "backups", "task06c-point2-revision-2026-12-04", "revised-migration.sql");
const PG_BIN = "/home/pgtest/pgserver/usr/lib/postgresql/17/bin";

// Every temporary directory this file creates is tracked and removed by
// the file-level after hook below (Task 06C, point 6). The fixture
// server is stopped first, then the directories are removed.
const createdTmpDirs = new Set();

function tmpDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdTmpDirs.add(dir);
  return dir;
}

function freePort(start = 5433) {
  return new Promise((resolve, reject) => {
    const tryPort = (port) => {
      const server = net.createServer();
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && port < start + 50) tryPort(port + 1);
        else reject(new Error(`No free port found (tried from ${start}): ${err.message}`));
      });
      server.once("listening", () => {
        const found = server.address().port;
        server.close(() => resolve(found));
      });
      server.listen(port, "127.0.0.1");
    };
    tryPort(start);
  });
}

function runNode(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, ...env }, timeout: 180000 });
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

function localTools() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "data", "tools.json"), "utf8"));
}

function supabaseRows(timestamps = null) {
  return localTools().map((t) => {
    const ts = timestamps ? timestamps.get(t.slug) : null;
    return {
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
      // created_at / updated_at are database-managed insert timestamps
      // (DEFAULT now()). The seed sets them at insert time, so a fake
      // reference must use the fixture database's real values, not a
      // fixed date, or the sample full-row check (all 29 columns) fails
      // on a difference that is not a catalog fact.
      created_at: ts ? ts.created_at : "2026-12-02T00:00:00+00:00",
      updated_at: ts ? ts.updated_at : "2026-12-02T00:00:00+00:00",
    };
  });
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

function startFakeServer(mode = "ok", timestamps = null) {
  const tools = supabaseRows(timestamps);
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
    if (table === "tools") return send(ordered(tools).slice(offset, offset + limit), tools.length);
    if (table === "price_changes") return send(ordered(changes).slice(offset, offset + limit), changes.length);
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

function latestBackupId(storeDir) {
  const pointer = JSON.parse(fs.readFileSync(path.join(storeDir, "latest-verified.json"), "utf8"));
  return pointer.backup_id;
}

// ---------------------------------------------------------------------------
// Isolated fixture server (real PostgreSQL 17, test data only).
// One server is shared by the integration tests in this file; it is
// started lazily and stopped by the file-level after hook.
// ---------------------------------------------------------------------------

let fixture = null;

function psqlFixture(sql, { timeoutMs = 30000 } = {}) {
  const result = spawnSync(
    "psql",
    ["-h", "127.0.0.1", "-p", String(fixture.port), "-U", "postgres", "-d", "postgres", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8", timeout: timeoutMs }
  );
  if (result.error) throw new Error(`psql failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`psql failed with exit ${result.status}: ${(result.stderr || "").trim().slice(0, 300)}`);
  return (result.stdout || "").trim();
}

function psqlFileFixture(file) {
  const result = spawnSync(
    "psql",
    ["-h", "127.0.0.1", "-p", String(fixture.port), "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-f", file],
    { encoding: "utf8", timeout: 120000, maxBuffer: 64 * 1024 * 1024 }
  );
  if (result.error) throw new Error(`psql -f ${file} failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`psql -f ${file} failed with exit ${result.status}: ${(result.stderr || "").trim().slice(0, 500)}`);
  return result.stdout || "";
}

// The fixture database's real created_at / updated_at per tool (set by
// the seed at insert time). The fake REST reference uses these so its
// sample rows match the database on all 29 columns.
function fixtureTimestamps() {
  const result = spawnSync(
    "psql",
    ["-h", "127.0.0.1", "-p", String(fixture.port), "-U", "postgres", "-d", "postgres", "-t", "-A", "-c", "SELECT row_to_json(t) FROM (SELECT slug, created_at, updated_at FROM public.tools ORDER BY slug) t"],
    { encoding: "utf8", timeout: 30000, maxBuffer: 64 * 1024 * 1024 }
  );
  if (result.error) throw new Error(`psql failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`psql failed with exit ${result.status}: ${(result.stderr || "").trim().slice(0, 300)}`);
  const map = new Map();
  for (const line of (result.stdout || "").trim().split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    map.set(row.slug, { created_at: row.created_at, updated_at: row.updated_at });
  }
  return map;
}

async function ensureFixture() {
  if (fixture) return fixture;
  const dataDir = tmpDir("bkp-pgdump-fixture-");
  fs.chownSync(dataDir, 1000, 1000);
  const port = await freePort(5440);
  const initdb = path.join(PG_BIN, "initdb");
  const pgCtl = path.join(PG_BIN, "pg_ctl");
  const init = spawnSync("su", ["pgtest", "-c", `"${initdb}" -D "${dataDir}" -U postgres --auth=trust`], { encoding: "utf8", timeout: 60000 });
  if (init.status !== 0) throw new Error(`initdb failed: ${(init.stderr || init.stdout || "").trim().slice(0, 300)}`);
  const start = spawnSync(
    "su",
    ["pgtest", "-c", `"${pgCtl}" -D "${dataDir}" -o '-p ${port} -c listen_addresses=127.0.0.1 -c jit=off -c unix_socket_directories=${dataDir}' -l "${dataDir}/server.log" start`],
    { encoding: "utf8", timeout: 60000 }
  );
  if (start.status !== 0) {
    const log = fs.existsSync(path.join(dataDir, "server.log")) ? fs.readFileSync(path.join(dataDir, "server.log"), "utf8").slice(-500) : "";
    throw new Error(`Fixture server failed to start: ${log || (start.stderr || "").trim().slice(0, 300)}`);
  }
  fixture = { dataDir, port, pgCtl, password: null, pgpassFile: null };
  try {
    // Wait for the server to accept connections.
    let ready = false;
    for (let i = 0; i < 30; i += 1) {
      const probe = spawnSync("psql", ["-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-d", "postgres", "-t", "-A", "-c", "SELECT 1"], { encoding: "utf8", timeout: 5000 });
      if (probe.status === 0) { ready = true; break; }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!ready) throw new Error("Fixture server did not accept connections in time.");
    // Stub auth.uid() (Supabase Auth does not exist here), the roles the
    // schema grants to, then the Task 04 schema, the master seed, and
    // the revised backup_reader migration. service_role is created
    // because the live database grants it REFERENCES, TRIGGER and
    // TRUNCATE on the tables (a Supabase default Task 04 left
    // untouched), so the fixture dump carries a service_role ACL entry
    // and the restore must handle it.
    psqlFixture("CREATE SCHEMA IF NOT EXISTS auth; CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;");
    psqlFileFixture(SCHEMA_SQL);
    psqlFileFixture(SEED_SQL);
    psqlFileFixture(MIGRATION_SQL);
    psqlFixture("GRANT REFERENCES, TRIGGER, TRUNCATE ON public.tools, public.price_changes, public.newsletter_subscribers, public.submissions, public.site_settings TO service_role;");
    // Live sequence states (Task 06B): the seed leaves them at 12/1/1;
    // the live values are 14/13/18 because the Task 04 probes consumed
    // sequence values. Set them explicitly so the dump carries them.
    psqlFixture("SELECT setval('public.price_changes_id_seq', 14); SELECT setval('public.newsletter_subscribers_id_seq', 13); SELECT setval('public.submissions_id_seq', 18);");
    // Test-only password for backup_reader, generated at runtime and
    // never printed. The .pgpass file is built by the engine code.
    const password = crypto.randomBytes(16).toString("hex");
    psqlFixture(`ALTER ROLE backup_reader WITH PASSWORD '${password}';`);
    const pgpassFile = path.join(dataDir, "test-pgpass");
    writePgpassFile(pgpassFile, buildPgpassContent({ password, host: "127.0.0.1", port }));
    fixture.password = password;
    fixture.pgpassFile = pgpassFile;
  } catch (err) {
    stopFixture();
    throw err;
  }
  return fixture;
}

function stopFixture() {
  if (!fixture) return;
  try {
    spawnSync("su", ["pgtest", "-c", `"${fixture.pgCtl}" -D "${fixture.dataDir}" stop`], { encoding: "utf8", timeout: 30000 });
  } catch { /* best effort */ }
  fixture = null;
}

after(() => {
  stopFixture();
  for (const dir of createdTmpDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  createdTmpDirs.clear();
});

// ---------------------------------------------------------------------------
// Unit tests: .pgpass format and escaping
// ---------------------------------------------------------------------------

test("pgpass escaping: colon and backslash round-trip through build and parse", () => {
  const password = "p:a\\ss:word\\";
  const line = buildPgpassLine({ host: "db.example.com", port: 5432, database: "postgres", user: "backup_reader", password });
  assert.equal(line, "db.example.com:5432:postgres:backup_reader:p\\:a\\\\ss\\:word\\\\");
  const parsed = parsePgpassLine(line);
  assert.deepEqual(parsed, { host: "db.example.com", port: "5432", database: "postgres", user: "backup_reader", password });
});

test("pgpass rejects a password with a newline, an empty password, and a bad port", () => {
  assert.throws(() => buildPgpassLine({ host: "h", port: 5432, database: "d", user: "u", password: "a\nb" }), /line break/);
  assert.throws(() => buildPgpassLine({ host: "h", port: 5432, database: "d", user: "u", password: "" }), /non-empty/);
  assert.throws(() => buildPgpassLine({ host: "h", port: 70000, database: "d", user: "u", password: "x" }), /integer from 1 to 65535/);
  assert.throws(() => buildPgpassLine({ host: "h", port: 0, database: "d", user: "u", password: "x" }), /integer from 1 to 65535/);
  assert.throws(() => parsePgpassLine("only:two:fields"), /5 fields/);
});

test("pgpass content holds the direct host first and the pooler host second", () => {
  const content = buildPgpassContent({ password: "secret123", poolerHost: "pooler.example.com" });
  const lines = content.trim().split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0], `${PG_DIRECT_HOST}:5432:postgres:backup_reader:secret123`);
  assert.equal(lines[1], "pooler.example.com:5432:postgres:backup_reader:secret123");
  assert.deepEqual(parsePgpassLine(lines[0]), { host: PG_DIRECT_HOST, port: "5432", database: "postgres", user: "backup_reader", password: "secret123" });
});

test("pgpass file is written mode 0600 and validates; a wrong mode is refused", () => {
  const dir = tmpDir("bkp-pgdump-pgpass-");
  const file = path.join(dir, ".pgpass");
  writePgpassFile(file, buildPgpassContent({ password: "test-password-1" }));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const found = validatePgpassFile({ filePath: file, host: PG_DIRECT_HOST, port: PG_DIRECT_PORT, database: PG_DATABASE, user: PG_USER });
  assert.deepEqual(found, { host: PG_DIRECT_HOST, port: PG_DIRECT_PORT, database: PG_DATABASE, user: PG_USER });
  assert.throws(
    () => validatePgpassFile({ filePath: file, host: "other.example.com", port: 5432, database: "postgres", user: "backup_reader" }),
    /no entry/
  );
  fs.chmodSync(file, 0o644);
  assert.throws(() => validatePgpassFile({ filePath: file, host: PG_DIRECT_HOST, port: PG_DIRECT_PORT, database: PG_DATABASE, user: PG_USER }), /0600/);
});

test("build-pgpass from a password file deletes the source and writes a valid .pgpass", () => {
  const dir = tmpDir("bkp-pgdump-buildpgpass-");
  const passwordFile = path.join(dir, "downloaded-password.txt");
  fs.writeFileSync(passwordFile, "my-test-password-9\n", "utf8");
  const pgpassFile = path.join(dir, ".pgpass");
  const result = buildPgpassFromPasswordFile({ passwordFile, pgpassFile, host: "127.0.0.1", port: 5441 });
  assert.equal(result.lines, 1);
  assert.equal(fs.existsSync(passwordFile), false);
  assert.equal(fs.statSync(pgpassFile).mode & 0o777, 0o600);
  const parsed = parsePgpassLine(fs.readFileSync(pgpassFile, "utf8").trim());
  assert.deepEqual(parsed, { host: "127.0.0.1", port: "5441", database: "postgres", user: "backup_reader", password: "my-test-password-9" });
});

test("build-pgpass refuses an empty password file and leaves it intact", () => {
  const dir = tmpDir("bkp-pgdump-buildpgpass-");
  const passwordFile = path.join(dir, "empty-password.txt");
  fs.writeFileSync(passwordFile, "\n", "utf8");
  assert.throws(() => buildPgpassFromPasswordFile({ passwordFile, pgpassFile: path.join(dir, ".pgpass") }), /empty/);
  assert.equal(fs.existsSync(passwordFile), true);
});

// ---------------------------------------------------------------------------
// Unit tests: pg_dump arguments, version, TLS
// ---------------------------------------------------------------------------

test("pg_dump version check passes on the installed 17.12 client", () => {
  const v = checkPgDumpVersion();
  assert.equal(v.major, 17);
  assert.equal(v.minor, 12);
  assert.match(v.raw, /17\.12/);
});

test("pg_dump args always include --enable-row-security, -Fc, the whole public schema, and verify-full TLS", () => {
  const { args, env } = buildPgDumpArgs({ host: "db.example.com", port: 5432, user: "backup_reader", database: "postgres", dumpFile: "/tmp/x.dump" });
  assert.ok(args.includes("--enable-row-security"), "the RLS flag is required for backup_reader");
  assert.ok(args.includes("-Fc"));
  // The dump covers the whole public schema (-n public), not a
  // per-table list: a -t list cannot carry standalone or trigger
  // functions (Finding 1, Task 08.0), and PostgreSQL 17 pg_dump has
  // no --function option and rejects an include for "function" in
  // a --filter file. -n public dumps every current and future
  // public-schema object, including the release functions and the
  // form_rate_limits table.
  assert.ok(args.includes("-n"), "the dump must select the public schema");
  assert.equal(args[args.indexOf("-n") + 1], "public");
  assert.ok(!args.includes("-t"), "per-table selection must not be used: it omits functions");
  assert.equal(env.PGSSLMODE, "verify-full");
  assert.equal(env.PGSSLROOTCERT, "/etc/ssl/certs/ca-certificates.crt");
  assert.ok(!args.join(" ").includes("password"), "the password must never be in the arguments");
  assert.ok(!Object.values(env).join(" ").includes("password"));
});

test("pg_dump args refuse the transaction pooler port 6543", () => {
  assert.throws(
    () => buildPgDumpArgs({ host: "pooler.example.com", port: 6543, user: "backup_reader", database: "postgres", dumpFile: "/tmp/x.dump" }),
    /transaction pooler/
  );
});

test("CA bundle exists and is usable for verify-full", () => {
  assert.equal(checkCaBundle(), "/etc/ssl/certs/ca-certificates.crt");
});

test("resolvePgTls defaults to verify-full and accepts a test override", () => {
  const defaults = resolvePgTls();
  assert.equal(defaults.sslmode, "verify-full");
  assert.equal(defaults.sslrootcert, "/etc/ssl/certs/ca-certificates.crt");
  process.env.BACKUP_PG_SSLMODE = "prefer";
  try {
    assert.equal(resolvePgTls().sslmode, "prefer");
  } finally {
    delete process.env.BACKUP_PG_SSLMODE;
  }
  process.env.BACKUP_PG_SSLMODE = "bogus";
  try {
    assert.throws(() => resolvePgTls(), /one of/);
  } finally {
    delete process.env.BACKUP_PG_SSLMODE;
  }
});

test("resolvePgHosts defaults to the production direct host and refuses port 6543", () => {
  const hosts = resolvePgHosts({});
  assert.equal(hosts.directHost, PG_DIRECT_HOST);
  assert.equal(hosts.directPort, PG_DIRECT_PORT);
  assert.equal(hosts.poolerHost, null);
  process.env.BACKUP_PG_DIRECT_PORT = "6543";
  try {
    assert.throws(() => resolvePgHosts({}), /transaction pooler/);
  } finally {
    delete process.env.BACKUP_PG_DIRECT_PORT;
  }
});

// ---------------------------------------------------------------------------
// Integration tests: isolated PostgreSQL 17 server
// ---------------------------------------------------------------------------

test("fixture server holds the Task 04 schema, the seed, the migration, and the live sequence states", async () => {
  const fx = await ensureFixture();
  assert.equal(psqlFixture("SELECT count(*) FROM public.tools;"), "494");
  assert.equal(psqlFixture("SELECT count(*) FROM public.price_changes;"), "12");
  assert.equal(psqlFixture("SELECT count(*) FROM public.newsletter_subscribers;"), "0");
  assert.equal(psqlFixture("SELECT count(*) FROM public.submissions;"), "0");
  assert.equal(psqlFixture("SELECT count(*) FROM public.site_settings;"), "2");
  assert.equal(psqlFixture("SELECT count(*) FROM pg_policies WHERE schemaname = 'public';"), "12");
  assert.equal(psqlFixture("SELECT last_value FROM public.price_changes_id_seq;"), "14");
  assert.equal(psqlFixture("SELECT last_value FROM public.newsletter_subscribers_id_seq;"), "13");
  assert.equal(psqlFixture("SELECT last_value FROM public.submissions_id_seq;"), "18");
  assert.equal(psqlFixture("SELECT rolname FROM pg_authid WHERE rolname = 'backup_reader';"), "backup_reader");
});

test("runPgDump exports the fixture and the dump restores with matching counts and fingerprints", async () => {
  const fx = await ensureFixture();
  const dir = tmpDir("bkp-pgdump-dump-");
  const dumpFile = path.join(dir, "test.dump");
  const result = runPgDump({
    host: "127.0.0.1", port: fx.port, user: "backup_reader", database: "postgres",
    pgpassFile: fx.pgpassFile, dumpFile, sslmode: "prefer",
  });
  assert.equal(result.host, "127.0.0.1");
  assert.ok(result.bytes > 100000, `dump is unexpectedly small: ${result.bytes} bytes`);
  assert.match(result.sha256, /^[0-9a-f]{64}$/);
  const listing = verifyDumpFile({ dumpFile });
  assert.equal(listing.tableData.length, 5);
  assert.equal(listing.sequenceSets.length, 3);
  assert.ok(listing.policies >= 12, `expected at least 12 policy entries, got ${listing.policies}`);
  // Reference from the local catalog (the 10-field fingerprint) and from
  // the fixture database (the sample rows, whose created_at /
  // updated_at are the seed's insert timestamps). Counts are asserted
  // separately above.
  const timestamps = fixtureTimestamps();
  const referenceRows = supabaseRows(timestamps);
  const reference = {
    counts: { tools: 494, price_changes: 12, newsletter_subscribers: 0, submissions: 0, site_settings: 2 },
    fingerprints: {
      tools: fingerprintTable("tools", referenceRows),
      price_changes: fingerprintTable("price_changes", priceChangeRows()),
      newsletter_subscribers: fingerprintTable("newsletter_subscribers", []),
      submissions: fingerprintTable("submissions", []),
      site_settings: fingerprintTable("site_settings", [
        { key: "ga4_measurement_id", value: "G-TSTM8FKTDH" },
        { key: "gsc_status", value: "verified 2026-12-02, sitemap submitted 1045 pages" },
      ]),
    },
    sequences: { price_changes_id_seq: 14, newsletter_subscribers_id_seq: 13, submissions_id_seq: 18 },
    policies: 12,
    grants: { backupReaderSelect: 8 },
    sampleTools: referenceRows.slice(0, 5),
  };
  const restored = await restoreDumpToIsolated({ dumpFile, reference });
  assert.deepEqual(restored.counts, { tools: 494, price_changes: 12, newsletter_subscribers: 0, submissions: 0, site_settings: 2 });
  assert.deepEqual(restored.sequences, { price_changes_id_seq: 14, newsletter_subscribers_id_seq: 13, submissions_id_seq: 18 });
  assert.equal(restored.policies, 12);
  assert.equal(restored.grants.backupReaderSelect, 8);
  assert.deepEqual(restored.restoreOnly, []);
});

test("post-release schema: runPgDump dumps the release objects and the isolated restore carries them", async (t) => {
  // Finding 1 regression test (Task 08B, Point 4). A separate database
  // on the fixture server, so the shared fixture database is untouched:
  // Task 04 schema plus seed plus the release migrations 01, 00, 05A
  // and 02 v3 in release order, with one rate-limit row stored. The
  // engine must dump the new table, all four functions, and both
  // triggers, and the isolated restore must carry them.
  const fx = await ensureFixture();
  const dbName = "point4_post_release";
  const psqlDb = (db, sql) => {
    const r = spawnSync("psql", ["-h", "127.0.0.1", "-p", String(fx.port), "-U", "postgres", "-d", db, "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8", timeout: 30000 });
    if (r.status !== 0) throw new Error(`psql ${db} failed: ${(r.stderr || "").trim().slice(0, 300)}`);
    return (r.stdout || "").trim();
  };
  const psqlFileDb = (db, file) => {
    const r = spawnSync("psql", ["-h", "127.0.0.1", "-p", String(fx.port), "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-f", file], { encoding: "utf8", timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`psql -f ${file} failed: ${(r.stderr || "").trim().slice(0, 500)}`);
    return r.stdout || "";
  };
  const dropDb = () => { spawnSync("psql", ["-h", "127.0.0.1", "-p", String(fx.port), "-U", "postgres", "-d", "postgres", "-t", "-A", "-c", `DROP DATABASE IF EXISTS ${dbName}`], { encoding: "utf8", timeout: 30000 }); };
  dropDb();
  t.after(dropDb);
  psqlDb("postgres", `CREATE DATABASE ${dbName}`);
  psqlDb(dbName, "CREATE SCHEMA IF NOT EXISTS auth; CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;");
  psqlFileDb(dbName, SCHEMA_SQL);
  psqlFileDb(dbName, SEED_SQL);
  psqlFileDb(dbName, MIGRATION_SQL);
  psqlDb(dbName, "GRANT REFERENCES, TRIGGER, TRUNCATE ON public.tools, public.price_changes, public.newsletter_subscribers, public.submissions, public.site_settings TO service_role;");
  psqlDb(dbName, "SELECT setval('public.price_changes_id_seq', 14); SELECT setval('public.newsletter_subscribers_id_seq', 13); SELECT setval('public.submissions_id_seq', 18);");
  psqlFileDb(dbName, path.join(HIDDEN, "backups", "task05b-2026-12-04", "01-is-admin-function.sql"));
  psqlFileDb(dbName, path.join(HIDDEN, "backups", "task08-2026-12-04", "point2", "00-catalog-write-freeze.sql"));
  psqlFileDb(dbName, path.join(ROOT, "supabase", "migrations", "05A-rate-limit-infrastructure.sql"));
  psqlFileDb(dbName, path.join(ROOT, "supabase", "migrations", "02-price-history-trigger-v3.sql"));
  // One rate-limit row, stored through the function itself.
  for (let i = 0; i < 3; i += 1) {
    psqlDb(dbName, "SET ROLE service_role; SELECT public.check_form_rate_limit('newsletter-signup', 'ip', 'testhash-point4', date_trunc('hour', now()), 2);");
  }
  assert.equal(psqlDb(dbName, "SELECT count(*) FROM public.form_rate_limits;"), "1");
  assert.equal(psqlDb(dbName, "SELECT count FROM public.form_rate_limits;"), "3");

  // The probe sees the release objects on the source.
  const dir = tmpDir("bkp-pgdump-postrelease-");
  const pgpassFile = path.join(dir, "test-pgpass");
  writePgpassFile(pgpassFile, `${buildPgpassLine({ host: "127.0.0.1", port: fx.port, database: dbName, user: "backup_reader", password: fx.password })}\n`);
  const probed = probePublicObjects({ host: "127.0.0.1", port: fx.port, user: "backup_reader", database: dbName, pgpassFile, sslmode: "prefer" });
  assert.ok(probed.tables.includes("form_rate_limits"), `probe tables: ${probed.tables.join(", ")}`);
  for (const fn of PG_FUNCTIONS) assert.ok(probed.functions.includes(fn), `probe functions: ${probed.functions.join(", ")}`);
  assert.ok(probed.triggers.includes("tools_fact_change_history_trigger"), `probe triggers: ${probed.triggers.join(", ")}`);
  assert.ok(probed.triggers.includes("catalog_write_freeze_trigger"), `probe triggers: ${probed.triggers.join(", ")}`);

  // The dump names them all, and verifyDumpFile enforces the expectation.
  const dumpFile = path.join(dir, "post-release.dump");
  const result = runPgDump({
    host: "127.0.0.1", port: fx.port, user: "backup_reader", database: dbName,
    pgpassFile, dumpFile, sslmode: "prefer",
  });
  assert.ok(result.bytes > 100000, `dump is unexpectedly small: ${result.bytes} bytes`);
  const listing = verifyDumpFile({ dumpFile, expectedFunctions: PG_FUNCTIONS, expectedExtraTables: PG_EXTRA_TABLES });
  assert.deepEqual([...listing.functions].sort(), [...PG_FUNCTIONS].sort());
  assert.deepEqual(listing.extraTables, ["form_rate_limits"]);
  assert.deepEqual([...listing.triggers].sort(), ["catalog_write_freeze_trigger", "tools_fact_change_history_trigger"]);
  assert.equal(listing.tableData.length, 5);
  assert.equal(listing.sequenceSets.length, 3);
  assert.throws(() => verifyDumpFile({ dumpFile, expectedFunctions: ["no_such_function"] }), /missing FUNCTION/);
  assert.throws(() => verifyDumpFile({ dumpFile, expectedExtraTables: ["no_such_table"] }), /missing TABLE DATA for extra tables/);

  // The isolated restore carries the release objects: the functions
  // and triggers exist, and the rate-limit table exists. Its row
  // count in the restored database is 0, not 1: the dump runs as
  // backup_reader with --enable-row-security, and RLS is enabled on
  // the table with no policy for backup_reader, so pg_dump reads
  // zero rows. That is the documented safe outcome (the rows are
  // ephemeral counters; an empty table only resets the limits).
  // The source database still holds the one row (checked above).
  const referenceRows = supabaseRows();
  const reference = {
    counts: { tools: 494, price_changes: 12, newsletter_subscribers: 0, submissions: 0, site_settings: 3 },
    fingerprints: {
      tools: fingerprintTable("tools", referenceRows),
      price_changes: fingerprintTable("price_changes", priceChangeRows()),
      newsletter_subscribers: fingerprintTable("newsletter_subscribers", []),
      submissions: fingerprintTable("submissions", []),
      site_settings: fingerprintTable("site_settings", [
        { key: "catalog_write_freeze", value: "off" },
        { key: "ga4_measurement_id", value: "G-TSTM8FKTDH" },
        { key: "gsc_status", value: "verified 2026-12-02, sitemap submitted 1045 pages" },
      ]),
    },
    sequences: { price_changes_id_seq: 14, newsletter_subscribers_id_seq: 13, submissions_id_seq: 18 },
    policies: 12,
    grants: { backupReaderSelect: 8 },
    sampleTools: null,
  };
  const restored = await restoreDumpToIsolated({ dumpFile, reference });
  assert.deepEqual(restored.counts, { tools: 494, price_changes: 12, newsletter_subscribers: 0, submissions: 0, site_settings: 3 });
  assert.equal(restored.policies, 12);
  assert.equal(restored.grants.backupReaderSelect, 8);
  for (const fn of PG_FUNCTIONS) assert.equal(restored.functions[fn], 1, `function ${fn} missing after restore`);
  assert.equal(restored.triggers.tools_fact_change_history_trigger, 1);
  assert.equal(restored.triggers.catalog_write_freeze_trigger, 1);
  assert.deepEqual(restored.extraTables, { form_rate_limits: 0 });
});

test("runPgDump falls back to the session pooler when the direct host fails", async () => {
  const fx = await ensureFixture();
  const dir = tmpDir("bkp-pgdump-pooler-");
  const dumpFile = path.join(dir, "pooler.dump");
  // Direct host 127.0.0.2 has nothing listening (connection refused
  // immediately); the pooler host is the fixture server on the same port.
  const pgpassFile = path.join(dir, "test-pgpass");
  writePgpassFile(
    pgpassFile,
    buildPgpassContent({ password: fx.password, host: "127.0.0.2", port: fx.port, poolerHost: "127.0.0.1" })
  );
  // buildPgpassContent writes the pooler line with the same port as the
  // direct line; the fixture listens on that port, so the pooler entry
  // matches. Rebuild explicitly to be safe.
  writePgpassFile(
    pgpassFile,
    `${buildPgpassLine({ host: "127.0.0.2", port: fx.port, database: "postgres", user: "backup_reader", password: fx.password })}\n${buildPgpassLine({ host: "127.0.0.1", port: fx.port, database: "postgres", user: "backup_reader", password: fx.password })}\n`
  );
  const result = runPgDump({
    host: "127.0.0.2", poolerHost: "127.0.0.1", port: fx.port, user: "backup_reader", database: "postgres",
    pgpassFile, dumpFile, sslmode: "prefer",
  });
  assert.equal(result.host, "127.0.0.1");
  assert.equal(result.label, "session pooler");
  assert.ok(result.bytes > 100000);
});

test("runPgDump refuses a missing .pgpass file and a wrong-mode .pgpass file", async () => {
  const fx = await ensureFixture();
  const dir = tmpDir("bkp-pgdump-nopass-");
  const dumpFile = path.join(dir, "x.dump");
  assert.throws(
    () => runPgDump({ host: "127.0.0.1", port: fx.port, user: "backup_reader", database: "postgres", pgpassFile: path.join(dir, "missing"), dumpFile }),
    /not found/
  );
  const badMode = path.join(dir, "bad-mode");
  writePgpassFile(badMode, buildPgpassContent({ password: fx.password, host: "127.0.0.1", port: fx.port }));
  fs.chmodSync(badMode, 0o644);
  assert.throws(
    () => runPgDump({ host: "127.0.0.1", port: fx.port, user: "backup_reader", database: "postgres", pgpassFile: badMode, dumpFile }),
    /0600/
  );
});

// ---------------------------------------------------------------------------
// End to end: backup:create --pg-dump through the CLI
// ---------------------------------------------------------------------------

test("backup:create --pg-dump end to end (fake REST reference, isolated server dump, verified pointers)", async (t) => {
  const fx = await ensureFixture();
  const timestamps = fixtureTimestamps();
  const server = await startFakeServer("ok", timestamps);
  t.after(() => server.close());
  const store = tmpDir("bkp-pgdump-store-");
  const mirror = tmpDir("bkp-pgdump-mirror-");
  stageStaging(store);
  const env = baseEnv(server, store, mirror, {
    BACKUP_PG_DIRECT_HOST: "127.0.0.1",
    BACKUP_PG_DIRECT_PORT: String(fx.port),
    BACKUP_PG_PASSFILE: fx.pgpassFile,
    BACKUP_PG_SSLMODE: "prefer",
  });
  const created = await runCli(["create", "--pg-dump", "--no-mirror", "--no-prune"], env);
  assert.equal(created.status, 0, `${created.stdout}\n${created.stderr}`);
  assert.match(created.stdout, /pg_dump backup .* starting/);
  assert.match(created.stdout, /Isolated restore verified/);
  assert.match(created.stdout, /Backup complete:/);
  const id = latestBackupId(store);
  const { manifest, error } = readManifest(path.join(store, id));
  assert.equal(error, null);
  assert.equal(manifest.database.export_method, "pg_dump");
  assert.equal(manifest.completeness, "complete");
  assert.equal(manifest.verification_status, "verified");
  assert.equal(manifest.database.pg_dump.tls, "prefer");
  assert.equal(manifest.database.pg_dump.host, "127.0.0.1");
  assert.match(manifest.database.pg_dump.dump_file, /database\/pg-dump\.dump\.enc$/);
  assert.equal(manifest.database.tables.find((x) => x.table === "tools").rows, 494);
  assert.equal(manifest.database.tables.find((x) => x.table === "price_changes").rows, 12);
  assert.equal(manifest.database.tables.find((x) => x.table === "tools").verified, "restore+reference");
  assert.deepEqual(manifest.database.sequences, { price_changes_id_seq: 14, newsletter_subscribers_id_seq: 13, submissions_id_seq: 18 });
  assert.equal(manifest.database.policies, 12);
  assert.equal(manifest.database.grants.backupReaderSelect, 8);
  assert.equal(readLatestComplete(store).backup_id, id);
  assert.equal(readLatestVerified(store).backup_id, id);
  // The stored dump verifies (full isolated restore) and the restore
  // test passes against it.
  const verified = await runCli(["verify", "--backup", id], env);
  assert.equal(verified.status, 0, `${verified.stdout}\n${verified.stderr}`);
  assert.match(verified.stdout, /verified/);
  const restoreTest = await runNode(path.join(ROOT, "scripts", "backup-restore-test.mjs"), ["--backup", id, "--store", store], env);
  assert.equal(restoreTest.status, 0, `${restoreTest.stdout}\n${restoreTest.stderr}`);
  assert.match(restoreTest.stdout, /passed, 0 failed/);
  // The checker counts a pg_dump backup as a full backup. It also
  // warns when no independently verified Drive copy exists, so a
  // healthy store needs one recorded (as in the 06B checker test).
  writeLatestDriveVerified(store, {
    backup_id: id,
    drive_file_id: "test-drive-file-id",
    archive_sha256: "0".repeat(64),
    checks: ["download", "checksum", "decrypt", "restore-test"],
    verified_utc: new Date().toISOString(),
  });
  const checked = await runNode(CHECK, ["--store", store], env);
  assert.equal(checked.status, 0, checked.stdout);
  assert.match(checked.stdout, /OK full backup .* \(pg_dump\)/);
  assert.match(checked.stdout, /OK pg_dump prerequisites/);
});

test("backup:create --pg-dump with a private snapshot cross-checks the private tables and the policy count", async (t) => {
  const fx = await ensureFixture();
  const timestamps = fixtureTimestamps();
  const server = await startFakeServer("ok", timestamps);
  t.after(() => server.close());
  const store = tmpDir("bkp-pgdump-store-");
  const mirror = tmpDir("bkp-pgdump-mirror-");
  stageStaging(store);
  const snapshot = {
    read_utc: new Date().toISOString(),
    source: "test fixture: live SQL Editor read",
    tables: {
      newsletter_subscribers: { count: 0, rows: [] },
      submissions: { count: 0, rows: [] },
      site_settings: {
        count: 2,
        rows: [
          { key: "ga4_measurement_id", value: "G-TSTM8FKTDH" },
          { key: "gsc_status", value: "verified 2026-12-02, sitemap submitted 1045 pages" },
        ],
      },
    },
    sequences: { price_changes_id_seq: 14, newsletter_subscribers_id_seq: 13, submissions_id_seq: 18 },
    policies: 12,
    grants: { backupReaderSelect: 8 },
  };
  const snapshotPath = path.join(store, "private-snapshot.json");
  fs.writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 1), "utf8");
  const env = baseEnv(server, store, mirror, {
    BACKUP_PG_DIRECT_HOST: "127.0.0.1",
    BACKUP_PG_DIRECT_PORT: String(fx.port),
    BACKUP_PG_PASSFILE: fx.pgpassFile,
    BACKUP_PG_SSLMODE: "prefer",
  });
  const created = await runCli(["create", "--pg-dump", "--private-snapshot", snapshotPath, "--no-mirror", "--no-prune"], env);
  assert.equal(created.status, 0, `${created.stdout}\n${created.stderr}`);
  const id = latestBackupId(store);
  const { manifest } = readManifest(path.join(store, id));
  assert.equal(manifest.database.private_snapshot.read_utc, snapshot.read_utc);
  assert.equal(manifest.database.tables.find((x) => x.table === "site_settings").verified, "restore+reference");
  assert.equal(manifest.database.tables.find((x) => x.table === "newsletter_subscribers").verified, "restore+reference");
});

// ---------------------------------------------------------------------------
// CLI: build-pgpass
// ---------------------------------------------------------------------------

test("build-pgpass CLI builds the file from a password file and deletes the source", async () => {
  const dir = tmpDir("bkp-pgdump-cli-");
  const passwordFile = path.join(dir, "downloaded.txt");
  fs.writeFileSync(passwordFile, "cli-test-password-4\n", "utf8");
  const pgpassFile = path.join(dir, ".pgpass");
  const env = {
    BACKUP_PG_DIRECT_HOST: "127.0.0.1",
    BACKUP_PG_DIRECT_PORT: "5449",
  };
  const result = await runCli(["build-pgpass", "--from", passwordFile, "--pgpassfile", pgpassFile], env);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /pgpass file written/);
  assert.match(result.stdout, /deleted/);
  assert.equal(fs.existsSync(passwordFile), false);
  assert.equal(fs.statSync(pgpassFile).mode & 0o777, 0o600);
  const parsed = parsePgpassLine(fs.readFileSync(pgpassFile, "utf8").trim());
  assert.deepEqual(parsed, { host: "127.0.0.1", port: "5449", database: "postgres", user: "backup_reader", password: "cli-test-password-4" });
  assert.ok(!result.stdout.includes("cli-test-password-4"), "the password must never appear in the output");
});

// ---------------------------------------------------------------------------
// Timezone rendering in the sample-row comparison
// ---------------------------------------------------------------------------

test("compareToolRows treats the same instant in different timezone renderings as equal", () => {
  const base = {
    slug: "test-tool",
    name: "Test Tool",
    category: "writing",
    created_at: "2026-12-02T16:03:51.903539+00:00",
    updated_at: "2026-12-02T16:03:51.903539+00:00",
  };
  // The restored row renders the same instant in the isolated server's
  // timezone (+06:00 on this VM). The live reference renders it in UTC
  // (+00:00). This is the exact failure of the catch-up backup
  // bkp-20261205-025446-9960 (5 Dec 2026): the instants matched, the
  // spellings did not, and the raw string comparison rejected them.
  const restored = {
    ...base,
    created_at: "2026-12-02T22:03:51.903539+06:00",
    updated_at: "2026-12-02T22:03:51.903539+06:00",
  };
  const same = compareToolRows([base], [restored]);
  assert.equal(same.ok, true, same.mismatches.join("; "));
  // A genuinely different instant must still be rejected.
  const different = compareToolRows([base], [{ ...base, created_at: "2026-12-02T16:03:52.903539+00:00" }]);
  assert.equal(different.ok, false);
  assert.ok(different.mismatches.some((m) => m.includes("created_at")));
  // A Date object on one side and an ISO string on the other must match.
  // A Date holds only milliseconds, so this case uses a
  // millisecond-precision instant (.903, not .903539): a Date cannot
  // represent the microsecond digits, and a .903539 string must not
  // be silently truncated to match it. The microsecond cases below
  // are string against string, where the full precision survives.
  const baseMs = { ...base, created_at: "2026-12-02T16:03:51.903+00:00", updated_at: "2026-12-02T16:03:51.903+00:00" };
  const restoredMs = { ...baseMs, created_at: "2026-12-02T22:03:51.903+06:00", updated_at: "2026-12-02T22:03:51.903+06:00" };
  const dateSide = compareToolRows(
    [{ ...baseMs, created_at: new Date("2026-12-02T16:03:51.903Z") }],
    [restoredMs]
  );
  assert.equal(dateSide.ok, true, dateSide.mismatches.join("; "));
});

// ---------------------------------------------------------------------------
// Correction 4 (Task 08 Stage 1): microsecond precision, and timestamp
// normalization only for timestamp and DATE columns
// ---------------------------------------------------------------------------

test("compareToolRows detects a one-microsecond difference in created_at", () => {
  const base = {
    slug: "test-tool",
    name: "Test Tool",
    category: "writing",
    created_at: "2026-12-02T16:03:51.903539+00:00",
    updated_at: "2026-12-02T16:03:51.903539+00:00",
  };
  // One microsecond later: under the old millisecond comparison
  // (millisecond comparison) these two compared equal. They must not.
  const oneMicroLater = compareToolRows(
    [base],
    [{ ...base, created_at: "2026-12-02T16:03:51.903540+00:00" }]
  );
  assert.equal(oneMicroLater.ok, false);
  assert.ok(oneMicroLater.mismatches.some((m) => m.includes("created_at")));
  // The same one-microsecond difference in the other direction, and
  // in updated_at, must also be detected.
  const oneMicroEarlier = compareToolRows(
    [base],
    [{ ...base, updated_at: "2026-12-02T16:03:51.903538+00:00" }]
  );
  assert.equal(oneMicroEarlier.ok, false);
  assert.ok(oneMicroEarlier.mismatches.some((m) => m.includes("updated_at")));
  // The same instant spelled in a different offset is still equal,
  // at full microsecond precision.
  const sameInstant = compareToolRows(
    [base],
    [{ ...base, created_at: "2026-12-02T22:03:51.903539+06:00", updated_at: "2026-12-02T22:03:51.903539+06:00" }]
  );
  assert.equal(sameInstant.ok, true, sameInstant.mismatches.join("; "));
  // And a one-microsecond difference survives an offset shift too.
  const shiftedMicro = compareToolRows(
    [base],
    [{ ...base, created_at: "2026-12-02T22:03:51.903540+06:00" }]
  );
  assert.equal(shiftedMicro.ok, false);
  assert.ok(shiftedMicro.mismatches.some((m) => m.includes("created_at")));
});

test("normalizeTimestampValue preserves full fractional seconds and shifts offsets arithmetically", () => {
  assert.equal(normalizeTimestampValue("2026-12-02T16:03:51.903539+00:00"), "2026-12-02T16:03:51.903539Z");
  assert.equal(normalizeTimestampValue("2026-12-02T22:03:51.903539+06:00"), "2026-12-02T16:03:51.903539Z");
  assert.equal(normalizeTimestampValue("2026-12-02T16:03:51.903540+00:00"), "2026-12-02T16:03:51.90354Z");
  // Trailing zeros in the fraction are the same value, not a difference.
  assert.equal(normalizeTimestampValue("2026-12-02T16:03:51.903000+00:00"), "2026-12-02T16:03:51.903Z");
  // Offset shifts that cross midnight and the year boundary.
  assert.equal(normalizeTimestampValue("2026-12-03T01:03:51.903539+06:00"), "2026-12-02T19:03:51.903539Z");
  assert.equal(normalizeTimestampValue("2026-01-01T01:00:00+06:00"), "2025-12-31T19:00:00Z");
  // The PostgreSQL text rendering (space separator, short offset).
  assert.equal(normalizeTimestampValue("2026-12-02 16:03:51.903539+00"), "2026-12-02T16:03:51.903539Z");
  // A date alone is not a timestamp spelling.
  assert.equal(normalizeTimestampValue("2026-12-02"), null);
  assert.equal(normalizeTimestampValue("not a date"), null);
  assert.equal(normalizeTimestampValue(null), null);
  // Direct sameScalar checks for the timestamp columns.
  assert.equal(sameScalar("2026-12-02T16:03:51.903539+00:00", "2026-12-02T22:03:51.903539+06:00", "created_at"), true);
  assert.equal(sameScalar("2026-12-02T16:03:51.903539+00:00", "2026-12-02T16:03:51.903540+00:00", "created_at"), false);
  assert.equal(sameScalar(new Date("2026-12-02T16:03:51.903Z"), "2026-12-02T16:03:51.903+00:00", "created_at"), true);
});

test("compareToolRows never normalizes a date-like TEXT field", () => {
  const base = {
    slug: "test-tool",
    name: "Test Tool",
    category: "writing",
    tagline: "2026-12-02",
    free_short: "2026-12-02",
    created_at: "2026-12-02T16:03:51.903539+00:00",
    updated_at: "2026-12-02T16:03:51.903539+00:00",
  };
  // Under the old date-parsing comparison these two taglines compared
  // equal (both parse to the same instant). They are different text
  // and must now be a mismatch.
  const taglineRendered = compareToolRows(
    [base],
    [{ ...base, tagline: "2026-12-02T00:00:00.000Z" }]
  );
  assert.equal(taglineRendered.ok, false);
  assert.ok(taglineRendered.mismatches.some((m) => m.includes("tagline")));
  const freeShortRendered = compareToolRows(
    [base],
    [{ ...base, free_short: "2026-12-02T00:00:00.000Z" }]
  );
  assert.equal(freeShortRendered.ok, false);
  assert.ok(freeShortRendered.mismatches.some((m) => m.includes("free_short")));
  // Two different date-like strings must never compare equal through
  // date parsing, and identical date-like text still matches.
  const differentDates = compareToolRows([base], [{ ...base, tagline: "2026-12-03" }]);
  assert.equal(differentDates.ok, false);
  assert.ok(differentDates.mismatches.some((m) => m.includes("tagline")));
  const identicalDates = compareToolRows([base], [{ ...base }]);
  assert.equal(identicalDates.ok, true, identicalDates.mismatches.join("; "));
  // Direct sameScalar checks: no column, or a text column, never
  // normalizes, even for strings that both parse as dates.
  assert.equal(sameScalar("2026-12-02", "2026-12-02T00:00:00.000Z", "tagline"), false);
  assert.equal(sameScalar("2026-12-02", "2026-12-02T00:00:00.000Z", "free_short"), false);
  assert.equal(sameScalar("2026-12-02", "2026-12-02T00:00:00.000Z"), false);
  assert.equal(sameScalar("2026-12-02", "2026-12-02", "tagline"), true);
});

test("compareToolRows normalizes DATE columns to the date alone", () => {
  const base = {
    slug: "test-tool",
    name: "Test Tool",
    category: "writing",
    added_at: "2026-12-02",
    last_checked: "2026-12-02",
    created_at: "2026-12-02T16:03:51.903539+00:00",
    updated_at: "2026-12-02T16:03:51.903539+00:00",
  };
  // A DATE rendered as a midnight timestamp is the same date.
  const midnightRendered = compareToolRows(
    [base],
    [{ ...base, added_at: "2026-12-02T00:00:00.000Z", last_checked: "2026-12-02T00:00:00.000Z" }]
  );
  assert.equal(midnightRendered.ok, true, midnightRendered.mismatches.join("; "));
  // A different date is still a mismatch, in both DATE columns.
  const differentAdded = compareToolRows([base], [{ ...base, added_at: "2026-12-03" }]);
  assert.equal(differentAdded.ok, false);
  assert.ok(differentAdded.mismatches.some((m) => m.includes("added_at")));
  const differentChecked = compareToolRows([base], [{ ...base, last_checked: "2026-12-01" }]);
  assert.equal(differentChecked.ok, false);
  assert.ok(differentChecked.mismatches.some((m) => m.includes("last_checked")));
  // Direct checks for the DATE normalization helper.
  assert.equal(normalizeDateValue("2026-12-02"), "2026-12-02");
  assert.equal(normalizeDateValue("2026-12-02T00:00:00.000Z"), "2026-12-02");
  assert.equal(normalizeDateValue(new Date("2026-12-02T00:00:00.000Z")), "2026-12-02");
  assert.equal(sameScalar("2026-12-02", "2026-12-02T00:00:00.000Z", "added_at"), true);
  assert.equal(sameScalar("2026-12-02", "2026-12-03", "last_checked"), false);
  assert.equal(sameScalar("2026-12-02", "2026-12-02T00:00:00.000Z", "change_date"), true);
});
