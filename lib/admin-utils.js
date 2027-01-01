// Admin dashboard shared logic.
//
// This module has no JSX and no browser APIs, so node --test can import it
// directly. The dashboard component calls these helpers; the tests cover
// them with fixtures and a mocked Supabase client.
//
// Security note: the frontend admin check here (checkAdminAccess) is an
// extra safeguard only. It calls the is_admin database function via RPC
// and trusts only an exact true result. Row Level Security is the real
// boundary: the live policies allow data writes and private reads only
// to the admin UID, so an ordinary signed-in user gets 42501 denials
// from the database itself even if this frontend check were bypassed.
// Never trust editable user metadata. Deny access by default.

export const COMM_STATUSES = [
  { value: "na", label: "Not confirmed" },
  { value: "no", label: "Banned on free plan" },
  { value: "yes", label: "Allowed" },
  { value: "yes-caveat", label: "Allowed with conditions" },
  { value: "paid", label: "Paid plans only" },
];

export const COMM_STATUS_VALUES = COMM_STATUSES.map((s) => s.value);

const COMM_STATUS_LABELS = Object.fromEntries(
  COMM_STATUSES.map((s) => [s.value, s.label])
);

export function commStatusLabel(v) {
  return COMM_STATUS_LABELS[v] || "Unknown";
}

export function isValidCommStatus(v) {
  return COMM_STATUS_VALUES.includes(v);
}

export function isValidHttpUrl(raw) {
  if (typeof raw !== "string") return false;
  const s = raw.trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// Parses a paid-price input. Empty means "no paid price recorded".
// Returns { ok: true, value: number|null } or { ok: false, error }.
export function parsePaidNum(raw) {
  if (raw === "" || raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return { ok: false, error: "First paid price must be a number." };
  }
  if (n < 0) {
    return { ok: false, error: "First paid price cannot be negative." };
  }
  return { ok: true, value: n };
}

// GA4 measurement ID: G- followed by letters and numbers. Empty means
// "no GA4 ID set" and is allowed; a non-empty value must match the format.
export function isValidGa4Id(v) {
  const s = String(v ?? "").trim();
  return s === "" || /^G-[A-Za-z0-9]+$/.test(s);
}

export function todayString() {
  return new Date().toISOString().slice(0, 10);
}

// Validates a last_checked date: a real YYYY-MM-DD date, not in the
// future, and not before the tool's added_at (when added_at is known).
// Returns { ok: true } or { ok: false, error }.
export function validateLastChecked(date, addedAt) {
  const s = String(date ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return {
      ok: false,
      error: "Checked date must be a real date in YYYY-MM-DD format.",
    };
  }
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return {
      ok: false,
      error: "Checked date must be a real date in YYYY-MM-DD format.",
    };
  }
  if (s > todayString()) {
    return { ok: false, error: "Checked date cannot be in the future." };
  }
  if (addedAt) {
    const a = String(addedAt).trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(a) && s < a) {
      return {
        ok: false,
        error: "Checked date cannot be before the tool was added.",
      };
    }
  }
  return { ok: true };
}

// CSV cell escaping with formula-injection protection. A cell whose
// value starts with =, +, -, @, a tab, or a carriage return is prefixed
// with a single quote so a spreadsheet does not execute it as a formula.
export function csvEscape(v) {
  const s = String(v ?? "");
  const dangerous =
    s.length > 0 && ["=", "+", "-", "@", "\t", "\r"].includes(s[0]);
  const body = dangerous ? "'" + s : s;
  if (/[",\n\r]/.test(body)) {
    return '"' + body.replace(/"/g, '""') + '"';
  }
  return body;
}

export function formatValue(v) {
  if (v === null || v === undefined || v === "") return "(empty)";
  return String(v);
}

// Compares the editable fact fields between the stored tool and the form.
// paid_num is compared numerically, so "20" and 20 count as the same.
export function diffFactFields(tool, form, factFields) {
  const changes = [];
  for (const fld of factFields) {
    const oldRaw = tool[fld.key] ?? "";
    const newRaw = form[fld.key] ?? "";
    let same;
    if (fld.key === "paid_num") {
      const o =
        oldRaw === "" || oldRaw === null ? null : Number(oldRaw);
      const n =
        newRaw === "" || newRaw === null ? null : Number(newRaw);
      same =
        (o === null && n === null) ||
        (o !== null && n !== null && o === n);
    } else if (fld.key === "card_required") {
      const norm = (v) => v === null || v === undefined || v === "" || v === "unknown" ? null : v === true || v === "true";
      same = norm(oldRaw) === norm(newRaw);
    } else {
      same = String(oldRaw) === String(newRaw);
    }
    if (!same) {
      changes.push({
        key: fld.key,
        label: fld.label,
        oldValue: oldRaw,
        newValue: newRaw,
      });
    }
  }
  return changes;
}

// NOTE (Task 05B corrections, Point 2): buildHistoryText was removed
// here. History text is now written only by the database trigger
// (02-price-history-trigger-v2.sql), in the same transaction as the tool
// update. The dashboard no longer builds history text at all: it only
// needs diffFactFields to decide what changed and to name the changed
// fields in the confirmation message. The trigger cannot add the
// "(source: ...)" suffix, because the source URL is a dashboard form
// field, not a tools column, so trigger-written rows carry no source
// suffix. That is a deliberate, documented difference from the old
// client-written rows.

// Frontend admin check. Calls the is_admin database function via RPC
// and trusts only an exact true result. A successful query returning
// zero rows is NOT proof of admin access, so this check never reads a
// table to decide. Returns { status: "admin" } only when the RPC
// returns exactly true; { status: "denied" } when it returns false.
// Any other outcome (RPC error, null or ambiguous result, network
// failure, thrown exception) is { status: "error", message }, except
// the function-not-found case: when is_admin does not exist yet
// (PostgREST 404 / code PGRST202 / "Could not find the function"), the
// check is not available, so it returns a clean denial with a clear
// message, not a crash and not a fallback to any other check.
function isFunctionNotFound(err) {
  if (!err) return false;
  if (err.code === "PGRST202") return true;
  if (err.status === 404) return true;
  return /could not find the function/i.test(String(err.message || ""));
}

const ADMIN_NOT_ENABLED_MESSAGE =
  "Admin verification is not available yet: the is_admin check has not been enabled. Contact the site owner.";

export async function checkAdminAccess(db) {
  try {
    const { data, error } = await db.rpc("is_admin");
    if (error) {
      if (isFunctionNotFound(error)) {
        return { status: "denied", message: ADMIN_NOT_ENABLED_MESSAGE };
      }
      return {
        status: "error",
        message: error.message || "Admin check failed.",
      };
    }
    if (data === true) return { status: "admin" };
    if (data === false) return { status: "denied" };
    return {
      status: "error",
      message: "Admin check returned an unexpected result. Try again.",
    };
  } catch (err) {
    if (isFunctionNotFound(err)) {
      return { status: "denied", message: ADMIN_NOT_ENABLED_MESSAGE };
    }
    return {
      status: "error",
      message: (err && err.message) || "Admin check failed.",
    };
  }
}

const STAT_QUERIES = [
  {
    key: "total",
    label: "Total tools",
    run: (db) =>
      db.from("tools").select("slug", { count: "exact", head: true }),
  },
  {
    key: "free",
    label: "Tools with a free plan",
    run: (db) =>
      db
        .from("tools")
        .select("slug", { count: "exact", head: true })
        .eq("has_free", true),
  },
  {
    key: "noFree",
    label: "Tools without a free plan",
    run: (db) =>
      db
        .from("tools")
        .select("slug", { count: "exact", head: true })
        .eq("has_free", false),
  },
  {
    key: "blocked",
    label: "Free bans commercial use",
    run: (db) =>
      db
        .from("tools")
        .select("slug", { count: "exact", head: true })
        .eq("comm_status", "no"),
  },
  {
    key: "allowed",
    label: "Commercial allowed on free",
    run: (db) =>
      db
        .from("tools")
        .select("slug", { count: "exact", head: true })
        .eq("comm_status", "yes"),
  },
  {
    key: "condAllowed",
    label: "Commercial allowed with conditions",
    run: (db) =>
      db
        .from("tools")
        .select("slug", { count: "exact", head: true })
        .eq("comm_status", "yes-caveat"),
  },
  {
    key: "notConfirmed",
    label: "Commercial use not confirmed",
    run: (db) =>
      db
        .from("tools")
        .select("slug", { count: "exact", head: true })
        .eq("comm_status", "na"),
  },
  {
    key: "paidOnly",
    label: "Paid plans only",
    run: (db) =>
      db
        .from("tools")
        .select("slug", { count: "exact", head: true })
        .eq("comm_status", "paid"),
  },
  {
    key: "subscribers",
    label: "Newsletter subscribers",
    run: (db) =>
      db
        .from("newsletter_subscribers")
        .select("id", { count: "exact", head: true }),
  },
  {
    key: "pending",
    label: "Pending submissions",
    run: (db) =>
      db
        .from("submissions")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
  },
  {
    key: "changesMonth",
    label: "Price changes this month",
    run: (db) =>
      db
        .from("price_changes")
        .select("id", { count: "exact", head: true })
        .gte("change_date", firstOfMonthString()),
  },
];

export function firstOfMonthString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

// Loads all dashboard counts from the database. A count of zero is a real
// answer and is returned as 0; a failed request returns an error that
// names the request, so zero is never confused with failure.
export async function loadDashboardStats(db) {
  const results = await Promise.all(STAT_QUERIES.map((q) => q.run(db)));
  const badIndex = results.findIndex((r) => r && r.error);
  if (badIndex >= 0) {
    return {
      stats: null,
      error: `Could not load stats (request "${STAT_QUERIES[badIndex].label}" failed: ${results[badIndex].error.message})`,
    };
  }
  const stats = {};
  STAT_QUERIES.forEach((q, i) => {
    stats[q.key] = results[i].count ?? 0;
  });
  return { stats, error: null };
}

export async function loadNewestTools(db, limit = 5) {
  const { data, error } = await db
    .from("tools")
    .select("slug, name, category, added_at")
    .order("added_at", { ascending: false })
    .order("name")
    .limit(limit);
  if (error) {
    return { items: [], error: "Could not load newest tools: " + error.message };
  }
  return { items: data || [], error: null };
}

export async function loadLatestChanges(db, limit = 5) {
  const { data, error } = await db
    .from("price_changes")
    .select("id, tool_slug, change_text, change_date")
    .order("change_date", { ascending: false })
    .limit(limit);
  if (error) {
    return {
      items: [],
      error: "Could not load latest price changes: " + error.message,
    };
  }
  return { items: data || [], error: null };
}

// Saves edited facts for one tool.
// Rules: validate first; if nothing changed and the admin did not tick
// "re-verified", write nothing at all (no last_checked change, no
// history row). Editing facts does NOT change last_checked: the checked
// date is preserved unless the admin explicitly ticks re-verify AND
// supplies a source URL, in which case last_checked is set to today.
// A re-verify without a source is refused and writes nothing. The
// patch includes ONLY the fields the admin actually changed (plus
// last_checked only on an approved re-verify), so unchanged fields are
// never sent and never overwritten. An empty website or logo_url stores
// Catalog-write freeze (Task 08.0, Point 2, prepared patch, NOT yet
// in the release candidate). The freeze flag lives in site_settings
// under the key catalog_write_freeze. The database guard trigger
// (00-catalog-write-freeze.sql) is the enforcement and stops every
// writer, including old dashboard tabs. This pre-check is only a
// courtesy: it lets the NEW dashboard refuse a save with a clear
// message before a request is attempted, instead of letting the
// request fail at the database. The dashboard already displays the
// returned error text (AdminDashboard.jsx shows result.error), so
// no component change is needed.
export const CATALOG_WRITE_FREEZE_KEY = "catalog_write_freeze";

export const CATALOG_WRITE_FREEZE_MESSAGE =
  "Catalog writes are paused during the release maintenance window. " +
  "Your change was not saved. Try again after the window ends.";

// Returns true only when the freeze flag is exactly 'on'. A read
// error fails closed: the caller refuses the write and says the
// freeze could not be checked, because the database trigger is the
// backstop and a write attempted while the check is unknown must
// not go through on a guess.
export async function isCatalogWriteFrozen(db) {
  const { data, error } = await db
    .from("site_settings")
    .select("value")
    .eq("key", CATALOG_WRITE_FREEZE_KEY)
    .maybeSingle();
  if (error) {
    return {
      frozen: null,
      error:
        "Could not check whether catalog writes are paused. " +
        "Nothing was saved. Try again.",
    };
  }
  return { frozen: data?.value === "on", error: null };
}

// null. History is append-only and is written ONLY by the database
// trigger (02-price-history-trigger-v2.sql), in the same transaction as
// the tool update. This function makes exactly one write (the tools
// update) and never inserts into price_changes, so an edit can never
// log twice. A trigger failure aborts the whole transaction, so the
// tool update fails too, and this function reports that as a plain
// save failure (saved: false), never as a partial success, and never
// claims history was written when it was not.
export async function saveToolFacts(
  db,
  { slug, tool, form, factFields, reverify, source }
) {
  if (!isValidCommStatus(form.comm_status)) {
    return {
      saved: false,
      error: `Commercial use must be one of: ${COMM_STATUS_VALUES.join(
        ", "
      )}.`,
    };
  }
  const paid = parsePaidNum(form.paid_num);
  if (!paid.ok) return { saved: false, error: paid.error };
  const cleanSource = String(source || "").trim();
  if (cleanSource && !isValidHttpUrl(cleanSource)) {
    return {
      saved: false,
      error: "Source URL must be a valid http(s) address.",
    };
  }
  for (const key of ["website", "logo_url"]) {
    if (key in form) {
      const v = String(form[key] ?? "").trim();
      if (v && !isValidHttpUrl(v)) {
        return {
          saved: false,
          error:
            (key === "website" ? "Website" : "Logo URL") +
            " must be a valid http(s) address.",
        };
      }
    }
  }
  if (reverify && !cleanSource) {
    return {
      saved: false,
      error:
        "Re-verification requires a source URL. Supply the official page you checked, then try again.",
    };
  }
  const changes = diffFactFields(tool, form, factFields);
  if (changes.length === 0 && !reverify) {
    return { saved: false, reason: "no-changes" };
  }
  if (reverify) {
    const checked = validateLastChecked(
      todayString(),
      tool ? tool.added_at : null
    );
    if (!checked.ok) return { saved: false, error: checked.error };
  }
  const patch = {};
  for (const c of changes) {
    if (c.key === "paid_num") {
      patch[c.key] = paid.value;
    } else if (c.key === "card_required") {
      patch[c.key] = form[c.key] === null || form[c.key] === "unknown" ? null : Boolean(form[c.key]);
    } else if (c.key === "website" || c.key === "logo_url") {
      const v = String(form[c.key] ?? "").trim();
      patch[c.key] = v === "" ? null : v;
    } else {
      patch[c.key] = form[c.key];
    }
  }
  if (reverify) patch.last_checked = todayString();
  const freeze = await isCatalogWriteFrozen(db);
  if (freeze.error) return { saved: false, error: freeze.error };
  if (freeze.frozen) {
    return { saved: false, error: CATALOG_WRITE_FREEZE_MESSAGE };
  }
  const { error } = await db.from("tools").update(patch).eq("slug", slug);
  if (error) return { saved: false, error: "Save failed: " + error.message };
  // No client-side history insert: the database trigger writes the
  // history row in the same transaction as this update. If the trigger
  // fails, the update above fails too and this function already
  // returned saved: false, so a failure is never a partial success.
  return {
    saved: true,
    patch,
    changes,
    reverify: Boolean(reverify),
  };
}

export const TOOL_CATEGORIES = [
  "Chat & Writing",
  "Image & Design",
  "Video & Audio",
  "Developer Tools",
  "Developer APIs",
  "Automation & Agents",
  "Marketing & SEO",
  "Meetings & Transcription",
  "Presentations",
  "Productivity",
  "Research",
  "Translation",
];

// Validates the Add Tool form. Returns the cleaned slug and paid price
// plus a list of error strings (empty when valid).
export function validateAddTool(form) {
  const errors = [];
  const slug = String(form.slug || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-");
  if (!slug) errors.push("Slug is required.");
  if (!String(form.name || "").trim()) errors.push("Tool name is required.");
  if (!isValidHttpUrl(form.official_url)) {
    errors.push(
      "Official pricing page URL is required and must be a valid http(s) address."
    );
  }
  if (!isValidCommStatus(form.comm_status)) {
    errors.push(
      `Commercial use must be one of: ${COMM_STATUS_VALUES.join(", ")}.`
    );
  }
  const paid = parsePaidNum(form.paid_num);
  if (!paid.ok) errors.push(paid.error);
  if (form.logo_url && !isValidHttpUrl(form.logo_url)) {
    errors.push("Logo URL must be a valid http(s) address.");
  }
  if (!TOOL_CATEGORIES.includes(form.category)) {
    errors.push("Category is not in the known list.");
  }
  return { errors, slug, paidNum: paid.ok ? paid.value : null };
}

export async function addTool(db, form) {
  const v = validateAddTool(form);
  if (v.errors.length > 0) return { ok: false, errors: v.errors };
  // Slug uniqueness is checked case-insensitively: ilike compares the
  // normalized (lowercase) slug without regard to case, so an existing
  // "ChatGPT" blocks a new "chatgpt" and vice versa.
  const { data: existing, error: checkErr } = await db
    .from("tools")
    .select("slug")
    .ilike("slug", v.slug)
    .maybeSingle();
  if (checkErr) {
    return { ok: false, errors: ["Slug check failed: " + checkErr.message] };
  }
  if (existing) {
    return {
      ok: false,
      errors: [`Slug "${v.slug}" already exists. Pick a different slug.`],
    };
  }
  const officialUrl = String(form.official_url).trim();
  let website = null;
  try {
    website = new URL(officialUrl).origin;
  } catch {
    website = null;
  }
  const row = {
    slug: v.slug,
    name: String(form.name).trim(),
    category: form.category,
    vendor: String(form.vendor || "").trim() || String(form.name).trim(),
    official_url: officialUrl,
    website,
    logo_url: form.logo_url ? String(form.logo_url).trim() : null,
    free_detail: String(form.free_detail || "").trim() || null,
    free_short: String(form.free_short || "").trim() || null,
    paid_label: String(form.paid_label || "").trim() || null,
    paid_num: v.paidNum,
    comm_status: form.comm_status,
    comm_label: String(form.comm_label || "").trim() || null,
    catch_text: String(form.catch_text || "").trim() || null,
    best_for: String(form.best_for || "").trim() || null,
    has_free: Boolean(form.has_free),
    card_required: form.card_required === null || form.card_required === "unknown" ? null : Boolean(form.card_required),
    added_at: todayString(),
    last_checked: todayString(),
  };
  const freeze = await isCatalogWriteFrozen(db);
  if (freeze.error) return { ok: false, errors: [freeze.error] };
  if (freeze.frozen) {
    return { ok: false, errors: [CATALOG_WRITE_FREEZE_MESSAGE] };
  }
  const { error } = await db.from("tools").insert(row);
  if (error) return { ok: false, errors: ["Add failed: " + error.message] };
  return { ok: true, slug: row.slug, name: row.name };
}

export function normalizeUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    return new URL(s).href.replace(/\/$/, "").toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

// Checks one submission for problems the admin must see before approving:
// missing or invalid name and URL, and possible duplicates by URL or name
// against the directory and against other submissions. URL matching is
// exact after normalization; it does not guess that two different pages
// on one domain are the same tool.
export function checkSubmission(submission, tools, submissions) {
  const issues = [];
  const warnings = [];
  const name = String(submission.name || "").trim();
  const url = String(submission.url || "").trim();
  if (!name) issues.push("Missing tool name.");
  if (!url) issues.push("Missing URL.");
  else if (!isValidHttpUrl(url)) {
    issues.push("URL is not a valid http(s) address.");
  }
  if (url && isValidHttpUrl(url)) {
    const norm = normalizeUrl(url);
    const dupTool = tools.find(
      (t) =>
        normalizeUrl(t.official_url) === norm ||
        normalizeUrl(t.website) === norm
    );
    if (dupTool) {
      warnings.push(
        `Possible duplicate: already in the directory as "${dupTool.name}".`
      );
    }
    const dupSub = submissions.find(
      (s) => s.id !== submission.id && normalizeUrl(s.url) === norm
    );
    if (dupSub) {
      warnings.push("Another submission already lists this URL.");
    }
  }
  if (name) {
    const dupName = tools.find(
      (t) => String(t.name).trim().toLowerCase() === name.toLowerCase()
    );
    if (dupName) {
      warnings.push(
        `Possible duplicate: a tool named "${dupName.name}" is already in the directory.`
      );
    }
  }
  return { issues, warnings };
}

// Approving a submission marks it approved with a note and returns the
// prefill for the Add Tool form. Approval alone publishes nothing: the
// tool only enters the directory when the admin saves verified facts.
export async function approveSubmission(db, submission) {
  const { error } = await db.rpc("review_submission", {
    p_submission_id: submission.id,
    p_expected_version: submission.review_version ?? 1,
    p_to_status: "approved",
    p_reason: "Approved by admin: opened in Add Tool for verification.",
    p_candidate: submission.candidate ?? null,
  });
  if (error) return { ok: false, error: "Approve failed: " + error.message };
  return { ok: true, prefill: { name: submission.name, official_url: submission.url, category: submission.category || "Chat & Writing" } };
}

// ---- Publication evidence (Task 05B corrections, Point 3) ----
//
// A tool existing in Supabase is NOT evidence that it has been
// published on the static website. Publication is verified against the
// LIVE deployed catalog, which is the sitemap the build generates from
// the deployed data/tools.json: every published tool has a review page
// at https://www.theaifact.com/<slug>-review/, and the live sitemap lists
// exactly those pages. The check below fetches that sitemap and looks
// for the exact "<slug>-review/" URL. It compares against the LIVE
// deployed catalog, never against the local artifact catalog (which
// may hold tools that were never deployed).
//
// Evidence recorded with a published marker: the live sitemap URL, the
// matched review URL, and the check date, in published_evidence.
// Limitations: the check reflects the last verified deployment, not a
// real-time guarantee (a deploy after the check can change the live
// catalog); the live sitemap fetch may be cached by the CDN, so a very
// fresh deploy may not be visible yet; and a failed or unreachable
// fetch proves nothing, so it stays "unknown" and never marks
// published. The sitemap lists review pages only; the
// /alternatives/<slug>/ URLs in the same sitemap are NOT treated as
// publication evidence, so a slug is matched only on its -review/ URL,
// with an exact match (chatgpt-plus-review does not prove chatgpt).
// Phase 1 sitemap split: the reviews child sitemap lists exactly the
// published review pages, so it is the live catalog evidence source.
export const LIVE_CATALOG_URL = "https://www.theaifact.com/sitemap/reviews.xml";

export function liveReviewUrl(slug) {
  return `https://www.theaifact.com/${slug}-review/`;
}

// Extracts the published tool slugs from sitemap XML text: every
// "<slug>-review/" URL contributes its slug. Pure, so tests can pass
// fixture sitemap text without any network.
export function parseLiveCatalogSlugs(sitemapText) {
  const slugs = new Set();
  const text = String(sitemapText || "");
  const re = /\/([a-z0-9][a-z0-9-]*)-review\//g;
  let m;
  while ((m = re.exec(text)) !== null) slugs.add(m[1]);
  return [...slugs].sort();
}

// Checks one slug against the live deployed catalog.
// Options (all optional, for testability):
//   sitemapText: fixture sitemap text to parse instead of fetching.
//   fetchImpl: fetch function to use (defaults to global fetch).
//   catalogUrl: sitemap URL to fetch (defaults to LIVE_CATALOG_URL).
//   checkedDate: date string to record (defaults to today).
// Returns { status, slug, evidence, checkedAt, catalogUrl, matchedUrl }.
//   status "published": the slug's review URL is in the live sitemap.
//   status "pending": the fetch worked but the slug is absent.
//   status "unknown": the fetch failed, was not OK, or no fetch is
//     available, so publication cannot be verified either way.
export async function checkPublishedInLiveCatalog(slug, options = {}) {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  const catalogUrl = options.catalogUrl || LIVE_CATALOG_URL;
  const checkedAt = options.checkedDate || todayString();
  const matchedUrl = liveReviewUrl(cleanSlug);
  if (!cleanSlug) {
    return {
      status: "unknown",
      slug: cleanSlug,
      evidence: "",
      checkedAt,
      catalogUrl,
      matchedUrl,
    };
  }
  let sitemapText = options.sitemapText;
  if (sitemapText === undefined) {
    const fetchImpl =
      options.fetchImpl ||
      (typeof fetch === "function" ? fetch : null);
    if (!fetchImpl) {
      return {
        status: "unknown",
        slug: cleanSlug,
        evidence: `Live catalog check unavailable: no fetch available to read ${catalogUrl} (checked ${checkedAt}).`,
        checkedAt,
        catalogUrl,
        matchedUrl,
      };
    }
    try {
      const res = await fetchImpl(catalogUrl);
      if (!res || !res.ok) {
        return {
          status: "unknown",
          slug: cleanSlug,
          evidence: `Live catalog check failed: ${catalogUrl} returned ${res ? res.status : "no response"} (checked ${checkedAt}).`,
          checkedAt,
          catalogUrl,
          matchedUrl,
        };
      }
      sitemapText = await res.text();
    } catch (err) {
      return {
        status: "unknown",
        slug: cleanSlug,
        evidence: `Live catalog check failed: could not fetch ${catalogUrl} (${(err && err.message) || "network error"}) (checked ${checkedAt}).`,
        checkedAt,
        catalogUrl,
        matchedUrl,
      };
    }
  }
  const slugs = parseLiveCatalogSlugs(sitemapText);
  if (slugs.includes(cleanSlug)) {
    return {
      status: "published",
      slug: cleanSlug,
      evidence: `Live sitemap ${catalogUrl} lists ${matchedUrl} (checked ${checkedAt}).`,
      checkedAt,
      catalogUrl,
      matchedUrl,
    };
  }
  return {
    status: "pending",
    slug: cleanSlug,
    evidence: `Live sitemap ${catalogUrl} does not list ${matchedUrl} (checked ${checkedAt}).`,
    checkedAt,
    catalogUrl,
    matchedUrl,
  };
}

// Marks an approved submission as published, but only after verifying
// the tool is actually in the LIVE deployed catalog. A tool existing
// in the Supabase tools table is NOT enough: that only proves the tool
// is in the database, not that the static site was built and deployed
// with it. So this helper runs two checks in order: the tool must
// exist in Supabase, AND checkPublishedInLiveCatalog must find the
// slug's review URL in the live sitemap.
//   - Published: updates the submission with published_slug,
//     published_at (today), and published_evidence (the live sitemap
//     URL, the matched review URL, and the check date).
//   - Pending Publication (slug absent from the live catalog): returns
//     { ok: false, status: "pending" } and sets nothing.
//   - Publication Unknown (live catalog fetch failed or unavailable):
//     returns { ok: false, status: "unknown" } and sets nothing.
//   - Never marks published on Supabase existence alone, and never
//     marks published when the live catalog check fails.
// Options are passed through to checkPublishedInLiveCatalog (for
// example a fixture sitemapText or fetchImpl in tests), plus:
//   liveCatalogCheck: a replacement check function
//     (slug) => Promise<check result>, used by tests to inject a
//     canned result without any fetch.
// Requires the published-columns migration (04) plus the evidence
// column migration (04b) to be applied before it can succeed live:
// until then the update fails with a missing-column error and nothing
// is marked published, which is the safe failure.
export async function markSubmissionPublished(
  db,
  submissionId,
  slug,
  options = {}
) {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  if (!cleanSlug) {
    return {
      ok: false,
      status: "error",
      error: "A tool slug is required to mark published.",
    };
  }
  const { data: tool, error: checkErr } = await db
    .from("tools")
    .select("slug")
    .eq("slug", cleanSlug)
    .maybeSingle();
  if (checkErr) {
    return {
      ok: false,
      status: "error",
      error: "Tool check failed: " + checkErr.message,
    };
  }
  if (!tool) {
    return {
      ok: false,
      status: "error",
      error: `Cannot mark published: no tool with slug "${cleanSlug}" exists in the catalog.`,
    };
  }
  const liveCheck = options.liveCatalogCheck
    ? await options.liveCatalogCheck(cleanSlug)
    : await checkPublishedInLiveCatalog(cleanSlug, options);
  if (liveCheck.status === "pending") {
    return {
      ok: false,
      status: "pending",
      error:
        `Not published yet: ${liveReviewUrl(cleanSlug)} is not in the live catalog (${liveCheck.catalogUrl}). ` +
        `The tool is in the database but the site has not been deployed with it. Check the live site after the next build and deploy, then try again.`,
      evidence: liveCheck.evidence,
    };
  }
  if (liveCheck.status !== "published") {
    return {
      ok: false,
      status: "unknown",
      error:
        `Publication could not be verified: the live catalog check failed (${liveCheck.evidence || "no evidence"}). ` +
        `Nothing was marked published. Check the live site, then try again.`,
      evidence: liveCheck.evidence,
    };
  }
  const publishedAt = todayString();
  const { error } = await db
    .from("submissions")
    .update({
      published_slug: cleanSlug,
      published_at: publishedAt,
      published_evidence: liveCheck.evidence,
    })
    .eq("id", submissionId);
  if (error) {
    return {
      ok: false,
      status: "error",
      error: "Mark published failed: " + error.message,
    };
  }
  return {
    ok: true,
    status: "published",
    published_slug: cleanSlug,
    published_at: publishedAt,
    published_evidence: liveCheck.evidence,
  };
}

// Deletes one tool by slug. The dashboard shows a confirmation step
// before calling this helper; the helper itself only deletes.
export async function deleteTool(db, slug) {
  const freeze = await isCatalogWriteFrozen(db);
  if (freeze.error) return { ok: false, error: freeze.error };
  if (freeze.frozen) {
    return { ok: false, error: CATALOG_WRITE_FREEZE_MESSAGE };
  }
  const { data, error } = await db
    .from("tools")
    .delete()
    .eq("slug", slug)
    .select("slug");
  if (error) return { ok: false, error: "Delete failed: " + error.message };
  if (!data || data.length === 0) {
    return {
      ok: false,
      error:
        "Delete failed: no tool was deleted. Check admin authorization and try again.",
    };
  }
  return { ok: true };
}

export function filterSubscribers(subs, query) {
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!q) return subs;
  return subs.filter(
    (s) =>
      String(s.email || "")
        .toLowerCase()
        .includes(q) ||
      String(s.source || "")
        .toLowerCase()
        .includes(q)
  );
}

// Tools list filtering: search matches name or slug, plus category,
// free-plan, and commercial-status filters. Pure, so the tests can
// cover the exact logic the Tools section renders.
export function filterTools(tools, { q, cat, freeFilter, commFilter }) {
  const needle = String(q || "")
    .trim()
    .toLowerCase();
  return tools.filter(
    (t) =>
      (!cat || t.category === cat) &&
      (!freeFilter || (freeFilter === "yes" ? t.has_free : !t.has_free)) &&
      (!commFilter || t.comm_status === commFilter) &&
      (!needle ||
        (t.name + " " + t.slug).toLowerCase().includes(needle))
  );
}

// Rejects a submission with an optional reason. Kept beside
// approveSubmission so both moderation paths are testable.
export async function rejectSubmission(db, id, reason, reviewVersion = 1) {
  const { error } = await db.rpc("review_submission", {
    p_submission_id: id,
    p_expected_version: reviewVersion,
    p_to_status: "rejected",
    p_reason: String(reason || "").trim() || "Rejected by admin.",
    p_candidate: null,
  });
  if (error) return { ok: false, error: "Reject failed: " + error.message };
  return { ok: true };
}

// Settings save guard. Saving is disabled while settings have not loaded
// or loading failed, so a failed load can never clobber stored values
// with empty ones. A bad GA4 ID also blocks the save.
export function canSaveSettings(loaded, loadError, ga4) {
  if (loadError) {
    return {
      ok: false,
      reason:
        "Settings failed to load, so saving is disabled to protect the stored values.",
    };
  }
  if (!loaded) {
    return { ok: false, reason: "Settings have not loaded yet." };
  }
  if (!isValidGa4Id(ga4)) {
    return {
      ok: false,
      reason:
        "GA4 measurement ID must look like G-XXXXXXXXXX (G- followed by letters and numbers).",
    };
  }
  return { ok: true, reason: "" };
}

export async function loadSettings(db) {
  const { data, error } = await db
    .from("site_settings")
    .select("key, value");
  if (error) {
    return { values: null, error: "Could not load settings: " + error.message };
  }
  const values = {};
  (data || []).forEach((r) => {
    values[r.key] = r.value;
  });
  return { values, error: null };
}
