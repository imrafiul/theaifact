// Sync configuration: mode parsing and environment handling.
// No secrets are ever logged by this module.

import fs from "node:fs";
import path from "node:path";

export const MODES = ["dry-run", "validated", "offline"];

export const USAGE = [
  "Usage: node scripts/sync-from-supabase.mjs --mode=<dry-run|validated|offline>",
  "",
  "Modes:",
  "  dry-run    Fetch, validate and compare. Never writes any file: it takes",
  "             no lock and runs no journal recovery, so a live lock or an",
  "             incomplete journal entry is left untouched.",
  "  validated  Fetch, validate fully, then write only if every check passes.",
  "             Any failure exits non-zero and leaves the original files untouched.",
  "  offline    Fetch nothing. Validate the local catalog files only.",
  "",
  "The mode must be given explicitly with --mode or the SYNC_MODE environment",
  "variable. There is no default mode and no silent fallback.",
  "",
  "Environment:",
  "  SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL       Supabase project URL",
  "  SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY  Publishable anon key",
  "  SYNC_PAGE_SIZE    Rows per REST page (default 1000)",
  "  SYNC_TIMEOUT_MS   Fetch timeout per page in ms (default 30000)",
  "  SYNC_DATA_DIR     Data directory override (default <repo>/data)",
].join("\n");

// Tiny .env parser. No dependency. Only sets variables that are not already
// present in process.env, so real environment values always win.
export function loadEnvFiles(root) {
  // Test-only opt-out (Task 06C, point 6): the sync test that asserts
  // missing env vars must be able to run with no .env.local loaded, even
  // when the repo has one. Production never sets this variable.
  if (process.env.SKIP_ENV_FILES) return;
  for (const name of [".env.local", ".env"]) {
    const file = path.join(root, name);
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const body = line.startsWith("export ") ? line.slice(7).trim() : line;
      const eq = body.indexOf("=");
      if (eq <= 0) continue;
      const key = body.slice(0, eq).trim();
      let value = body.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = value;
      }
    }
  }
}

export function parseArgs(argv) {
  let mode = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") return { mode: null, help: true };
    if (arg.startsWith("--mode=")) {
      mode = arg.slice("--mode=".length);
    } else if (arg === "--mode") {
      mode = argv[i + 1] ?? null;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { mode, help: false };
}

function decodeJwtRole(key) {
  // A Supabase key is a JWT with three dot-separated parts. Decode the
  // payload only to check the role claim; the key itself is never logged.
  const parts = key.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    );
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

export function rejectServiceRoleKey(key) {
  if (!key) return;
  if (key.startsWith("sb_secret_")) {
    throw new Error(
      "Refusing to use a Supabase secret (service_role) key. Only the publishable anon key is allowed."
    );
  }
  if (decodeJwtRole(key) === "service_role") {
    throw new Error(
      "Refusing to use a Supabase service_role key. Only the publishable anon key is allowed."
    );
  }
}

function positiveInt(value, name, fallback) {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`${name} must be a positive integer, got: ${value}`);
  }
  return n;
}

// Resolve the full sync configuration. Throws on any problem; the CLI turns
// that into a usage or configuration error with exit code 2 or 1.
export function getConfig({ argv, env, root }) {
  const { mode: argMode, help } = parseArgs(argv);
  if (help) return { help: true };
  const mode = argMode || env.SYNC_MODE || null;
  if (!mode) {
    throw Object.assign(new Error("No sync mode given."), { code: "USAGE" });
  }
  if (!MODES.includes(mode)) {
    throw Object.assign(
      new Error(`Unknown sync mode: ${mode}. Expected one of: ${MODES.join(", ")}.`),
      { code: "USAGE" }
    );
  }

  const dataDir = env.SYNC_DATA_DIR
    ? path.resolve(env.SYNC_DATA_DIR)
    : path.join(root, "data");

  const config = {
    mode,
    root,
    dataDir,
    supabaseUrl:
      env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || null,
    anonKey:
      env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || null,
    pageSize: positiveInt(env.SYNC_PAGE_SIZE, "SYNC_PAGE_SIZE", 1000),
    timeoutMs: positiveInt(env.SYNC_TIMEOUT_MS, "SYNC_TIMEOUT_MS", 30000),
    testMode: env.SYNC_TEST_MODE === "1",
    testFailAfterBackup: env.SYNC_TEST_FAIL_AFTER_BACKUP === "1",
    testFailBetweenRenames: env.SYNC_TEST_FAIL_BETWEEN_RENAMES === "1",
    testCrashAfterToolsRename: env.SYNC_TEST_CRASH_AFTER_TOOLS_RENAME === "1",
    testCrashAfterJournal: env.SYNC_TEST_CRASH_AFTER_JOURNAL === "1",
  };

  if (config.mode !== "offline") {
    if (!config.supabaseUrl || !config.anonKey) {
      throw Object.assign(
        new Error(
          "SUPABASE_URL and SUPABASE_ANON_KEY are required in dry-run and validated mode. " +
            "Set them in the environment or in .env.local (see .env.example). " +
            "Use --mode=offline to build from the local catalog without fetching."
        ),
        { code: "CONFIG" }
      );
    }
    rejectServiceRoleKey(config.anonKey);
  }

  return config;
}
