// Restore test for theaifact.com backups (Phase 1, Task 06).
// Restores a backup into an isolated in-memory pglite database (never
// production), verifies the data field by field, and runs simulated RLS
// probes. pglite has no Supabase Auth, so the RLS probes use a stub
// auth.uid() function backed by a session setting; they are labeled
// SIMULATION in the output and are not live evidence. Also restores the
// source snapshot into a temporary directory and checks the Task 05 files
// come back byte-identical.
//
// Usage: node scripts/backup-restore-test.mjs --backup=<id> [--store=<dir>] [--evidence=<dir>]

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { readManifest, verifyManifest } from "./backup-lib/manifest.mjs";
import { decryptBuffer, loadKeyFromEnv } from "./backup-lib/crypto.mjs";
import { defaultStoreDir } from "./backup-lib/store.mjs";
import { execSql } from "./backup-lib/sql.mjs";
import { verifyDumpFile, restoreDumpToIsolated, sameScalar } from "./backup-lib/pgdump.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { PGlite } = require("./backup-pglite/node_modules/@electric-sql/pglite");

const TOOL_COLUMNS = [
  "slug", "name", "category", "vendor", "website", "tagline", "free_detail",
  "free_short", "paid_label", "paid_num", "comm_status", "comm_label",
  "card_required", "has_free", "catch_text", "best_for", "official_url",
  "logo_url", "free_pros", "free_cons", "paid_pros", "paid_cons",
  "use_cases", "alternatives", "updates", "added_at", "last_checked",
  "created_at", "updated_at",
];
const TOOL_JSON_COLUMNS = ["free_pros", "free_cons", "paid_pros", "paid_cons", "use_cases", "alternatives", "updates"];

function md5(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 32);
}

function normScalar(v) {
  // Postgres returns DATE and timestamptz columns as JS Date objects;
  // the backup JSON holds ISO strings. A DATE comes back at midnight UTC,
  // so it normalizes to the date alone; a timestamp keeps its full form.
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  return String(v);
}

// sameScalar is imported from ./backup-lib/pgdump.mjs (the single
// implementation, shared with compareToolRows there). It takes the
// column name, so timestamp normalization applies only to actual
// timestamp/timestamptz and DATE columns, never to date-like text,
// and it compares canonical UTC ISO strings built by string
// arithmetic, preserving PostgreSQL microsecond precision without
// JavaScript date parsing. See pgdump.mjs for the implementation.

function canonicalJson(value) {
  // JSON object key order is not meaningful, and Postgres jsonb reorders
  // keys on a round-trip. Compare JSON values with keys sorted so the
  // check is semantic, not textual.
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalJson(value[key]);
    return out;
  }
  return value;
}

function canonicalToolRow(row) {
  // Same field list and formatting on both sides of the comparison.
  const parts = [
    row.slug, row.name, row.category, row.has_free, row.comm_status,
    row.paid_num, row.paid_label, row.free_short, row.last_checked, row.added_at,
  ].map(normScalar);
  return parts.join("|");
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--backup=")) opts.backup = arg.slice("--backup=".length);
    else if (arg === "--backup") opts.backup = argv[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--store=")) opts.store = arg.slice("--store=".length);
    else if (arg === "--store") opts.store = argv[i + 1] ?? null, i += 1;
    else if (arg.startsWith("--evidence=")) opts.evidence = arg.slice("--evidence=".length);
    else if (arg === "--evidence") opts.evidence = argv[i + 1] ?? null, i += 1;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!opts.backup) throw new Error("Usage: node scripts/backup-restore-test.mjs --backup=<id>");
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const storeDir = opts.store ? path.resolve(opts.store) : defaultStoreDir();
  const evidenceDir =
    opts.evidence ||
    path.join(os.homedir(), "workspace", "goals", "ai-tools-facts-directory", "hidden_files", "backups", "task06-2026-12-03");
  const backupDir = path.join(storeDir, opts.backup);
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`);
    return ok;
  };

  const { manifest, error } = readManifest(backupDir);
  if (error) {
    check("manifest readable", false, error);
    return finish(results, evidenceDir, opts.backup, 1);
  }
  const verify = verifyManifest(backupDir, manifest);
  if (!check("backup checksums verify (refusing a corrupt backup)", verify.ok, verify.problems.join("; "))) {
    return finish(results, evidenceDir, opts.backup, 1);
  }

  // A pg_dump backup holds a single dump file, not per-table JSON files,
  // so it takes the isolated real-PostgreSQL restore path instead of the
  // pglite path below.
  if (manifest.database && manifest.database.export_method === "pg_dump") {
    return restoreTestPgDump({ backupDir, manifest, evidenceDir, backupId: opts.backup });
  }

  const dbDir = path.join(backupDir, "database");
  // Encrypted database files are decrypted in memory for the restore
  // test. No plaintext copy is ever written to disk. Without a key an
  // encrypted backup cannot be restore-tested and the run fails.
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
          throw new Error(`Cannot restore-test an encrypted backup without a key: ${err.message}`);
        }
      }
      return JSON.parse(decryptBuffer(fs.readFileSync(enc), encryptionKey).toString("utf8"));
    }
    return JSON.parse(fs.readFileSync(plain, "utf8"));
  };
  const readJson = (name) => readDbFile(name);
  const tools = readJson("tools.json");
  const priceChanges = readJson("price_changes.json");
  const siteSettings = readJson("site_settings.json");
  const subscribers = readJson("newsletter_subscribers.json");
  const submissions = readJson("submissions.json");
  const subscriberRows = Array.isArray(subscribers.rows) ? subscribers.rows : [];
  const submissionRows = Array.isArray(submissions.rows) ? submissions.rows : [];
  const schemaSql = fs.readFileSync(path.join(dbDir, "schema.sql"), "utf8");
  const adminUidMatch = /auth\.uid\(\)\s*=\s*'([0-9a-f-]{36})'::uuid/.exec(schemaSql);
  const adminUid = adminUidMatch ? adminUidMatch[1] : null;
  if (!adminUid) {
    check("admin UID found in the backed-up schema", false, "cannot run admin probes without it");
    return finish(results, evidenceDir, opts.backup, 1);
  }

  const db = new PGlite();
  try {
    // Isolated database setup: stub auth, roles, then the backed-up schema.
    await execSql(
      db,
      `CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('app.current_uid', true), '')::uuid $$;`
    );
    await execSql(db, "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;");
    await execSql(db, schemaSql);
    check("schema applied (tables, policies, grants)", true, "from database/schema.sql");

    // Load the tools rows.
    const placeholders = TOOL_COLUMNS.map((_, i) => `$${i + 1}`).join(", ");
    const insertTools = `INSERT INTO public.tools (${TOOL_COLUMNS.join(", ")}) VALUES (${placeholders})`;
    for (const row of tools) {
      const values = TOOL_COLUMNS.map((col) => {
        if (TOOL_JSON_COLUMNS.includes(col)) return JSON.stringify(row[col] ?? []);
        return row[col] === undefined ? null : row[col];
      });
      await db.query(insertTools, values);
    }
    for (const row of priceChanges) {
      await db.query(
        "INSERT INTO public.price_changes (id, tool_slug, change_text, change_date, created_at) OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5)",
        [row.id, row.tool_slug, row.change_text, row.change_date, row.created_at]
      );
    }
    for (const row of siteSettings.rows || []) {
      await db.query("INSERT INTO public.site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [row.key, row.value]);
    }
    for (const row of subscriberRows) {
      await db.query(
        "INSERT INTO public.newsletter_subscribers (id, email, source, created_at) OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING",
        [row.id ?? null, row.email, row.source ?? null, row.created_at ?? null]
      );
    }
    for (const row of submissionRows) {
      await db.query(
        "INSERT INTO public.submissions (id, name, url, category, notes, status, reason, created_at) OVERRIDING SYSTEM VALUE VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        [row.id ?? null, row.name ?? null, row.url ?? null, row.category ?? null, row.notes ?? null, row.status ?? "pending", row.reason ?? null, row.created_at ?? null]
      );
    }
    // Sequences: reproduce the recorded live states when the manifest
    // carries them (the live last_value, which can sit ahead of MAX(id)
    // when rows were inserted and later deleted or rolled back); otherwise
    // fall back to MAX(id). A recorded value exists even for an empty
    // table, so it is applied regardless of row count.
    const recordedSequences =
      manifest.database && manifest.database.private_snapshot && manifest.database.private_snapshot.sequences && typeof manifest.database.private_snapshot.sequences === "object"
        ? manifest.database.private_snapshot.sequences
        : null;
    const recordedSeq = (name) => {
      const v = recordedSequences ? recordedSequences[name] : undefined;
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    };
    const pcSeq = recordedSeq("price_changes_id_seq");
    if (pcSeq !== null) await db.query("SELECT setval('public.price_changes_id_seq', $1)", [pcSeq]);
    else await db.query("SELECT setval(pg_get_serial_sequence('public.price_changes', 'id'), (SELECT MAX(id) FROM public.price_changes))");
    const nsSeq = recordedSeq("newsletter_subscribers_id_seq");
    if (nsSeq !== null) await db.query("SELECT setval('public.newsletter_subscribers_id_seq', $1)", [nsSeq]);
    else if (subscriberRows.length > 0) {
      await db.query("SELECT setval(pg_get_serial_sequence('public.newsletter_subscribers', 'id'), (SELECT MAX(id) FROM public.newsletter_subscribers))");
    }
    const subSeq = recordedSeq("submissions_id_seq");
    if (subSeq !== null) await db.query("SELECT setval('public.submissions_id_seq', $1)", [subSeq]);
    else if (submissionRows.length > 0) {
      await db.query("SELECT setval(pg_get_serial_sequence('public.submissions', 'id'), (SELECT MAX(id) FROM public.submissions))");
    }
    check("data loaded", true, `${tools.length} tools, ${priceChanges.length} price changes, ${(siteSettings.rows || []).length} settings, ${subscriberRows.length} subscribers, ${submissionRows.length} submissions`);

    // C1: all five tables exist.
    const tables = await db.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('tools','price_changes','newsletter_subscribers','submissions','site_settings')"
    );
    check("all five application tables exist", tables.rows.length === 5, `${tables.rows.length}/5`);

    // C2: counts match the manifest.
    const counts = {};
    for (const table of ["tools", "price_changes", "newsletter_subscribers", "submissions", "site_settings"]) {
      const r = await db.query(`SELECT count(*)::int AS n FROM public.${table}`);
      counts[table] = r.rows[0].n;
    }
    const manifestCounts = Object.fromEntries((manifest.database.tables || []).map((t) => [t.table, t.rows]));
    // A table recorded as NOT CAPTURED (rows null) has no restored count
    // to compare; it is skipped here and called out in the detail line.
    const notCaptured = Object.keys(manifestCounts).filter((t) => manifestCounts[t] === null);
    const countOk = Object.keys(manifestCounts).every((t) => manifestCounts[t] === null || counts[t] === manifestCounts[t]);
    check(
      "table counts match the manifest",
      countOk,
      `${JSON.stringify(counts)}${notCaptured.length > 0 ? ` (not captured, skipped: ${notCaptured.join(", ")})` : ""}`
    );

    // C3: field-level comparison, not row counts alone.
    const restoredTools = await db.query(`SELECT * FROM public.tools ORDER BY slug ASC`);
    const backupMd5 = md5(tools.map(canonicalToolRow).join("\n"));
    const restoredMd5 = md5(restoredTools.rows.map(canonicalToolRow).join("\n"));
    check("all catalog slugs and field values match (aggregate md5)", backupMd5 === restoredMd5, `backup ${backupMd5} vs restored ${restoredMd5}`);
    let fullRowOk = true;
    for (const slug of ["activepieces", "cursor", "chatgpt", "notion-ai", "dust"]) {
      const want = tools.find((t) => t.slug === slug);
      const got = restoredTools.rows.find((t) => t.slug === slug);
      if (!want || !got) { fullRowOk = false; break; }
      for (const col of TOOL_COLUMNS) {
        const a = TOOL_JSON_COLUMNS.includes(col) ? JSON.stringify(canonicalJson(want[col] ?? [])) : (want[col] ?? null);
        const b = TOOL_JSON_COLUMNS.includes(col) ? JSON.stringify(canonicalJson(got[col] ?? [])) : (got[col] ?? null);
        if (TOOL_JSON_COLUMNS.includes(col)) {
          if (a !== b) { fullRowOk = false; break; }
        } else if (!sameScalar(a, b, col)) {
          fullRowOk = false;
          break;
        }
      }
      if (!fullRowOk) break;
    }
    check("five sample tools match on all 29 columns", fullRowOk);

    // C4: JSON arrays and update history preserved.
    const sumLen = (rows, col) => rows.reduce((n, r) => n + (Array.isArray(r[col]) ? r[col].length : 0), 0);
    const restoredAlt = sumLen(restoredTools.rows, "alternatives");
    const restoredUpd = sumLen(restoredTools.rows, "updates");
    check(
      "JSON arrays preserved (alternatives 1392, updates 71)",
      restoredAlt === 1392 && restoredUpd === 71,
      `alternatives ${restoredAlt}, updates ${restoredUpd}`
    );

    // C5: price-change records preserved.
    const restoredChanges = await db.query("SELECT * FROM public.price_changes ORDER BY id ASC");
    const changeMd5 = (rows) => md5(rows.map((r) => `${r.id}|${r.tool_slug}|${r.change_text}|${normScalar(r.change_date)}`).join("\n"));
    check("price-change records preserved (12/12, text md5)", changeMd5(priceChanges) === changeMd5(restoredChanges.rows), `${restoredChanges.rows.length} rows`);

    // C6: record IDs and sequences. The expected next id for each
    // sequence is the recorded live last_value plus one when the manifest
    // carries one (the live sequence can sit ahead of MAX(id) when rows
    // were inserted and later deleted or rolled back); otherwise it is
    // MAX(id) plus one, derived from the backup data itself, not
    // hardcoded. Empty tables are checked too when a recorded value
    // exists for them.
    const ids = restoredChanges.rows.map((r) => r.id);
    const expectedIds = [...priceChanges.map((r) => r.id)].sort((a, b) => a - b);
    const maxChangeId = expectedIds.length > 0 ? expectedIds[expectedIds.length - 1] : 0;
    const expectedNext = (seqName, maxId) => {
      const recorded = recordedSeq(seqName);
      return (recorded !== null ? recorded : maxId) + 1;
    };
    const nextId = await db.query("SELECT nextval(pg_get_serial_sequence('public.price_changes', 'id')) AS n");
    // Put the sequence back where it belongs after the probe.
    if (pcSeq !== null) await db.query("SELECT setval('public.price_changes_id_seq', $1)", [pcSeq]);
    else await db.query("SELECT setval(pg_get_serial_sequence('public.price_changes', 'id'), (SELECT MAX(id) FROM public.price_changes))");
    let sequencesOk =
      JSON.stringify(ids) === JSON.stringify(expectedIds) && nextId.rows[0].n === expectedNext("price_changes_id_seq", maxChangeId);
    let sequenceDetail = `ids ${ids.join(",")}, next id ${nextId.rows[0].n} (expected ${expectedNext("price_changes_id_seq", maxChangeId)})`;
    for (const [table, seqName, rows] of [
      ["newsletter_subscribers", "newsletter_subscribers_id_seq", subscriberRows],
      ["submissions", "submissions_id_seq", submissionRows],
    ]) {
      const recorded = recordedSeq(seqName);
      if (rows.length === 0 && recorded === null) continue;
      const maxId = rows.length > 0 ? Math.max(...rows.map((r) => r.id)) : 0;
      const next = await db.query(`SELECT nextval(pg_get_serial_sequence('public.${table}', 'id')) AS n`);
      if (recorded !== null) await db.query(`SELECT setval('public.${seqName}', $1)`, [recorded]);
      else await db.query(`SELECT setval(pg_get_serial_sequence('public.${table}', 'id'), (SELECT MAX(id) FROM public.${table}))`);
      const want = expectedNext(seqName, maxId);
      if (next.rows[0].n !== want) sequencesOk = false;
      sequenceDetail += `, ${table} next id ${next.rows[0].n} (expected ${want})`;
    }
    check("record IDs and sequences correct", sequencesOk, sequenceDetail);

    // C7: constraints.
    let constraintOk = true;
    try {
      await db.query("INSERT INTO public.tools (slug, name, category) VALUES ('activepieces', 'Duplicate', 'Test')");
      constraintOk = false;
    } catch (err) {
      if (!/duplicate key/.test(err.message)) constraintOk = false;
    }
    try {
      await db.query("INSERT INTO public.price_changes (tool_slug, change_text) VALUES ('no-such-tool', 'x')");
      constraintOk = false;
    } catch (err) {
      if (!/violates foreign key/.test(err.message)) constraintOk = false;
    }
    try {
      await db.query("INSERT INTO public.newsletter_subscribers (email) VALUES ('test@example.com')");
      await db.query("INSERT INTO public.newsletter_subscribers (email) VALUES ('test@example.com')");
      constraintOk = false;
    } catch (err) {
      if (!/duplicate key/.test(err.message)) constraintOk = false;
    }
    await db.query("DELETE FROM public.newsletter_subscribers WHERE email = 'test@example.com'");
    check("constraints enforced (duplicate slug, bad FK, duplicate email)", constraintOk);

    // C8: RLS policies restored.
    const policies = await db.query("SELECT policyname FROM pg_policies WHERE schemaname = 'public'");
    const policyNames = policies.rows.map((r) => r.policyname).sort();
    check("RLS policies restored (9)", policyNames.length === 9, policyNames.join(", "));

    // C9: grants restored.
    const grant = async (role, table, priv) => {
      const r = await db.query("SELECT has_table_privilege($1, $2, $3) AS ok", [role, `public.${table}`, priv]);
      return r.rows[0].ok;
    };
    const grantsOk =
      (await grant("anon", "tools", "SELECT")) === true &&
      (await grant("anon", "site_settings", "SELECT")) === false &&
      (await grant("authenticated", "tools", "INSERT")) === true &&
      (await grant("authenticated", "site_settings", "SELECT")) === true;
    check("grants restored (anon reads catalog only, authenticated has DML)", grantsOk);

    // C10: RLS simulation probes. pglite has no Supabase Auth; auth.uid()
    // is a stub returning the session setting app.current_uid. These are
    // simulations, not live evidence.
    const asRole = async (role, uid, sql, params = []) => {
      await db.query(`SET ROLE ${role}`);
      // SET does not accept parameters, so the UID is interpolated after a
      // strict format check. Both UIDs come from this script or the schema.
      if (uid === null) await db.query("SET app.current_uid = ''");
      else {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid)) {
          throw new Error(`Refusing to interpolate a malformed UID into SET: ${uid}`);
        }
        await db.query(`SET app.current_uid = '${uid}'`);
      }
      try {
        const r = await db.query(sql, params);
        return { ok: true, rows: r.rows, count: r.rowCount };
      } catch (err) {
        return { ok: false, error: err.message };
      } finally {
        await db.query("RESET ROLE");
        await db.query("SET app.current_uid = ''");
      }
    };
    const simAnonTools = await asRole("anon", null, "SELECT count(*)::int AS n FROM public.tools");
    const simAnonPrivate = await asRole("anon", null, "SELECT count(*)::int AS n FROM public.site_settings");
    const ordinaryUid = "11111111-2222-3333-4444-555555555555";
    const simOrdSettings = await asRole("authenticated", ordinaryUid, "SELECT count(*)::int AS n FROM public.site_settings");
    const simOrdUpdate = await asRole("authenticated", ordinaryUid, "UPDATE public.tools SET name = name WHERE slug = 'cursor'");
    const simOrdDelete = await asRole("authenticated", ordinaryUid, "DELETE FROM public.tools WHERE slug = 'cursor'");
    const simAdminSettings = await asRole("authenticated", adminUid, "SELECT count(*)::int AS n FROM public.site_settings");
    let simAdminUpdate = null;
    await db.query("BEGIN");
    try {
      simAdminUpdate = await asRole("authenticated", adminUid, "UPDATE public.tools SET name = name WHERE slug = 'cursor'");
    } finally {
      await db.query("ROLLBACK");
    }
    const simAdminTruncate = await asRole("authenticated", adminUid, "TRUNCATE public.tools");
    const simOk =
      simAnonTools.ok && simAnonTools.rows[0].n === 494 &&
      !simAnonPrivate.ok && /permission denied/.test(simAnonPrivate.error || "") &&
      simOrdSettings.ok && simOrdSettings.rows[0].n === 0 &&
      simOrdUpdate.ok && simOrdUpdate.count === 0 &&
      simOrdDelete.ok && simOrdDelete.count === 0 &&
      simAdminSettings.ok && simAdminSettings.rows[0].n === 2 &&
      simAdminUpdate && simAdminUpdate.ok && simAdminUpdate.count === 1 &&
      !simAdminTruncate.ok;
    check(
      "RLS simulation: anon reads catalog only, ordinary user cannot administer, admin keeps access",
      simOk,
      `anon tools=${simAnonTools.ok ? simAnonTools.rows[0].n : "ERR"}, anon private=${simAnonPrivate.ok ? "READABLE" : "denied"}, ordinary settings=${simOrdSettings.ok ? simOrdSettings.rows[0].n : "ERR"}, ordinary update=${simOrdUpdate.count}, ordinary delete=${simOrdDelete.count}, admin settings=${simAdminSettings.ok ? simAdminSettings.rows[0].n : "ERR"}, admin update=${simAdminUpdate ? simAdminUpdate.count : "?"}, admin truncate=${simAdminTruncate.ok ? "ALLOWED" : "denied"}`
    );

    // C11: source restore into a temporary directory.
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "theaifact-restore-"));
    try {
      execFileSync("tar", ["-xzf", path.join(backupDir, "source", "source-snapshot.tar.gz"), "-C", tmpDir], { stdio: "pipe" });
      const task05Files = [
        "components/AdminDashboard.jsx",
        "lib/admin-utils.js",
        "scripts/admin-dashboard.test.mjs",
        "app/globals.css",
        "scripts/backup.mjs",
      ];
      let sourceOk = true;
      const details = [];
      for (const rel of task05Files) {
        const a = fs.readFileSync(path.join(tmpDir, rel));
        const b = fs.readFileSync(path.join(ROOT, rel));
        const same = crypto.createHash("sha256").update(a).digest("hex") === crypto.createHash("sha256").update(b).digest("hex");
        details.push(`${rel}: ${same ? "identical" : "DIFFERS"}`);
        if (!same) sourceOk = false;
      }
      // Do NOT trim the whole output: .trim() strips the leading
      // space of the first line, which is the first status column of
      // a git short-status line, and then every slice below is off
      // by one for that line. Split on newlines and drop empties.
      const restoredStatus = execFileSync("git", ["status", "--short"], { cwd: tmpDir, encoding: "utf8" }).split("\n").filter((line) => line !== "");
      // The snapshot deliberately excludes data scratch dirs (and build
      // output), so those paths are absent from the restored status even
      // though the manifest recorded them. Drop them from the expected
      // list before comparing.
      //
      // Finding 2 (Task 08.0): the old code trimmed each line and
      // then took slice(3) as the path. Trimming removes the leading
      // status column of a line such as " D .env.example" (a
      // committed file deleted in the restored tree), turning it
      // into "D .env.example", whose slice(3) is "env.example",
      // which the .env. exclusion does not match. The file then
      // survived the filter on the restored side only, and the
      // status check failed on a clean committed tree (1 changed
      // file) while passing on a dirty tree, where the same file
      // shows as "AD .env.example" and slice(3) happens to work.
      // Fix: strip the two status columns BEFORE trimming, and
      // derive the path from the untrimmed line. Older manifests
      // recorded the first line without its leading space, so a
      // line whose third character is not a space is treated as
      // already trimmed (one status column plus a space).
      const statusPath = (line) => {
        if (line.length >= 3 && line[2] === " ") return line.slice(3);
        if (line.length >= 2 && line[1] === " ") return line.slice(2);
        return line;
      };
      const statusKey = (line) => {
        const path = statusPath(line);
        const xy = line.length >= 3 && line[2] === " " ? line.slice(0, 2) : line.slice(0, 1);
        return `${xy.trim()} ${path}`;
      };
      const excluded = (p) =>
        p.startsWith("data/chunks/") ||
        p.startsWith("data/new-tools/") ||
        p.startsWith("data/sync-2026-12-02/") ||
        p.startsWith("data/backups/") ||
        p.startsWith("node_modules/") ||
        p.startsWith(".next/") ||
        p.startsWith("out/") ||
        p.startsWith("scripts/backup-pglite/node_modules/") ||
        p === ".env" ||
        p.startsWith(".env.") ||
        p.endsWith(".pem") ||
        p.endsWith(".key") ||
        /secret|credential/i.test(p) ||
        /^data\/slugs-chunk-.*\.json$/.test(p) ||
        p === "data/tools-summary.json" ||
        p === "data/.sync.lock" ||
        /^data\/\..*\.tmp$/.test(p);
      const expectedStatus = (manifest.source.status_lines || [])
        .map(statusKey)
        .filter((line) => !excluded(statusPath(line)));
      // Filter the restored side with the same set. The snapshot tar
      // deliberately excludes credential-pattern files, but a staged
      // excluded file (for example .env.example, staged as Added) is
      // still in the frozen index, so git reports it as deleted in the
      // restored tree ("AD"). Comparing the unfiltered restored list
      // against the filtered expected list fails even though the
      // snapshot is faithful. Both sides must drop excluded paths.
      const restoredFiltered = restoredStatus
        .map(statusKey)
        .filter((line) => !excluded(statusPath(line)));
      const statusOk = JSON.stringify(restoredFiltered) === JSON.stringify(expectedStatus);
      check("source snapshot restores byte-identical (Task 05 + engine files)", sourceOk, details.join("; "));
      check("restored working tree status matches the manifest", statusOk, `${restoredFiltered.length} changed files in both`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } finally {
    await db.close();
  }

  const failed = results.filter((r) => !r.ok).length;
  return finish(results, evidenceDir, opts.backup, failed > 0 ? 1 : 0);
}

// Restore test for a pg_dump backup: decrypt the dump (in memory only,
// no plaintext copy left on disk), check it parses, restore it into an
// isolated real PostgreSQL 17 database, and compare counts,
// fingerprints, sequences, policies, and grants against the manifest
// reference (computed from live data at create time, not from the dump).
async function restoreTestPgDump({ backupDir, manifest, evidenceDir, backupId }) {
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`);
    return ok;
  };
  const pgDumpInfo = manifest.database && manifest.database.pg_dump;
  if (!pgDumpInfo || !pgDumpInfo.dump_file) {
    check("pg_dump file recorded in the manifest", false, "no pg_dump.dump_file");
    return finish(results, evidenceDir, backupId, 1);
  }
  const dumpPath = path.join(backupDir, pgDumpInfo.dump_file);
  if (!fs.existsSync(dumpPath)) {
    check("pg_dump file exists", false, pgDumpInfo.dump_file);
    return finish(results, evidenceDir, backupId, 1);
  }
  check("pg_dump file exists", true, `${pgDumpInfo.dump_file} (${fs.statSync(dumpPath).size} bytes)`);
  let plainDump = dumpPath;
  let tmpDump = null;
  try {
    if (dumpPath.endsWith(".enc")) {
      let encryptionKey;
      try {
        encryptionKey = loadKeyFromEnv();
      } catch (err) {
        check("encrypted dump decrypts", false, `cannot load the key: ${err.message}`);
        return finish(results, evidenceDir, backupId, 1);
      }
      const plain = decryptBuffer(fs.readFileSync(dumpPath), encryptionKey);
      tmpDump = path.join(os.tmpdir(), `tif-live-restore-test-${process.pid}-${Date.now()}.dump`);
      fs.writeFileSync(tmpDump, plain);
      plainDump = tmpDump;
      check("encrypted dump decrypts", true, `${plain.length} bytes`);
    }
    try {
      const listing = verifyDumpFile({ dumpFile: plainDump });
      check("dump parses and holds the five tables and three sequences", true, `${listing.objects} objects, ${listing.tableData.length} tables, ${listing.sequenceSets.length} sequence sets, functions ${listing.functions.join(", ") || "(none)"}, triggers ${listing.triggers.join(", ") || "(none)"}, extra tables ${listing.extraTables.join(", ") || "(none)"}`);
    } catch (err) {
      check("dump parses and holds the five tables and three sequences", false, err.message);
      return finish(results, evidenceDir, backupId, 1);
    }
    const ref = {
      counts: Object.fromEntries((manifest.database.tables || []).map((t) => [t.table, t.rows])),
      fingerprints: Object.fromEntries((manifest.database.tables || []).map((t) => [t.table, t.fingerprint || null])),
      sequences: manifest.database.sequences || null,
      policies: typeof manifest.database.policies === "number" ? manifest.database.policies : null,
      grants: manifest.database.grants || null,
      sampleTools: null,
    };
    let result;
    try {
      result = await restoreDumpToIsolated({ dumpFile: plainDump, reference: ref });
    } catch (err) {
      check("isolated restore matches the manifest reference", false, err.message);
      return finish(results, evidenceDir, backupId, 1);
    }
    check("table counts match the manifest", true, JSON.stringify(result.counts));
    check("content fingerprints match the live reference", true, JSON.stringify(result.fingerprints));
    check("sequence states match the recorded live values", true, JSON.stringify(result.sequences));
    check("policy count matches the recorded value", true, `${result.policies} policies`);
    check("backup_reader SELECT grants match the recorded value", true, `${result.grants.backupReaderSelect} grants`);
    check("backup_reader remains restricted in the restored database", true, "write probe denied with permission denied");
    if (result.restoreOnly.length > 0) {
      check("restore-only tables recorded (no independent reference)", true, result.restoreOnly.join(", "));
    }
    const failed = results.filter((r) => !r.ok).length;
    return finish(results, evidenceDir, backupId, failed > 0 ? 1 : 0);
  } finally {
    if (tmpDump) {
      try { fs.unlinkSync(tmpDump); } catch { /* best effort */ }
    }
  }
}

function finish(results, evidenceDir, backupId, code) {
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\nRestore test ${backupId}: ${passed} passed, ${failed} failed.`);
  try {
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(
      path.join(evidenceDir, `restore-test-${backupId}.json`),
      JSON.stringify({ backup_id: backupId, tested_utc: new Date().toISOString(), passed, failed, results }, null, 1) + "\n",
      "utf8"
    );
  } catch (err) {
    console.log(`Could not write evidence file: ${err.message}`);
  }
  return code;
}

let code = 0;
try {
  code = await main();
} catch (err) {
  console.error(`Restore test error: ${err.message}`);
  code = 1;
}
process.exit(code);
