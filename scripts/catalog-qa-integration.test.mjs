// Phase 2 Task 02 integration tests: QA gate in sync modes. Local only,
// synthetic catalog and mock Supabase response. No production data is read
// or written; every run uses a temporary data directory.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(__dirname, "sync-from-supabase.mjs");

function tool(overrides = {}) {
  return {
    slug: "alpha",
    name: "Alpha",
    category: "Productivity",
    vendor: "Alpha Inc",
    website: null,
    tagline: "A plain tagline.",
    freeDetail: "Free plan available.",
    freeShort: "Free plan",
    paidLabel: "Pro $10/mo",
    paidNum: 10,
    commStatus: "yes",
    commLabel: "Commercial use allowed",
    cardRequired: false,
    hasFree: true,
    catchText: "A plain catch.",
    bestFor: "Testing",
    officialUrl: "https://alpha.example-app.com/pricing",
    logoUrl: null,
    freePros: [],
    freeCons: [],
    paidPros: [],
    paidCons: [],
    useCases: [],
    alternatives: [],
    updates: [],
    addedAt: "2026-11-29",
    lastChecked: "2026-12-01",
    ...overrides,
  };
}

function metaFor(tools) {
  return {
    categories: ["Productivity", "Research"],
    stats: {
      total: tools.length,
      withFree: tools.filter((t) => t.hasFree).length,
      noFreeAtAll: tools.filter((t) => !t.hasFree).length,
      commercialBlocked: tools.filter((t) => t.commStatus === "no").length,
      lastChecked: "2026-12-01",
    },
    newsletterSubscribers: 0,
    updates: [],
  };
}

function makeDataDir(t, tools, approvals = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalog-qa-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "tools.json"), `${JSON.stringify(tools, null, 1)}\n`);
  fs.writeFileSync(path.join(dir, "meta.json"), `${JSON.stringify(metaFor(tools), null, 2)}\n`);
  fs.writeFileSync(
    path.join(dir, "sync-approvals.json"),
    `${JSON.stringify(
      {
        allowNewSlugs: [],
        allowDeleteSlugs: [],
        allowUnexplainedFactChanges: [],
        ...approvals,
      },
      null,
      2
    )}\n`
  );
  return dir;
}

async function runSync(dir, args, env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [script, ...args], {
      env: { PATH: process.env.PATH, SYNC_DATA_DIR: dir, SKIP_ENV_FILES: "1", ...env },
      timeout: 30000,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code ?? 1, stdout: err.stdout || "", stderr: err.stderr || "" };
  }
}

function rowFromTool(t, overrides = {}) {
  return {
    slug: t.slug,
    name: t.name,
    category: t.category,
    vendor: t.vendor,
    website: t.website,
    tagline: t.tagline,
    free_detail: t.freeDetail,
    free_short: t.freeShort,
    paid_label: t.paidLabel,
    paid_num: t.paidNum,
    comm_status: t.commStatus,
    comm_label: t.commLabel,
    card_required: t.cardRequired,
    has_free: t.hasFree,
    catch_text: t.catchText,
    best_for: t.bestFor,
    official_url: t.officialUrl,
    logo_url: t.logoUrl,
    free_pros: t.freePros,
    free_cons: t.freeCons,
    paid_pros: t.paidPros,
    paid_cons: t.paidCons,
    use_cases: t.useCases,
    alternatives: t.alternatives,
    updates: t.updates,
    added_at: t.addedAt,
    last_checked: t.lastChecked,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function startMock(t, rows) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const limit = Number(url.searchParams.get("limit") ?? 1000);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const page = rows.slice(offset, offset + limit);
    res.writeHead(200, {
      "content-type": "application/json",
      "content-range": rows.length === 0 ? "*/0" : `${offset}-${offset + page.length - 1}/${rows.length}`,
    });
    res.end(JSON.stringify(page));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      t.after(() => new Promise((done) => server.close(done)));
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  });
}

test("offline sync passes a valid catalog through the QA gate", async (t) => {
  const dir = makeDataDir(t, [tool()]);
  const run = await runSync(dir, ["--mode=offline"]);
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /QA gate passed/);
});

test("offline sync rejects invalid category and broken alternative reference", async (t) => {
  const dir = makeDataDir(t, [
    tool({
      category: "Games",
      alternatives: [{ slug: "missing", name: "Missing", category: "Research" }],
    }),
  ]);
  const run = await runSync(dir, ["--mode=offline"]);
  assert.equal(run.code, 1);
  assert.match(run.stderr, /category "Games" is not in the whitelist/);
  assert.match(run.stderr, /target "missing" does not exist/);
});

test("dry-run rejects an unauthorized catalog change", async (t) => {
  const local = tool();
  const dir = makeDataDir(t, [local]);
  const url = await startMock(t, [rowFromTool(local, { paid_num: 99, paid_label: "Pro $99/mo" })]);
  const run = await runSync(dir, ["--mode=dry-run"], {
    SUPABASE_URL: url,
    SUPABASE_ANON_KEY: "test-key",
  });
  assert.equal(run.code, 1);
  assert.match(run.stderr, /paidNum|fact/i);
});

test("dry-run preserves exact-slug approval control for a new tool", async (t) => {
  const local = tool();
  const added = tool({
    slug: "beta",
    name: "Beta",
    category: "Research",
    officialUrl: "https://beta.example-app.com/pricing",
    alternatives: [{ slug: "alpha", name: "Alpha", category: "Productivity" }],
  });
  const rows = [rowFromTool(local), rowFromTool(added)];

  const unapprovedDir = makeDataDir(t, [local]);
  const unapprovedUrl = await startMock(t, rows);
  const unapproved = await runSync(unapprovedDir, ["--mode=dry-run"], {
    SUPABASE_URL: unapprovedUrl,
    SUPABASE_ANON_KEY: "test-key",
  });
  assert.equal(unapproved.code, 1);
  assert.match(unapproved.stderr, /beta/);

  const approvedDir = makeDataDir(t, [local], { allowNewSlugs: ["beta"] });
  const approvedUrl = await startMock(t, rows);
  const approved = await runSync(approvedDir, ["--mode=dry-run"], {
    SUPABASE_URL: approvedUrl,
    SUPABASE_ANON_KEY: "test-key",
  });
  assert.equal(approved.code, 0, approved.stderr);
  assert.match(approved.stdout, /1 new/);
});
