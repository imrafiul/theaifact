// Generate a restorable SQL file from a verified backup.
// This is the file the owner uses to rebuild the application database in
// a FRESH Supabase project (or an empty database). It is generated from
// the verified backup, never by hand, and it must never be run against
// the production database: it truncates the five tables first.
//
// Usage: node scripts/backup-restore-sql.mjs --backup=<id> [--store=<dir>] [--out=<path>]
// Default output: the Task 06 evidence directory, restore-<id>.sql

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readManifest, verifyManifest } from "./backup-lib/manifest.mjs";
import { decryptBuffer, loadKeyFromEnv } from "./backup-lib/crypto.mjs";
import { defaultStoreDir } from "./backup-lib/store.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--backup=")) opts.backup = arg.slice("--backup=".length);
    else if (arg === "--backup") opts.backup = argv[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--store=")) opts.store = arg.slice("--store=".length);
    else if (arg === "--store") opts.store = argv[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--out=")) opts.out = arg.slice("--out=".length);
    else if (arg === "--out") opts.out = argv[i + 1] ?? null, i += 1;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!opts.backup) throw new Error("Usage: node scripts/backup-restore-sql.mjs --backup=<id> [--out=<path>]");
  return opts;
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Non-finite number in backup data: ${value}`);
    return String(value);
  }
  if (typeof value === "string") return `'${value.replace(/'/g, "''")}'`;
  throw new Error(`Unsupported value type in backup data: ${typeof value}`);
}

function jsonLiteral(value) {
  return `${sqlLiteral(JSON.stringify(value ?? []))}::jsonb`;
}

const TOOL_COLUMNS = [
  "slug", "name", "category", "vendor", "website", "tagline", "free_detail",
  "free_short", "paid_label", "paid_num", "comm_status", "comm_label",
  "card_required", "has_free", "catch_text", "best_for", "official_url",
  "logo_url", "free_pros", "free_cons", "paid_pros", "paid_cons",
  "use_cases", "alternatives", "updates", "added_at", "last_checked",
  "created_at", "updated_at",
];
const TOOL_JSON_COLUMNS = new Set(["free_pros", "free_cons", "paid_pros", "paid_cons", "use_cases", "alternatives", "updates"]);

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const storeDir = opts.store ? path.resolve(opts.store) : defaultStoreDir();
  const backupDir = path.join(storeDir, opts.backup);
  const { manifest, error } = readManifest(backupDir);
  if (error) throw new Error(error);
  const check = verifyManifest(backupDir, manifest);
  if (!check.ok) {
    throw new Error(`Refusing to generate restore SQL from a backup that fails verification: ${check.problems.join("; ")}`);
  }
  const dbDir = path.join(backupDir, "database");
  // Encrypted database files are decrypted in memory. No plaintext copy
  // is written to disk. Without a key an encrypted backup cannot produce
  // restore SQL and the run fails.
  let encryptionKey = null;
  let keyTried = false;
  const readDbFile = (name) => {
    const plain = path.join(dbDir, name);
    const enc = `${plain}.enc`;
    if (fs.existsSync(enc)) {
      if (!keyTried) {
        keyTried = true;
        try {
          encryptionKey = loadKeyFromEnv();
        } catch (err) {
          throw new Error(`Cannot generate restore SQL from an encrypted backup without a key: ${err.message}`);
        }
      }
      return JSON.parse(decryptBuffer(fs.readFileSync(enc), encryptionKey).toString("utf8"));
    }
    return JSON.parse(fs.readFileSync(plain, "utf8"));
  };
  const tools = readDbFile("tools.json");
  const priceChanges = readDbFile("price_changes.json");
  const siteSettings = readDbFile("site_settings.json");
  const subscribers = readDbFile("newsletter_subscribers.json");
  const submissions = readDbFile("submissions.json");
  const subscriberRows = Array.isArray(subscribers.rows) ? subscribers.rows : [];
  const submissionRows = Array.isArray(submissions.rows) ? submissions.rows : [];
  const schemaSql = fs.readFileSync(path.join(dbDir, "schema.sql"), "utf8");

  const out = [];
  out.push(`-- Restore SQL generated from backup ${manifest.backup_id} (${manifest.created_utc}).`);
  out.push("-- Run ONLY in a fresh Supabase project or an empty database.");
  out.push("-- It truncates the five application tables first. NEVER run this");
  out.push("-- against the production database.");
  out.push("-- SAFE HANDLING: this file holds complete database content in");
  out.push("-- plaintext, including any subscriber rows. Treat it as");
  out.push("-- sensitive: keep it in the protected backup directory, never");
  out.push("-- in an evidence directory, never in git, never in a backup");
  out.push("-- archive. Delete it after use, or store it encrypted.");
  out.push("-- The schema section below recreates the tables, RLS policies,");
  out.push("-- and grants exactly as backed up. Auth accounts are NOT in");
  out.push("-- this file: table exports cannot restore them.");
  out.push("");
  out.push("BEGIN;");
  out.push("");
  out.push("-- Schema, policies, and grants (from database/schema.sql).");
  out.push(schemaSql.trim());
  out.push("");
  out.push("-- Empty the tables before loading (fresh database: these are no-ops).");
  out.push("TRUNCATE public.price_changes, public.newsletter_subscribers, public.submissions, public.site_settings, public.tools RESTART IDENTITY CASCADE;");
  out.push("");
  out.push(`-- tools: ${tools.length} rows.`);
  for (const row of tools) {
    const values = TOOL_COLUMNS.map((col) => {
      if (TOOL_JSON_COLUMNS.has(col)) return jsonLiteral(row[col]);
      return sqlLiteral(row[col]);
    });
    out.push(`INSERT INTO public.tools (${TOOL_COLUMNS.join(", ")}) VALUES (${values.join(", ")});`);
  }
  out.push("");
  out.push(`-- price_changes: ${priceChanges.length} rows.`);
  for (const row of priceChanges) {
    out.push(
      `INSERT INTO public.price_changes (id, tool_slug, change_text, change_date, created_at) OVERRIDING SYSTEM VALUE VALUES (${sqlLiteral(row.id)}, ${sqlLiteral(row.tool_slug)}, ${sqlLiteral(row.change_text)}, ${sqlLiteral(row.change_date)}, ${sqlLiteral(row.created_at)});`
    );
  }
  out.push("");
  out.push(`-- site_settings: ${(siteSettings.rows || []).length} rows.`);
  for (const row of siteSettings.rows || []) {
    out.push(`INSERT INTO public.site_settings (key, value) VALUES (${sqlLiteral(row.key)}, ${sqlLiteral(row.value)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`);
  }
  out.push("");
  out.push(`-- newsletter_subscribers: ${subscriberRows.length} rows.`);
  for (const row of subscriberRows) {
    out.push(
      `INSERT INTO public.newsletter_subscribers (id, email, source, created_at) OVERRIDING SYSTEM VALUE VALUES (${sqlLiteral(row.id)}, ${sqlLiteral(row.email)}, ${sqlLiteral(row.source)}, ${sqlLiteral(row.created_at)}) ON CONFLICT (email) DO NOTHING;`
    );
  }
  out.push("");
  out.push(`-- submissions: ${submissionRows.length} rows.`);
  for (const row of submissionRows) {
    out.push(
      `INSERT INTO public.submissions (id, name, url, category, notes, status, reason, created_at) OVERRIDING SYSTEM VALUE VALUES (${sqlLiteral(row.id)}, ${sqlLiteral(row.name)}, ${sqlLiteral(row.url)}, ${sqlLiteral(row.category)}, ${sqlLiteral(row.notes)}, ${sqlLiteral(row.status)}, ${sqlLiteral(row.reason)}, ${sqlLiteral(row.created_at)});`
    );
  }
  out.push("");
  // Point the identity sequences at the recorded live states. The backup
  // manifest carries the live last_value for each sequence (from the
  // private snapshot), which can sit ahead of MAX(id) when rows were
  // inserted and later deleted or rolled back. Using the recorded value
  // reproduces the exact live sequence position; a backup without
  // recorded sequences falls back to MAX(id).
  const recordedSequences =
    manifest.database && manifest.database.private_snapshot && manifest.database.private_snapshot.sequences && typeof manifest.database.private_snapshot.sequences === "object"
      ? manifest.database.private_snapshot.sequences
      : null;
  const recordedSeq = (name) => {
    const v = recordedSequences ? recordedSequences[name] : undefined;
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  out.push("-- Point the identity sequences at the recorded live states.");
  const pcSeq = recordedSeq("price_changes_id_seq");
  if (pcSeq !== null) out.push(`SELECT setval('public.price_changes_id_seq', ${pcSeq});`);
  else out.push("SELECT setval(pg_get_serial_sequence('public.price_changes', 'id'), (SELECT MAX(id) FROM public.price_changes));");
  const nsSeq = recordedSeq("newsletter_subscribers_id_seq");
  if (nsSeq !== null) out.push(`SELECT setval('public.newsletter_subscribers_id_seq', ${nsSeq});`);
  else if (subscriberRows.length > 0) {
    out.push("SELECT setval(pg_get_serial_sequence('public.newsletter_subscribers', 'id'), (SELECT MAX(id) FROM public.newsletter_subscribers));");
  }
  const subSeq = recordedSeq("submissions_id_seq");
  if (subSeq !== null) out.push(`SELECT setval('public.submissions_id_seq', ${subSeq});`);
  else if (submissionRows.length > 0) {
    out.push("SELECT setval(pg_get_serial_sequence('public.submissions', 'id'), (SELECT MAX(id) FROM public.submissions));");
  }
  out.push("COMMIT;");
  out.push("");
  out.push("-- Verify after running:");
  out.push("-- select 'tools', count(*) from public.tools union all");
  out.push("-- select 'price_changes', count(*) from public.price_changes union all");
  out.push("-- select 'newsletter_subscribers', count(*) from public.newsletter_subscribers union all");
  out.push("-- select 'submissions', count(*) from public.submissions union all");
  out.push("-- select 'site_settings', count(*) from public.site_settings;");
  out.push(`-- Expected: tools ${tools.length}, price_changes ${priceChanges.length}, newsletter_subscribers ${subscriberRows.length}, submissions ${submissionRows.length}, site_settings ${(siteSettings.rows || []).length}.`);

  const outPath =
    opts.out ||
    path.join(
      os.homedir(),
      "workspace",
      "goals",
      "ai-tools-facts-directory",
      "hidden_files",
      "backups",
      "protected",
      `restore-${manifest.backup_id}.sql`
    );
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, out.join("\n") + "\n", "utf8");
  console.log(`Restore SQL written: ${outPath}`);
  console.log(`tools ${tools.length}, price_changes ${priceChanges.length}, newsletter_subscribers ${subscriberRows.length}, submissions ${submissionRows.length}, site_settings ${(siteSettings.rows || []).length}.`);
  return 0;
}

let code = 0;
try {
  code = main();
} catch (err) {
  console.error(`Error: ${err.message}`);
  code = 1;
}
process.exit(code);
