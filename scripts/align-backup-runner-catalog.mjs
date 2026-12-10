// Align or check the scheduled backup runner catalog against the approved
// published catalog manifest (Phase 2 Task 02). Data only: this tool reads
// or downloads exactly three JSON files and never executes repository code.
//
// Usage:
//   node scripts/align-backup-runner-catalog.mjs --check
//   node scripts/align-backup-runner-catalog.mjs --bundle=<dir>
//   node scripts/align-backup-runner-catalog.mjs --fetch-raw
//   node scripts/align-backup-runner-catalog.mjs --write-manifest --bundle=<dir> --approved-commit=<sha>
//   node scripts/align-backup-runner-catalog.mjs --write-manifest --fetch-raw --approved-commit=<sha>
// Options:
//   --manifest=<file>        default data/published-catalog-manifest.json
//   --manifest-out=<file>    write-manifest output, default data/published-catalog-manifest.json
//   --repository=<owner/name> default imrafiul/theaifact for write-manifest
//   --approved-commit=<sha>  required for write-manifest
//   --replace-manifest       allow replacing an existing manifest, preserving it as .previous
//   --target-data-dir=<dir>  default data/
//   --backup-store-dir=<dir> default BACKUP_STORE_DIR or the standard backup store
//   --expected-commit=<sha>  refuse a manifest for any other commit
//
// Exit codes: 0 aligned or alignment succeeded, 1 stale or failed, 2 usage.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseManifest,
  createPublishedCatalogManifest,
  readCatalogBundleDir,
  fetchApprovedCatalogFiles,
  checkRunnerCatalog,
  alignRunnerCatalog,
} from "./sync-lib/runner-catalog.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function usage() {
  console.error(
    "Usage: node scripts/align-backup-runner-catalog.mjs (--check | --bundle=<dir> | --fetch-raw | " +
      "--write-manifest (--bundle=<dir> | --fetch-raw) --approved-commit=<sha>) " +
      "[--manifest=<file>] [--manifest-out=<file>] [--repository=<owner/name>] [--replace-manifest] " +
      "[--target-data-dir=<dir>] [--backup-store-dir=<dir>] [--expected-commit=<sha>]"
  );
}

function parseArgs(argv) {
  const args = {};
  for (const arg of argv) {
    if (arg === "--check") args.check = true;
    else if (arg === "--fetch-raw") args.fetchRaw = true;
    else if (arg === "--write-manifest") args.writeManifest = true;
    else if (arg === "--replace-manifest") args.replaceManifest = true;
    else if (arg.startsWith("--bundle=")) args.bundle = arg.slice("--bundle=".length);
    else if (arg.startsWith("--manifest-out=")) {
      args.manifestOut = arg.slice("--manifest-out=".length);
    } else if (arg.startsWith("--manifest=")) args.manifest = arg.slice("--manifest=".length);
    else if (arg.startsWith("--repository=")) args.repository = arg.slice("--repository=".length);
    else if (arg.startsWith("--approved-commit=")) {
      args.approvedCommit = arg.slice("--approved-commit=".length);
    } else if (arg.startsWith("--backup-store-dir=")) {
      args.backupStoreDir = arg.slice("--backup-store-dir=".length);
    } else if (arg.startsWith("--target-data-dir=")) {
      args.targetDataDir = arg.slice("--target-data-dir=".length);
    } else if (arg.startsWith("--expected-commit=")) {
      args.expectedCommit = arg.slice("--expected-commit=".length);
    } else return null;
  }
  if (args.writeManifest) {
    const sources = [Boolean(args.bundle), args.fetchRaw].filter(Boolean).length;
    return !args.check && sources === 1 && Boolean(args.approvedCommit) ? args : null;
  }
  const modes = [args.check, Boolean(args.bundle), args.fetchRaw].filter(Boolean).length;
  return modes === 1 ? args : null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    usage();
    process.exitCode = 2;
    return;
  }
  const targetDataDir = path.resolve(root, args.targetDataDir || "data");

  if (args.writeManifest) {
    const repository = args.repository || "imrafiul/theaifact";
    let buffers;
    try {
      buffers = args.bundle
        ? readCatalogBundleDir(path.resolve(root, args.bundle))
        : await fetchApprovedCatalogFiles({
            repository,
            approvedCommit: args.approvedCommit,
          });
    } catch (err) {
      console.error(`[runner-catalog] FAIL: could not obtain inert catalog files: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    const created = createPublishedCatalogManifest(buffers, {
      repository,
      approvedCommit: args.approvedCommit,
    });
    for (const warning of created.warnings || []) {
      console.warn(`[runner-catalog] warning: ${warning}`);
    }
    if (created.errors.length > 0) {
      for (const error of created.errors) console.error(`[runner-catalog] FAIL: ${error}`);
      process.exitCode = 1;
      return;
    }
    const manifestOut = path.resolve(
      root,
      args.manifestOut || "data/published-catalog-manifest.json"
    );
    if (fs.existsSync(manifestOut) && !args.replaceManifest) {
      console.error(
        `[runner-catalog] FAIL: manifest already exists at ${manifestOut}; pass --replace-manifest for an approved publication update.`
      );
      process.exitCode = 1;
      return;
    }
    fs.mkdirSync(path.dirname(manifestOut), { recursive: true });
    if (fs.existsSync(manifestOut)) {
      fs.copyFileSync(manifestOut, `${manifestOut}.previous`);
    }
    const tmp = `${manifestOut}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(created.manifest, null, 2)}\n`);
    fs.renameSync(tmp, manifestOut);
    console.log(
      `[runner-catalog] Published catalog manifest written for approved commit ${args.approvedCommit}: ` +
        `${created.summary.total} tools, checksums derived from the validated inert bundle.`
    );
    return;
  }

  const manifestFile = path.resolve(root, args.manifest || "data/published-catalog-manifest.json");
  let rawManifest;
  try {
    rawManifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  } catch (err) {
    console.error(`[runner-catalog] FAIL: could not read manifest ${manifestFile}: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  const { manifest, errors } = parseManifest(rawManifest);
  if (errors.length > 0) {
    for (const error of errors) console.error(`[runner-catalog] FAIL: ${error}`);
    process.exitCode = 1;
    return;
  }
  if (args.expectedCommit && args.expectedCommit !== manifest.approvedCommit) {
    console.error(
      `[runner-catalog] FAIL: manifest commit ${manifest.approvedCommit} does not match expected commit ${args.expectedCommit}.`
    );
    process.exitCode = 1;
    return;
  }

  if (args.check) {
    const result = checkRunnerCatalog({ targetDataDir, manifest });
    if (!result.ok) {
      for (const error of result.errors) console.error(`[runner-catalog] FAIL: ${error}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `[runner-catalog] Runner catalog matches approved commit ${manifest.approvedCommit}: ` +
        `${manifest.expected.tools} tools, all three file checksums verified.`
    );
    return;
  }

  let buffers;
  try {
    buffers = args.bundle
      ? readCatalogBundleDir(path.resolve(root, args.bundle))
      : await fetchApprovedCatalogFiles(manifest);
  } catch (err) {
    console.error(`[runner-catalog] FAIL: could not obtain inert catalog files: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  const result = alignRunnerCatalog({
    targetDataDir,
    manifest,
    buffers,
    ...(args.backupStoreDir
      ? { backupStoreDir: path.resolve(root, args.backupStoreDir) }
      : {}),
  });
  for (const warning of result.warnings || []) {
    console.warn(`[runner-catalog] warning: ${warning}`);
  }
  if (!result.ok) {
    for (const error of result.errors) console.error(`[runner-catalog] FAIL: ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    result.changed
      ? `[runner-catalog] Runner catalog aligned to approved commit ${result.approvedCommit}: ` +
          `${result.summary.total} tools. Previous files preserved in ${result.backupDir}.`
      : `[runner-catalog] Runner catalog already matches approved commit ${result.approvedCommit}: ` +
          `${result.summary.total} tools. No files were modified.`
  );
  if (result.recovered > 0) {
    console.log(`[runner-catalog] Recovered ${result.recovered} interrupted alignment(s) first.`);
  }
}

main().catch((err) => {
  console.error(`[runner-catalog] FAIL: unexpected error: ${err.message}`);
  process.exitCode = 1;
});
