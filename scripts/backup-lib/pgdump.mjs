// PostgreSQL pg_dump path for theaifact.com backups (Phase 1, Task 06C, Point 2).
// Dependency-free Node (uses only the pg_dump / pg_restore / psql client
// binaries and the extracted PostgreSQL 17 server binaries for isolated
// restore verification). The password never appears in any argument,
// environment variable, log line, error message, or file written by this
// module: it travels only inside the 0600 .pgpass file, which libpq reads
// through PGPASSFILE. No em dashes in this file.

import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const PG_MIN_MAJOR = 17;
export const PG_TABLES = ["tools", "price_changes", "newsletter_subscribers", "submissions", "site_settings"];
export const PG_SEQUENCES = ["price_changes_id_seq", "newsletter_subscribers_id_seq", "submissions_id_seq"];
// Objects the release adds to the public schema (Task 08B, Point 4).
// PG_TABLES stays the five catalog tables the fingerprints and the
// per-table counts cover. The release objects are dumped and verified
// separately: form_rate_limits has ephemeral counter rows (an empty
// table after a restore only resets the limits), so it has no
// fingerprint function, and the four functions are verified by
// existence in the dump listing and in the restored database.
export const PG_EXTRA_TABLES = ["form_rate_limits", "submission_review_history"];
export const PG_FUNCTIONS = ["check_form_rate_limit", "tools_fact_change_history", "catalog_write_freeze_guard", "is_admin", "review_submission", "submissions_review_guard"];
export const PG_DIRECT_HOST = "db.grtryeptmwyxidomvzzi.supabase.co";
export const PG_DIRECT_PORT = 5432;
export const PG_DATABASE = "postgres";
export const PG_USER = "backup_reader";
export const PG_CA_BUNDLE = "/etc/ssl/certs/ca-certificates.crt";
// The extracted PostgreSQL 17 server binaries (for isolated restore
// verification only). On the ephemeral system layer; re-run
// restore-pg-server.sh after a VM replacement.
export const PG_SERVER_DIR = process.env.BACKUP_PG_SERVER_DIR || "/home/pgtest/pgserver";
export const PG_SERVER_USER = "pgtest";
// Default location of the 0600 .pgpass file the engine reads. Outside the
// repo and outside every backup store, so it is never included in a
// backup, a mirror, or a Drive upload.
export const DEFAULT_PGPASS_FILE = path.join(
  os.homedir(),
  "workspace",
  "goals",
  "ai-tools-facts-directory",
  "hidden_files",
  "backups",
  ".pgpass-backup-reader"
);

// Resolve the pg_dump connection hosts. The production defaults are the
// Supabase direct host on port 5432, with the session pooler host (from
// BACKUP_PG_POOLER_HOST, or the --pooler-host argument) as the fallback.
// BACKUP_PG_DIRECT_HOST and BACKUP_PG_DIRECT_PORT are a test override:
// they let an integration test point pg_dump at an isolated server. The
// override is safe because the .pgpass file must hold an entry for the
// resolved host (validatePgpassFile enforces it), so a stray override
// cannot silently dump from the wrong server. The caller logs the
// resolved hosts so an override is never silent.
export function resolvePgHosts({ poolerHost = null } = {}) {
  const directHost = process.env.BACKUP_PG_DIRECT_HOST || PG_DIRECT_HOST;
  const directPort = process.env.BACKUP_PG_DIRECT_PORT ? Number(process.env.BACKUP_PG_DIRECT_PORT) : PG_DIRECT_PORT;
  if (!Number.isInteger(directPort) || directPort < 1 || directPort > 65535) {
    throw new PgDumpError(`BACKUP_PG_DIRECT_PORT must be an integer from 1 to 65535, got: ${process.env.BACKUP_PG_DIRECT_PORT}`);
  }
  if (directPort === 6543) throw new PgDumpError("BACKUP_PG_DIRECT_PORT must not be 6543 (the transaction pooler).");
  return { directHost, directPort, poolerHost: poolerHost || process.env.BACKUP_PG_POOLER_HOST || null };
}

// Resolve the TLS settings for pg_dump. The production default is
// certificate-verified TLS (sslmode=verify-full with the system CA
// bundle). BACKUP_PG_SSLMODE and BACKUP_PG_SSLROOTCERT are a test
// override: an isolated local server without an SSL certificate cannot
// accept verify-full, so an integration test sets sslmode=prefer for
// that server only. The override is never silent: the caller logs the
// sslmode it uses, and anything other than verify-full is a warning in
// production. Never set BACKUP_PG_SSLMODE below verify-full for a live
// Supabase connection.
const PG_SSLMODES = ["disable", "allow", "prefer", "require", "verify-ca", "verify-full"];
export function resolvePgTls() {
  const sslmode = process.env.BACKUP_PG_SSLMODE || "verify-full";
  if (!PG_SSLMODES.includes(sslmode)) {
    throw new PgDumpError(`BACKUP_PG_SSLMODE must be one of ${PG_SSLMODES.join(", ")}, got: ${sslmode}`);
  }
  const sslrootcert = process.env.BACKUP_PG_SSLROOTCERT || PG_CA_BUNDLE;
  return { sslmode, sslrootcert };
}

export class PgDumpError extends Error {
  constructor(message) {
    super(message);
    this.name = "PgDumpError";
  }
}

// ---------------------------------------------------------------------------
// .pgpass handling (PostgreSQL docs 17, 32.16 The Password File).
// One entry per line: hostname:port:database:username:password
// The first four fields can be a literal or * (whole-field wildcard).
// A field containing : or \ must escape it with \. The password field
// comes from the first line whose four fields match. On Unix the file
// must be mode 0600 (no group or world access) or libpq ignores it.
// A .pgpass line cannot contain a newline, so a password containing one
// cannot be represented and is refused here.
// ---------------------------------------------------------------------------

export function escapePgpassField(value) {
  if (typeof value !== "string") throw new PgDumpError("pgpass field must be a string.");
  // Escape backslash first, then colon: escaping colon first would
  // double-escape the backslash added for the colon.
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:");
}

function unescapePgpassField(value) {
  // libpq: \: is a colon, \\ is a backslash. Any other backslash sequence
  // is left as-is (libpq is permissive); this parser follows the same rule.
  return value.replace(/\\(.)/g, "$1");
}

// Split a .pgpass line on unescaped colons. Returns the raw (still
// escaped) fields. Throws if the line has fewer than five fields.
function splitPgpassLine(line) {
  const fields = [];
  let current = "";
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length) {
      current += ch + line[i + 1];
      i += 1;
      continue;
    }
    if (ch === ":") {
      fields.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  fields.push(current);
  return fields;
}

export function parsePgpassLine(line) {
  if (typeof line !== "string") throw new PgDumpError("pgpass line must be a string.");
  const trimmed = line.replace(/\r$/, "");
  if (trimmed === "" || trimmed.startsWith("#")) return null;
  const fields = splitPgpassLine(trimmed);
  if (fields.length < 5) {
    throw new PgDumpError(`Malformed .pgpass line: expected 5 fields, got ${fields.length}.`);
  }
  if (fields.length > 5) {
    throw new PgDumpError(`Malformed .pgpass line: expected 5 fields, got ${fields.length} (an unescaped colon in a field).`);
  }
  const [host, port, database, user, password] = fields.map(unescapePgpassField);
  return { host, port, database, user, password };
}

export function buildPgpassLine({ host, port, database, user, password }) {
  if (typeof host !== "string" || host === "") throw new PgDumpError("pgpass host must be a non-empty string.");
  if (typeof database !== "string" || database === "") throw new PgDumpError("pgpass database must be a non-empty string.");
  if (typeof user !== "string" || user === "") throw new PgDumpError("pgpass user must be a non-empty string.");
  if (typeof password !== "string" || password === "") throw new PgDumpError("pgpass password must be a non-empty string.");
  const portNum = Number(port);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    throw new PgDumpError(`pgpass port must be an integer from 1 to 65535, got: ${port}`);
  }
  for (const [name, value] of [["host", host], ["database", database], ["user", user], ["password", password]]) {
    if (/[\r\n]/.test(value)) {
      throw new PgDumpError(
        `pgpass ${name} contains a newline or carriage return, which a .pgpass line cannot hold. Choose a password without a line break.`
      );
    }
  }
  return [
    escapePgpassField(host),
    String(portNum),
    escapePgpassField(database),
    escapePgpassField(user),
    escapePgpassField(password),
  ].join(":");
}

// Build the .pgpass content for the backup_reader connections: one line
// for the direct host and, when a pooler host is known, one line for it.
// Both lines carry the same password. The direct host line comes first
// (libpq uses the first matching line). The host and port default to the
// production direct host; a test may override them (resolvePgHosts).
export function buildPgpassContent({ password, poolerHost = null, host = PG_DIRECT_HOST, port = PG_DIRECT_PORT }) {
  if (typeof password !== "string" || password === "") throw new PgDumpError("pgpass password must be a non-empty string.");
  if (/[\r\n]/.test(password)) {
    throw new PgDumpError("The password contains a newline or carriage return, which a .pgpass line cannot hold. Choose a password without a line break.");
  }
  const lines = [
    buildPgpassLine({ host, port, database: PG_DATABASE, user: PG_USER, password }),
  ];
  if (poolerHost) {
    if (typeof poolerHost !== "string" || poolerHost === "") throw new PgDumpError("pooler host must be a non-empty string when given.");
    if (/[\r\n]/.test(poolerHost)) throw new PgDumpError("pooler host contains a newline, which a .pgpass line cannot hold.");
    lines.push(buildPgpassLine({ host: poolerHost, port, database: PG_DATABASE, user: PG_USER, password }));
  }
  return `${lines.join("\n")}\n`;
}

// Write a .pgpass file atomically (temp file + rename) with mode 0600,
// then verify the mode. The content is written as given; the caller is
// responsible for building it with buildPgpassContent. The password never
// appears in any log or error message from this function.
export function writePgpassFile(filePath, content) {
  if (typeof filePath !== "string" || filePath === "") throw new PgDumpError("pgpass file path must be a non-empty string.");
  if (typeof content !== "string" || content === "") throw new PgDumpError("pgpass content must be a non-empty string.");
  // Validate every non-comment line parses before writing anything.
  for (const line of content.split("\n")) {
    if (line === "" || line.startsWith("#")) continue;
    parsePgpassLine(line);
  }
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, filePath);
  fs.chmodSync(filePath, 0o600);
  const mode = fs.statSync(filePath).mode & 0o777;
  if (mode !== 0o600) {
    throw new PgDumpError(`pgpass file ${filePath} has mode ${mode.toString(8)}, not 0600. Refusing to use it.`);
  }
  return filePath;
}

// Build the .pgpass file from an owner-supplied password-only file.
// The password file holds only the password (plus one optional trailing
// newline). The function reads it, builds the .pgpass content, writes the
// 0600 .pgpass file, and deletes the password file. The password value
// is never printed, logged, or returned. Use this only for the one-time
// Option B handover, from the backup.mjs build-pgpass command.
export function buildPgpassFromPasswordFile({ passwordFile, pgpassFile, poolerHost = null, host = PG_DIRECT_HOST, port = PG_DIRECT_PORT }) {
  if (typeof passwordFile !== "string" || passwordFile === "") throw new PgDumpError("password file path must be a non-empty string.");
  let raw;
  try {
    raw = fs.readFileSync(passwordFile, "utf8");
  } catch (err) {
    throw new PgDumpError(`Cannot read the password file ${passwordFile}: ${err.message}`);
  }
  // Strip exactly one trailing line ending (the file may end with \n or
  // \r\n). Do not strip any other whitespace: a password may legitimately
  // end with a space, and trimming it would change the password.
  let password = raw;
  if (password.endsWith("\r\n")) password = password.slice(0, -2);
  else if (password.endsWith("\n") || password.endsWith("\r")) password = password.slice(0, -1);
  if (password === "") throw new PgDumpError("The password file is empty (or holds only a newline).");
  const content = buildPgpassContent({ password, poolerHost, host, port });
  writePgpassFile(pgpassFile, content);
  // The password file is deleted only after the .pgpass file is written
  // and its mode verified, so a failure leaves the source intact.
  try {
    fs.unlinkSync(passwordFile);
  } catch (err) {
    throw new PgDumpError(`The .pgpass file was written, but the password file could not be deleted (${passwordFile}): ${err.message}. Delete it by hand.`);
  }
  return { pgpassFile, lines: content.split("\n").filter((l) => l !== "").length };
}

// Validate an existing .pgpass file: it must be a regular file, mode
// 0600 (no group or world access, or libpq ignores it), and hold a line
// matching the given host, port, database, and user. Returns the matching
// line's fields (without printing the password). Throws with a safe
// message when anything is wrong.
export function validatePgpassFile({ filePath, host, port, database, user }) {
  if (typeof filePath !== "string" || filePath === "") throw new PgDumpError("pgpass file path must be a non-empty string.");
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new PgDumpError(`pgpass file not found: ${filePath}. Build it with: node scripts/backup.mjs build-pgpass --from=<downloaded password file>`);
  }
  if (!stat.isFile()) throw new PgDumpError(`pgpass path is not a regular file: ${filePath}`);
  const mode = stat.mode & 0o777;
  if (mode !== 0o600) {
    throw new PgDumpError(`pgpass file ${filePath} has mode ${mode.toString(8)}; libpq ignores a password file that is not mode 0600. Run: chmod 600 ${filePath}`);
  }
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split("\n")) {
    if (line === "" || line.startsWith("#")) continue;
    const entry = parsePgpassLine(line);
    if (!entry) continue;
    if (entry.host === host && Number(entry.port) === Number(port) && entry.database === database && entry.user === user) {
      if (entry.password === "") throw new PgDumpError(`pgpass file ${filePath} has an empty password for ${host}:${port}:${database}:${user}.`);
      return { host: entry.host, port: Number(entry.port), database: entry.database, user: entry.user };
    }
  }
  throw new PgDumpError(`pgpass file ${filePath} has no entry for ${host}:${port}:${database}:${user}.`);
}

// ---------------------------------------------------------------------------
// pg_dump client
// ---------------------------------------------------------------------------

export function pgDumpVersion(pgDumpPath = "pg_dump") {
  let out;
  try {
    out = execFileSync(pgDumpPath, ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch (err) {
    throw new PgDumpError(`pg_dump is not available (${pgDumpPath}): ${err.message}. Restore the client with restore-client.sh.`);
  }
  const m = /(\d+)\.(\d+)/.exec(out);
  if (!m) throw new PgDumpError(`Could not parse the pg_dump version from: ${out}`);
  return { major: Number(m[1]), minor: Number(m[2]), raw: out };
}

export function checkPgDumpVersion(pgDumpPath = "pg_dump") {
  const v = pgDumpVersion(pgDumpPath);
  if (v.major < PG_MIN_MAJOR) {
    throw new PgDumpError(`pg_dump is version ${v.raw}; version 17 or newer is required (the server is PostgreSQL 17.12, and a pg_dump 16 client aborts on a server version mismatch). Restore the client with restore-client.sh.`);
  }
  return v;
}

export function checkCaBundle(caBundle = PG_CA_BUNDLE) {
  let stat;
  try {
    stat = fs.statSync(caBundle);
  } catch {
    throw new PgDumpError(`CA bundle not found: ${caBundle}. Certificate-verified TLS (sslmode=verify-full) needs it.`);
  }
  if (!stat.isFile() || stat.size === 0) throw new PgDumpError(`CA bundle is not a usable file: ${caBundle}`);
  return caBundle;
}

// Build the pg_dump invocation. The password is never in the arguments:
// libpq reads it from the file named by PGPASSFILE. TLS is
// certificate-verified by default (sslmode=verify-full with the system
// CA bundle); a test may override it through resolvePgTls (see above).
// --enable-row-security is required for backup_reader: without it pg_dump
// fails outright on RLS-enabled tables (a non-superuser cannot turn row
// security off). -Fc writes the custom format, which pg_restore verifies.
// The dump covers the whole public schema (-n public), not a per-table
// list. A per-table list (-t) was the Finding 1 defect: pg_dump -t
// includes CREATE TRIGGER statements but NOT trigger functions or
// standalone functions, so the dump omitted check_form_rate_limit,
// tools_fact_change_history, catalog_write_freeze_guard, and
// is_admin, and omitted the form_rate_limits table entirely, and the
// isolated restore then failed with two missing-function errors.
// PostgreSQL 17 pg_dump has no --function option and its --filter file
// rejects an include for "function", so the functions cannot be
// selected one by one; -n public dumps every current and future
// public-schema object (tables, sequences, functions, triggers,
// policies, grants) in one transactionally consistent export. The
// schema selector also keeps the dump out of the auth, storage, and
// realtime schemas, which backup_reader cannot read (a whole-database
// dump fails on them with permission denied for schema auth). The
// dump carries the public SCHEMA entry and Supabase DEFAULT ACL
// entries; restoreDumpToIsolated skips those two entry kinds with a
// pg_restore -L list file, because the schema already exists in the
// restore target and the supabase_admin role does not.
export function buildPgDumpArgs({ host, port, user, database, dumpFile, sslmode = "verify-full", sslrootcert = PG_CA_BUNDLE }) {
  if (typeof host !== "string" || host === "") throw new PgDumpError("pg_dump host must be a non-empty string.");
  const portNum = Number(port);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) throw new PgDumpError(`pg_dump port must be an integer from 1 to 65535, got: ${port}`);
  if (portNum === 6543) {
    throw new PgDumpError("Port 6543 is the transaction pooler. Never use the transaction pooler for pg_dump; use the direct host or the session pooler on port 5432.");
  }
  if (typeof user !== "string" || user === "") throw new PgDumpError("pg_dump user must be a non-empty string.");
  if (typeof database !== "string" || database === "") throw new PgDumpError("pg_dump database must be a non-empty string.");
  if (typeof dumpFile !== "string" || dumpFile === "") throw new PgDumpError("pg_dump output file must be a non-empty string.");
  if (!PG_SSLMODES.includes(sslmode)) throw new PgDumpError(`pg_dump sslmode must be one of ${PG_SSLMODES.join(", ")}, got: ${sslmode}`);
  if (typeof sslrootcert !== "string" || sslrootcert === "") throw new PgDumpError("pg_dump sslrootcert must be a non-empty string.");
  const args = [
    "-h", host,
    "-p", String(portNum),
    "-U", user,
    "-d", database,
    "-Fc",
    "--enable-row-security",
    "-n", "public",
  ];
  args.push("-f", dumpFile);
  const env = {
    PGSSLMODE: sslmode,
    PGSSLROOTCERT: sslrootcert,
  };
  return { args, env };
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

// Run pg_dump against the direct host first; on a connection failure,
// try the session pooler host (when given). Never the transaction pooler
// (port 6543): runPgDump refuses a pooler host on that port. Returns
// { host, dumpFile, bytes, sha256, pgDumpVersion }. A failed run removes
// any partial dump file and throws a PgDumpError whose message never
// contains the password (pg_dump stderr is included, but pg_dump never
// prints the password; the .pgpass path is not secret).
export function runPgDump({
  host = PG_DIRECT_HOST,
  poolerHost = null,
  port = PG_DIRECT_PORT,
  user = PG_USER,
  database = PG_DATABASE,
  pgpassFile,
  dumpFile,
  pgDumpPath = "pg_dump",
  timeoutMs = 120000,
  sslmode = null,
  sslrootcert = null,
}) {
  checkPgDumpVersion(pgDumpPath);
  const tls = sslmode || sslrootcert ? { sslmode: sslmode || "verify-full", sslrootcert: sslrootcert || PG_CA_BUNDLE } : resolvePgTls();
  if (tls.sslmode === "verify-full" || tls.sslmode === "verify-ca") checkCaBundle(tls.sslrootcert);
  if (tls.sslmode !== "verify-full") {
    console.warn(`WARNING: pg_dump is using sslmode=${tls.sslmode}, not verify-full. Use verify-full for any live Supabase connection; a weaker mode is for isolated test servers only.`);
  }
  if (!pgpassFile) throw new PgDumpError("runPgDump needs a pgpass file (PGPASSFILE). Build it with: node scripts/backup.mjs build-pgpass --from=<downloaded password file>");
  validatePgpassFile({ filePath: pgpassFile, host, port, database, user });
  if (poolerHost) {
    if (Number(port) === 6543) throw new PgDumpError("Refusing to use the transaction pooler (port 6543) for pg_dump.");
    validatePgpassFile({ filePath: pgpassFile, host: poolerHost, port, database, user });
  }
  const attempts = [{ host, label: "direct" }];
  if (poolerHost) attempts.push({ host: poolerHost, label: "session pooler" });
  let lastError = null;
  for (const attempt of attempts) {
    const { args, env } = buildPgDumpArgs({ host: attempt.host, port, user, database, dumpFile, sslmode: tls.sslmode, sslrootcert: tls.sslrootcert });
    const result = spawnSync(pgDumpPath, args, {
      env: { ...process.env, ...env, PGPASSFILE: pgpassFile },
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) {
      lastError = new PgDumpError(`pg_dump (${attempt.label} host ${attempt.host}) failed to start: ${result.error.message}`);
      continue;
    }
    if (result.status === 0) {
      let stat;
      try {
        stat = fs.statSync(dumpFile);
      } catch {
        throw new PgDumpError(`pg_dump (${attempt.label} host ${attempt.host}) reported success but no dump file exists at ${dumpFile}.`);
      }
      if (!stat.isFile() || stat.size === 0) {
        throw new PgDumpError(`pg_dump (${attempt.label} host ${attempt.host}) produced an empty dump file at ${dumpFile}.`);
      }
      return { host: attempt.host, label: attempt.label, dumpFile, bytes: stat.size, sha256: sha256File(dumpFile) };
    }
    const stderr = (result.stderr || "").trim().slice(0, 500);
    lastError = new PgDumpError(`pg_dump (${attempt.label} host ${attempt.host}) failed with exit ${result.status}: ${stderr}`);
    try { fs.unlinkSync(dumpFile); } catch { /* no partial file to remove */ }
    // Only a connection failure is worth retrying on the pooler. An
    // authentication or permission failure on the direct host would fail
    // the same way on the pooler, so stop at once.
    if (!/could not connect|connection refused|connection timed out|timeout|no route to host|network is unreachable|SSL|certificate/i.test(stderr)) {
      break;
    }
  }
  throw lastError || new PgDumpError("pg_dump failed for an unknown reason.");
}

// Parse a pg_restore --list output into the object groups the engine
// checks. FUNCTION entries look like
// "123; 1255 456 FUNCTION public check_form_rate_limit(text, ...) owner"
// and TRIGGER entries like
// "123; 2620 456 TRIGGER public tools tools_fact_change_history_trigger owner".
function parseDumpListing(out) {
  const lines = out.split("\n").filter(Boolean);
  const tableData = PG_TABLES.filter((t) => lines.some((l) => l.includes("TABLE DATA") && l.includes(`public ${t}`)));
  const sequenceSets = PG_SEQUENCES.filter((s) => lines.some((l) => l.includes("SEQUENCE SET") && l.includes(`public ${s}`)));
  const policies = lines.filter((l) => l.includes("ROW SECURITY") || l.includes("POLICY")).length;
  const functions = [];
  const triggers = [];
  const tables = [];
  const extraTables = [];
  for (const line of lines) {
    const fn = /^[^;]+; \d+ \d+ FUNCTION public ([A-Za-z0-9_]+)/.exec(line);
    if (fn && !functions.includes(fn[1])) functions.push(fn[1]);
    const tr = /^[^;]+; \d+ \d+ TRIGGER public \S+ ([A-Za-z0-9_]+) /.exec(line);
    if (tr && !triggers.includes(tr[1])) triggers.push(tr[1]);
    const tb = /^[^;]+; \d+ \d+ TABLE public ([A-Za-z0-9_]+) /.exec(line);
    if (tb && !tables.includes(tb[1])) tables.push(tb[1]);
  }
  for (const t of tables) {
    if (!PG_TABLES.includes(t) && lines.some((l) => l.includes("TABLE DATA") && l.includes(`public ${t}`)) && !extraTables.includes(t)) {
      extraTables.push(t);
    }
  }
  return { lines, objects: lines.length, tableData, sequenceSets, policies, functions, triggers, tables, extraTables };
}

// Run pg_restore --list on a custom-format dump and return the parsed
// listing. Throws when the dump is unreadable.
export function listDumpObjects({ dumpFile, pgRestorePath = "pg_restore" }) {
  if (typeof dumpFile !== "string" || dumpFile === "") throw new PgDumpError("listDumpObjects needs a dump file path.");
  let out;
  try {
    out = execFileSync(pgRestorePath, ["--list", dumpFile], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    const stderr = err && err.stderr ? String(err.stderr).trim().slice(0, 300) : "";
    throw new PgDumpError(`pg_restore --list failed on ${dumpFile}: ${stderr || err.message}`);
  }
  return parseDumpListing(out);
}

// Verify a custom-format dump parses and holds the expected objects.
// Runs pg_restore --list and checks the listing for the five tables'
// TABLE DATA entries, the three SEQUENCE SET entries, and the policies.
// Returns { objects, tableData, sequenceSets, policies, functions,
// triggers, tables, extraTables }. Throws when the dump is unreadable
// or an expected object is missing. expectedFunctions and
// expectedExtraTables (when given) name release objects the source
// is known to hold; they are checked against the listing, so a dump
// taken after the release must name the new table and functions, and
// a dump taken before the release (when they do not exist yet) is
// not required to name them.
export function verifyDumpFile({ dumpFile, pgRestorePath = "pg_restore", expectedFunctions = null, expectedExtraTables = null }) {
  const listing = listDumpObjects({ dumpFile, pgRestorePath });
  const problems = [];
  if (listing.tableData.length !== PG_TABLES.length) {
    problems.push(`dump is missing TABLE DATA for: ${PG_TABLES.filter((t) => !listing.tableData.includes(t)).join(", ")}`);
  }
  if (listing.sequenceSets.length !== PG_SEQUENCES.length) {
    problems.push(`dump is missing SEQUENCE SET for: ${PG_SEQUENCES.filter((s) => !listing.sequenceSets.includes(s)).join(", ")}`);
  }
  if (expectedFunctions) {
    const missing = expectedFunctions.filter((f) => !listing.functions.includes(f));
    if (missing.length > 0) problems.push(`dump is missing FUNCTION entries for: ${missing.join(", ")}`);
  }
  if (expectedExtraTables) {
    const missing = expectedExtraTables.filter((t) => !listing.extraTables.includes(t));
    if (missing.length > 0) problems.push(`dump is missing TABLE DATA for extra tables: ${missing.join(", ")}`);
  }
  if (problems.length > 0) throw new PgDumpError(`Dump verification failed for ${dumpFile}: ${problems.join("; ")}`);
  return listing;
}

// Probe the public schema of the source database for the objects a
// dump must carry: the tables, the functions, and the non-internal
// triggers. Runs read-only psql queries as the backup user, with the
// password from the 0600 .pgpass file only (never in an argument).
// Used by the pg_dump create path to record the source object list
// before the dump, so verifyDumpFile can check the dump against what
// the source actually holds (pre-release and post-release alike).
// Returns { tables, functions, triggers } (each a sorted name list).
export function probePublicObjects({ host, port, user = PG_USER, database = PG_DATABASE, pgpassFile, sslmode = "verify-full", sslrootcert = PG_CA_BUNDLE, psqlPath = "psql", timeoutMs = 30000 }) {
  if (typeof host !== "string" || host === "") throw new PgDumpError("probePublicObjects needs a host.");
  const portNum = Number(port);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) throw new PgDumpError(`probePublicObjects port must be an integer from 1 to 65535, got: ${port}`);
  if (!pgpassFile) throw new PgDumpError("probePublicObjects needs a pgpass file (PGPASSFILE).");
  validatePgpassFile({ filePath: pgpassFile, host, port: portNum, database, user });
  const queries = {
    tables: "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1",
    functions: "SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' ORDER BY 1",
    triggers: "SELECT t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal ORDER BY 1",
  };
  const env = { ...process.env, PGPASSFILE: pgpassFile, PGSSLMODE: sslmode, PGSSLROOTCERT: sslrootcert };
  const out = {};
  for (const [key, sql] of Object.entries(queries)) {
    const result = spawnSync(psqlPath, ["-h", host, "-p", String(portNum), "-U", user, "-d", database, "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8", timeout: timeoutMs, env });
    if (result.error) throw new PgDumpError(`psql probe (${key}) failed to start: ${result.error.message}`);
    if (result.status !== 0) {
      throw new PgDumpError(`psql probe (${key}) failed with exit ${result.status}: ${(result.stderr || "").trim().slice(0, 300)}`);
    }
    out[key] = (result.stdout || "").split("\n").map((s) => s.trim()).filter(Boolean);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Content fingerprints (match the restore-test canonicalization in
// scripts/backup-restore-test.mjs, so a fingerprint computed from live
// reference rows and one computed from restored rows can be compared).
// The fingerprint is SHA-256, truncated to 32 hex characters.
// ---------------------------------------------------------------------------

function normScalar(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  return String(v);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalJson(value[key]);
    return out;
  }
  return value;
}

const TOOL_FP_COLUMNS = ["slug", "name", "category", "has_free", "comm_status", "paid_num", "paid_label", "free_short", "last_checked", "added_at"];
const TOOL_JSON_COLUMNS = ["free_pros", "free_cons", "paid_pros", "paid_cons", "use_cases", "alternatives", "updates"];

export function fingerprintTools(rows) {
  const sorted = [...rows].sort((a, b) => String(a.slug).localeCompare(String(b.slug)));
  const text = sorted.map((r) => TOOL_FP_COLUMNS.map((c) => normScalar(r[c])).join("|")).join("\n");
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32);
}

export function fingerprintPriceChanges(rows) {
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  const text = sorted.map((r) => `${r.id}|${r.tool_slug}|${r.change_text}|${normScalar(r.change_date)}`).join("\n");
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32);
}

export function fingerprintSiteSettings(rows) {
  const sorted = [...rows].sort((a, b) => String(a.key).localeCompare(String(b.key)));
  const text = sorted.map((r) => `${r.key}|${r.value}`).join("\n");
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32);
}

export function fingerprintSubscribers(rows) {
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  const text = sorted.map((r) => `${r.id}|${r.email}|${r.source}|${normScalar(r.created_at)}`).join("\n");
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32);
}

export function fingerprintSubmissions(rows) {
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  const text = sorted.map((r) => `${r.id}|${r.name}|${r.url}|${r.category}|${r.notes}|${r.status}|${r.reason}|${normScalar(r.created_at)}`).join("\n");
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32);
}

export function fingerprintTable(table, rows) {
  switch (table) {
    case "tools": return fingerprintTools(rows);
    case "price_changes": return fingerprintPriceChanges(rows);
    case "site_settings": return fingerprintSiteSettings(rows);
    case "newsletter_subscribers": return fingerprintSubscribers(rows);
    case "submissions": return fingerprintSubmissions(rows);
    default: throw new PgDumpError(`No fingerprint function for table ${table}.`);
  }
}

// Timestamp and DATE columns, by name, across the five tables.
// Only these columns ever get timestamp or date normalization in
// sameScalar. Every other column (text, varchar, numeric, boolean,
// json) is compared exactly, so a date-like string in a text field
// (tagline, free_short, ...) is never parsed as a date. The sets
// cover every table the engine compares: tools (created_at,
// updated_at timestamptz; added_at, last_checked DATE),
// price_changes (created_at timestamptz; change_date DATE), and
// newsletter_subscribers / submissions (created_at timestamptz).
export const TIMESTAMP_COLUMNS = new Set(["created_at", "updated_at"]);
export const DATE_COLUMNS = new Set(["added_at", "last_checked", "change_date"]);

// Days-from-civil and civil-from-days (Howard Hinnant's algorithms,
// pure integer arithmetic). Used to shift a timestamp by its UTC
// offset without JavaScript Date, so no precision is lost.
function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = m > 2 ? m - 3 : m + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z) {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [m <= 2 ? y + 1 : y, m, d];
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function padYear(y) {
  return String(y).padStart(4, "0");
}

// Normalize a timestamptz value to a canonical UTC ISO string, with
// its full fractional seconds preserved. The ISO components are
// parsed as text and the offset is converted to UTC by hour and
// minute arithmetic on those components, so PostgreSQL microsecond
// precision (up to 6 fractional digits) survives: JavaScript Date
// holds only milliseconds and JavaScript date parsing would silently drop the
// extra digits. A fractional part keeps all of its digits except
// trailing zeros (".903000" and ".903" are the same value, ".903539"
// and ".903540" are not). Accepted spellings: "YYYY-MM-DDTHH:MM:SS
// [.fraction][Z|+HH:MM|+HHMM|+HH]", with a space allowed in place
// of the T (the PostgreSQL text rendering). A missing offset is
// read as UTC. A Date object is accepted only because pglite
// returns one for timestamptz columns; it holds milliseconds at
// most, so its canonical form carries at most 3 fractional digits,
// built from its UTC getters (never by parsing with Date). Returns null when
// the value is not a timestamp spelling.
export function normalizeTimestampValue(v) {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    const ms = v.getUTCMilliseconds();
    const frac = ms === 0 ? "" : `.${String(ms).padStart(3, "0").replace(/0+$/, "")}`;
    return `${padYear(v.getUTCFullYear())}-${pad2(v.getUTCMonth() + 1)}-${pad2(v.getUTCDate())}T${pad2(v.getUTCHours())}:${pad2(v.getUTCMinutes())}:${pad2(v.getUTCSeconds())}${frac}Z`;
  }
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(v.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  let offsetSeconds = 0;
  if (m[8] && m[8] !== "Z") {
    const sign = m[8][0] === "-" ? -1 : 1;
    const digits = m[8].slice(1).replace(":", "");
    const offHour = Number(digits.slice(0, 2));
    const offMinute = digits.length > 2 ? Number(digits.slice(2, 4)) : 0;
    if (offHour > 23 || offMinute > 59) return null;
    offsetSeconds = sign * (offHour * 3600 + offMinute * 60);
  }
  let days = daysFromCivil(year, month, day);
  let secs = hour * 3600 + minute * 60 + second - offsetSeconds;
  days += Math.floor(secs / 86400);
  secs = ((secs % 86400) + 86400) % 86400;
  const [uy, um, ud] = civilFromDays(days);
  const uh = Math.floor(secs / 3600);
  const umin = Math.floor((secs % 3600) / 60);
  const us = secs % 60;
  const frac = m[7] ? `.${m[7].replace(/0+$/, "")}` : "";
  const fracOut = frac === "." ? "" : frac;
  return `${padYear(uy)}-${pad2(um)}-${pad2(ud)}T${pad2(uh)}:${pad2(umin)}:${pad2(us)}${fracOut}Z`;
}

// Normalize a DATE value to YYYY-MM-DD. A string keeps its leading
// date part (a "YYYY-MM-DDT00:00:00.000Z" rendering normalizes to
// the date alone); a Date object is read from its UTC getters.
// Returns null when the value is not a date spelling.
export function normalizeDateValue(v) {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return `${padYear(v.getUTCFullYear())}-${pad2(v.getUTCMonth() + 1)}-${pad2(v.getUTCDate())}`;
  }
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// Full-row comparison for a sample of tools (all 29 columns), matching
// the restore test. Returns { ok, checked, mismatches }.
export function compareToolRows(wantRows, gotRows) {
  const bySlug = new Map(gotRows.map((r) => [r.slug, r]));
  const mismatches = [];
  const columns = [
    "slug", "name", "category", "vendor", "website", "tagline", "free_detail",
    "free_short", "paid_label", "paid_num", "comm_status", "comm_label",
    "card_required", "has_free", "catch_text", "best_for", "official_url",
    "logo_url", "free_pros", "free_cons", "paid_pros", "paid_cons",
    "use_cases", "alternatives", "updates", "added_at", "last_checked",
    "created_at", "updated_at",
  ];
  for (const want of wantRows) {
    const got = bySlug.get(want.slug);
    if (!got) { mismatches.push(`${want.slug}: missing in the restored database`); continue; }
    for (const col of columns) {
      const a = TOOL_JSON_COLUMNS.includes(col) ? JSON.stringify(canonicalJson(want[col] ?? [])) : (want[col] ?? null);
      const b = TOOL_JSON_COLUMNS.includes(col) ? JSON.stringify(canonicalJson(got[col] ?? [])) : (got[col] ?? null);
      if (TOOL_JSON_COLUMNS.includes(col)) {
        if (a !== b) mismatches.push(`${want.slug}.${col}: JSON differs`);
      } else if (!sameScalar(a, b, col)) {
        mismatches.push(`${want.slug}.${col}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
      }
    }
  }
  return { ok: mismatches.length === 0, checked: wantRows.length, mismatches: mismatches.slice(0, 10) };
}

export function sameScalar(a, b, column = null) {
  if (a === b) return true;
  // Timestamp columns only: normalize both sides to canonical UTC
  // ISO strings (full fractional seconds preserved, offset shifted
  // by string arithmetic) and compare those. The live reference
  // comes from the REST API, which renders timestamptz in UTC
  // (+00:00); the restored rows come from psql row_to_json, which
  // renders them in the isolated server's timezone (+06:00 on this
  // VM). The two spellings are the same instant and must compare
  // equal; a raw string comparison rejects them (failed catch-up
  // backup bkp-20261205-025446-9960, 5 Dec 2026). No JavaScript
  // date parsing is used anywhere here: it would truncate microseconds to
  // milliseconds and would also normalize date-like text.
  if (TIMESTAMP_COLUMNS.has(column)) {
    const na = normalizeTimestampValue(a);
    const nb = normalizeTimestampValue(b);
    if (na === null || nb === null) return false;
    return na === nb;
  }
  // DATE columns only: normalize both sides to YYYY-MM-DD.
  if (DATE_COLUMNS.has(column)) {
    const na = normalizeDateValue(a);
    const nb = normalizeDateValue(b);
    if (na === null || nb === null) return false;
    return na === nb;
  }
  // Every other column, and any call without a column name: exact
  // comparison only. Date-like text is never parsed, so "2026-12-02"
  // and "2026-12-02T00:00:00.000Z" in a text field are different
  // values. A Date object here cannot be a text value, so it never
  // matches a non-Date value. The normScalar fallback keeps the old
  // null/number/boolean coercion (null compares equal to "").
  if (a instanceof Date || b instanceof Date) return false;
  return normScalar(a) === normScalar(b);
}

// ---------------------------------------------------------------------------
// Isolated restore verification (real PostgreSQL 17 server, temporary).
// The server runs as the pgtest user (PostgreSQL refuses to run as root)
// from the extracted server binaries, on a temporary data directory that
// is deleted afterwards, with trust auth on the loopback socket only.
// The restored database holds a copy of the backup data for the duration
// of the check and is destroyed with the data directory.
// ---------------------------------------------------------------------------

export function findPgServerBinaries(serverDir = PG_SERVER_DIR) {
  const bin = path.join(serverDir, "usr", "lib", "postgresql", "17", "bin");
  const needed = ["initdb", "postgres", "pg_ctl"];
  const found = {};
  for (const name of needed) {
    const full = path.join(bin, name);
    if (!fs.existsSync(full)) {
      throw new PgDumpError(
        `PostgreSQL 17 server binary not found: ${full}. Restore the server with: bash ~/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task06c-point2-revision-2026-12-04/restore-pg-server.sh`
      );
    }
    found[name] = full;
  }
  return { bin, ...found };
}

function runAsPgtest(command, { timeoutMs = 60000 } = {}) {
  // Runs a shell command as the pgtest user. The command is passed as a
  // single argument to su, so it is not split by the caller's shell.
  const result = spawnSync("su", [PG_SERVER_USER, "-c", command], { encoding: "utf8", timeout: timeoutMs });
  if (result.error) throw new PgDumpError(`Failed to run a command as ${PG_SERVER_USER}: ${result.error.message}`);
  return result;
}

function freePort(start = 5433) {
  // Finds a free loopback port by attempting to bind. Uses a short-lived
  // Node server; the port is free again when it closes, and the caller
  // starts PostgreSQL on it immediately afterwards.
  return new Promise((resolve, reject) => {
    const tryPort = (port) => {
      const server = net.createServer();
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && port < start + 20) tryPort(port + 1);
        else reject(new PgDumpError(`No free port found for the isolated server (tried from ${start}): ${err.message}`));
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

function psqlRows({ host, port, user, database, sql, timeoutMs = 30000 }) {
  // Runs one read-only psql query and returns the rows as parsed JSON
  // (one JSON value per row, via row_to_json). The query must return a
  // single column of JSON values, or a single JSON aggregate. The
  // maxBuffer is generous: fetching all 494 tools as JSON is about 2 MB.
  const result = spawnSync(
    "psql",
    ["-h", host, "-p", String(port), "-U", user, "-d", database, "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }
  );
  if (result.error) throw new PgDumpError(`psql failed: ${result.error.message}`);
  if (result.status !== 0) {
    throw new PgDumpError(`psql failed with exit ${result.status}: ${(result.stderr || "").trim().slice(0, 300)}`);
  }
  const text = (result.stdout || "").trim();
  if (text === "") return [];
  const rows = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    rows.push(JSON.parse(line));
  }
  return rows;
}

function psqlValue({ host, port, user, database, sql, timeoutMs = 30000 }) {
  const rows = psqlRows({ host, port, user, database, sql, timeoutMs });
  if (rows.length === 0) return null;
  const first = rows[0];
  if (first && typeof first === "object" && "v" in first) return first.v;
  return first;
}

// Restore a custom-format dump into a fresh isolated PostgreSQL 17
// database and verify it against a reference. The reference is
// { counts: {table: n}, fingerprints: {table: hex}, sequences:
// {name: last_value}, policies: n, grants: {backupReaderSelect: n} }.
// Tables whose reference is null are verified by restore only (counts
// recorded, rows well-formed); they are listed in restoreOnly. Returns
// the verification result { counts, fingerprints, sequences, policies,
// grants, mismatches }. Throws on any mismatch against a reference.
export async function restoreDumpToIsolated({ dumpFile, reference, serverDir = PG_SERVER_DIR, pgRestorePath = "pg_restore", timeoutMs = 120000 }) {
  if (typeof dumpFile !== "string" || dumpFile === "") throw new PgDumpError("restoreDumpToIsolated needs a dump file path.");
  if (!reference || typeof reference !== "object") throw new PgDumpError("restoreDumpToIsolated needs a reference object (counts and fingerprints).");
  const { initdb, pg_ctl: pgCtl } = findPgServerBinaries(serverDir);
  const port = await freePort(5433);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tif-live-isolated-"));
  const dbName = "theaifact_restore";
  const host = "127.0.0.1";
  const result = { counts: {}, fingerprints: {}, sequences: {}, policies: 0, grants: {}, mismatches: [], restoreOnly: [], functions: {}, triggers: {}, extraTables: {} };
  try {
    fs.chownSync(dataDir, 1000, 1000);
    const init = runAsPgtest(`"${initdb}" -D "${dataDir}" -U postgres --auth=trust`, { timeoutMs });
    if (init.status !== 0) {
      throw new PgDumpError(`initdb failed: ${(init.stderr || init.stdout || "").trim().slice(0, 300)}`);
    }
    const start = runAsPgtest(
      `"${pgCtl}" -D "${dataDir}" -o '-p ${port} -c listen_addresses=127.0.0.1 -c jit=off -c TimeZone=UTC -c unix_socket_directories=${dataDir}' -l "${dataDir}/server.log" start`,
      { timeoutMs }
    );
    if (start.status !== 0) {
      const log = fs.existsSync(path.join(dataDir, "server.log")) ? fs.readFileSync(path.join(dataDir, "server.log"), "utf8").slice(-500) : "";
      throw new PgDumpError(`Isolated PostgreSQL server failed to start: ${log || (start.stderr || "").trim().slice(0, 300)}`);
    }
    try {
      // Wait for the server to accept connections.
      let ready = false;
      for (let i = 0; i < 30; i += 1) {
        const probe = spawnSync("psql", ["-h", host, "-p", String(port), "-U", "postgres", "-d", "postgres", "-t", "-A", "-c", "SELECT 1"], { encoding: "utf8", timeout: 5000 });
        if (probe.status === 0) { ready = true; break; }
        await new Promise((r) => setTimeout(r, 500));
      }
      if (!ready) throw new PgDumpError("Isolated PostgreSQL server did not accept connections in time.");
      const created = spawnSync("psql", ["-h", host, "-p", String(port), "-U", "postgres", "-d", "postgres", "-t", "-A", "-c", `CREATE DATABASE ${dbName}`], { encoding: "utf8", timeout: timeoutMs });
      if (created.status !== 0) throw new PgDumpError(`Could not create the isolated database: ${(created.stderr || "").trim().slice(0, 300)}`);
      // The dump was created by backup_reader, whose policies reference
      // the role and the Supabase auth.uid() function. Create the roles
      // (no password) so the restore can apply the ACLs and policies,
      // and stub auth.uid() (Supabase Auth does not exist here) so the
      // policy definitions parse. The roles and the stub hold no data
      // and are dropped with the temporary database. The stub returns
      // NULL, matching the pglite restore test; the RLS probes are
      // labeled simulation there and are not live evidence.
      // service_role is included because the live dump carries GRANTs
      // to Supabase's service_role (REFERENCES, TRIGGER, TRUNCATE on
      // the tables); without it pg_restore fails with "role
      // service_role does not exist". Found by the first live B2 run.
      const role = spawnSync("psql", ["-h", host, "-p", String(port), "-U", "postgres", "-d", dbName, "-t", "-A", "-c", "CREATE SCHEMA IF NOT EXISTS auth; CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$; CREATE ROLE backup_reader LOGIN NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;"], { encoding: "utf8", timeout: timeoutMs });
      if (role.status !== 0) throw new PgDumpError(`Could not create the restore roles: ${(role.stderr || "").trim().slice(0, 300)}`);
      // Restore with a filtered TOC list. A whole-public-schema dump
      // carries two entry kinds that cannot be applied to a fresh
      // database and must be skipped, or pg_restore exits 1: the
      // public SCHEMA entry (the schema already exists in the
      // target) and the Supabase DEFAULT ACL entries (they name the
      // supabase_admin role, which does not exist here). Both kinds
      // are about the schema and future objects, not the backed-up
      // data: skipping them loses no table, row, function, trigger,
      // policy, or grant. The dump itself still holds them, so a
      // real disaster restore into a Supabase project (where both
      // the schema and the role exist) can apply them. A dump taken
      // with the old per-table list has neither kind, so the
      // filtered list is identical to the full list for it.
      const listing = listDumpObjects({ dumpFile, pgRestorePath });
      const rawList = execFileSync(pgRestorePath, ["--list", dumpFile], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const filteredList = rawList
        .split("\n")
        .filter((line) => {
          if (line.startsWith(";") || line.trim() === "") return true;
          if (/ SCHEMA - public /.test(line)) return false;
          if (/ DEFAULT ACL /.test(line)) return false;
          return true;
        })
        .join("\n");
      const listFile = path.join(os.tmpdir(), `tif-live-restore-list-${process.pid}-${Date.now()}.txt`);
      fs.writeFileSync(listFile, filteredList);
      let restore;
      try {
        restore = spawnSync(pgRestorePath, ["-h", host, "-p", String(port), "-U", "postgres", "-d", dbName, "--no-owner", "-L", listFile, dumpFile], { encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
      } finally {
        try { fs.unlinkSync(listFile); } catch { /* best effort */ }
      }
      if (restore.status !== 0) {
        throw new PgDumpError(`pg_restore failed with exit ${restore.status}: ${(restore.stderr || "").trim().slice(0, 500)}`);
      }
      // Counts and fingerprints from the restored database.
      const tableOrder = { tools: "slug", price_changes: "id", newsletter_subscribers: "id", submissions: "id", site_settings: "key" };
      for (const table of PG_TABLES) {
        const count = psqlValue({ host, port, user: "postgres", database: dbName, sql: `SELECT json_build_object('v', count(*)) FROM public.${table}`, timeoutMs });
        result.counts[table] = Number(count);
        const refCount = reference.counts ? reference.counts[table] : null;
        if (refCount !== null && refCount !== undefined && result.counts[table] !== refCount) {
          result.mismatches.push(`${table}: restored count ${result.counts[table]} does not match the reference ${refCount}.`);
        }
        // Fetch the rows as JSON and fingerprint them in Node, with the
        // same canonicalization as the reference.
        const cols = table === "tools"
          ? "slug, name, category, vendor, website, tagline, free_detail, free_short, paid_label, paid_num, comm_status, comm_label, card_required, has_free, catch_text, best_for, official_url, logo_url, free_pros, free_cons, paid_pros, paid_cons, use_cases, alternatives, updates, added_at, last_checked, created_at, updated_at"
          : table === "price_changes"
            ? "id, tool_slug, change_text, change_date, created_at"
            : table === "site_settings"
              ? "key, value"
              : table === "newsletter_subscribers"
                ? "id, email, source, created_at"
                : "id, name, url, category, notes, status, reason, created_at";
        const rows = psqlRows({
          host, port, user: "postgres", database: dbName,
          sql: `SELECT row_to_json(t) FROM (SELECT ${cols} FROM public.${table} ORDER BY ${tableOrder[table]}) t`,
          timeoutMs,
        });
        const fp = fingerprintTable(table, rows);
        result.fingerprints[table] = fp;
        const refFp = reference.fingerprints ? reference.fingerprints[table] : null;
        if (refFp) {
          if (fp !== refFp) result.mismatches.push(`${table}: restored fingerprint ${fp} does not match the reference ${refFp}.`);
        } else {
          result.restoreOnly.push(table);
        }
        // Full-row check on a sample of tools (all 29 columns), when the
        // reference carries sample rows. The aggregate fingerprint above
        // covers 10 fields; the sample check covers the other 19.
        if (table === "tools" && reference.sampleTools && reference.sampleTools.length > 0) {
          const sample = compareToolRows(reference.sampleTools, rows);
          if (!sample.ok) {
            for (const m of sample.mismatches) result.mismatches.push(`sample tool: ${m}`);
          }
        }
      }
      // Sequences: the restored last_value for each of the three.
      for (const seq of PG_SEQUENCES) {
        const v = psqlValue({ host, port, user: "postgres", database: dbName, sql: `SELECT json_build_object('v', last_value) FROM public.${seq}`, timeoutMs });
        result.sequences[seq] = Number(v);
        const refSeq = reference.sequences ? reference.sequences[seq] : null;
        if (refSeq !== null && refSeq !== undefined && result.sequences[seq] !== refSeq) {
          result.mismatches.push(`${seq}: restored last_value ${result.sequences[seq]} does not match the reference ${refSeq}.`);
        }
      }
      // Policies and grants: the dump must carry the 12 policies (9 Task
      // 04 + 3 backup_reader) and backup_reader's 8 SELECT grants.
      const policyCount = psqlValue({ host, port, user: "postgres", database: dbName, sql: "SELECT json_build_object('v', count(*)) FROM pg_policies WHERE schemaname = 'public'", timeoutMs });
      result.policies = Number(policyCount);
      const refPolicies = reference.policies;
      if (refPolicies !== null && refPolicies !== undefined && result.policies !== refPolicies) {
        result.mismatches.push(`policies: restored ${result.policies} does not match the reference ${refPolicies}.`);
      }
      // Grants: backup_reader must hold SELECT on all five tables and
      // SELECT on all three sequences, and nothing else that lets it
      // write. has_table_privilege / has_sequence_privilege are used
      // (rather than the information_schema grant views, which split
      // table and sequence privileges across different views) so the
      // count is the effective privilege, including any inherited grant.
      const tableGrantCount = psqlValue({
        host, port, user: "postgres", database: dbName,
        sql: "SELECT json_build_object('v', (SELECT count(*) FROM (VALUES ('tools'), ('price_changes'), ('newsletter_subscribers'), ('submissions'), ('site_settings')) AS t(name) WHERE has_table_privilege('backup_reader', 'public.' || t.name, 'SELECT')))",
        timeoutMs,
      });
      result.grants.backupReaderSelectTables = Number(tableGrantCount);
      const seqGrantCount = psqlValue({
        host, port, user: "postgres", database: dbName,
        sql: "SELECT json_build_object('v', (SELECT count(*) FROM (VALUES ('price_changes_id_seq'), ('newsletter_subscribers_id_seq'), ('submissions_id_seq')) AS s(name) WHERE has_sequence_privilege('backup_reader', 'public.' || s.name, 'SELECT')))",
        timeoutMs,
      });
      result.grants.backupReaderSelectSequences = Number(seqGrantCount);
      result.grants.backupReaderSelect = result.grants.backupReaderSelectTables + result.grants.backupReaderSelectSequences;
      const refGrants = reference.grants ? reference.grants.backupReaderSelect : null;
      if (refGrants !== null && refGrants !== undefined && result.grants.backupReaderSelect !== refGrants) {
        result.mismatches.push(`backup_reader SELECT grants: restored ${result.grants.backupReaderSelect} (tables ${result.grants.backupReaderSelectTables}, sequences ${result.grants.backupReaderSelectSequences}) does not match the reference ${refGrants}.`);
      }
      if (result.grants.backupReaderSelectTables !== 5) {
        result.mismatches.push(`backup_reader SELECT on tables: restored ${result.grants.backupReaderSelectTables} of 5.`);
      }
      if (result.grants.backupReaderSelectSequences !== 3) {
        result.mismatches.push(`backup_reader SELECT on sequences: restored ${result.grants.backupReaderSelectSequences} of 3.`);
      }
      // Objects named in the dump listing must exist in the restored
      // database: every function, every trigger, and every table
      // beyond the five catalog tables (with its row count recorded;
      // the rate-limit rows are ephemeral, so no fingerprint is
      // compared for them). Names come from the dump listing itself
      // and are validated to plain identifiers before interpolation.
      const ident = (name) => {
        if (!/^[A-Za-z0-9_]+$/.test(name)) throw new PgDumpError(`Refusing to check a dump-listing name that is not a plain identifier: ${name}`);
        return name;
      };
      for (const fn of listing.functions) {
        const n = psqlValue({ host, port, user: "postgres", database: dbName, sql: `SELECT json_build_object('v', count(*)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = '${ident(fn)}'`, timeoutMs });
        result.functions[fn] = Number(n);
        if (Number(n) < 1) result.mismatches.push(`function ${fn}: named in the dump listing but missing in the restored database.`);
      }
      for (const tr of listing.triggers) {
        const n = psqlValue({ host, port, user: "postgres", database: dbName, sql: `SELECT json_build_object('v', count(*)) FROM pg_trigger WHERE tgname = '${ident(tr)}'`, timeoutMs });
        result.triggers[tr] = Number(n);
        if (Number(n) < 1) result.mismatches.push(`trigger ${tr}: named in the dump listing but missing in the restored database.`);
      }
      for (const t of listing.extraTables) {
        const exists = psqlValue({ host, port, user: "postgres", database: dbName, sql: `SELECT json_build_object('v', count(*)) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '${ident(t)}'`, timeoutMs });
        if (Number(exists) !== 1) {
          result.mismatches.push(`extra table ${t}: named in the dump listing but missing in the restored database.`);
          continue;
        }
        const count = psqlValue({ host, port, user: "postgres", database: dbName, sql: `SELECT json_build_object('v', count(*)) FROM public.${ident(t)}`, timeoutMs });
        result.extraTables[t] = Number(count);
      }
      // backup_reader must remain restricted in the restored database:
      // it can read the five tables and cannot write. The check runs as
      // postgres with SET ROLE inside a transaction that is rolled back,
      // so the probe writes nothing.
      const probe = spawnSync("psql", ["-h", host, "-p", String(port), "-U", "postgres", "-d", dbName, "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c",
        "BEGIN; SET ROLE backup_reader; SELECT count(*) FROM public.tools; INSERT INTO public.site_settings (key, value) VALUES ('probe','x'); ROLLBACK;"], { encoding: "utf8", timeout: timeoutMs });
      const probeOut = (probe.stdout || "") + (probe.stderr || "");
      if (probe.status === 0) {
        result.mismatches.push("backup_reader INSERT into site_settings succeeded in the restored database; it must be denied.");
      } else if (!/permission denied|insufficient privilege/i.test(probeOut)) {
        result.mismatches.push(`backup_reader write probe failed with an unexpected error (not permission denied): ${probeOut.slice(0, 200)}`);
      }
    } finally {
      runAsPgtest(`"${pgCtl}" -D "${dataDir}" stop`, { timeoutMs });
    }
  } finally {
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  if (result.mismatches.length > 0) {
    throw new PgDumpError(`Isolated restore verification failed:\n- ${result.mismatches.join("\n- ")}`);
  }
  return result;
}
