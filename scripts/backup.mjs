// Backup engine CLI for theaifact.com (Phase 1, Task 06).
// Dependency-free Node. Reuses the sync-lib env loader and service-role
// key guard. Never writes to production, never weakens RLS, never uses a
// service_role key. A failed backup exits non-zero and never becomes the
// latest verified backup.
//
// Commands:
//   backup:create [--encrypt] [--no-prune] [--no-mirror]
//   backup:verify [--backup=<id> | --latest]
//   backup:list
//   backup:prune [--dry-run]
//   backup:restore-test --backup=<id>
//
// Environment:
//   SUPABASE_URL / SUPABASE_ANON_KEY   (also read from .env.local / .env)
//   BACKUP_STORE_DIR                   (default ~/workspace/goals/ai-tools-facts-directory/backups)
//   BACKUP_MIRROR_DIR                  (default ~/backups/theaifact)
//   BACKUP_PROTECTED_POINTS_FILE       (default <parent of store>/hidden_files/backups/protected-recovery-points.json)
//   BACKUP_ENCRYPTION_KEY              (64 hex chars; required only with --encrypt)
//   BACKUP_ARTIFACT_STAGING            (directory holding the staged artifact catalog snapshot)
//   BACKUP_SITE_SETTINGS_VERIFIED      (file holding the Task 04 verified site_settings rows)
//   BACKUP_PAGE_SIZE / BACKUP_TIMEOUT_MS

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadEnvFiles, rejectServiceRoleKey } from "./sync-lib/config.mjs";
import { fetchTable, BackupError } from "./backup-lib/fetch-db.mjs";
import { decryptBuffer, encryptBuffer, keyFingerprint, loadKeyFromEnv } from "./backup-lib/crypto.mjs";
import {
  BACKUP_FORMAT_VERSION,
  buildManifest,
  readManifest,
  sha256Buffer,
  sha256File,
  verifyManifest,
  writeManifest,
} from "./backup-lib/manifest.mjs";
import { planRetention } from "./backup-lib/retention.mjs";
import {
  acquireLock,
  defaultMirrorDir,
  defaultStoreDir,
  listBackupDirs,
  newBackupId,
  readLatestComplete,
  readLatestDriveVerified,
  readLatestPartial,
  readLatestVerified,
  readProtectedRecoveryPoints,
  releaseLock,
  writeLatestComplete,
  writeLatestDriveVerified,
  writeLatestPartial,
  writeLatestVerified,
} from "./backup-lib/store.mjs";
import {
  PG_TABLES, PG_DIRECT_HOST, PG_DIRECT_PORT, PG_DATABASE, PG_USER,
  PG_FUNCTIONS, PG_EXTRA_TABLES,
  DEFAULT_PGPASS_FILE,
  buildPgpassFromPasswordFile, validatePgpassFile, resolvePgHosts, resolvePgTls,
  checkPgDumpVersion, checkCaBundle, runPgDump, verifyDumpFile, probePublicObjects,
  fingerprintTable, restoreDumpToIsolated,
} from "./backup-lib/pgdump.mjs";

import { runPreflight } from "./backup-lib/preflight.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Test override (Task 06C, point 6): the credential-exclusion test runs
// the source snapshot against a temporary fixture tree instead of the
// real repo root, so a fake .env.local can never overwrite the real one.
const SOURCE_ROOT = process.env.BACKUP_SOURCE_ROOT ? path.resolve(process.env.BACKUP_SOURCE_ROOT) : ROOT;
const USAGE = [
  "Usage: node scripts/backup.mjs <create|verify|list|prune|restore-test|archive|verify-archive|mark-drive-verified|build-pgpass> [options]",
  "",
  "  create [--no-encrypt] [--private-snapshot=<path>] [--allow-missing-private] [--no-prune] [--no-mirror]",
  "      Fetch the public tables, snapshot the local project, write a",
  "      backup with a manifest, verify it, then prune old backups.",
  "      Encryption is ON by default (AES-256-GCM, key from",
  "      BACKUP_ENCRYPTION_KEY or BACKUP_ENCRYPTION_KEY_FILE). Pass",
  "      --no-encrypt only for a deliberately unencrypted backup; the",
  "      manifest records the reason. --no-encrypt is REFUSED when the",
  "      private tables contain rows: an unencrypted backup must never",
  "      hold private information. Private tables are read from a",
  "      --private-snapshot file (a live SQL Editor read with its own",
  "      timestamp, no more than 24 hours old). Without a snapshot the",
  "      backup FAILS unless --allow-missing-private is given, in which",
  "      case the private tables are recorded as NOT CAPTURED, never as",
  "      0 rows, and the backup is PARTIAL: it advances only the",
  "      latest-partial pointer and never replaces the latest complete",
  "      backup. The daily checker warns when the latest backup with a",
  "      full private snapshot is older than 7 days.",
  "  create --pg-dump [--no-encrypt] [--private-snapshot=<path>] [--pgpassfile=<path>] [--pooler-host=<host>] [--no-prune] [--no-mirror]",
  "      A complete backup with pg_dump (PostgreSQL 17,",
  "      --enable-row-security, sslmode=verify-full, password from the",
  "      0600 .pgpass file only). The dump covers the whole public",
  "      schema, so it holds every table, sequence, function, trigger,",
  "      policy, and grant in it, including objects the release adds",
  "      (form_rate_limits, check_form_rate_limit,",
  "      tools_fact_change_history, catalog_write_freeze_guard,",
  "      is_admin). The source object list is probed before the dump",
  "      and the dump listing is checked against it, then the dump is",
  "      restored into an isolated database and compared to a live",
  "      (REST for the public tables, a --private-snapshot for the",
  "      private tables when one is supplied). No --private-snapshot is",
  "      required for completeness: the dump captures the private tables",
  "      itself. --no-encrypt is REFUSED when any private table holds",
  "      rows. A mandatory environment preflight runs first (client,",
  "      server binaries, .pgpass file, encryption key, TLS CA,",
  "      connectivity, storage, lock) and restores missing PostgreSQL",
  "      tools with the verified scripts when it can; a failed check",
  "      stops the backup before any dump. The .pgpass file defaults to",
  "      ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/.pgpass-backup-reader",
  "      (override with --pgpassfile or BACKUP_PG_PASSFILE). The session",
  "      pooler host (from --pooler-host or BACKUP_PG_POOLER_HOST) is",
  "      the fallback when the direct host cannot be reached; the",
  "      transaction pooler (port 6543) is never used.",
  "  build-pgpass --from=<downloaded password file> [--pgpassfile=<path>] [--pooler-host=<host>]",
  "      Build the 0600 .pgpass file from an owner-supplied password-only",
  "      file (the one-time Option B handover). The password is escaped",
  "      per libpq rules (a colon or backslash is escaped with a",
  "      backslash; a password with a line break is refused) and written",
  "      as hostname:port:database:username:password lines for the direct",
  "      host and, when --pooler-host is given, the session pooler. The",
  "      downloaded password file is deleted after the .pgpass file is",
  "      written and verified. The password value is never printed,",
  "      logged, or returned.",
  "  archive --backup=<id> [--out=<path>]",
  "      Tar the whole backup directory and encrypt the archive itself",
  "      with AES-256-GCM (the current key), so the off-machine copy is",
  "      opaque as a whole, not only file by file. Writes the encrypted",
  "      archive and a sidecar JSON with the inner and outer checksums.",
  "  verify-archive --archive=<path> [--backup=<id>] [--keep-extracted]",
  "      Decrypt an encrypted archive, check the inner checksum, extract",
  "      it, and verify the backup inside (manifest and row counts).",
  "      With --keep-extracted the extracted directory is left in place",
  "      and its path is printed, so a restore test can run against it",
  "      with backup:restore-test --store=<dir>. Without it the",
  "      extracted directory is removed after verification.",
  "  mark-drive-verified --backup=<id> --drive-file=<fileId> --archive-sha256=<hex> [--archive=<path>]",
  "      Record that a backup's off-machine (Drive) copy was",
  "      independently verified by download, checksum, decrypt, and",
  "      restore test. The four checks are done by the operator before",
  "      calling this; the command binds the pointer to the evidence",
  "      (the backup must be verified, and --archive, when given, must",
  "      exist with the stated SHA-256). A failed upload never calls",
  "      this, so a failed upload can never replace the previous",
  "      verified Drive backup.",
  "  verify [--backup=<id> | --latest]",
  "      Recompute every checksum and re-check the counts in the manifest.",
  "      Encrypted database files are decrypted in memory for the count",
  "      check (BACKUP_ENCRYPTION_KEY or BACKUP_ENCRYPTION_KEY_FILE must",
  "      be set); no plaintext copy is written to disk.",
  "  list",
  "      List every backup in the store with its status and size.",
  "  prune [--dry-run]",
  "      Remove verified backups beyond retention (7 daily, 4 weekly,",
  "      3 monthly). Never removes the latest verified backup, and never",
  "      removes the mirror's only verified copy. Never removes the",
  "      latest complete backup, the latest Drive-verified backup, or",
  "      any id in the protected-recovery-points file",
  "      (hidden_files/backups/protected-recovery-points.json).",
  "  restore-test --backup=<id>",
  "      Restore the backup into an isolated local database and check it.",
  "  archive --backup=<id> [--out=<path>]",
  "      Encrypt the whole backup archive (see create, above).",
  "  verify-archive --archive=<path> [--backup=<id>] [--keep-extracted]",
  "      Decrypt and verify an encrypted archive (see create, above).",
  "  mark-drive-verified --backup=<id> --drive-file=<fileId> --archive-sha256=<hex> [--archive=<path>]",
  "      Record an independent Drive verification (see create, above).",
].join("\n");

const TOOL_COLUMNS = [
  "slug", "name", "category", "vendor", "website", "tagline", "free_detail",
  "free_short", "paid_label", "paid_num", "comm_status", "comm_label",
  "card_required", "has_free", "catch_text", "best_for", "official_url",
  "logo_url", "free_pros", "free_cons", "paid_pros", "paid_cons",
  "use_cases", "alternatives", "updates", "added_at", "last_checked",
  "created_at", "updated_at",
];
const TOOL_JSON_COLUMNS = ["free_pros", "free_cons", "paid_pros", "paid_cons", "use_cases", "alternatives", "updates"];

function envInt(name, fallback) {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer, got: ${v}`);
  return n;
}

function run(cmd, args, opts = {}) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", ...opts }).trim();
  } catch {
    return null;
  }
}

function runRaw(cmd, args, opts = {}) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", ...opts });
  } catch {
    return null;
  }
}

function gitInfo() {
  const head = run("git", ["rev-parse", "HEAD"], { cwd: SOURCE_ROOT });
  // Do NOT trim the status output: git status lines carry meaning in
  // their leading columns (" M" vs "M "), and trimming the whole output
  // would strip the first line's leading space.
  const statusRaw = runRaw("git", ["status", "--short"], { cwd: SOURCE_ROOT }) || "";
  const status = statusRaw.split("\n").filter((line) => line !== "");
  const diffStat = runRaw("git", ["diff", "--stat"], { cwd: SOURCE_ROOT }) || "";
  // The remote check needs network; tests skip it with BACKUP_SKIP_REMOTE_CHECK=1.
  const remoteHead =
    process.env.BACKUP_SKIP_REMOTE_CHECK === "1"
      ? "skipped"
      : run("git", ["ls-remote", "origin", "HEAD"], { cwd: SOURCE_ROOT, timeout: 15000 });
  const changedFiles = status;
  return {
    head: head || "unknown",
    remote_head: remoteHead ? remoteHead.split(/\s+/)[0] : "not checked",
    dirty: changedFiles.length > 0,
    status_lines: changedFiles,
    diff_stat: diffStat,
  };
}

function localCatalog() {
  const toolsPath = path.join(ROOT, "data", "tools.json");
  const metaPath = path.join(ROOT, "data", "meta.json");
  const tools = JSON.parse(fs.readFileSync(toolsPath, "utf8"));
  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
  return {
    tools,
    meta,
    toolsMd5: sha256File(toolsPath),
    metaMd5: sha256File(metaPath),
    slugs: new Set(tools.map((t) => t.slug)),
  };
}

function validateTools(rows, local) {
  const problems = [];
  if (rows.length !== local.tools.length) {
    problems.push(`Tools row count ${rows.length} does not match the local catalog (${local.tools.length}).`);
  }
  const fetchedSlugs = new Set();
  for (const row of rows) {
    if (!row || typeof row.slug !== "string" || row.slug === "") {
      problems.push("A tools row has no slug.");
      continue;
    }
    fetchedSlugs.add(row.slug);
    if (!row.name || !row.category) problems.push(`Tool ${row.slug} is missing name or category.`);
    for (const col of TOOL_JSON_COLUMNS) {
      if (!Array.isArray(row[col])) problems.push(`Tool ${row.slug}: ${col} is not an array.`);
    }
    for (const col of TOOL_COLUMNS) {
      if (!(col in row)) problems.push(`Tool ${row.slug}: column ${col} is missing.`);
    }
  }
  for (const slug of local.slugs) {
    if (!fetchedSlugs.has(slug)) problems.push(`Local tool ${slug} was not in the fetched export.`);
  }
  for (const slug of fetchedSlugs) {
    if (!local.slugs.has(slug)) problems.push(`Fetched tool ${slug} is not in the local catalog.`);
  }
  return problems;
}

function validatePriceChanges(rows, toolSlugs) {
  const problems = [];
  for (const row of rows) {
    if (!row || typeof row.id !== "number") problems.push("A price_changes row has no numeric id.");
    if (!row.change_text || typeof row.change_text !== "string") {
      problems.push(`price_changes row ${row && row.id} has no change text.`);
    }
    if (row.tool_slug !== null && row.tool_slug !== undefined && !toolSlugs.has(row.tool_slug)) {
      problems.push(`price_changes row ${row.id} references unknown tool ${row.tool_slug}.`);
    }
  }
  return problems;
}

async function probePrivateTable({ supabaseUrl, anonKey, table, timeoutMs }) {
  // One page only. Returns { readable, code, rows, total }.
  const url = `${supabaseUrl.replace(/\/$/, "")}/rest/v1/${table}?select=*&limit=1&offset=0`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, Accept: "application/json" },
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      let code = null;
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed.code === "string") code = parsed.code;
      } catch {
        // Keep the raw status.
      }
      return { readable: false, code, status: res.status, rows: 0, total: null };
    }
    const rows = JSON.parse(text);
    const range = res.headers.get("content-range");
    const total = range && /\/(\d+)$/.test(range) ? Number(range.split("/")[1]) : null;
    return { readable: true, code: null, status: res.status, rows: Array.isArray(rows) ? rows.length : 0, total };
  } catch (err) {
    return { readable: false, code: null, status: null, rows: 0, total: null, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 1) + "\n", "utf8");
}

function collectManifestFiles(backupDir) {
  const entries = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walk(full);
      else if (name !== "manifest.json") {
        entries.push({
          rel: path.relative(backupDir, full).split(path.sep).join("/"),
          bytes: stat.size,
          sha256: sha256File(full),
          encrypted: full.endsWith(".enc"),
        });
      }
    }
  };
  walk(backupDir);
  return entries;
}

function snapshotSource(destTar) {
  // Credential-pattern excludes: no .env file, private key, secret, or
  // credential file may ever enter a source snapshot. The tar listing is
  // checked again after creation (checkSnapshotClean) so a missed pattern
  // fails the backup instead of shipping a secret.
  const excludes = [
    "node_modules", ".next", "out", "data/chunks", "data/new-tools",
    "data/slugs-chunk-*.json", "data/tools-summary.json", "data/sync-2026-12-02",
    "data/backups", "data/.sync.lock", "data/.*.tmp", "scripts/backup-pglite/node_modules",
    ".env", ".env.*", "*.pem", "*.key", "*secret*", "*credential*", "*.p12", "*.pfx",
    ".ssh", ".aws", ".gnupg",
  ];
  const args = ["-czf", destTar];
  for (const ex of excludes) args.push(`--exclude=${ex}`);
  args.push(".");
  execFileSync("tar", args, { cwd: SOURCE_ROOT, stdio: "pipe" });
}

// Defense in depth: list the finished snapshot and refuse it if any entry
// matches a credential pattern. Returns the list of offending entries.
function checkSnapshotClean(tarPath) {
  const listing = execFileSync("tar", ["-tzf", tarPath], { encoding: "utf8" });
  const bad = listing
    .split("\n")
    .filter(Boolean)
    .filter((entry) => CREDENTIAL_PATTERN.test(entry));
  return bad;
}

// Matches file paths that must never appear in a backup: env files, keys,
// secrets, credentials, private-key material, and credential stores.
const CREDENTIAL_PATTERN = /(^|\/)\.env(\.|$)|(^|\/)id_rsa|\.pem$|\.key$|\.p12$|\.pfx$|secret|credential|\.ssh\/|\.aws\/|\.gnupg\//i;

// Private-table snapshot: a live SQL Editor read, supplied as a JSON
// file. Shape:
//   { "read_utc": "2026-12-03T21:00:00+00:00",
//     "source": "Supabase SQL Editor, live read",
//     "tables": {
//       "newsletter_subscribers": { "count": 0, "rows": [] },
//       "submissions": { "count": 0, "rows": [] },
//       "site_settings": { "count": 2, "rows": [ { "key": "...", "value": "..." } ] } },
//     "sequences": { "price_changes_id_seq": 12, ... },
//     "policies": 12,
//     "grants": { "backupReaderSelect": 8 } }
// The read must be no more than 24 hours old at backup time, and all
// three private tables must be present with rows arrays whose lengths
// match their counts. Anything else fails the backup: there is no
// substitution from older snapshots, seeds, or assumed empty tables.
// "policies" and "grants" are optional: when the live read includes them
// (the SQL Editor policy and grant counts), a pg_dump backup cross-checks
// the restored database against them; when absent, the restored counts
// are recorded without a comparison.
const PRIVATE_TABLES = ["newsletter_subscribers", "submissions", "site_settings"];
const PRIVATE_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function loadPrivateSnapshot(snapshotPath, createdUtc) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
  } catch (err) {
    throw new BackupError(`Cannot read the private snapshot ${snapshotPath}: ${err.message}`);
  }
  if (!parsed || typeof parsed !== "object") {
    throw new BackupError(`Private snapshot ${snapshotPath} is not a JSON object.`);
  }
  const readMs = Date.parse(parsed.read_utc || "");
  if (Number.isNaN(readMs)) {
    throw new BackupError(`Private snapshot ${snapshotPath} has no usable read_utc timestamp.`);
  }
  const ageMs = Date.parse(createdUtc) - readMs;
  if (ageMs < 0) {
    throw new BackupError(`Private snapshot ${snapshotPath} is dated after the backup start (${parsed.read_utc}).`);
  }
  if (ageMs > PRIVATE_SNAPSHOT_MAX_AGE_MS) {
    throw new BackupError(
      `Private snapshot ${snapshotPath} is ${(ageMs / 3600000).toFixed(1)} hours old (read ${parsed.read_utc}); snapshots older than 24 hours are refused. Take a fresh live SQL Editor read.`
    );
  }
  if (!parsed.tables || typeof parsed.tables !== "object") {
    throw new BackupError(`Private snapshot ${snapshotPath} has no tables object.`);
  }
  const tables = {};
  for (const table of PRIVATE_TABLES) {
    const entry = parsed.tables[table];
    if (!entry || typeof entry !== "object") {
      throw new BackupError(`Private snapshot ${snapshotPath} is missing table ${table}. All three private tables are required.`);
    }
    if (!Array.isArray(entry.rows)) {
      throw new BackupError(`Private snapshot ${snapshotPath}: table ${table} has no rows array.`);
    }
    if (typeof entry.count !== "number" || entry.count !== entry.rows.length) {
      throw new BackupError(
        `Private snapshot ${snapshotPath}: table ${table} count (${entry.count}) does not match its rows (${entry.rows.length}).`
      );
    }
    tables[table] = { count: entry.count, rows: entry.rows };
  }
  return {
    readUtc: parsed.read_utc,
    source: parsed.source || "live SQL Editor read",
    sha256: sha256File(snapshotPath),
    tables,
    sequences: parsed.sequences && typeof parsed.sequences === "object" ? parsed.sequences : null,
    policies: typeof parsed.policies === "number" ? parsed.policies : null,
    grants: parsed.grants && typeof parsed.grants === "object" ? parsed.grants : null,
  };
}

// Consistency probe: the REST export fetches tables in separate calls with
// no snapshot isolation, so it cannot guarantee transactional consistency.
// The probe re-fetches both public tables after the export and compares a
// SHA-256 of the canonical JSON. If anything changed during the window the
// backup FAILS rather than shipping a mixed snapshot. What this does NOT
// guarantee: two tables read at different moments can still disagree with
// each other if a write landed between the first fetch of one table and
// the first fetch of the other. True transactional consistency needs a
// Postgres-level export (pg_dump or a single REPEATABLE READ transaction);
// the probe only proves nothing changed during the export window.
async function consistencyProbe({ supabaseUrl, anonKey, pageSize, timeoutMs, first }) {
  const tools = await fetchTable({ supabaseUrl, anonKey, table: "tools", order: "slug.asc", pageSize, timeoutMs });
  const priceChanges = await fetchTable({ supabaseUrl, anonKey, table: "price_changes", order: "id.asc", pageSize, timeoutMs });
  const hash = (rows) => sha256Buffer(Buffer.from(JSON.stringify(rows), "utf8"));
  const toolsMatch = hash(tools.rows) === hash(first.tools.rows);
  const changesMatch = hash(priceChanges.rows) === hash(first.priceChanges.rows);
  return { toolsMatch, changesMatch, checkedUtc: new Date().toISOString() };
}

function writeFailureRecord(storeDir, id, createdUtc, error) {
  const dir = path.join(storeDir, "failed");
  fs.mkdirSync(dir, { recursive: true });
  const record = {
    backup_id: id,
    created_utc: createdUtc,
    failed_utc: new Date().toISOString(),
    error: String(error && error.message ? error.message : error),
  };
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(record, null, 1) + "\n", "utf8");
  return record;
}

// Schema and migrations (shared by the REST create path and the pg_dump
// create path): the canonical Task 04 schema plus the Task 04 migration,
// its rollback, the RLS simulation, and the pending (not applied) Task 05
// history trigger, which is stored with a PENDING-NOT-APPLIED name.
function writeSchemaAndMigrations(dbDir) {
  fs.mkdirSync(path.join(dbDir, "migrations"), { recursive: true });
  const schemaSrc = path.join(os.homedir(), "workspace", "goals", "ai-tools-facts-directory", "hidden_files", "supabase-schema-task04.sql");
  fs.copyFileSync(schemaSrc, path.join(dbDir, "schema.sql"));
  const migrationSources = [
    ["task04-2026-12-03/01-security-migration.sql", "01-security-migration.sql"],
    ["task04-2026-12-03/02-rollback-to-role-only.sql", "02-rollback-to-role-only.sql"],
    ["task04-2026-12-03/03-verify-rls-simulation.sql", "03-verify-rls-simulation.sql"],
    ["task05-2026-12-03/01-fact-change-history-trigger.sql", "01-fact-change-history-trigger-PENDING-NOT-APPLIED.sql"],
  ];
  const backupsRoot = path.join(os.homedir(), "workspace", "goals", "ai-tools-facts-directory", "hidden_files", "backups");
  for (const [src, dest] of migrationSources) {
    const full = path.join(backupsRoot, src);
    if (fs.existsSync(full)) fs.copyFileSync(full, path.join(dbDir, "migrations", dest));
  }
}

// Local catalog files, the source snapshot, and the artifact catalog
// snapshot (shared by the REST create path and the pg_dump create path).
// Returns { git, artifactIncluded, artifactFullSheets }.
function writeCatalogSourceArtifact(backupDir) {
  const catalogDir = path.join(backupDir, "catalog");
  fs.mkdirSync(catalogDir, { recursive: true });
  for (const name of ["tools.json", "meta.json", "sync-approvals.json"]) {
    fs.copyFileSync(path.join(ROOT, "data", name), path.join(catalogDir, name));
  }
  const sourceDir = path.join(backupDir, "source");
  fs.mkdirSync(sourceDir, { recursive: true });
  const tarPath = path.join(sourceDir, "source-snapshot.tar.gz");
  snapshotSource(tarPath);
  const offending = checkSnapshotClean(tarPath);
  if (offending.length > 0) {
    throw new BackupError(
      `Source snapshot contains credential-pattern files and is refused: ${offending.slice(0, 10).join(", ")}`
    );
  }
  const git = gitInfo();
  fs.writeFileSync(path.join(sourceDir, "git-status.txt"), `HEAD: ${git.head}\nRemote HEAD: ${git.remote_head}\nDirty: ${git.dirty}\n\n${git.status_lines.join("\n")}\n`, "utf8");
  fs.writeFileSync(path.join(sourceDir, "git-diff-stat.txt"), git.diff_stat || "(no diff)\n", "utf8");
  const artifactDir = path.join(backupDir, "artifact-catalog");
  fs.mkdirSync(artifactDir, { recursive: true });
  const staging =
    process.env.BACKUP_ARTIFACT_STAGING ||
    path.join(os.homedir(), "workspace", "goals", "ai-tools-facts-directory", "hidden_files", "backups", "task06b-2026-12-03");
  let artifactIncluded = false;
  let artifactFullSheets = 0;
  const fullCatalog = path.join(staging, "artifact-catalog-full-2026-12-03.json");
  if (fs.existsSync(fullCatalog)) {
    fs.copyFileSync(fullCatalog, path.join(artifactDir, "artifact-catalog-full.json"));
    artifactIncluded = true;
    artifactFullSheets = JSON.parse(fs.readFileSync(fullCatalog, "utf8")).length;
  }
  const headline = path.join(staging, "artifact-tools-headline-2026-12-03.json");
  if (fs.existsSync(headline)) {
    fs.copyFileSync(headline, path.join(artifactDir, "artifact-tools-headline.json"));
    artifactIncluded = true;
  }
  for (const name of ["tool-list-2026-12-01.txt", "tool-list-2026-12-02.txt", "tool-list-2026-12-03.txt"]) {
    const src = path.join(staging, name);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(artifactDir, name));
  }
  const coverage = path.join(staging, "artifact-catalog-coverage-2026-12-03.json");
  if (fs.existsSync(coverage)) {
    fs.copyFileSync(coverage, path.join(artifactDir, "artifact-catalog-coverage.json"));
  }
  fs.writeFileSync(
    path.join(artifactDir, "README.txt"),
    [
      "Artifact catalog snapshot (Muse artifact ai-tools-facts-directory-v2).",
      "The full catalog file holds every artifact tool with its complete",
      "fact sheet (pricing, free limits, pros and cons, use cases,",
      "alternatives, commercial-use information, verification dates,",
      "update history), retrieved one tool at a time with gettool and",
      "checked against a fresh listtools count at retrieval time.",
      "The published catalog in database/ and catalog/ is the complete",
      "494-tool set; the extra tools in the artifact catalog are",
      "unpublished in the live site and the GitHub code. Never import",
      "them into the published catalog or the database without a",
      "separate, approved task.",
      "",
    ].join("\n"),
    "utf8"
  );
  return { git, artifactIncluded, artifactFullSheets };
}

// Protect list for retention (Task 08, Stage 1, Correction 5): the
// latest-complete and latest-Drive-verified pointers, plus every id in
// the persistent protected-recovery-points file. Both retention entry
// points (finalizeBackup and the prune CLI) build the list this way, so
// a designated recovery point stays protected after the pointers move on.
function buildProtectList(storeDir) {
  const protect = [];
  const completePointer = readLatestComplete(storeDir);
  if (completePointer && completePointer.backup_id) protect.push(completePointer.backup_id);
  const drivePointer = readLatestDriveVerified(storeDir);
  if (drivePointer && drivePointer.backup_id) protect.push(drivePointer.backup_id);
  for (const id of readProtectedRecoveryPoints(storeDir)) {
    if (!protect.includes(id)) protect.push(id);
  }
  return protect;
}

// Finalize a verified backup (shared by the REST create path and the
// pg_dump create path): mirror copy, pointer advance, retention. The
// mirror outcome is recorded in the manifest BEFORE the pointer
// advances, so the pointer never points at a backup whose mirror state
// is unknown. A complete backup advances latest-verified and
// latest-complete. A partial backup advances ONLY latest-partial and
// never replaces the latest complete backup.
function finalizeBackup({ storeDir, mirrorDir, backupDir, manifest, mirror, prune, isComplete, partialReason }) {
  const id = manifest.backup_id;
  if (mirror) {
    try {
      const mirrorBackupDir = path.join(mirrorDir, id);
      fs.mkdirSync(mirrorDir, { recursive: true });
      fs.cpSync(backupDir, mirrorBackupDir, { recursive: true });
      const mirrorCheck = verifyManifest(mirrorBackupDir, manifest);
      if (!mirrorCheck.ok) throw new Error(mirrorCheck.problems.join("; "));
      manifest.mirror = { copied: true, verified: true, path: mirrorBackupDir };
      writeManifest(backupDir, manifest);
      writeManifest(mirrorBackupDir, manifest);
      console.log(`Mirror copy verified at ${mirrorBackupDir}`);
    } catch (err) {
      manifest.mirror = { copied: false, verified: false, error: err.message };
      writeManifest(backupDir, manifest);
      console.log(`WARNING: mirror copy failed: ${err.message}. The primary backup is still verified.`);
    }
  }
  if (isComplete) {
    writeLatestVerified(storeDir, id, manifest.verified_utc);
    writeLatestComplete(storeDir, id, manifest.verified_utc);
    console.log(`Pointers advanced: latest-verified and latest-complete now ${id}.`);
  } else {
    writeLatestPartial(storeDir, id, manifest.verified_utc, partialReason || "partial backup");
    console.log(`Pointer advanced: latest-partial now ${id}. The latest complete backup is unchanged.`);
  }
  // The protection file is fail-closed: when it cannot be read, skip
  // pruning for this run rather than pruning without it. The backup
  // itself is already verified and stored; only retention is skipped.
  let protect = [];
  let protectionOk = true;
  try {
    protect = buildProtectList(storeDir);
  } catch (err) {
    protectionOk = false;
    console.log(`WARNING: could not read the protected recovery-points list (${err.message}). Retention is skipped for this run; no backup is pruned.`);
  }
  if (prune && protectionOk) {
    const result = runPrune(storeDir, false, { protect });
    console.log(`Retention: kept ${result.kept.length}, removed ${result.removed.length}.`);
    if (mirror) {
      const mirrorResult = runPrune(mirrorDir, false, { keepAtLeastOneVerified: true, neverPruneId: id, protect });
      console.log(`Mirror retention: kept ${mirrorResult.kept.length}, removed ${mirrorResult.removed.length}.`);
    }
  }
}

async function cmdCreate({ encrypt, prune, mirror, privateSnapshotPath, allowMissingPrivate }) {
  loadEnvFiles(ROOT);
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || null;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || null;
  if (!supabaseUrl || !anonKey) {
    throw Object.assign(new Error("SUPABASE_URL and SUPABASE_ANON_KEY are required. Set them in the environment or in .env.local."), { code: "CONFIG" });
  }
  rejectServiceRoleKey(anonKey);
  const pageSize = envInt("BACKUP_PAGE_SIZE", 1000);
  const timeoutMs = envInt("BACKUP_TIMEOUT_MS", 30000);
  const storeDir = defaultStoreDir();
  const mirrorDir = defaultMirrorDir();
  const encryptionKey = encrypt ? loadKeyFromEnv() : null;

  const lockFile = acquireLock(storeDir);
  const id = newBackupId();
  const backupDir = path.join(storeDir, id);
  const createdUtc = new Date().toISOString();
  let failed = false;
  let verified = false;
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    console.log(`Backup ${id} starting. Store: ${storeDir}`);

    // 0. Private tables: they are not readable through the anon key (RLS
    // denies them by design), so they arrive as a live SQL Editor read.
    // No snapshot means no private-table data: the backup fails unless
    // the operator explicitly allows a partial backup, and a partial
    // backup records the tables as NOT CAPTURED, never as 0 rows.
    let privateSnapshot = null;
    if (privateSnapshotPath) {
      privateSnapshot = loadPrivateSnapshot(privateSnapshotPath, createdUtc);
      console.log(`Private snapshot: ${privateSnapshot.readUtc} (${privateSnapshot.source}).`);
    } else if (!allowMissingPrivate) {
      throw new BackupError(
        "No --private-snapshot was supplied, so the private tables (newsletter_subscribers, submissions, site_settings) cannot be exported live. Pass --private-snapshot=<path> with a fresh live SQL Editor read (no more than 24 hours old), or pass --allow-missing-private to record them explicitly as NOT CAPTURED."
      );
    } else {
      console.log("WARNING: no private snapshot supplied; private tables will be recorded as NOT CAPTURED.");
    }

    // 0b. An unencrypted backup must never hold private information
    // (Task 06C, point 3). Refuse --no-encrypt when any private table
    // has rows. Empty private tables and NOT CAPTURED tables hold no
    // private information, so --no-encrypt is allowed for those.
    if (!encrypt && privateSnapshot) {
      const withRows = PRIVATE_TABLES.filter((t) => privateSnapshot.tables[t].count > 0);
      if (withRows.length > 0) {
        throw new BackupError(
          `Refusing --no-encrypt: the private tables contain rows (${withRows
            .map((t) => `${t} ${privateSnapshot.tables[t].count}`)
            .join(", ")}). An unencrypted backup must never hold private information. Run without --no-encrypt.`
        );
      }
    }

    // 1. Fetch the public tables.
    console.log("Fetching tools...");
    const tools = await fetchTable({ supabaseUrl, anonKey, table: "tools", order: "slug.asc", pageSize, timeoutMs });
    console.log(`Fetching price_changes... (${tools.rows.length} tools, ${tools.pages} pages)`);
    const priceChanges = await fetchTable({ supabaseUrl, anonKey, table: "price_changes", order: "id.asc", pageSize, timeoutMs });
    console.log(`Fetched price_changes: ${priceChanges.rows.length} rows.`);

    // 2. Probe the private tables (expected: 42501 denied for the anon key).
    const privateTables = {};
    for (const table of ["newsletter_subscribers", "submissions", "site_settings"]) {
      privateTables[table] = await probePrivateTable({ supabaseUrl, anonKey, table, timeoutMs });
      const p = privateTables[table];
      console.log(`Probe ${table}: readable=${p.readable} code=${p.code || "-"} status=${p.status || "-"}`);
    }

    // 3. Validate the export against the local catalog.
    const local = localCatalog();
    const problems = [
      ...validateTools(tools.rows, local),
      ...validatePriceChanges(priceChanges.rows, new Set(tools.rows.map((r) => r.slug))),
    ];
    if (problems.length > 0) {
      throw new BackupError(`Export validation failed:\n- ${problems.slice(0, 20).join("\n- ")}`);
    }

    // 3b. Consistency probe: re-fetch both public tables and fail if
    // anything changed during the export window. This detects drift; it
    // is not snapshot isolation (see consistencyProbe).
    console.log("Consistency probe: re-fetching both public tables...");
    const probe = await consistencyProbe({ supabaseUrl, anonKey, pageSize, timeoutMs, first: { tools, priceChanges } });
    if (!probe.toolsMatch || !probe.changesMatch) {
      throw new BackupError(
        `Consistency probe failed: the live data changed during the export window (tools match=${probe.toolsMatch}, price_changes match=${probe.changesMatch}). The backup is refused; run it again.`
      );
    }
    console.log("Consistency probe passed: no change during the export window.");

    // 4. Write the database files. Every database JSON file goes through
    // maybeEncrypt: with encryption on (the default), all five tables are
    // encrypted, including the private tables, and no plaintext copy of
    // an encrypted file is left on disk. Plaintext is written only when
    // --no-encrypt was explicitly given, and the manifest records why.
    const dbDir = path.join(backupDir, "database");
    fs.mkdirSync(path.join(dbDir, "migrations"), { recursive: true });
    const maybeEncrypt = (file, value) => {
      if (!encrypt) {
        writeJson(file, value);
        return false;
      }
      const buf = Buffer.from(JSON.stringify(value, null, 1) + "\n", "utf8");
      fs.writeFileSync(`${file}.enc`, encryptBuffer(buf, encryptionKey));
      return true;
    };
    const toolsEncrypted = maybeEncrypt(path.join(dbDir, "tools.json"), tools.rows);
    const changesEncrypted = maybeEncrypt(path.join(dbDir, "price_changes.json"), priceChanges.rows);

    // Private tables: not readable through the anon key, by design (RLS
    // denies them with 42501). Their content comes ONLY from the live
    // SQL Editor snapshot supplied with --private-snapshot. Without one
    // the tables are recorded as NOT CAPTURED (count null, rows null):
    // a missing read is never written down as 0 rows.
    const privateEncrypted = {};
    const privateCounts = {};
    for (const table of PRIVATE_TABLES) {
      if (privateSnapshot) {
        const entry = privateSnapshot.tables[table];
        privateEncrypted[table] = maybeEncrypt(path.join(dbDir, `${table}.json`), {
          rows: entry.rows,
          count: entry.count,
          note: `Live SQL Editor read ${privateSnapshot.readUtc} (${privateSnapshot.source}). Snapshot sha256 ${privateSnapshot.sha256}. Table exports cannot restore auth accounts.`,
        });
        privateCounts[table] = entry.count;
      } else {
        privateEncrypted[table] = maybeEncrypt(path.join(dbDir, `${table}.json`), {
          rows: null,
          count: null,
          note: "NOT CAPTURED: no --private-snapshot was supplied for this backup (explicit --allow-missing-private). This is not 0 rows; the live content is unknown. Take a full backup with a fresh private snapshot within 7 days.",
        });
        privateCounts[table] = null;
      }
    }

    // 5. Schema and migrations.
    writeSchemaAndMigrations(dbDir);

    // 6-8. Local catalog files, source snapshot, artifact catalog snapshot.
    const { git, artifactIncluded, artifactFullSheets } = writeCatalogSourceArtifact(backupDir);

    // 9. Manifest. Per-table provenance is explicit: live REST export with
    // its timestamp, or a live SQL Editor read with its timestamp. A table
    // that was not captured says so (rows null), never 0.
    const files = collectManifestFiles(backupDir);
    const privateSource = (table) =>
      privateSnapshot
        ? `live SQL Editor read ${privateSnapshot.readUtc} (${privateSnapshot.source}); snapshot sha256 ${privateSnapshot.sha256}`
        : "NOT CAPTURED: no private snapshot supplied (--allow-missing-private)";
    const manifest = buildManifest({
      id,
      createdUtc,
      source: {
        repo_head: git.head,
        remote_head: git.remote_head,
        working_tree_dirty: git.dirty,
        status_lines: git.status_lines,
        local_tools_md5: local.toolsMd5,
        local_meta_md5: local.metaMd5,
      },
      database: {
        supabase_url: supabaseUrl,
        tables: [
          { table: "tools", rows: tools.rows.length, source: "live REST export (anon key)", encrypted: toolsEncrypted, pages: tools.pages, content_range_total: tools.total },
          { table: "price_changes", rows: priceChanges.rows.length, source: "live REST export (anon key)", encrypted: changesEncrypted, pages: priceChanges.pages, content_range_total: priceChanges.total },
          { table: "newsletter_subscribers", rows: privateCounts.newsletter_subscribers, source: privateSource("newsletter_subscribers"), encrypted: privateEncrypted.newsletter_subscribers, probe: privateTables.newsletter_subscribers },
          { table: "submissions", rows: privateCounts.submissions, source: privateSource("submissions"), encrypted: privateEncrypted.submissions, probe: privateTables.submissions },
          { table: "site_settings", rows: privateCounts.site_settings, source: privateSource("site_settings"), encrypted: privateEncrypted.site_settings, probe: privateTables.site_settings },
        ],
        schema_file: "database/schema.sql",
        migrations_dir: "database/migrations",
        consistency_probe: {
          checked_utc: probe.checkedUtc,
          tools_match: probe.toolsMatch,
          price_changes_match: probe.changesMatch,
          guarantee:
            "Detects changes during the export window only. Not snapshot isolation: a write between the first fetch of one table and the first fetch of the other is not detected. True transactional consistency needs a Postgres-level export (pg_dump or a single REPEATABLE READ transaction).",
        },
        private_snapshot: privateSnapshot
          ? { read_utc: privateSnapshot.readUtc, source: privateSnapshot.source, sha256: privateSnapshot.sha256, sequences: privateSnapshot.sequences }
          : { read_utc: null, source: "none supplied (--allow-missing-private)" },
      },
      encryption: encrypt
        ? { enabled: true, algorithm: "AES-256-GCM", key_fingerprint: keyFingerprint(encryptionKey), note: "All five database JSON files are encrypted. The key is NOT in this backup; keep the key file safe. The key_fingerprint is the SHA-256 of the key bytes: it names which key decrypts this backup without recording the key value." }
        : { enabled: false, reason: "--no-encrypt was passed explicitly. This backup holds subscriber data (if any) in plaintext; do not upload it to shared storage." },
      completeness: privateSnapshot ? "complete" : "partial",
      completenessReason: privateSnapshot
        ? "All five tables captured from fresh live data (public tables by REST export, private tables by a live SQL Editor read under 24 hours old)."
        : "Private tables NOT CAPTURED: no --private-snapshot was supplied (--allow-missing-private). This is a partial catalog backup, not a complete backup.",
      files,
      artifactCatalog: {
        included: artifactIncluded,
        tools: artifactIncluded ? artifactFullSheets : 0,
        full_fact_sheets: artifactFullSheets,
        note: artifactIncluded
          ? `Full fact sheets for ${artifactFullSheets} tools, retrieved one tool at a time with gettool and checked against a fresh listtools count at retrieval time.`
          : "Artifact snapshot was not staged at backup time.",
      },
      notes: [
        "Published catalog (494 tools) and unpublished artifact catalog (565 tools) are kept separate: database/ and catalog/ hold the published set; artifact-catalog/ holds the artifact snapshot.",
        "Table exports cannot restore Supabase Auth accounts or credentials. Auth recovery is documented separately in docs/BACKUP-AND-RECOVERY.md.",
        "The source snapshot excludes credential-pattern files (.env files, private keys, secrets, credentials). Its tar listing is checked after creation and a match fails the backup.",
      ],
    });
    writeManifest(backupDir, manifest);

    // 10. Verify before calling this backup good. The count check reads
    // the written files back: encrypted files are decrypted in memory
    // (no plaintext copy is written to disk) and private-table wrapper
    // files are checked on their count field.
    const check = verifyManifest(backupDir, manifest);
    if (!check.ok) {
      throw new BackupError(`Backup verification failed:\n- ${check.problems.join("\n- ")}`);
    }
    const readDbFile = (table) => {
      const plain = path.join(dbDir, `${table}.json`);
      const enc = `${plain}.enc`;
      if (fs.existsSync(enc)) {
        if (!encryptionKey) throw new BackupError(`Database file ${table}.json.enc is encrypted but no key is available to verify it.`);
        return JSON.parse(decryptBuffer(fs.readFileSync(enc), encryptionKey).toString("utf8"));
      }
      return JSON.parse(fs.readFileSync(plain, "utf8"));
    };
    const writtenTools = readDbFile("tools");
    if (!Array.isArray(writtenTools) || writtenTools.length !== tools.rows.length) {
      throw new BackupError("Written tools file does not match the fetched row count.");
    }
    const writtenChanges = readDbFile("price_changes");
    if (!Array.isArray(writtenChanges) || writtenChanges.length !== priceChanges.rows.length) {
      throw new BackupError("Written price_changes file does not match the fetched row count.");
    }
    for (const table of PRIVATE_TABLES) {
      const written = readDbFile(table);
      if (privateSnapshot) {
        if (!written || !Array.isArray(written.rows) || written.count !== privateCounts[table] || written.rows.length !== privateCounts[table]) {
          throw new BackupError(`Written ${table} file does not match the private snapshot counts.`);
        }
      } else if (written && (written.count !== null || written.rows !== null)) {
        throw new BackupError(`Written ${table} file claims captured data although no private snapshot was supplied.`);
      }
    }
    manifest.verification_status = "verified";
    manifest.verified_utc = new Date().toISOString();
    writeManifest(backupDir, manifest);
    verified = true;
    console.log(`Backup ${id} verified. tools=${tools.rows.length} price_changes=${priceChanges.rows.length} files=${files.length}`);

    // 11-13. Mirror copy, pointer advance, retention. The mirror outcome
    // is recorded BEFORE the pointer advances; a complete backup advances
    // latest-verified and latest-complete, a partial backup only
    // latest-partial.
    finalizeBackup({
      storeDir, mirrorDir, backupDir, manifest, mirror, prune,
      isComplete: !!privateSnapshot,
      partialReason: "private tables NOT CAPTURED (--allow-missing-private)",
    });
    console.log(`Backup complete: ${id}`);
    return { id, backupDir };
  } catch (err) {
    failed = true;
    if (verified) {
      // The backup was already verified and the pointer already advanced
      // (or is about to): a later step failure (mirror, retention) must
      // never un-verify it. Record the failure as a note and keep the
      // verified status; the partial directory stays because it is good.
      try {
        const { manifest } = readManifest(backupDir);
        if (manifest) {
          manifest.notes = [...(manifest.notes || []), `Post-verification failure (backup stays verified): ${err.message}`];
          writeManifest(backupDir, manifest);
        }
      } catch {
        // The manifest itself is unreadable; the pointer still names a
        // backup whose checksums were verified before the failure.
      }
    } else {
      // Not verified yet: remove the partial directory so a half-written
      // backup can never be mistaken for a good one, and keep a small
      // failure record outside it for diagnosis.
      try {
        fs.rmSync(backupDir, { recursive: true, force: true });
      } catch {
        // Best effort; the failure record still names the attempt.
      }
      try {
        writeFailureRecord(storeDir, id, createdUtc, err);
      } catch {
        // Recording the failure must never mask the original error.
      }
    }
    throw err;
  } finally {
    releaseLock(lockFile);
    if (failed) console.error(`Backup ${id} FAILED. The latest verified backup is unchanged.`);
  }
}

// Build the 0600 .pgpass file from an owner-supplied password-only file
// (the one-time Option B handover). The password file is deleted after
// the .pgpass file is written and verified. The password value is never
// printed, logged, or returned. Usage:
//   node scripts/backup.mjs build-pgpass --from=<downloaded password file> [--pgpassfile=<path>] [--pooler-host=<host>]
function cmdBuildPgpass({ from, pgpassFile, poolerHost }) {
  if (!from) throw Object.assign(new Error("build-pgpass needs --from=<downloaded password file>."), { code: "USAGE" });
  const target = pgpassFile || DEFAULT_PGPASS_FILE;
  const { directHost, directPort } = resolvePgHosts({ poolerHost });
  const result = buildPgpassFromPasswordFile({ passwordFile: from, pgpassFile: target, poolerHost: poolerHost || null, host: directHost, port: directPort });
  validatePgpassFile({ filePath: target, host: directHost, port: directPort, database: PG_DATABASE, user: PG_USER });
  if (poolerHost) {
    validatePgpassFile({ filePath: target, host: poolerHost, port: PG_DIRECT_PORT, database: PG_DATABASE, user: PG_USER });
  }
  console.log(`pgpass file written: ${target} (${result.lines} line${result.lines === 1 ? "" : "s"}, mode 0600). The downloaded password file was deleted.`);
  console.log("Verify the connection with a live pg_dump run (the implementation phase does this); the password is never shown.");
  return 0;
}

// Verify the stored dump of a pg_dump backup without starting a server:
// decrypt it (in memory only, no plaintext copy left on disk), check the
// decrypted bytes match the raw dump hash recorded at create time, and
// check it parses and holds the expected objects (pg_restore --list).
// Returns an array of problems (empty when the stored dump is good).
// The full isolated-restore verification lives in verifyPgDumpBackup
// (used by backup:verify and backup:restore-test).
function verifyStoredDump({ dir, manifest }) {
  const problems = [];
  const pgDumpInfo = manifest.database && manifest.database.pg_dump;
  if (!pgDumpInfo || !pgDumpInfo.dump_file) return ["pg_dump backup has no pg_dump.dump_file in its manifest."];
  const dumpPath = path.join(dir, pgDumpInfo.dump_file);
  if (!fs.existsSync(dumpPath)) return [`pg_dump file not found: ${pgDumpInfo.dump_file}`];
  let plainDump = dumpPath;
  let tmpDump = null;
  try {
    if (dumpPath.endsWith(".enc")) {
      const encryptionKey = loadKeyFromEnv();
      const plain = decryptBuffer(fs.readFileSync(dumpPath), encryptionKey);
      tmpDump = path.join(os.tmpdir(), `tif-live-pgdump-stored-${process.pid}-${Date.now()}.dump`);
      fs.writeFileSync(tmpDump, plain);
      plainDump = tmpDump;
    }
    const actualRawSha = sha256File(plainDump);
    if (pgDumpInfo.raw_dump_sha256 && actualRawSha !== pgDumpInfo.raw_dump_sha256) {
      problems.push(`Stored dump decrypts to a different hash than the raw dump recorded at create time (${actualRawSha.slice(0, 16)}... vs ${pgDumpInfo.raw_dump_sha256.slice(0, 16)}...). The stored dump is corrupted or was replaced.`);
    }
    try {
      const listing = verifyDumpFile({ dumpFile: plainDump });
      console.log(`Stored dump listing: ${listing.objects} objects, ${listing.tableData.length} tables, ${listing.sequenceSets.length} sequence sets, ${listing.policies} policy entries, functions ${listing.functions.join(", ") || "(none)"}, triggers ${listing.triggers.join(", ") || "(none)"}, extra tables ${listing.extraTables.join(", ") || "(none)"}.`);
    } catch (err) {
      problems.push(err.message);
    }
  } finally {
    if (tmpDump) {
      try { fs.unlinkSync(tmpDump); } catch { /* best effort */ }
    }
  }
  return problems;
}

// Verify a pg_dump backup by restoring the dump into an isolated
// PostgreSQL 17 database and comparing counts, fingerprints, sequences,
// policies, and grants against the manifest reference (which was computed
// from live data at create time, not from the dump). Returns an array of
// problems (empty when the backup verifies).
async function verifyPgDumpBackup(dir, manifest) {
  const pgDumpInfo = manifest.database && manifest.database.pg_dump;
  if (!pgDumpInfo || !pgDumpInfo.dump_file) return ["pg_dump backup has no pg_dump.dump_file in its manifest."];
  const dumpPath = path.join(dir, pgDumpInfo.dump_file);
  if (!fs.existsSync(dumpPath)) return [`pg_dump file not found: ${pgDumpInfo.dump_file}`];
  let plainDump = dumpPath;
  let tmpDump = null;
  try {
    if (dumpPath.endsWith(".enc")) {
      const encryptionKey = loadKeyFromEnv();
      const plain = decryptBuffer(fs.readFileSync(dumpPath), encryptionKey);
      tmpDump = path.join(os.tmpdir(), `tif-live-pgdump-verify-${process.pid}-${Date.now()}.dump`);
      fs.writeFileSync(tmpDump, plain);
      plainDump = tmpDump;
    }
    try {
      const listing = verifyDumpFile({ dumpFile: plainDump });
      console.log(`Dump listing: ${listing.objects} objects, ${listing.tableData.length} tables, ${listing.sequenceSets.length} sequence sets, ${listing.policies} policy entries, functions ${listing.functions.join(", ") || "(none)"}, triggers ${listing.triggers.join(", ") || "(none)"}, extra tables ${listing.extraTables.join(", ") || "(none)"}.`);
    } catch (err) {
      return [err.message];
    }
    const ref = {
      counts: Object.fromEntries((manifest.database.tables || []).map((t) => [t.table, t.rows])),
      fingerprints: Object.fromEntries((manifest.database.tables || []).map((t) => [t.table, t.fingerprint || null])),
      sequences: manifest.database.sequences || null,
      policies: typeof manifest.database.policies === "number" ? manifest.database.policies : null,
      grants: manifest.database.grants || null,
      sampleTools: null,
    };
    try {
      const result = await restoreDumpToIsolated({ dumpFile: plainDump, reference: ref });
      console.log(`Isolated restore: counts ${JSON.stringify(result.counts)}, sequences ${JSON.stringify(result.sequences)}, policies ${result.policies}, backup_reader SELECT grants ${result.grants.backupReaderSelect}, functions ${Object.keys(result.functions).join(", ") || "(none)"}, triggers ${Object.keys(result.triggers).join(", ") || "(none)"}, extra tables ${JSON.stringify(result.extraTables)}.`);
      if (result.restoreOnly.length > 0) {
        console.log(`Restore-only (no independent reference in this run): ${result.restoreOnly.join(", ")}.`);
      }
    } catch (err) {
      return [err.message];
    }
    return [];
  } finally {
    if (tmpDump) {
      try { fs.unlinkSync(tmpDump); } catch { /* best effort */ }
    }
  }
}

// Create a complete backup with pg_dump (Phase 1, Task 06C, Point 2).
// The dump is a single transactionally consistent PostgreSQL export
// (pg_dump 17, --enable-row-security, sslmode=verify-full, password from
// the 0600 .pgpass file only). The public tables are cross-checked
// against a live REST reference taken at backup time, and the whole dump
// is restored into an isolated PostgreSQL 17 database and compared to
// that reference before the backup is called good. The private tables
// are captured by the dump itself, so no --private-snapshot is required
// for completeness; when one is supplied (fresh, under 24 hours old),
// the private tables are additionally cross-checked against it, and the
// policy and grant counts are compared when the snapshot carries them.
async function cmdCreatePgDump({ encrypt, prune, mirror, privateSnapshotPath, pgpassFile, poolerHost }) {
  loadEnvFiles(ROOT);
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || null;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || null;
  if (!supabaseUrl || !anonKey) {
    throw Object.assign(new Error("SUPABASE_URL and SUPABASE_ANON_KEY are required for the live reference. Set them in the environment or in .env.local."), { code: "CONFIG" });
  }
  rejectServiceRoleKey(anonKey);
  const pageSize = envInt("BACKUP_PAGE_SIZE", 1000);
  const timeoutMs = envInt("BACKUP_TIMEOUT_MS", 30000);
  const storeDir = defaultStoreDir();
  const mirrorDir = defaultMirrorDir();
  const encryptionKey = encrypt ? loadKeyFromEnv() : null;
  const pgpass = pgpassFile || process.env.BACKUP_PG_PASSFILE || DEFAULT_PGPASS_FILE;
  const { directHost, directPort, poolerHost: pooler } = resolvePgHosts({ poolerHost });

  // The lock is taken inside the try, after the preflight, so a
  // preflight failure is recorded in backups/failed/ by the catch
  // below and the 05:00 checker reports it.
  let lockFile = null;
  const id = newBackupId();
  const backupDir = path.join(storeDir, id);
  const createdUtc = new Date().toISOString();
  let failed = false;
  let verified = false;
  let tmpDump = null;
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    console.log(`pg_dump backup ${id} starting. Store: ${storeDir}`);

    // Preflight (Task 08B, Points 2-3): mandatory environment checks
    // before every pg_dump backup, in order: PostgreSQL client,
    // isolated-server binaries, .pgpass file, encryption key, TLS CA,
    // database connectivity, storage, lock. It fails fast naming the
    // failed check, prefers the persistent workspace client, and
    // restores missing PostgreSQL tools with the verified scripts
    // when it can. It runs before the lock is taken, so a concurrent
    // run is detected before any restore work.
    const preflight = runPreflight({ pgpassFile: pgpass, poolerHost: pooler });
    console.log(`Preflight passed: ${preflight.summary}`);
    lockFile = acquireLock(storeDir);

    // 0. pg_dump client, TLS, and the .pgpass file.
    const clientVersion = checkPgDumpVersion();
    const tls = resolvePgTls();
    if (tls.sslmode === "verify-full" || tls.sslmode === "verify-ca") checkCaBundle(tls.sslrootcert);
    console.log(`pg_dump client: ${clientVersion.raw}; TLS sslmode=${tls.sslmode}${tls.sslmode === "verify-full" ? "" : " (not verify-full; test servers only)"}`);
    validatePgpassFile({ filePath: pgpass, host: directHost, port: directPort, database: PG_DATABASE, user: PG_USER });
    if (pooler) validatePgpassFile({ filePath: pgpass, host: pooler, port: directPort, database: PG_DATABASE, user: PG_USER });
    console.log(`pgpass file OK: ${pgpass} (mode 0600, entries for ${directHost}:${directPort}${pooler ? ` and ${pooler}:${directPort}` : ""}).`);

    // 0b. Private-table snapshot (optional): the dump captures the
    // private tables itself, so completeness does not depend on it. When
    // supplied, it is an independent reference for the private tables,
    // the sequences, and (when included) the policy and grant counts.
    let privateSnapshot = null;
    if (privateSnapshotPath) {
      privateSnapshot = loadPrivateSnapshot(privateSnapshotPath, createdUtc);
      console.log(`Private snapshot: ${privateSnapshot.readUtc} (${privateSnapshot.source}).`);
    } else {
      console.log("No private snapshot supplied; the private tables are captured by the dump and verified by restore only.");
    }

    // 1. Live reference for the public tables (REST, anon key).
    console.log("Fetching the live reference (tools)...");
    const tools = await fetchTable({ supabaseUrl, anonKey, table: "tools", order: "slug.asc", pageSize, timeoutMs });
    console.log(`Fetching the live reference (price_changes)... (${tools.rows.length} tools, ${tools.pages} pages)`);
    const priceChanges = await fetchTable({ supabaseUrl, anonKey, table: "price_changes", order: "id.asc", pageSize, timeoutMs });
    console.log(`Fetched price_changes: ${priceChanges.rows.length} rows.`);

    // 2. Validate the reference against the local catalog.
    const local = localCatalog();
    const problems = [
      ...validateTools(tools.rows, local),
      ...validatePriceChanges(priceChanges.rows, new Set(tools.rows.map((r) => r.slug))),
    ];
    if (problems.length > 0) {
      throw new BackupError(`Reference validation failed:\n- ${problems.slice(0, 20).join("\n- ")}`);
    }

    // 2b. Consistency probe: re-fetch both public tables and fail if
    // anything changed during the window. pg_dump itself is
    // transactionally consistent; the probe guards the REST reference
    // the dump is compared against.
    console.log("Consistency probe: re-fetching both public tables...");
    const probe = await consistencyProbe({ supabaseUrl, anonKey, pageSize, timeoutMs, first: { tools, priceChanges } });
    if (!probe.toolsMatch || !probe.changesMatch) {
      throw new BackupError(
        `Consistency probe failed: the live data changed during the export window (tools match=${probe.toolsMatch}, price_changes match=${probe.changesMatch}). The backup is refused; run it again.`
      );
    }
    console.log("Consistency probe passed: no change during the export window.");

    // 3. Run pg_dump (direct host first, session pooler as fallback).
    tmpDump = path.join(os.tmpdir(), `tif-live-pgdump-${id}.dump`);
    const dumpResult = runPgDump({ host: directHost, poolerHost: pooler, port: directPort, user: PG_USER, database: PG_DATABASE, pgpassFile: pgpass, dumpFile: tmpDump, sslmode: tls.sslmode, sslrootcert: tls.sslrootcert });
    console.log(`pg_dump complete: ${dumpResult.bytes} bytes, sha256 ${dumpResult.sha256.slice(0, 16)}... (host: ${dumpResult.host}, ${dumpResult.label}).`);

    // 3b. Probe the source object list on the host the dump came
    // from, so the dump can be checked against what the source
    // actually holds (pre-release and post-release alike). This is
    // a read-only psql probe, separate from the preflight the
    // sibling worker owns; it does not change the create wiring.
    const sourceObjects = probePublicObjects({ host: dumpResult.host, port: directPort, user: PG_USER, database: PG_DATABASE, pgpassFile: pgpass, sslmode: tls.sslmode, sslrootcert: tls.sslrootcert });
    console.log(`Source public objects: tables ${sourceObjects.tables.join(", ")}; functions ${sourceObjects.functions.join(", ") || "(none)"}; triggers ${sourceObjects.triggers.join(", ") || "(none)"}.`);

    // 4. The dump parses and holds the expected objects: the five
    // catalog tables, the three sequences, and every function and
    // extra table the source probe found (the release objects when
    // they exist, nothing extra demanded when they do not).
    const listing = verifyDumpFile({
      dumpFile: tmpDump,
      expectedFunctions: sourceObjects.functions,
      expectedExtraTables: sourceObjects.tables.filter((t) => !PG_TABLES.includes(t)),
    });
    console.log(`Dump listing: ${listing.objects} objects, ${listing.tableData.length} tables, ${listing.sequenceSets.length} sequence sets, ${listing.policies} policy entries, functions ${listing.functions.join(", ") || "(none)"}, triggers ${listing.triggers.join(", ") || "(none)"}, extra tables ${listing.extraTables.join(", ") || "(none)"}.`);

    // 5. Restore into an isolated database and compare to the reference.
    const reference = {
      counts: {
        tools: tools.rows.length,
        price_changes: priceChanges.rows.length,
        newsletter_subscribers: privateSnapshot ? privateSnapshot.tables.newsletter_subscribers.count : null,
        submissions: privateSnapshot ? privateSnapshot.tables.submissions.count : null,
        site_settings: privateSnapshot ? privateSnapshot.tables.site_settings.count : null,
      },
      fingerprints: {
        tools: fingerprintTable("tools", tools.rows),
        price_changes: fingerprintTable("price_changes", priceChanges.rows),
        newsletter_subscribers: privateSnapshot ? fingerprintTable("newsletter_subscribers", privateSnapshot.tables.newsletter_subscribers.rows) : null,
        submissions: privateSnapshot ? fingerprintTable("submissions", privateSnapshot.tables.submissions.rows) : null,
        site_settings: privateSnapshot ? fingerprintTable("site_settings", privateSnapshot.tables.site_settings.rows) : null,
      },
      sequences: privateSnapshot && privateSnapshot.sequences ? privateSnapshot.sequences : null,
      policies: privateSnapshot ? privateSnapshot.policies : null,
      grants: privateSnapshot && privateSnapshot.grants ? { backupReaderSelect: privateSnapshot.grants.backupReaderSelect ?? null } : null,
      sampleTools: tools.rows.slice(0, 5),
    };
    console.log("Restoring the dump into an isolated database for verification...");
    const restoreResult = await restoreDumpToIsolated({ dumpFile: tmpDump, reference });
    console.log(`Isolated restore verified: counts ${JSON.stringify(restoreResult.counts)}, sequences ${JSON.stringify(restoreResult.sequences)}, policies ${restoreResult.policies}, backup_reader SELECT grants ${restoreResult.grants.backupReaderSelect}, functions ${Object.keys(restoreResult.functions).join(", ") || "(none)"}, triggers ${Object.keys(restoreResult.triggers).join(", ") || "(none)"}, extra tables ${JSON.stringify(restoreResult.extraTables)}.`);
    if (restoreResult.restoreOnly.length > 0) {
      console.log(`Restore-only (no independent reference in this run): ${restoreResult.restoreOnly.join(", ")}.`);
    }

    // 5b. --no-encrypt is refused when any private table holds rows.
    // The counts come from the verified restore, so this is a live fact,
    // not an assumption.
    if (!encrypt) {
      const withRows = ["newsletter_subscribers", "submissions", "site_settings"].filter((t) => restoreResult.counts[t] > 0);
      if (withRows.length > 0) {
        throw new BackupError(
          `Refusing --no-encrypt: the private tables contain rows (${withRows.map((t) => `${t} ${restoreResult.counts[t]}`).join(", ")}). An unencrypted backup must never hold private information. Run without --no-encrypt.`
        );
      }
    }

    // 6. Write the dump into the backup directory (encrypted by default).
    // The temp dump was already verified in steps 4-5, so it is moved
    // in (encrypting it in memory) rather than dumped a second time.
    const dbDir = path.join(backupDir, "database");
    fs.mkdirSync(dbDir, { recursive: true });
    let dumpFileName;
    let dumpStoredSha256;
    let dumpStoredBytes;
    if (encrypt) {
      const plain = fs.readFileSync(tmpDump);
      fs.writeFileSync(path.join(dbDir, "pg-dump.dump.enc"), encryptBuffer(plain, encryptionKey));
      dumpFileName = "database/pg-dump.dump.enc";
    } else {
      fs.copyFileSync(tmpDump, path.join(dbDir, "pg-dump.dump"));
      dumpFileName = "database/pg-dump.dump";
    }
    dumpStoredSha256 = sha256File(path.join(backupDir, dumpFileName));
    dumpStoredBytes = fs.statSync(path.join(backupDir, dumpFileName)).size;
    try { fs.unlinkSync(tmpDump); } catch { /* best effort */ }
    tmpDump = null;

    // 7. Schema and migrations.
    writeSchemaAndMigrations(dbDir);

    // 8-10. Local catalog files, source snapshot, artifact catalog snapshot.
    const { git, artifactIncluded, artifactFullSheets } = writeCatalogSourceArtifact(backupDir);

    // 11. Manifest. The table rows and fingerprints are the LIVE
    // reference (REST + snapshot), not the dump: the dump was compared
    // against them in step 5, and verify re-checks the stored dump
    // against them later. A table whose reference is null was verified
    // by restore only.
    const files = collectManifestFiles(backupDir);
    const tableEntry = (table) => {
      const isPublic = table === "tools" || table === "price_changes";
      const withReference = isPublic || !!privateSnapshot;
      return {
        table,
        rows: reference.counts[table] !== null && reference.counts[table] !== undefined ? reference.counts[table] : restoreResult.counts[table],
        source: isPublic
          ? "pg_dump (transactionally consistent); cross-checked against a live REST reference"
          : privateSnapshot
            ? "pg_dump (transactionally consistent); cross-checked against a live SQL Editor snapshot"
            : "pg_dump (transactionally consistent); verified by restore only (no independent reference in this run)",
        encrypted: encrypt,
        fingerprint: reference.fingerprints[table] || null,
        verified: withReference ? "restore+reference" : "restore only",
      };
    };
    const manifest = buildManifest({
      id,
      createdUtc,
      source: {
        repo_head: git.head,
        remote_head: git.remote_head,
        working_tree_dirty: git.dirty,
        status_lines: git.status_lines,
        local_tools_md5: local.toolsMd5,
        local_meta_md5: local.metaMd5,
      },
      database: {
        export_method: "pg_dump",
        supabase_url: supabaseUrl,
        pg_dump: {
          version: clientVersion.raw,
          preflight,
          host: dumpResult.host,
          host_label: dumpResult.label,
          tls: tls.sslmode,
          ca_bundle: tls.sslrootcert,
          dump_file: dumpFileName,
          dump_sha256: dumpStoredSha256,
          dump_bytes: dumpStoredBytes,
          raw_dump_sha256: dumpResult.sha256,
          raw_dump_bytes: dumpResult.bytes,
          source_objects: sourceObjects,
          dump_objects: {
            objects: listing.objects,
            table_data: listing.tableData,
            sequence_sets: listing.sequenceSets,
            policies: listing.policies,
            functions: listing.functions,
            triggers: listing.triggers,
            extra_tables: listing.extraTables,
          },
          restore: {
            counts: restoreResult.counts,
            sequences: restoreResult.sequences,
            policies: restoreResult.policies,
            grants: restoreResult.grants,
            functions: restoreResult.functions,
            triggers: restoreResult.triggers,
            extra_tables: restoreResult.extraTables,
            restore_only: restoreResult.restoreOnly,
          },
        },
        tables: PG_TABLES.map(tableEntry),
        sequences: restoreResult.sequences,
        policies: restoreResult.policies,
        grants: restoreResult.grants,
        consistency_probe: {
          checked_utc: probe.checkedUtc,
          tools_match: probe.toolsMatch,
          price_changes_match: probe.changesMatch,
          guarantee:
            "The dump itself is transactionally consistent (a single pg_dump snapshot). The probe guards the REST reference the dump is compared against: it detects changes during the export window only.",
        },
        private_snapshot: privateSnapshot
          ? { read_utc: privateSnapshot.readUtc, source: privateSnapshot.source, sha256: privateSnapshot.sha256, sequences: privateSnapshot.sequences, policies: privateSnapshot.policies, grants: privateSnapshot.grants }
          : { read_utc: null, source: "none supplied; private tables captured by the dump and verified by restore only" },
      },
      encryption: encrypt
        ? { enabled: true, algorithm: "AES-256-GCM", key_fingerprint: keyFingerprint(encryptionKey), note: "The pg_dump file is encrypted as a whole. The key is NOT in this backup; keep the key file safe. The key_fingerprint is the SHA-256 of the key bytes: it names which key decrypts this backup without recording the key value." }
        : { enabled: false, reason: "--no-encrypt was passed explicitly. This backup holds subscriber data (if any) in plaintext; do not upload it to shared storage." },
      completeness: "complete",
      completenessReason: "All five tables captured in a single transactionally consistent pg_dump export and verified by restoring the dump into an isolated database.",
      files,
      artifactCatalog: {
        included: artifactIncluded,
        tools: artifactIncluded ? artifactFullSheets : 0,
        full_fact_sheets: artifactFullSheets,
        note: artifactIncluded
          ? `Full fact sheets for ${artifactFullSheets} tools, retrieved one tool at a time with gettool and checked against a fresh listtools count at retrieval time.`
          : "Artifact snapshot was not staged at backup time.",
      },
      notes: [
        "Published catalog (494 tools) and unpublished artifact catalog (565 tools) are kept separate: database/ and catalog/ hold the published set; artifact-catalog/ holds the artifact snapshot.",
        "Table exports cannot restore Supabase Auth accounts or credentials. Auth recovery is documented separately in docs/BACKUP-AND-RECOVERY.md.",
        "The source snapshot excludes credential-pattern files (.env files, private keys, secrets, credentials). Its tar listing is checked after creation and a match fails the backup.",
        "This backup's database export is a pg_dump custom-format dump (database/pg-dump.dump.enc when encrypted), not per-table JSON files. Restore it with pg_restore into an isolated database, or with backup:restore-test.",
      ],
    });
    writeManifest(backupDir, manifest);

    // 12. Verify the stored dump before calling this backup good:
    // checksums (verifyManifest) plus the stored dump decrypting to the
    // raw dump hash and parsing with the expected objects. The full
    // isolated restore was already done in step 5 against the same
    // bytes; the stored-dump check proves the write and encryption did
    // not corrupt them.
    const check = verifyManifest(backupDir, manifest);
    if (!check.ok) {
      throw new BackupError(`Backup verification failed:\n- ${check.problems.join("\n- ")}`);
    }
    const storedProblems = verifyStoredDump({ dir: backupDir, manifest });
    if (storedProblems.length > 0) {
      throw new BackupError(`Stored dump verification failed:\n- ${storedProblems.join("\n- ")}`);
    }
    manifest.verification_status = "verified";
    manifest.verified_utc = new Date().toISOString();
    writeManifest(backupDir, manifest);
    verified = true;
    console.log(`Backup ${id} verified. tools=${reference.counts.tools} price_changes=${reference.counts.price_changes} files=${files.length} (pg_dump, ${dumpResult.label} host).`);

    // 13-15. Mirror copy, pointer advance, retention. A pg_dump backup
    // is always complete: it advances latest-verified and latest-complete.
    finalizeBackup({
      storeDir, mirrorDir, backupDir, manifest, mirror, prune,
      isComplete: true,
      partialReason: null,
    });
    console.log(`Backup complete: ${id}`);
    return { id, backupDir };
  } catch (err) {
    failed = true;
    if (tmpDump) {
      try { fs.unlinkSync(tmpDump); } catch { /* best effort */ }
    }
    if (verified) {
      try {
        const { manifest } = readManifest(backupDir);
        if (manifest) {
          manifest.notes = [...(manifest.notes || []), `Post-verification failure (backup stays verified): ${err.message}`];
          writeManifest(backupDir, manifest);
        }
      } catch {
        // The manifest itself is unreadable; the pointer still names a
        // backup whose checksums were verified before the failure.
      }
    } else {
      try {
        fs.rmSync(backupDir, { recursive: true, force: true });
      } catch {
        // Best effort; the failure record still names the attempt.
      }
      try {
        writeFailureRecord(storeDir, id, createdUtc, err);
      } catch {
        // Recording the failure must never mask the original error.
      }
    }
    throw err;
  } finally {
    releaseLock(lockFile);
    if (failed) console.error(`Backup ${id} FAILED. The latest verified backup is unchanged.`);
  }
}

function loadBackupManifests(storeDir) {
  const out = [];
  for (const dir of listBackupDirs(storeDir)) {
    const { manifest } = readManifest(dir);
    if (manifest) out.push({ dir, manifest });
  }
  return out;
}

function runPrune(storeDir, dryRun, opts = {}) {
  const entries = loadBackupManifests(storeDir);
  const manifests = entries.map((e) => e.manifest);
  const plan = planRetention(manifests, { protect: opts.protect || [] });
  let prune = [...plan.prune];
  // Mirror rule: the mirror must never lose its only verified copy. If the
  // plan would remove every verified backup in this store, keep the
  // newest verified one. A named backup (the one just created) is never
  // pruned from the mirror in the same run that created it.
  if (opts.neverPruneId) prune = prune.filter((id) => id !== opts.neverPruneId);
  if (opts.keepAtLeastOneVerified) {
    const verifiedIds = manifests.filter((m) => m.verification_status === "verified").map((m) => m.backup_id);
    const remaining = verifiedIds.filter((id) => !prune.includes(id));
    if (verifiedIds.length > 0 && remaining.length === 0) {
      const newestVerified = [...manifests]
        .filter((m) => m.verification_status === "verified")
        .sort((a, b) => (a.created_utc < b.created_utc ? 1 : -1))[0];
      prune = prune.filter((id) => id !== newestVerified.backup_id);
    }
  }
  const removed = [];
  for (const id of prune) {
    const entry = entries.find((e) => e.manifest.backup_id === id);
    if (!entry) continue;
    if (!dryRun) fs.rmSync(entry.dir, { recursive: true, force: true });
    removed.push(id);
  }
  return { kept: plan.keep, removed, reason: plan.reason, dryRun };
}

// Count check, shared by verify and verify-archive: the rows in each
// database file must match the manifest. Encrypted files are decrypted
// in memory for this check; no plaintext copy is written to disk.
// Private-table files hold a wrapper object ({rows, count}); a table
// recorded as NOT CAPTURED (rows null) must have a wrapper with count
// null and rows null, never a row count. Returns an array of problems
// (empty when the counts match).
function checkBackupCounts(dir, manifest) {
  const countProblems = [];
  let encryptionKey = null;
  let keyTried = false;
  const readDbFile = (table) => {
    const plain = path.join(dir, "database", `${table}.json`);
    const enc = `${plain}.enc`;
    if (fs.existsSync(enc)) {
      if (!keyTried) {
        keyTried = true;
        try {
          encryptionKey = loadKeyFromEnv();
        } catch (err) {
          throw new Error(`Cannot verify encrypted database files without a key: ${err.message}`);
        }
      }
      return JSON.parse(decryptBuffer(fs.readFileSync(enc), encryptionKey).toString("utf8"));
    }
    return JSON.parse(fs.readFileSync(plain, "utf8"));
  };
  for (const t of manifest.database?.tables || []) {
    try {
      const value = readDbFile(t.table);
      if (Array.isArray(value)) {
        if (value.length !== t.rows) {
          countProblems.push(`${t.table}: manifest says ${t.rows} rows, file has ${value.length}.`);
        }
      } else if (value && typeof value === "object") {
        if (t.rows === null) {
          if (value.count !== null || value.rows !== null) {
            countProblems.push(`${t.table}: manifest says NOT CAPTURED, but the file claims captured data.`);
          }
        } else if (value.count !== t.rows || !Array.isArray(value.rows) || value.rows.length !== t.rows) {
          countProblems.push(`${t.table}: manifest says ${t.rows} rows, file has count ${value.count} and ${Array.isArray(value.rows) ? value.rows.length : "?"} rows.`);
        }
      } else {
        countProblems.push(`${t.table}: database file has an unexpected shape.`);
      }
    } catch (err) {
      countProblems.push(`${t.table}: could not read database file: ${err.message}`);
    }
  }
  return countProblems;
}

async function cmdVerify({ backupId, latest }) {
  const storeDir = defaultStoreDir();
  let dir = null;
  if (latest) {
    const pointer = readLatestVerified(storeDir);
    if (!pointer) throw new Error("No latest-verified backup is recorded.");
    dir = path.join(storeDir, pointer.backup_id);
  } else if (backupId) {
    dir = path.join(storeDir, backupId);
  } else {
    throw Object.assign(new Error("backup:verify needs --backup=<id> or --latest."), { code: "USAGE" });
  }
  const { manifest, error } = readManifest(dir);
  if (error) throw new Error(error);
  const check = verifyManifest(dir, manifest);
  let problems = [...check.problems];
  if (manifest.database && manifest.database.export_method === "pg_dump") {
    // A pg_dump backup holds a single dump file, not per-table JSON
    // files, so the count check is the isolated restore verification.
    problems.push(...(await verifyPgDumpBackup(dir, manifest)));
  } else {
    problems.push(...checkBackupCounts(dir, manifest));
  }
  if (problems.length > 0) {
    console.error(`Backup ${manifest.backup_id} FAILED verification:\n- ${problems.join("\n- ")}`);
    return 1;
  }
  console.log(`Backup ${manifest.backup_id} verified: ${manifest.files.length} files, status ${manifest.verification_status}, created ${manifest.created_utc}.`);
  return 0;
}

// Whole-archive encryption (Task 06C, point 3). The Drive copy must be
// opaque as a whole, not only file by file: the tarball of the backup
// directory is encrypted with AES-256-GCM using the current key, and the
// encrypted archive is what goes off-machine. The sidecar JSON records
// the inner and outer checksums so a downloaded copy can be checked
// without trusting the filename.
function cmdArchive({ backupId, outPath }) {
  const storeDir = defaultStoreDir();
  const backupDir = path.join(storeDir, backupId);
  const { manifest, error } = readManifest(backupDir);
  if (error) throw new Error(error);
  if (manifest.verification_status !== "verified") {
    throw new Error(`Refusing to archive backup ${backupId}: status is ${manifest.verification_status}, not verified.`);
  }
  const encryptionKey = loadKeyFromEnv();
  const out = outPath
    ? path.resolve(outPath)
    : path.join(os.homedir(), "backups", `theaifact-backup-${backupId}.tar.gz.enc`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmpTar = path.join(os.tmpdir(), `tif-live-archive-${process.pid}.tar.gz`);
  try {
    execFileSync("tar", ["-czf", tmpTar, "-C", storeDir, backupId], { stdio: "pipe" });
    const tarBytes = fs.readFileSync(tmpTar);
    const innerSha256 = sha256Buffer(tarBytes);
    const encBytes = encryptBuffer(tarBytes, encryptionKey);
    fs.writeFileSync(out, encBytes);
    const sidecar = {
      backup_id: backupId,
      created_utc: new Date().toISOString(),
      algorithm: "AES-256-GCM (whole archive)",
      key_fingerprint: keyFingerprint(encryptionKey),
      inner_tar_sha256: innerSha256,
      inner_tar_bytes: tarBytes.length,
      archive_sha256: sha256Buffer(encBytes),
      archive_bytes: encBytes.length,
      archive_file: path.basename(out),
      note: "The encryption key is NOT in this file or in the archive. Keep the key file safe. The key_fingerprint is the SHA-256 of the key bytes: it names which key decrypts this archive without recording the key value.",
    };
    fs.writeFileSync(`${out}.json`, JSON.stringify(sidecar, null, 1) + "\n", "utf8");
    console.log(`Encrypted archive written: ${out}`);
    console.log(`Archive SHA-256: ${sidecar.archive_sha256}`);
    console.log(`Inner tar SHA-256: ${sidecar.inner_tar_sha256}`);
    return { out, sidecar };
  } finally {
    try { fs.unlinkSync(tmpTar); } catch { /* already gone */ }
  }
}

// Verify an encrypted archive (Task 06C, point 3). Decrypts the archive
// in memory, checks the inner tarball checksum against the sidecar when
// one is present, extracts it, and verifies the backup inside (manifest
// and row counts). A pg_dump backup holds a single dump file, not
// per-table JSON files, so the per-table count check cannot run on it:
// for a pg_dump backup the extracted backup is verified with the
// stored-dump check (decrypt and hash the dump, check its listing)
// plus the full isolated restore verification, exactly as
// backup:verify does. With --keep-extracted the extracted directory is
// left in place and its path is printed, so a restore test can run
// against it with backup:restore-test --store=<dir>. Without it the
// extracted directory is removed after verification.
async function cmdVerifyArchive({ archivePath, backupId, keepExtracted }) {
  const archive = path.resolve(archivePath);
  if (!fs.existsSync(archive)) throw new Error(`Archive not found: ${archive}`);
  const encryptionKey = loadKeyFromEnv();
  const encBytes = fs.readFileSync(archive);
  let tarBytes;
  try {
    tarBytes = decryptBuffer(encBytes, encryptionKey);
  } catch (err) {
    throw new Error(`Cannot decrypt the archive (wrong key or corrupted archive): ${err.message}`);
  }
  const sidecarPath = `${archive}.json`;
  let sidecar = null;
  if (fs.existsSync(sidecarPath)) {
    sidecar = JSON.parse(fs.readFileSync(sidecarPath, "utf8"));
    if (sidecar.inner_tar_sha256 && sidecar.inner_tar_sha256 !== sha256Buffer(tarBytes)) {
      throw new Error("Inner tarball checksum does not match the sidecar: the archive is corrupted or the wrong file.");
    }
    if (sidecar.archive_sha256 && sidecar.archive_sha256 !== sha256Buffer(encBytes)) {
      throw new Error("Archive checksum does not match the sidecar: the archive is corrupted or the wrong file.");
    }
  }
  const id = backupId || (sidecar && sidecar.backup_id) || null;
  if (!id) throw new Error("Cannot determine the backup id: pass --backup=<id> or provide the sidecar JSON.");
  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), "tif-live-verify-archive-"));
  try {
    const tmpTar = path.join(extractDir, "archive.tar.gz");
    fs.writeFileSync(tmpTar, tarBytes);
    execFileSync("tar", ["-xzf", tmpTar, "-C", extractDir], { stdio: "pipe" });
    fs.unlinkSync(tmpTar);
    const backupDir = path.join(extractDir, id);
    const { manifest, error } = readManifest(backupDir);
    if (error) throw new Error(`Extracted backup has no readable manifest: ${error}`);
    const check = verifyManifest(backupDir, manifest);
    let problems = [...check.problems];
    if (manifest.database && manifest.database.export_method === "pg_dump") {
      // A pg_dump backup holds a single dump file, not per-table JSON
      // files, so the count check would fail with ENOENT on
      // database/tools.json. Verify the stored dump and restore it
      // into an isolated database instead (the same two checks
      // backup:verify runs for a pg_dump backup).
      problems.push(...verifyStoredDump({ dir: backupDir, manifest }));
      if (problems.length === 0) problems.push(...(await verifyPgDumpBackup(backupDir, manifest)));
    } else {
      problems.push(...checkBackupCounts(backupDir, manifest));
    }
    if (problems.length > 0) {
      throw new Error(`Extracted backup ${id} FAILED verification:\n- ${problems.join("\n- ")}`);
    }
    console.log(`Archive verified: backup ${id}, ${manifest.files.length} files, status ${manifest.verification_status}, completeness ${manifest.completeness || "unknown"}.`);
    if (keepExtracted) {
      console.log(`Extracted directory kept: ${backupDir}`);
      return { backupDir, manifest };
    }
    return { backupDir: null, manifest };
  } finally {
    if (!keepExtracted) {
      try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }
}

// Record an independent-storage verification (Task 06C, point 4). The
// operator does the four checks first (download the Drive copy, compare
// checksums, decrypt it, restore-test the downloaded copy) and then
// calls this to bind the pointer to the evidence. A failed upload never
// calls this, so a failed upload can never replace the previous verified
// Drive backup.
function cmdMarkDriveVerified({ backupId, driveFileId, archiveSha256, archivePath }) {
  const storeDir = defaultStoreDir();
  const backupDir = path.join(storeDir, backupId);
  const { manifest, error } = readManifest(backupDir);
  if (error) throw new Error(error);
  if (manifest.verification_status !== "verified") {
    throw new Error(`Refusing to mark backup ${backupId} as Drive-verified: status is ${manifest.verification_status}, not verified.`);
  }
  if (!driveFileId || !archiveSha256) {
    throw new Error("mark-drive-verified needs --drive-file=<fileId> and --archive-sha256=<hex>.");
  }
  if (archivePath) {
    const full = path.resolve(archivePath);
    if (!fs.existsSync(full)) throw new Error(`Archive not found: ${full}`);
    const actual = sha256File(full);
    if (actual !== archiveSha256.toLowerCase()) {
      throw new Error(`Archive checksum mismatch: expected ${archiveSha256}, got ${actual}.`);
    }
  }
  const record = {
    backup_id: backupId,
    verified_utc: new Date().toISOString(),
    drive_file_id: driveFileId,
    archive_sha256: archiveSha256.toLowerCase(),
    archive_name: `theaifact-backup-${backupId}.tar.gz.enc`,
    checks: ["download", "checksum", "decrypt", "restore-test"],
    note: "The four checks were performed by the operator before this pointer was written. A failed upload never writes it.",
  };
  writeLatestDriveVerified(storeDir, record);
  console.log(`Latest Drive-verified backup is now ${backupId} (Drive file ${driveFileId}).`);
  return record;
}

function cmdList() {
  const storeDir = defaultStoreDir();
  const pointer = readLatestVerified(storeDir);
  const completePointer = readLatestComplete(storeDir);
  const partialPointer = readLatestPartial(storeDir);
  const drivePointer = readLatestDriveVerified(storeDir);
  const entries = loadBackupManifests(storeDir);
  if (entries.length === 0) {
    console.log("No backups in the store.");
    return 0;
  }
  for (const { dir, manifest } of entries.sort((a, b) => (a.manifest.created_utc < b.manifest.created_utc ? 1 : -1))) {
    const size = manifest.files.reduce((sum, f) => sum + (f.bytes || 0), 0);
    const tools = manifest.database?.tables?.find((t) => t.table === "tools");
    const marks = [];
    if (pointer && pointer.backup_id === manifest.backup_id) marks.push("latest verified");
    if (completePointer && completePointer.backup_id === manifest.backup_id) marks.push("latest complete");
    if (partialPointer && partialPointer.backup_id === manifest.backup_id) marks.push("latest partial");
    if (drivePointer && drivePointer.backup_id === manifest.backup_id) marks.push("latest Drive-verified");
    const mark = marks.length > 0 ? ` [${marks.join(", ")}]` : "";
    console.log(
      `${manifest.backup_id}  ${manifest.created_utc}  ${manifest.verification_status}  ${manifest.completeness || "unknown"}  tools=${tools ? tools.rows : "?"}  ${(size / 1024).toFixed(0)} KB  mirror=${manifest.mirror?.verified ? "yes" : "no"}${mark}`
    );
    void dir;
  }
  return 0;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg.startsWith("--backup=")) opts.backup = arg.slice("--backup=".length);
    else if (arg === "--backup") opts.backup = rest[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--store=")) opts.store = arg.slice("--store=".length);
    else if (arg === "--store") opts.store = rest[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--evidence=")) opts.evidence = arg.slice("--evidence=".length);
    else if (arg === "--evidence") opts.evidence = rest[i + 1] ?? null, i += 1;
    else if (arg === "--latest") opts.latest = true;
    else if (arg.startsWith("--private-snapshot=")) opts.privateSnapshot = arg.slice("--private-snapshot=".length);
    else if (arg === "--private-snapshot") opts.privateSnapshot = rest[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--archive=")) opts.archive = arg.slice("--archive=".length);
    else if (arg === "--archive") opts.archive = rest[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--out=")) opts.out = arg.slice("--out=".length);
    else if (arg === "--out") opts.out = rest[i + 1] ?? null, i += 1;
    else if (arg === "--keep-extracted") opts.keepExtracted = true;
    else if (arg.startsWith("--drive-file=")) opts.driveFile = arg.slice("--drive-file=".length);
    else if (arg === "--drive-file") opts.driveFile = rest[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--archive-sha256=")) opts.archiveSha256 = arg.slice("--archive-sha256=".length);
    else if (arg === "--archive-sha256") opts.archiveSha256 = rest[i + 1] ?? null, i += 1;
    else if (arg === "--allow-missing-private") opts.allowMissingPrivate = true;
    else if (arg === "--pg-dump") opts.pgDump = true;
    else if (arg.startsWith("--pgpassfile=")) opts.pgpassfile = arg.slice("--pgpassfile=".length);
    else if (arg === "--pgpassfile") opts.pgpassfile = rest[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--pooler-host=")) opts.poolerHost = arg.slice("--pooler-host=".length);
    else if (arg === "--pooler-host") opts.poolerHost = rest[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--from=")) opts.from = arg.slice("--from=".length);
    else if (arg === "--from") opts.from = rest[i + 1] ?? null, i += 1;
    else if (arg === "--encrypt") opts.encrypt = true;
    else if (arg === "--no-encrypt") opts.noEncrypt = true;
    else if (arg === "--no-prune") opts.noPrune = true;
    else if (arg === "--no-mirror") opts.noMirror = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      return 0;
    } else throw Object.assign(new Error(`Unknown argument: ${arg}`), { code: "USAGE" });
  }
  try {
    switch (command) {
      case "create": {
        // Encryption is the default since Task 06B; --no-encrypt opts out
        // explicitly and the manifest records the reason. --encrypt is
        // accepted for backward compatibility and changes nothing.
        if (opts.pgDump) {
          await cmdCreatePgDump({
            encrypt: !opts.noEncrypt,
            prune: !opts.noPrune,
            mirror: !opts.noMirror,
            privateSnapshotPath: opts.privateSnapshot || null,
            pgpassFile: opts.pgpassfile || null,
            poolerHost: opts.poolerHost || null,
          });
        } else {
          await cmdCreate({
            encrypt: !opts.noEncrypt,
            prune: !opts.noPrune,
            mirror: !opts.noMirror,
            privateSnapshotPath: opts.privateSnapshot || null,
            allowMissingPrivate: !!opts.allowMissingPrivate,
          });
        }
        return 0;
      }
      case "build-pgpass": {
        cmdBuildPgpass({ from: opts.from || null, pgpassFile: opts.pgpassfile || null, poolerHost: opts.poolerHost || null });
        return 0;
      }
      case "verify":
        return await cmdVerify({ backupId: opts.backup, latest: !!opts.latest });
      case "archive": {
        if (!opts.backup) throw Object.assign(new Error("backup:archive needs --backup=<id>."), { code: "USAGE" });
        cmdArchive({ backupId: opts.backup, outPath: opts.out || null });
        return 0;
      }
      case "verify-archive": {
        if (!opts.archive) throw Object.assign(new Error("backup:verify-archive needs --archive=<path>."), { code: "USAGE" });
        await cmdVerifyArchive({ archivePath: opts.archive, backupId: opts.backup || null, keepExtracted: !!opts.keepExtracted });
        return 0;
      }
      case "mark-drive-verified": {
        if (!opts.backup) throw Object.assign(new Error("backup:mark-drive-verified needs --backup=<id>."), { code: "USAGE" });
        cmdMarkDriveVerified({ backupId: opts.backup, driveFileId: opts.driveFile || null, archiveSha256: opts.archiveSha256 || null, archivePath: opts.archive || null });
        return 0;
      }
      case "list":
        return cmdList();
      case "prune": {
        const storeDir = defaultStoreDir();
        // Retention never deletes the latest complete backup, the
        // latest verified Drive backup (Task 06C, point 4), or any id
        // in the persistent protected-recovery-points file (Task 08,
        // Stage 1, Correction 5). A malformed protection file throws
        // here, so prune removes nothing instead of pruning without it.
        const protect = buildProtectList(storeDir);
        if (protect.length > 0) console.log(`Protected from retention: ${protect.join(", ")}.`);
        const result = runPrune(storeDir, !!opts.dryRun, { protect });
        console.log(`Retention plan: keep ${result.kept.length}, ${opts.dryRun ? "would remove" : "removed"} ${result.removed.length}.`);
        for (const id of result.removed) console.log(`  ${opts.dryRun ? "would remove" : "removed"} ${id}`);
        return 0;
      }
      case "restore-test": {
        if (!opts.backup) throw Object.assign(new Error("backup:restore-test needs --backup=<id>."), { code: "USAGE" });
        // Forward --store and --evidence to the restore-test script
        // (Task 06C: the old code dropped them, so a restore test
        // against an extracted archive always used the default store).
        const childArgs = [path.join(ROOT, "scripts", "backup-restore-test.mjs"), "--backup", opts.backup];
        if (opts.store) childArgs.push("--store", opts.store);
        if (opts.evidence) childArgs.push("--evidence", opts.evidence);
        const child = spawnSync(process.execPath, childArgs, { stdio: "inherit" });
        return child.status ?? 1;
      }
      default:
        console.log(USAGE);
        return 2;
    }
  } catch (err) {
    if (err && err.code === "USAGE") {
      console.error(err.message);
      console.log(USAGE);
      return 2;
    }
    console.error(`Error: ${err.message}`);
    return 1;
  }
}

const exitCode = await main();
process.exit(exitCode);
