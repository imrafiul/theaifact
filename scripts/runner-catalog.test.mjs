// Phase 2 Task 02 backup runner catalog alignment tests. Local only,
// synthetic inert JSON bundles in temporary directories.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  parseManifest,
  createPublishedCatalogManifest,
  validateCatalogBundle,
  checkRunnerCatalog,
  alignRunnerCatalog,
  fetchApprovedCatalogFiles,
  sha256,
  CATALOG_FILES,
} from "./sync-lib/runner-catalog.mjs";

process.env.BACKUP_STORE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "runner-catalog-backup-store-"));

const COMMIT = "bd3f8c523833361d0931ca488d6ad7bbbc19e36c";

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

function bundleBuffers(tools) {
  const meta = {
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
  const approvals = { allowNewSlugs: [], allowDeleteSlugs: [], allowUnexplainedFactChanges: [] };
  return {
    "tools.json": Buffer.from(`${JSON.stringify(tools, null, 1)}\n`),
    "meta.json": Buffer.from(`${JSON.stringify(meta, null, 2)}\n`),
    "sync-approvals.json": Buffer.from(`${JSON.stringify(approvals, null, 2)}\n`),
  };
}

function manifestFor(buffers, tools) {
  const raw = {
    version: 1,
    repository: "imrafiul/theaifact",
    approvedCommit: COMMIT,
    files: Object.fromEntries(
      CATALOG_FILES.map((file) => [
        file,
        { bytes: buffers[file].length, sha256: sha256(buffers[file]) },
      ])
    ),
    expected: {
      tools: tools.length,
      withFree: tools.filter((t) => t.hasFree).length,
      noFreeAtAll: tools.filter((t) => !t.hasFree).length,
      commercialBlocked: tools.filter((t) => t.commStatus === "no").length,
      emptySyncApprovals: true,
    },
  };
  const { manifest, errors } = parseManifest(raw);
  assert.deepEqual(errors, []);
  return manifest;
}

function makeTarget(t, buffers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "runner-catalog-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of CATALOG_FILES) fs.writeFileSync(path.join(dir, file), buffers[file]);
  return dir;
}

function targetBuffers(dir) {
  return Object.fromEntries(CATALOG_FILES.map((file) => [file, fs.readFileSync(path.join(dir, file))]));
}

test("stale runner catalog fails check and alignment fixes it", (t) => {
  const staleTools = [tool()];
  const approvedTools = [
    tool(),
    tool({
      slug: "beta",
      name: "Beta",
      category: "Research",
      officialUrl: "https://beta.example-app.com/pricing",
      hasFree: false,
      commStatus: "no",
    }),
  ];
  const stale = bundleBuffers(staleTools);
  const approved = bundleBuffers(approvedTools);
  const manifest = manifestFor(approved, approvedTools);
  const dir = makeTarget(t, stale);

  const before = checkRunnerCatalog({ targetDataDir: dir, manifest });
  assert.equal(before.ok, false);
  assert.match(before.errors.join("\n"), /tools\.json is stale or modified/);

  const result = alignRunnerCatalog({
    targetDataDir: dir,
    manifest,
    buffers: approved,
    today: "2026-12-09",
  });
  assert.equal(result.ok, true, result.errors.join("\n"));
  assert.equal(result.changed, true);
  assert.equal(checkRunnerCatalog({ targetDataDir: dir, manifest }).ok, true);
  assert.deepEqual(targetBuffers(dir), approved);
  assert.ok(fs.existsSync(path.join(result.backupDir, "tools.json")));
});

test("checksum mismatch changes nothing", (t) => {
  const stale = bundleBuffers([tool()]);
  const approvedTools = [tool(), tool({ slug: "beta", name: "Beta", category: "Research", officialUrl: "https://beta.example-app.com/pricing" })];
  const approved = bundleBuffers(approvedTools);
  const manifest = manifestFor(approved, approvedTools);
  const dir = makeTarget(t, stale);
  const tampered = { ...approved, "tools.json": Buffer.from(approved["tools.json"]) };
  tampered["tools.json"][10] ^= 1;

  const result = alignRunnerCatalog({ targetDataDir: dir, manifest, buffers: tampered });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /SHA-256 .* does not match manifest/);
  assert.deepEqual(targetBuffers(dir), stale);
});

test("invalid catalog record is rejected before replacement", (t) => {
  const stale = bundleBuffers([tool()]);
  const invalidTools = [tool({ category: "Games" })];
  const invalid = bundleBuffers(invalidTools);
  const manifest = manifestFor(invalid, invalidTools);
  const dir = makeTarget(t, stale);

  const validation = validateCatalogBundle(invalid, manifest, { today: "2026-12-09" });
  assert.match(validation.errors.join("\n"), /category "Games" is not in the whitelist/);
  const result = alignRunnerCatalog({ targetDataDir: dir, manifest, buffers: invalid, today: "2026-12-09" });
  assert.equal(result.ok, false);
  assert.deepEqual(targetBuffers(dir), stale);
});

test("interrupted alignment is recovered on the next align run", (t) => {
  const stale = bundleBuffers([tool()]);
  const approvedTools = [tool(), tool({ slug: "beta", name: "Beta", category: "Research", officialUrl: "https://beta.example-app.com/pricing" })];
  const approved = bundleBuffers(approvedTools);
  const manifest = manifestFor(approved, approvedTools);
  const dir = makeTarget(t, stale);

  assert.throws(
    () =>
      alignRunnerCatalog({
        targetDataDir: dir,
        manifest,
        buffers: approved,
        today: "2026-12-09",
        testHooks: {
          afterFirstRename() {
            const err = new Error("simulated crash");
            err.simulateCrash = true;
            throw err;
          },
        },
      }),
    /simulated crash/
  );
  const interrupted = checkRunnerCatalog({ targetDataDir: dir, manifest });
  assert.equal(interrupted.ok, false);
  assert.match(interrupted.errors.join("\n"), /interrupted runner catalog alignment journal/);

  const recovered = alignRunnerCatalog({
    targetDataDir: dir,
    manifest,
    buffers: approved,
    today: "2026-12-09",
  });
  assert.equal(recovered.ok, true, recovered.errors.join("\n"));
  assert.equal(recovered.recovered, 1);
  assert.equal(checkRunnerCatalog({ targetDataDir: dir, manifest }).ok, true);
  assert.deepEqual(targetBuffers(dir), approved);
});

test("raw fetch requests only the three fixed data files at the approved commit", async () => {
  const tools = [tool()];
  const buffers = bundleBuffers(tools);
  const manifest = manifestFor(buffers, tools);
  const urls = [];
  const fetched = await fetchApprovedCatalogFiles(manifest, async (url) => {
    urls.push(url);
    const file = url.split("/").at(-1);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        buffers[file].buffer.slice(buffers[file].byteOffset, buffers[file].byteOffset + buffers[file].byteLength),
    };
  });
  assert.deepEqual(urls, [
    `https://raw.githubusercontent.com/imrafiul/theaifact/${COMMIT}/data/tools.json`,
    `https://raw.githubusercontent.com/imrafiul/theaifact/${COMMIT}/data/meta.json`,
    `https://raw.githubusercontent.com/imrafiul/theaifact/${COMMIT}/data/sync-approvals.json`,
  ]);
  assert.deepEqual(fetched, buffers);
});

test("manifest parser rejects an unapproved file and bad commit", () => {
  const tools = [tool()];
  const buffers = bundleBuffers(tools);
  const manifest = manifestFor(buffers, tools);
  const bad = {
    ...manifest,
    approvedCommit: "main",
    files: { ...manifest.files, "package.json": manifest.files["tools.json"] },
  };
  const { manifest: parsed, errors } = parseManifest(bad);
  assert.equal(parsed, null);
  assert.match(errors.join("\n"), /approvedCommit/);
  assert.match(errors.join("\n"), /package\.json is not an approved catalog file/);
});

test("future publication manifest is generated from its own approved commit and bundle", () => {
  const tools = [
    tool(),
    tool({
      slug: "beta",
      name: "Beta",
      hasFree: false,
      commStatus: "no",
      officialUrl: "https://beta.example-app.com/pricing",
    }),
  ];
  const buffers = bundleBuffers(tools);
  const futureCommit = "0123456789abcdef0123456789abcdef01234567";
  const created = createPublishedCatalogManifest(buffers, {
    repository: "imrafiul/theaifact",
    approvedCommit: futureCommit,
    today: "2026-12-09",
  });
  assert.deepEqual(created.errors, []);
  assert.equal(created.manifest.approvedCommit, futureCommit);
  assert.equal(created.manifest.expected.tools, 2);
  assert.equal(created.manifest.expected.withFree, 1);
  assert.equal(created.manifest.expected.noFreeAtAll, 1);
  assert.equal(created.manifest.expected.commercialBlocked, 1);
  assert.equal(created.manifest.files["tools.json"].sha256, sha256(buffers["tools.json"]));
  assert.equal(validateCatalogBundle(buffers, created.manifest, { today: "2026-12-09" }).errors.length, 0);

  const invalid = bundleBuffers([tool({ category: "Not A Category" })]);
  const rejected = createPublishedCatalogManifest(invalid, {
    repository: "imrafiul/theaifact",
    approvedCommit: futureCommit,
    today: "2026-12-09",
  });
  assert.equal(rejected.manifest, null);
  assert.match(rejected.errors.join("\n"), /category/);
});

test("active backup lock refuses alignment and changes nothing", (t) => {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "runner-catalog-store-"));
  t.after(() => {
    fs.rmSync(store, { recursive: true, force: true });
  });
  const stale = bundleBuffers([tool({ name: "Stale Alpha" })]);
  const dir = makeTarget(t, stale);
  const approvedTools = [tool()];
  const approved = bundleBuffers(approvedTools);
  const manifest = manifestFor(approved, approvedTools);
  fs.writeFileSync(
    path.join(store, ".backup.lock"),
    JSON.stringify({ pid: process.pid, created_utc: new Date().toISOString() })
  );
  const refused = alignRunnerCatalog({
    targetDataDir: dir,
    manifest,
    buffers: approved,
    today: "2026-12-09",
    backupStoreDir: store,
  });
  assert.equal(refused.ok, false);
  assert.match(refused.errors.join("\n"), /Another backup is already running/);
  assert.deepEqual(targetBuffers(dir), stale);

  fs.unlinkSync(path.join(store, ".backup.lock"));
  let lockSeenDuringRename = false;
  const aligned = alignRunnerCatalog({
    targetDataDir: dir,
    manifest,
    buffers: approved,
    today: "2026-12-09",
    backupStoreDir: store,
    testHooks: {
      afterFirstRename() {
        lockSeenDuringRename = fs.existsSync(path.join(store, ".backup.lock"));
      },
    },
  });
  assert.equal(aligned.ok, true, aligned.errors.join("\n"));
  assert.equal(lockSeenDuringRename, true);
  assert.equal(fs.existsSync(path.join(store, ".backup.lock")), false);
});
