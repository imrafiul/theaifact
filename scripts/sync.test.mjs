// Task 03 test suite. Local only: a mock HTTP server stands in for the
// Supabase REST endpoint, and every sync runs against a temporary data
// directory seeded with a copy of the real 494-tool catalog. The real
// data/ directory is never touched.
//
// Run: node --test scripts/sync.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

import { mapRow } from "./sync-lib/mapping.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const script = path.join(__dirname, "sync-from-supabase.mjs");

const realTools = JSON.parse(fs.readFileSync(path.join(root, "data", "tools.json"), "utf8"));
const realMeta = JSON.parse(fs.readFileSync(path.join(root, "data", "meta.json"), "utf8"));

const md5 = (text) => crypto.createHash("md5").update(text, "utf8").digest("hex");

// Reverse mapping: a catalog tool back into a Supabase row (snake_case).
function toolToSupabase(tool, overrides = {}) {
  return {
    slug: tool.slug,
    name: tool.name,
    category: tool.category,
    vendor: tool.vendor ?? null,
    website: tool.website ?? null,
    tagline: tool.tagline ?? null,
    free_detail: tool.freeDetail ?? null,
    free_short: tool.freeShort ?? null,
    paid_label: tool.paidLabel ?? null,
    paid_num: tool.paidNum ?? null,
    comm_status: tool.commStatus ?? null,
    comm_label: tool.commLabel ?? null,
    card_required: tool.cardRequired ?? false,
    has_free: tool.hasFree ?? false,
    catch_text: tool.catchText ?? null,
    best_for: tool.bestFor ?? null,
    official_url: tool.officialUrl ?? null,
    logo_url: tool.logoUrl ?? null,
    free_pros: tool.freePros ?? [],
    free_cons: tool.freeCons ?? [],
    paid_pros: tool.paidPros ?? [],
    paid_cons: tool.paidCons ?? [],
    use_cases: tool.useCases ?? [],
    alternatives: tool.alternatives ?? [],
    updates: tool.updates ?? [],
    added_at: tool.addedAt ?? null,
    last_checked: tool.lastChecked ?? null,
    created_at: "2026-12-02T16:44:58Z",
    updated_at: "2026-12-02T16:44:58Z",
    ...overrides,
  };
}

function supabaseRows(tools) {
  return tools.map((t) => toolToSupabase(t));
}

function makeDataDir(t, { tools = realTools, meta = realMeta, approvals = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "tools.json"), `${JSON.stringify(tools, null, 1)}\n`);
  fs.writeFileSync(path.join(dir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
  fs.writeFileSync(
    path.join(dir, "sync-approvals.json"),
    `${JSON.stringify(
      approvals ?? { allowNewSlugs: [], allowDeleteSlugs: [], allowUnexplainedFactChanges: [] },
      null,
      2
    )}\n`
  );
  return dir;
}

function fingerprints(dir) {
  return {
    tools: md5(fs.readFileSync(path.join(dir, "tools.json"), "utf8")),
    meta: md5(fs.readFileSync(path.join(dir, "meta.json"), "utf8")),
  };
}

function readTools(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, "tools.json"), "utf8"));
}

function readMeta(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
}

// Mock Supabase REST server. Honors limit/offset pagination and returns a
// Content-Range total. The scenario object is mutated per test to script
// errors, malformed bodies, delays, and 42501-style responses.
function startMock(t, scenario) {
  const server = http.createServer((req, res) => {
    scenario.requests = (scenario.requests || 0) + 1;
    req.on("error", () => {});
    res.on("error", () => {});
    const send = () => {
      if (req.destroyed) return;
      try {
        if (scenario.destroySocket) {
          req.socket.destroy();
          return;
        }
        if (scenario.rawBody !== null && scenario.rawBody !== undefined) {
          res.writeHead(scenario.status ?? 200, { "content-type": "application/json" });
          res.end(scenario.rawBody);
          return;
        }
        if ((scenario.status ?? 200) !== 200) {
          res.writeHead(scenario.status, { "content-type": "application/json" });
          res.end(JSON.stringify(scenario.errorBody ?? { message: "error" }));
          return;
        }
        const u = new URL(req.url, "http://127.0.0.1");
        const limit = Number(u.searchParams.get("limit") ?? 1000);
        const offset = Number(u.searchParams.get("offset") ?? 0);
        const page = scenario.rows.slice(offset, offset + limit);
        const total = scenario.rows.length;
        const end = page.length === 0 ? offset - 1 : offset + page.length - 1;
        res.writeHead(200, {
          "content-type": "application/json",
          "content-range": total === 0 ? "*/0" : `${offset}-${end}/${total}`,
        });
        res.end(JSON.stringify(page));
      } catch {
        // Client went away; nothing to do.
      }
    };
    if (scenario.delayMs) setTimeout(send, scenario.delayMs);
    else send();
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      t.after(() => new Promise((done) => server.close(() => done())));
      resolve({ server, url: `http://127.0.0.1:${port}`, scenario });
    });
  });
}

async function runSync(dataDir, args, { mockUrl = null, env = {}, stripAuth = false } = {}) {
  const childEnv = {
    PATH: process.env.PATH,
    SYNC_DATA_DIR: dataDir,
    ...env,
  };
  if (!stripAuth && mockUrl) {
    childEnv.SUPABASE_URL = childEnv.SUPABASE_URL ?? mockUrl;
    childEnv.SUPABASE_ANON_KEY = childEnv.SUPABASE_ANON_KEY ?? "test-key";
  }
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [script, ...args], {
      env: childEnv,
      timeout: 60000,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code ?? 1, stdout: err.stdout || "", stderr: err.stderr || "" };
  }
}

function assertUnchanged(t, dir, before, label) {
  const after = fingerprints(dir);
  assert.equal(after.tools, before.tools, `${label}: tools.json changed`);
  assert.equal(after.meta, before.meta, `${label}: meta.json changed`);
}

// (1) Complete valid 494-tool catalog syncs and files match the snapshot.
test("complete valid 494-tool catalog syncs", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /Synced 494 tools/);
  const written = readTools(dir);
  assert.equal(written.length, 494);
  assert.deepEqual(written, mock.scenario.rows.map(mapRow));
  const meta = readMeta(dir);
  assert.deepEqual(meta.stats, {
    total: 494,
    withFree: 354,
    noFreeAtAll: 140,
    commercialBlocked: 41,
    lastChecked: "2026-12-02",
  });
  assert.equal(meta.updates.length, 12);
  assert.deepEqual(meta.updates, realMeta.updates);
  assert.ok(written.every((row) => "website" in row && "logoUrl" in row));
  assert.notEqual(fingerprints(dir).tools, before.tools, "tools.json should gain website/logoUrl keys");
});

// (2) Incomplete 300-tool response fails, files unchanged.
test("incomplete 300-tool response fails, files unchanged", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools.slice(0, 300)) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /fewer than the minimum possible|Missing/);
  assertUnchanged(t, dir, before, "300-tool response");
});

// (3) Missing one existing slug despite passing a 95% count threshold fails.
test("missing one slug fails even at 99.8 percent of the count", async (t) => {
  const rows = supabaseRows(realTools);
  rows.splice(100, 1); // 493 of 494 rows: 99.8 percent, above any 95 percent rule.
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /Missing 1 existing slug/);
  assertUnchanged(t, dir, before, "493-row response");
});

// (4) Empty database response fails, files unchanged.
test("empty database response fails, files unchanged", async (t) => {
  const mock = await startMock(t, { rows: [] });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /zero tools/);
  assertUnchanged(t, dir, before, "empty response");
});

// (5) Duplicate slugs fail, files unchanged.
test("duplicate slugs fail, files unchanged", async (t) => {
  const rows = supabaseRows(realTools);
  rows.push({ ...rows[0] });
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /duplicate slug/);
  assertUnchanged(t, dir, before, "duplicate slugs");
});

// (6) Valid catalog growth with approved new records succeeds.
test("valid catalog growth with approved new records succeeds", async (t) => {
  const template = toolToSupabase(realTools[0]);
  const extra = [1, 2].map((n) => ({
    ...template,
    slug: `test-new-tool-${n}`,
    name: `Test New Tool ${n}`,
  }));
  const mock = await startMock(t, { rows: [...supabaseRows(realTools), ...extra] });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: ["test-new-tool-1", "test-new-tool-2"],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [],
    },
  });
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  assert.equal(written.length, 496);
  assert.ok(written.some((row) => row.slug === "test-new-tool-1"));
  assert.ok(written.some((row) => row.slug === "test-new-tool-2"));
  assert.equal(readMeta(dir).stats.total, 496);
});

// (7) Unapproved catalog deletions fail, files unchanged.
test("unapproved catalog deletions fail, files unchanged", async (t) => {
  const rows = supabaseRows(realTools);
  rows.splice(200, 1);
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /Missing 1 existing slug/);
  assertUnchanged(t, dir, before, "unapproved deletion");
});

// (8) Unexpected changes to verified facts fail, files unchanged.
test("unexpected change to a verified fact fails, files unchanged", async (t) => {
  const rows = supabaseRows(realTools);
  rows[10] = { ...rows[10], paid_num: 999.99 };
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change/);
  assertUnchanged(t, dir, before, "unexplained fact change");
});

// (8b) The same change with a new updates entry succeeds.
test("fact change with a new updates entry succeeds", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[10] };
  target.paid_num = 999.99;
  target.updates = [
    ...target.updates,
    { date: "2026-12-03", change: "Test: paidNum changed to 999.99." },
  ];
  rows[10] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  const row = written.find((r) => r.slug === target.slug);
  assert.equal(row.paidNum, 999.99);
  assert.ok(row.updates.some((u) => u.date === "2026-12-03"));
});

// (9) More than 1,000 records requiring pagination syncs completely.
test("1050 rows sync completely across pages", async (t) => {
  const template = toolToSupabase(realTools[0]);
  const clones = Array.from({ length: 556 }, (_, i) => ({
    ...template,
    slug: `test-page-clone-${i}`,
    name: `Test Page Clone ${i}`,
  }));
  const mock = await startMock(t, { rows: [...supabaseRows(realTools), ...clones] });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: clones.map((c) => c.slug),
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [],
    },
  });
  const run = await runSync(dir, ["--mode=validated"], {
    mockUrl: mock.url,
    env: { SYNC_PAGE_SIZE: "100" },
  });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  assert.equal(written.length, 1050);
  assert.equal(mock.scenario.requests, 11, "expected 11 paged requests");
});

// (10) Malformed JSON fails, files unchanged.
test("malformed JSON response fails, files unchanged", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools), rawBody: "{not json" });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /malformed JSON/);
  assertUnchanged(t, dir, before, "malformed JSON");
});

// (10b) Invalid field types fail, files unchanged.
test("invalid field types fail, files unchanged", async (t) => {
  const rows = supabaseRows(realTools);
  rows[5] = { ...rows[5], paid_num: "20", has_free: "yes" };
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /paidNum must be a number|hasFree must be a boolean/);
  assertUnchanged(t, dir, before, "invalid field types");
});

// (11) HTTP errors fail, files unchanged.
test("HTTP 500 fails, files unchanged", async (t) => {
  const mock = await startMock(t, {
    rows: supabaseRows(realTools),
    status: 500,
    errorBody: { message: "boom" },
  });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /HTTP 500/);
  assertUnchanged(t, dir, before, "HTTP 500");
});

// (11b) Network timeout fails, files unchanged.
test("network timeout fails, files unchanged", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools), delayMs: 5000 });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], {
    mockUrl: mock.url,
    env: { SYNC_TIMEOUT_MS: "300" },
  });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /timed out/);
  assertUnchanged(t, dir, before, "network timeout");
});

// (11c) Connection refused fails, files unchanged.
test("connection refused fails, files unchanged", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  await new Promise((done) => mock.server.close(() => done()));
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /Could not reach Supabase/);
  assertUnchanged(t, dir, before, "connection refused");
});

// (12) Supabase permission error 42501 fails, files unchanged.
test("permission error 42501 fails, files unchanged", async (t) => {
  const mock = await startMock(t, {
    rows: supabaseRows(realTools),
    status: 403,
    errorBody: { code: "42501", message: "permission denied for table tools" },
  });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /42501/);
  assert.match(run.stderr, /Task 04/);
  assertUnchanged(t, dir, before, "42501 error");
});

// (13) Website and logo preservation.
test("website and logo values survive mapping", async (t) => {
  const rows = supabaseRows(realTools);
  rows[0] = { ...rows[0], website: "https://example.com/activepieces", logo_url: "https://example.com/logo.png" };
  rows[1] = { ...rows[1], website: "https://example.com/bardeen", logo_url: null };
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  assert.equal(written[0].website, "https://example.com/activepieces");
  assert.equal(written[0].logoUrl, "https://example.com/logo.png");
  assert.equal(written[1].website, "https://example.com/bardeen");
  assert.equal(written[1].logoUrl, null);
  assert.equal(written[2].website, null, "unset website stays null, never invented");
});

// (14) Historical update preservation.
test("historical updates survive a successful sync unchanged", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  const updateTotal = written.reduce((sum, row) => sum + row.updates.length, 0);
  assert.equal(updateTotal, 71);
  assert.deepEqual(
    written.map((row) => row.updates),
    realTools.map((row) => row.updates)
  );
  const meta = readMeta(dir);
  assert.equal(meta.updates.length, 12);
  assert.deepEqual(meta.updates, realMeta.updates);
});

// (15) Concurrent sync attempts fail with a lock error.
test("concurrent sync attempt fails with a lock error", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  fs.writeFileSync(
    path.join(dir, ".sync.lock"),
    `${JSON.stringify({ pid: process.pid, mode: "validated", startedAt: new Date().toISOString() })}\n`
  );
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /Another sync is running/);
  assert.equal(mock.scenario.requests || 0, 0, "offline mode must not fetch");
  assertUnchanged(t, dir, before, "lock held");
});

// (16a) Failure after backup restores the originals.
test("failure after backup restores original files", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], {
    mockUrl: mock.url,
    env: { SYNC_TEST_MODE: "1", SYNC_TEST_FAIL_AFTER_BACKUP: "1" },
  });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /restored/);
  assertUnchanged(t, dir, before, "failure after backup");
  assert.ok(fs.existsSync(path.join(dir, "backups")), "backup directory should exist");
});

// (16b) Failure between the two renames restores the originals.
test("failure between renames restores original files", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], {
    mockUrl: mock.url,
    env: { SYNC_TEST_MODE: "1", SYNC_TEST_FAIL_BETWEEN_RENAMES: "1" },
  });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /restored/);
  assertUnchanged(t, dir, before, "failure between renames");
});

// (17) Dry-run mode makes zero file modifications.
test("dry-run mode modifies no files", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const toolsMtime = fs.statSync(path.join(dir, "tools.json")).mtimeMs;
  const metaMtime = fs.statSync(path.join(dir, "meta.json")).mtimeMs;
  const run = await runSync(dir, ["--mode=dry-run"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /Dry run complete/);
  assertUnchanged(t, dir, before, "dry run");
  assert.equal(fs.statSync(path.join(dir, "tools.json")).mtimeMs, toolsMtime);
  assert.equal(fs.statSync(path.join(dir, "meta.json")).mtimeMs, metaMtime);
  assert.ok(!fs.existsSync(path.join(dir, "backups")), "dry run must not create backups");
});

// (18) Explicit offline mode succeeds without any HTTP request.
test("offline mode makes no HTTP request", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /Offline validation passed/);
  assert.equal(mock.scenario.requests || 0, 0);
});

// (19) Repeated successful sync with identical input is idempotent.
test("repeated sync with identical input is idempotent", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const first = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(first.code, 0, first.stderr);
  const afterFirst = fingerprints(dir);
  const second = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(second.code, 0, second.stderr);
  assert.match(second.stdout, /already in sync/);
  assertUnchanged(t, dir, afterFirst, "second identical sync");
});

// (20) No mode exits 2 with usage.
test("no mode exits 2 with usage", async (t) => {
  const dir = makeDataDir(t);
  const run = await runSync(dir, [], { stripAuth: true });
  assert.equal(run.code, 2);
  assert.match(run.stderr, /Usage:/);
});

// (21) Unknown mode exits 2.
test("unknown mode exits 2", async (t) => {
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=bogus"], { stripAuth: true });
  assert.equal(run.code, 2);
  assert.match(run.stderr, /Unknown sync mode/);
});

// (22) Missing env vars fail in validated mode without fetching.
test("missing env vars fail in validated mode", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=validated"], { stripAuth: true });
  assert.equal(run.code, 1);
  assert.match(run.stderr, /SUPABASE_URL and SUPABASE_ANON_KEY are required/);
  assert.equal(mock.scenario.requests || 0, 0);
});

// (23) A service_role key is refused before any fetch.
test("service_role key is refused", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
  const fakeKey = `eyJhbGciOiJIUzI1NiJ9.${payload}.signature`;
  const run = await runSync(dir, ["--mode=validated"], {
    mockUrl: mock.url,
    env: { SUPABASE_ANON_KEY: fakeKey },
  });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /service_role/);
  assert.equal(mock.scenario.requests || 0, 0);
});
