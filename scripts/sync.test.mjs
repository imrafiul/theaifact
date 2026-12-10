// Task 03 test suite. Local only: a mock HTTP server stands in for the
// Supabase REST endpoint, and every sync runs against a temporary data
// directory seeded with a copy of the approved published catalog. The real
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
import { execFile, spawn, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

import { mapRow } from "./sync-lib/mapping.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const script = path.join(__dirname, "sync-from-supabase.mjs");

const realTools = JSON.parse(fs.readFileSync(path.join(root, "data", "tools.json"), "utf8"));
const realMeta = JSON.parse(fs.readFileSync(path.join(root, "data", "meta.json"), "utf8"));
const targetIndex = realTools.findIndex((tool) => tool.slug === "pipedream");
const referencedSlugs = new Set(realTools.flatMap((tool) => tool.alternatives.map((alt) => alt.slug)));
const renameIndex = realTools.findIndex((tool) => !referencedSlugs.has(tool.slug));
const nullWebsiteIndex = realTools.findIndex((tool, index) => index > 1 && tool.website === null);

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
    card_required: tool.cardRequired ?? null,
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
    return { code: 0, signal: null, stdout, stderr };
  } catch (err) {
    return { code: err.code ?? 1, signal: err.signal ?? null, stdout: err.stdout || "", stderr: err.stderr || "" };
  }
}

function assertUnchanged(t, dir, before, label) {
  const after = fingerprints(dir);
  assert.equal(after.tools, before.tools, `${label}: tools.json changed`);
  assert.equal(after.meta, before.meta, `${label}: meta.json changed`);
}

// Rows with one documented fact change: row 10 gets a new paidNum plus a
// new updates entry whose change text names the paidNum label phrase, so
// the change is accepted under the Task 05B field-level rule. The row's
// lastChecked also moves to 2026-12-04, which changes meta.json stats, so
// a half-written sync is detectable (tools.json new, meta.json old).
function rowsWithDocumentedChange() {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  target.last_checked = "2026-12-04";
  target.updates = [
    ...target.updates,
    { date: "2026-12-04", change: "Pipedream: First paid price (number) changed from \"99\" to \"999.99\"." },
  ];
  rows[targetIndex] = target;
  return rows;
}

// Incomplete (not yet complete or recovered) journal entries in a data dir.
function incompleteJournalEntries(dir) {
  const journalDir = path.join(dir, ".sync-journal");
  if (!fs.existsSync(journalDir)) return [];
  return fs
    .readdirSync(journalDir)
    .filter(
      (n) =>
        n.startsWith("sync-") &&
        n.endsWith(".json") &&
        !n.endsWith(".complete.json") &&
        !n.endsWith(".recovered.json")
    );
}

async function waitForFile(file, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return fs.existsSync(file);
}

// Full snapshot of a data dir tree, including dotfiles: relative path to
// { mtimeMs, size, md5 }. A dry-run must leave this snapshot identical.
function snapshotDirTree(dir) {
  const out = {};
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else {
        out[path.relative(dir, p)] = {
          mtimeMs: st.mtimeMs,
          size: st.size,
          md5: md5(fs.readFileSync(p)),
        };
      }
    }
  };
  walk(dir);
  return out;
}

// Plant a valid incomplete journal entry plus its pre-sync backup, as a
// crashed validated sync would leave behind. The backup is a copy of the
// current files, so recovery restores them byte-identically.
function plantIncompleteJournal(dir) {
  const before = fingerprints(dir);
  const backupDir = path.join(dir, "backups", "sync-2099-01-01T00-00-00-000Z");
  fs.mkdirSync(backupDir, { recursive: true });
  fs.copyFileSync(path.join(dir, "tools.json"), path.join(backupDir, "tools.json"));
  fs.copyFileSync(path.join(dir, "meta.json"), path.join(backupDir, "meta.json"));
  const journalDir = path.join(dir, ".sync-journal");
  fs.mkdirSync(journalDir, { recursive: true });
  fs.writeFileSync(
    path.join(journalDir, "sync-2099-01-01T00-00-00-000Z.json"),
    `${JSON.stringify(
      {
        operation: "validated-sync",
        snapshotId: "sync-2099-01-01T00-00-00-000Z",
        backupDir,
        stagedChecksums: { tools: "deadbeef", meta: "deadbeef" },
        backupChecksums: { tools: before.tools, meta: before.meta },
        status: "incomplete",
        createdAt: "2026-12-04T00:00:00.000Z",
      },
      null,
      2
    )}\n`
  );
  return backupDir;
}

// A live process holding dataDir/.sync.lock. Returns the child process;
// the caller kills it with stopLockHolder.
async function startLockHolder(t, dir) {
  const lockFile = path.join(dir, ".sync.lock");
  const holder = spawn(
    process.execPath,
    [
      "-e",
      "require('node:fs').writeFileSync(process.env.LOCK_PATH, JSON.stringify({ pid: process.pid, mode: 'validated', startedAt: new Date().toISOString() }) + '\\n', { flag: 'wx' }); setTimeout(() => {}, 60000);",
    ],
    { env: { PATH: process.env.PATH, LOCK_PATH: lockFile }, stdio: "ignore" }
  );
  t.after(() => {
    try {
      holder.kill("SIGKILL");
    } catch {}
  });
  assert.ok(await waitForFile(lockFile), "holder did not create the lock file");
  return holder;
}

async function stopLockHolder(holder) {
  holder.kill("SIGKILL");
  if (holder.exitCode === null) {
    await new Promise((done) => holder.once("exit", () => done()));
  }
}

// (1) Complete valid published catalog syncs and files match the snapshot.
test("complete valid published catalog syncs", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, new RegExp(`(Synced ${realTools.length} tools|Local catalog is already in sync)`));
  const written = readTools(dir);
  assert.equal(written.length, realTools.length);
  assert.deepEqual(written, mock.scenario.rows.map(mapRow));
  const meta = readMeta(dir);
assert.deepEqual(meta.stats, realMeta.stats);
  assert.equal(meta.updates.length, 12);
  assert.deepEqual(meta.updates, realMeta.updates);
  assert.ok(written.every((row) => "website" in row && "logoUrl" in row));
  assert.ok(fingerprints(dir).tools);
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
  rows.splice(100, 1); // One missing row is above any 95 percent rule.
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
    official_url: `https://test-new-tool-${n}.example-app.com/pricing`,
    website: null,
    logo_url: null,
    alternatives: [],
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
  assert.equal(written.length, realTools.length + 2);
  assert.ok(written.some((row) => row.slug === "test-new-tool-1"));
  assert.ok(written.some((row) => row.slug === "test-new-tool-2"));
  assert.equal(readMeta(dir).stats.total, realTools.length + 2);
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
  rows[targetIndex] = { ...rows[targetIndex], paid_num: 999.99 };
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change/);
  assertUnchanged(t, dir, before, "unexplained fact change");
});

// (8b) The same change with a new updates entry succeeds. The entry text
// is in the real dashboard history format (buildHistoryText): it names the
// changed field's label phrase ("First paid price (number)") AND the exact
// previous and proposed values ("99" to "999.99"), which is what
// authorizes the paidNum change under the exact-match rule. A label-only
// entry such as "First paid price (number) changed to 999.99." carries no
// previous value and would now fail (see 8k).
test("fact change with a new updates entry succeeds", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  target.updates = [
    ...target.updates,
    { date: "2026-12-03", change: "Pipedream: First paid price (number) changed from \"99\" to \"999.99\"." },
  ];
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  const row = written.find((r) => r.slug === target.slug);
  assert.equal(row.paidNum, 999.99);
  assert.ok(row.updates.some((u) => u.date === "2026-12-03"));
});

// (8c) An updates entry that documents only one of two changed fields
// accepts the documented field and fails the sync on the other.
test("updates entry documenting one of two changed fields fails the other", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  target.free_detail = "Updated free detail text for the field-level test.";
  target.updates = [
    ...target.updates,
    { date: "2026-12-03", change: "Pipedream: First paid price (number) changed from \"99\" to \"999.99\"." },
  ];
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change.*freeDetail/);
  assertUnchanged(t, dir, before, "half-documented fact change");
});

// (8d) A generic updates entry that documents no changed field authorizes
// nothing, so the change fails.
test("generic updates entry documenting nothing fails the change", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  target.updates = [
    ...target.updates,
    { date: "2026-12-03", change: "Test: something else changed on this tool." },
  ];
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change.*paidNum/);
  assertUnchanged(t, dir, before, "generic updates entry");
});

// (8e) An explicit exact-match approval accepts the change, recorded as
// approval with the match basis shown in the dry-run report.
test("explicit exact-match approval accepts the change", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [
        { slug: target.slug, field: "paidNum", previous: 99, proposed: 999.99 },
      ],
    },
  });
  const run = await runSync(dir, ["--mode=dry-run"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(
    run.stdout,
    new RegExp(
      `${target.slug}: fact changes accepted \\(paidNum via approval: exact match \\(previous 99, proposed 999.99\\)\\)`
    )
  );
});

// (8f) Exact-match approvals accept every changed field on the row, each
// recorded as approval and never as updates-entry. There is no whole-row
// form any more: every field needs its own exact-match entry.
test("exact-match approvals accept all fields as approval", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  target.free_detail = "Updated free detail text for the field-level test.";
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [
        { slug: target.slug, field: "paidNum", previous: 99, proposed: 999.99 },
        {
          slug: target.slug,
          field: "freeDetail",
          previous: realTools[targetIndex].freeDetail,
          proposed: "Updated free detail text for the field-level test.",
        },
      ],
    },
  });
  const run = await runSync(dir, ["--mode=dry-run"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /paidNum via approval: exact match/);
  assert.match(run.stdout, /freeDetail via approval: exact match/);
  assert.doesNotMatch(run.stdout, /updates-entry: history documents/);
});

// (8g) A change to a field with no label phrase (name) fails with only an
// updates entry; it needs an explicit approval.
test("non-mapped field change with only an updates entry fails", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.name = "Renamed Tool For The Field-Level Test";
  target.updates = [
    ...target.updates,
    { date: "2026-12-03", change: "Test: name changed to Renamed Tool For The Field-Level Test." },
  ];
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change.*name/);
  assertUnchanged(t, dir, before, "name change with only an updates entry");
});

// (8h) The same non-mapped field change passes with an explicit approval.
test("non-mapped field change with explicit approval succeeds", async (t) => {
  const rows = supabaseRows(realTools);
  // IFTTT has no incoming alternative references in the seed catalog, so the
  // approved rename does not break alternative name matching under QA.
  const target = { ...rows[renameIndex] };
  const previousName = target.name;
  target.name = "Renamed Tool For The Field-Level Test";
  rows[renameIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [
        { slug: target.slug, field: "name", previous: previousName, proposed: "Renamed Tool For The Field-Level Test" },
      ],
    },
  });
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  const row = written.find((r) => r.slug === target.slug);
  assert.equal(row.name, "Renamed Tool For The Field-Level Test");
});

// (8i) An exact-match approval with the wrong previous value fails: the
// actual change is 99 to 999.99, the approval says 50 to 999.99.
test("exact-match approval with wrong previous value fails", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [
        { slug: target.slug, field: "paidNum", previous: 50, proposed: 999.99 },
      ],
    },
  });
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change.*paidNum/);
  assertUnchanged(t, dir, before, "wrong previous value");
});

// (8j) An exact-match approval with the wrong proposed value fails: the
// actual change is 99 to 999.99, the approval says 99 to 888.88.
test("exact-match approval with wrong proposed value fails", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [
        { slug: target.slug, field: "paidNum", previous: 99, proposed: 888.88 },
      ],
    },
  });
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change.*paidNum/);
  assertUnchanged(t, dir, before, "wrong proposed value");
});

// (8k) A history entry that names the right label but documents the wrong
// values authorizes nothing, for both the previous and the proposed value.
test("history entry with the right label but wrong values fails", async (t) => {
  const wrongOld = supabaseRows(realTools);
  const targetOld = { ...wrongOld[10] };
  targetOld.paid_num = 999.99;
  targetOld.updates = [
    ...targetOld.updates,
    { date: "2026-12-03", change: "Pipedream: First paid price (number) changed from \"50\" to \"999.99\"." },
  ];
  wrongOld[10] = targetOld;
  const mockOld = await startMock(t, { rows: wrongOld });
  const dirOld = makeDataDir(t);
  const beforeOld = fingerprints(dirOld);
  const runOld = await runSync(dirOld, ["--mode=validated"], { mockUrl: mockOld.url });
  assert.notEqual(runOld.code, 0);
  assert.match(runOld.stderr, /unexplained change.*paidNum/);
  assertUnchanged(t, dirOld, beforeOld, "history entry with wrong previous value");

  const wrongNew = supabaseRows(realTools);
  const targetNew = { ...wrongNew[10] };
  targetNew.paid_num = 999.99;
  targetNew.updates = [
    ...targetNew.updates,
    { date: "2026-12-03", change: "Pipedream: First paid price (number) changed from \"99\" to \"888.88\"." },
  ];
  wrongNew[10] = targetNew;
  const mockNew = await startMock(t, { rows: wrongNew });
  const dirNew = makeDataDir(t);
  const beforeNew = fingerprints(dirNew);
  const runNew = await runSync(dirNew, ["--mode=validated"], { mockUrl: mockNew.url });
  assert.notEqual(runNew.code, 0);
  assert.match(runNew.stderr, /unexplained change.*paidNum/);
  assertUnchanged(t, dirNew, beforeNew, "history entry with wrong proposed value");
});

// (8l) A history entry documenting the exact values succeeds, in both the
// dashboard format (with the "(number)" label and a "(source: ...)"
// suffix) and the trigger format (the "First paid price" label).
test("history entry with exact values succeeds in both producer formats", async (t) => {
  const dashboard = supabaseRows(realTools);
  const targetD = { ...dashboard[targetIndex] };
  targetD.paid_num = 999.99;
  targetD.updates = [
    ...targetD.updates,
    {
      date: "2026-12-03",
      change:
        "Pipedream: First paid price (number) changed from \"99\" to \"999.99\". (source: https://example.com/pricing)",
    },
  ];
  dashboard[targetIndex] = targetD;
  const mockD = await startMock(t, { rows: dashboard });
  const dirD = makeDataDir(t);
  const runD = await runSync(dirD, ["--mode=validated"], { mockUrl: mockD.url });
  assert.equal(runD.code, 0, runD.stderr);
  assert.equal(readTools(dirD)[targetIndex].paidNum, 999.99);

  const trigger = supabaseRows(realTools);
  const targetT = { ...trigger[targetIndex] };
  targetT.paid_num = 999.99;
  targetT.updates = [
    ...targetT.updates,
    { date: "2026-12-03", change: "Pipedream: First paid price changed from \"99\" to \"999.99\"." },
  ];
  trigger[targetIndex] = targetT;
  const mockT = await startMock(t, { rows: trigger });
  const dirT = makeDataDir(t);
  const runT = await runSync(dirT, ["--mode=dry-run"], { mockUrl: mockT.url });
  assert.equal(runT.code, 0, runT.stderr);
  assert.match(
    runT.stdout,
    /paidNum via updates-entry: history documents "First paid price" changed from "99" to "999.99"/
  );
});

// (8m) The removed legacy "slug:field" string approval authorizes nothing.
test("legacy slug field string approval no longer authorizes", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [`${target.slug}:paidNum`],
    },
  });
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change.*paidNum/);
  assertUnchanged(t, dir, before, "legacy slug:field approval");
});

// (8n) The removed legacy "slug:*" string approval authorizes nothing.
test("legacy slug star string approval no longer authorizes", async (t) => {
  const rows = supabaseRows(realTools);
  const target = { ...rows[targetIndex] };
  target.paid_num = 999.99;
  target.free_detail = "Updated free detail text for the field-level test.";
  rows[targetIndex] = target;
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [`${target.slug}:*`],
    },
  });
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /unexplained change.*paidNum/);
  assert.match(run.stderr, /freeDetail/);
  assertUnchanged(t, dir, before, "legacy slug:* approval");
});

// (9) More than 1,000 records requiring pagination syncs completely.
test("1050 rows sync completely across pages", async (t) => {
  const template = toolToSupabase(realTools[0]);
  const clones = Array.from({ length: 1050 - realTools.length }, (_, i) => ({
    ...template,
    slug: `test-page-clone-${i}`,
    name: `Test Page Clone ${i}`,
    official_url: `https://test-page-clone-${i}.example-app.com/pricing`,
    website: null,
    logo_url: null,
    alternatives: [],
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
  rows[0] = { ...rows[0], website: "https://activepieces.example-app.com", logo_url: "https://activepieces.example-app.com/logo.png" };
  rows[1] = { ...rows[1], website: "https://bardeen.example-app.com", logo_url: null };
  const mock = await startMock(t, { rows });
  const dir = makeDataDir(t, {
    approvals: {
      allowNewSlugs: [],
      allowDeleteSlugs: [],
      allowUnexplainedFactChanges: [
        { slug: rows[0].slug, field: "website", previous: realTools[0].website, proposed: "https://activepieces.example-app.com" },
        { slug: rows[0].slug, field: "logoUrl", previous: realTools[0].logoUrl, proposed: "https://activepieces.example-app.com/logo.png" },
        { slug: rows[1].slug, field: "website", previous: realTools[1].website, proposed: "https://bardeen.example-app.com" },
      ],
    },
  });
  const run = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  const written = readTools(dir);
  assert.equal(written[0].website, "https://activepieces.example-app.com");
  assert.equal(written[0].logoUrl, "https://activepieces.example-app.com/logo.png");
  assert.equal(written[1].website, "https://bardeen.example-app.com");
  assert.equal(written[1].logoUrl, null);
  assert.equal(written[nullWebsiteIndex].website, null, "unset website stays null, never invented");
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

// (15b) A stale lock whose pid is dead is replaced and the sync runs.
test("stale lock with a dead pid is replaced", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const dead = spawnSync(process.execPath, ["--version"]);
  assert.ok(Number.isInteger(dead.pid) && dead.pid > 0, "expected a pid from the exited child");
  assert.equal(dead.status, 0);
  fs.writeFileSync(
    path.join(dir, ".sync.lock"),
    `${JSON.stringify({ pid: dead.pid, mode: "validated", startedAt: new Date().toISOString() })}\n`
  );
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stderr, /Replacing stale lock/);
  assert.match(run.stdout, /Offline validation passed/);
});

// (15c) A lock held by a live process is refused.
test("live lock held by another process is refused", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const lockFile = path.join(dir, ".sync.lock");
  const holder = spawn(
    process.execPath,
    [
      "-e",
      "require('node:fs').writeFileSync(process.env.LOCK_PATH, JSON.stringify({ pid: process.pid, mode: 'validated', startedAt: new Date().toISOString() }) + '\\n', { flag: 'wx' }); setTimeout(() => {}, 60000);",
    ],
    { env: { PATH: process.env.PATH, LOCK_PATH: lockFile }, stdio: "ignore" }
  );
  t.after(() => {
    try {
      holder.kill("SIGKILL");
    } catch {}
  });
  assert.ok(await waitForFile(lockFile), "holder did not create the lock file");
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /Another sync is running/);
  assert.equal(mock.scenario.requests || 0, 0, "offline mode must not fetch");
  assertUnchanged(t, dir, before, "live lock held by another process");
  holder.kill("SIGKILL");
  if (holder.exitCode === null) {
    await new Promise((done) => holder.once("exit", () => done()));
  }
});

// (15d) A lock with a missing or unparseable pid is refused with a
// manual-intervention message, never replaced on a guess.
test("lock with missing or unparseable pid is refused", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const lockFile = path.join(dir, ".sync.lock");
  const before = fingerprints(dir);
  fs.writeFileSync(
    lockFile,
    `${JSON.stringify({ mode: "validated", startedAt: new Date().toISOString() })}\n`
  );
  const missing = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(missing.code, 0);
  assert.match(missing.stderr, /manual intervention/i);
  fs.writeFileSync(
    lockFile,
    `${JSON.stringify({ pid: "not-a-number", mode: "validated", startedAt: new Date().toISOString() })}\n`
  );
  const unparseable = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(unparseable.code, 0);
  assert.match(unparseable.stderr, /manual intervention/i);
  assertUnchanged(t, dir, before, "missing or unparseable pid");
});

// (15e) A corrupt lock file is refused with a manual-intervention message.
test("corrupt lock file is refused", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  fs.writeFileSync(path.join(dir, ".sync.lock"), "this is not valid json{{{\n");
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /manual intervention/i);
  assert.match(run.stderr, /corrupt lock file/);
  assertUnchanged(t, dir, before, "corrupt lock file");
});

// (15f) The old 10-minute age rule is gone: an old lock whose pid is alive
// is NOT replaced.
test("old lock with a live pid is not replaced", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const lockFile = path.join(dir, ".sync.lock");
  fs.writeFileSync(
    lockFile,
    `${JSON.stringify({ pid: process.pid, mode: "validated", startedAt: new Date().toISOString() })}\n`
  );
  const twentyMinutesAgo = new Date(Date.now() - 20 * 60 * 1000);
  fs.utimesSync(lockFile, twentyMinutesAgo, twentyMinutesAgo);
  const before = fingerprints(dir);
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /Another sync is running/);
  assertUnchanged(t, dir, before, "old lock with a live pid");
});

// (15g) Two sync processes launched at the same time: the first takes the
// lock and succeeds, the second sees the live lock and refuses.
test("two simultaneous sync attempts: one runs, one refuses", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools), delayMs: 3000 });
  const dir = makeDataDir(t);
  const first = runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.ok(await waitForFile(path.join(dir, ".sync.lock")), "first run did not take the lock");
  const second = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.notEqual(second.code, 0);
  assert.match(second.stderr, /Another sync is running/);
  const firstResult = await first;
  assert.equal(firstResult.code, 0, firstResult.stderr);
  assert.match(firstResult.stdout, new RegExp(`(Synced ${realTools.length} tools|Local catalog is already in sync)`));
});

// (16c) Crash after the tools.json rename but before the meta.json rename
// leaves a mixed catalog; the next run recovers via the journal and then
// applies the new snapshot fully.
test("crash between renames recovers via the journal on the next run", async (t) => {
  const mock = await startMock(t, { rows: rowsWithDocumentedChange() });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const crashed = await runSync(dir, ["--mode=validated"], {
    mockUrl: mock.url,
    env: { SYNC_TEST_MODE: "1", SYNC_TEST_CRASH_AFTER_TOOLS_RENAME: "1" },
  });
  assert.notEqual(crashed.code, 0);
  assert.equal(crashed.signal, "SIGKILL", "expected the simulated crash to kill the process");
  // The crash left a mixed catalog: tools.json is new, meta.json is old.
  const midTools = readTools(dir);
  assert.equal(midTools[targetIndex].paidNum, 999.99, "tools.json was already renamed");
  assert.equal(readMeta(dir).stats.lastChecked, realMeta.stats.lastChecked, "meta.json was not yet renamed");
  assert.equal(incompleteJournalEntries(dir).length, 1, "one incomplete journal entry must remain");
  const recovered = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(recovered.code, 0, recovered.stderr);
  assert.match(recovered.stdout, /Recovered from interrupted sync/);
  assert.match(recovered.stdout, new RegExp(`Synced ${realTools.length} tools`));
  assert.equal(incompleteJournalEntries(dir).length, 0, "journal entry must be resolved");
  const written = readTools(dir);
  assert.equal(written.length, realTools.length);
  assert.equal(written[targetIndex].paidNum, 999.99);
  assert.equal(written[targetIndex].lastChecked, "2026-12-04");
  const meta = readMeta(dir);
  assert.equal(meta.stats.lastChecked, "2026-12-04");
  assert.equal(meta.updates.length, 12);
  assert.deepEqual(meta.updates, realMeta.updates);
  assert.notEqual(fingerprints(dir).tools, before.tools, "tools.json should hold the new snapshot");
  assert.notEqual(fingerprints(dir).meta, before.meta, "meta.json should hold the new snapshot");
});

// (16d) Crash after the journal write but before any rename leaves the
// files untouched; the next run recovers and the catalog fingerprints are
// unchanged by the recovery.
test("crash after journal write recovers with fingerprints unchanged", async (t) => {
  const mock = await startMock(t, { rows: rowsWithDocumentedChange() });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const crashed = await runSync(dir, ["--mode=validated"], {
    mockUrl: mock.url,
    env: { SYNC_TEST_MODE: "1", SYNC_TEST_CRASH_AFTER_JOURNAL: "1" },
  });
  assert.notEqual(crashed.code, 0);
  assert.equal(crashed.signal, "SIGKILL", "expected the simulated crash to kill the process");
  assertUnchanged(t, dir, before, "crash after journal write");
  assert.equal(incompleteJournalEntries(dir).length, 1, "one incomplete journal entry must remain");
  const recovered = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.equal(recovered.code, 0, recovered.stderr);
  assert.match(recovered.stdout, /Recovered from interrupted sync/);
  assert.match(recovered.stdout, /Offline validation passed/);
  assertUnchanged(t, dir, before, "recovery after crash");
  assert.equal(incompleteJournalEntries(dir).length, 0, "journal entry must be resolved");
});

// (16e) Recovery with a missing pre-sync backup fails clearly and writes
// nothing.
test("recovery with a missing backup fails without writing", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const journalDir = path.join(dir, ".sync-journal");
  fs.mkdirSync(journalDir, { recursive: true });
  const missingBackup = path.join(dir, "backups", "sync-2099-01-01T00-00-00-000Z");
  fs.writeFileSync(
    path.join(journalDir, "sync-2099-01-01T00-00-00-000Z.json"),
    `${JSON.stringify(
      {
        operation: "validated-sync",
        snapshotId: "sync-2099-01-01T00-00-00-000Z",
        backupDir: missingBackup,
        stagedChecksums: { tools: "deadbeef", meta: "deadbeef" },
        backupChecksums: { tools: "deadbeef", meta: "deadbeef" },
        status: "incomplete",
        createdAt: "2026-12-04T00:00:00.000Z",
      },
      null,
      2
    )}\n`
  );
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /pre-sync backup is missing/);
  assert.match(run.stderr, /manual intervention/i);
  assertUnchanged(t, dir, before, "missing backup");
  assert.equal(incompleteJournalEntries(dir).length, 1, "journal entry must stay for manual recovery");
});

// (16f) Recovery with a corrupt pre-sync backup fails clearly and writes
// nothing.
test("recovery with a corrupt backup fails without writing", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  const backupDir = path.join(dir, "backups", "sync-2099-01-01T00-00-00-000Z");
  fs.mkdirSync(backupDir, { recursive: true });
  fs.copyFileSync(path.join(dir, "tools.json"), path.join(backupDir, "tools.json"));
  fs.copyFileSync(path.join(dir, "meta.json"), path.join(backupDir, "meta.json"));
  const tampered = readTools(dir);
  tampered[0].name = "Tampered Tool Name";
  fs.writeFileSync(path.join(backupDir, "tools.json"), `${JSON.stringify(tampered, null, 1)}\n`);
  const journalDir = path.join(dir, ".sync-journal");
  fs.mkdirSync(journalDir, { recursive: true });
  fs.writeFileSync(
    path.join(journalDir, "sync-2099-01-01T00-00-00-000Z.json"),
    `${JSON.stringify(
      {
        operation: "validated-sync",
        snapshotId: "sync-2099-01-01T00-00-00-000Z",
        backupDir,
        stagedChecksums: { tools: "deadbeef", meta: "deadbeef" },
        backupChecksums: { tools: before.tools, meta: before.meta },
        status: "incomplete",
        createdAt: "2026-12-04T00:00:00.000Z",
      },
      null,
      2
    )}\n`
  );
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /pre-sync backup is corrupt/);
  assert.match(run.stderr, /manual intervention/i);
  assertUnchanged(t, dir, before, "corrupt backup");
  assert.equal(incompleteJournalEntries(dir).length, 1, "journal entry must stay for manual recovery");
});

// (16g) An incomplete journal entry plus a lock held by a live process:
// the second process must refuse on the lock and must NOT recover the
// journal. This is the lock-before-journal proof: recovery happens only
// after the lock is held, never while another process is active.
test("journal entry with a live lock is not recovered by a second process", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  plantIncompleteJournal(dir);
  const holder = await startLockHolder(t, dir);
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /Another sync is running/);
  assert.doesNotMatch(run.stdout, /Recovered from interrupted sync/);
  assert.equal(incompleteJournalEntries(dir).length, 1, "journal entry must stay untouched");
  assert.ok(fs.existsSync(path.join(dir, ".sync.lock")), "the live lock must stay untouched");
  assertUnchanged(t, dir, before, "live lock plus journal");
  await stopLockHolder(holder);
});

// (16h) A process killed mid-run (real SIGKILL from outside, not a test
// hook) leaves its lock behind but wedges nothing: the next run replaces
// the stale lock and applies the sync fully.
test("process killed mid-run leaves no wedge: the next run succeeds", async (t) => {
  const mock = await startMock(t, { rows: rowsWithDocumentedChange(), delayMs: 4000 });
  const dir = makeDataDir(t);
  const child = spawn(process.execPath, [script, "--mode=validated"], {
    env: {
      PATH: process.env.PATH,
      SYNC_DATA_DIR: dir,
      SUPABASE_URL: mock.url,
      SUPABASE_ANON_KEY: "test-key",
    },
    stdio: "ignore",
  });
  assert.ok(await waitForFile(path.join(dir, ".sync.lock")), "sync did not take the lock");
  child.kill("SIGKILL");
  const signal = await new Promise((done) => child.once("exit", (_code, sig) => done(sig)));
  assert.equal(signal, "SIGKILL");
  assert.ok(fs.existsSync(path.join(dir, ".sync.lock")), "killed run must leave its lock behind");
  assert.equal(incompleteJournalEntries(dir).length, 0, "no journal entry exists before any write");
  const rerun = await runSync(dir, ["--mode=validated"], { mockUrl: mock.url });
  assert.equal(rerun.code, 0, rerun.stderr);
  assert.match(rerun.stderr, /Replacing stale lock/);
  assert.ok(!fs.existsSync(path.join(dir, ".sync.lock")), "lock must be released after the rerun");
  const written = readTools(dir);
  assert.equal(written.length, realTools.length);
  assert.equal(written[targetIndex].paidNum, 999.99);
  assert.equal(written[targetIndex].lastChecked, "2026-12-04");
  assert.equal(readMeta(dir).stats.lastChecked, "2026-12-04");
});

// (16i) Lock-before-journal ordering, second half: a stale (dead pid) lock
// plus an incomplete journal entry. The run replaces the stale lock first
// and only then recovers the journal. Together with 16g (live lock blocks
// recovery) this proves the lock is acquired before the journal is read.
test("stale lock is replaced before the journal is recovered", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const before = fingerprints(dir);
  plantIncompleteJournal(dir);
  const dead = spawnSync(process.execPath, ["--version"]);
  assert.ok(Number.isInteger(dead.pid) && dead.pid > 0, "expected a pid from the exited child");
  assert.equal(dead.status, 0);
  fs.writeFileSync(
    path.join(dir, ".sync.lock"),
    `${JSON.stringify({ pid: dead.pid, mode: "validated", startedAt: new Date().toISOString() })}\n`
  );
  const run = await runSync(dir, ["--mode=offline"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stderr, /Replacing stale lock/);
  assert.match(run.stdout, /Recovered from interrupted sync/);
  assert.match(run.stdout, /Offline validation passed/);
  assert.equal(incompleteJournalEntries(dir).length, 0, "journal entry must be resolved");
  assertUnchanged(t, dir, before, "recovery after stale lock replacement");
});

// (16a) Failure after backup restores the originals.
test("failure after backup restores original files", async (t) => {
  const mock = await startMock(t, { rows: rowsWithDocumentedChange() });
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
  const mock = await startMock(t, { rows: rowsWithDocumentedChange() });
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

// (17b) Dry-run zero-write proof: a dry-run executed while an incomplete
// journal entry is present and a lock is held by another process must
// change nothing at all. The whole directory tree is snapshotted before
// and after, including dotfiles, file contents, and mtimes. The journal
// entry and the other process lock must both survive untouched, and the
// dry-run must report no recovery.
test("dry-run with a journal entry and a live lock performs zero writes", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  plantIncompleteJournal(dir);
  const holder = await startLockHolder(t, dir);
  const before = snapshotDirTree(dir);
  const run = await runSync(dir, ["--mode=dry-run"], { mockUrl: mock.url });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /Dry run complete/);
  assert.doesNotMatch(run.stdout, /Recovered from interrupted sync/);
  const after = snapshotDirTree(dir);
  assert.deepEqual(after, before, "dry-run must not change any file, mtime, or the directory listing");
  assert.equal(incompleteJournalEntries(dir).length, 1, "journal entry must be left untouched");
  assert.ok(fs.existsSync(path.join(dir, ".sync.lock")), "the other process lock must be left untouched");
  await stopLockHolder(holder);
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
// SKIP_ENV_FILES keeps the repo .env.local from supplying the vars:
// the test asserts on the absence of env vars, so the env files must
// not be loaded (Task 06C, point 6: test isolation).
test("missing env vars fail in validated mode", async (t) => {
  const mock = await startMock(t, { rows: supabaseRows(realTools) });
  const dir = makeDataDir(t);
  const run = await runSync(dir, ["--mode=validated"], { stripAuth: true, env: { SKIP_ENV_FILES: "1" } });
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
