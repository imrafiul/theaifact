// Admin dashboard tests. Local only: fixtures plus a mocked Supabase
// client. Nothing here touches production, writes to a real database, or
// needs the network. Run with: node --test scripts/admin-dashboard.test.mjs
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  COMM_STATUS_VALUES,
  LIVE_CATALOG_URL,
  addTool,
  approveSubmission,
  canSaveSettings,
  checkAdminAccess,
  checkPublishedInLiveCatalog,
  checkSubmission,
  commStatusLabel,
  csvEscape,
  deleteTool,
  diffFactFields,
  filterSubscribers,
  filterTools,
  firstOfMonthString,
  isValidCommStatus,
  isValidGa4Id,
  isValidHttpUrl,
  liveReviewUrl,
  loadDashboardStats,
  loadLatestChanges,
  loadNewestTools,
  markSubmissionPublished,
  parseLiveCatalogSlugs,
  parsePaidNum,
  rejectSubmission,
  saveToolFacts,
  todayString,
  validateAddTool,
  validateLastChecked,
} from "../lib/admin-utils.js";

// ---------- Mock Supabase client ----------
// Chainable query builder that records every call and answers from a
// handler function supplied per test. Awaiting a builder works because
// the builder is thenable, like the real postgrest-js builder.
class MockQuery {
  constructor(client, table) {
    this.client = client;
    this.table = table;
    this.mode = "select";
    this.filters = {};
    this.cols = null;
    this.row = null;
    this.patch = null;
    this.rows = null;
    this.limitN = null;
  }
  select(cols) {
    this.cols = cols;
    if (this.mode === "select") this.mode = "select";
    return this;
  }
  eq(col, val) {
    this.filters[col] = val;
    return this;
  }
  ilike(col, val) {
    this.filters[col] = val;
    this.ilikeUsed = true;
    return this;
  }
  gte(col, val) {
    this.filters[col + "__gte"] = val;
    return this;
  }
  order() {
    return this;
  }
  limit(n) {
    this.limitN = n;
    return this;
  }
  insert(row) {
    this.mode = "insert";
    this.row = row;
    return this;
  }
  update(patch) {
    this.mode = "update";
    this.patch = patch;
    return this;
  }
  delete() {
    this.mode = "delete";
    return this;
  }
  upsert(rows) {
    this.mode = "upsert";
    this.rows = rows;
    return this;
  }
  maybeSingle() {
    return this._run().then((r) => ({
      data: Array.isArray(r.data) ? r.data[0] ?? null : r.data,
      error: r.error ?? null,
    }));
  }
  single() {
    return this._run().then((r) => {
      const d = Array.isArray(r.data) ? r.data[0] : r.data;
      if (!d) {
        return {
          data: null,
          error: { message: "No rows found", code: "PGRST116" },
        };
      }
      return { data: d, error: r.error ?? null };
    });
  }
  then(onF, onR) {
    return this._run().then(onF, onR);
  }
  _run() {
    const q = {
      table: this.table,
      mode: this.mode,
      cols: this.cols,
      filters: { ...this.filters },
      row: this.row,
      patch: this.patch,
      rows: this.rows,
      limit: this.limitN,
      ilikeUsed: Boolean(this.ilikeUsed),
    };
    this.client.calls.push(q);
    return Promise.resolve(this.client.handler(q));
  }
}

class MockClient {
  constructor(handler) {
    this.handler = handler;
    this.calls = [];
  }
  from(table) {
    return new MockQuery(this, table);
  }
  rpc(name) {
    const q = { rpc: name, mode: "rpc" };
    this.calls.push(q);
    return Promise.resolve(this.handler(q));
  }
}

function okRows(data) {
  return { data, error: null };
}
function okCount(count) {
  return { data: [], error: null, count };
}
function fail(message, code) {
  return { data: null, error: { message, code } };
}

// Counts client for loadDashboardStats. Keys are
// table|sorted-filter-entries, e.g. tools|has_free=true.
function countClient(counts, failKey) {
  return new MockClient((q) => {
    const key =
      q.table +
      "|" +
      Object.entries(q.filters)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .sort()
        .join("&");
    if (failKey && key === failKey) {
      return fail("permission denied for table " + q.table, "42501");
    }
    if (key in counts) return okCount(counts[key]);
    return fail("unexpected query in test: " + key, "TEST");
  });
}

// ---------- Fixtures ----------

const FACT_FIELDS = [
  { key: "free_detail", label: "Free detail" },
  { key: "free_short", label: "Free (short)" },
  { key: "paid_label", label: "First paid plan" },
  { key: "paid_num", label: "First paid price (number)" },
  { key: "comm_status", label: "Commercial use on free" },
  { key: "comm_label", label: "Commercial label" },
  { key: "catch_text", label: "Catch" },
  { key: "best_for", label: "Best for" },
  { key: "website", label: "Website" },
  { key: "logo_url", label: "Logo URL" },
];

function toolFixture(overrides = {}) {
  return {
    slug: "chatgpt",
    name: "ChatGPT",
    category: "Chat & Writing",
    vendor: "OpenAI",
    website: "https://chatgpt.com",
    official_url: "https://chatgpt.com/pricing",
    logo_url: "https://chatgpt.com/logo.png",
    free_detail: "Free tier with limits",
    free_short: "Free",
    paid_label: "Plus $20/mo",
    paid_num: 20,
    comm_status: "na",
    comm_label: "",
    catch_text: "Free tier is limited",
    best_for: "Writing",
    has_free: true,
    card_required: false,
    added_at: "2026-11-29",
    last_checked: "2026-12-01",
    ...overrides,
  };
}

function formFromTool(tool) {
  const f = {};
  for (const fld of FACT_FIELDS) f[fld.key] = tool[fld.key] ?? "";
  return f;
}

const SUBSCRIBERS = [
  { id: 1, email: "ana@example.com", source: "footer", created_at: "2026-12-01" },
  { id: 2, email: "bob@example.com", source: "quiz", created_at: "2026-12-02" },
  { id: 3, email: "cara@sample.org", source: "footer", created_at: "2026-12-02" },
];

// ---------- Auth check (RPC is_admin) ----------

describe("checkAdminAccess (frontend admin check via RPC)", () => {
  test("RPC returns true: status admin", async () => {
    const db = new MockClient(() => ({ data: true, error: null }));
    const res = await checkAdminAccess(db);
    assert.equal(res.status, "admin");
    assert.equal(db.calls.length, 1);
    assert.equal(db.calls[0].rpc, "is_admin");
  });

  test("RPC returns false: status denied", async () => {
    const db = new MockClient(() => ({ data: false, error: null }));
    const res = await checkAdminAccess(db);
    assert.equal(res.status, "denied");
  });

  test("RPC returns null: error, not admin", async () => {
    const db = new MockClient(() => ({ data: null, error: null }));
    const res = await checkAdminAccess(db);
    assert.equal(res.status, "error");
    assert.match(res.message, /unexpected result/);
  });

  test("RPC returns an empty or ambiguous result: error, not admin", async () => {
    for (const data of [undefined, {}, [], "yes", 1, ""]) {
      const db = new MockClient(() => ({ data, error: null }));
      const res = await checkAdminAccess(db);
      assert.equal(res.status, "error", `data=${JSON.stringify(data)}`);
    }
  });

  test("RPC errors with function-not-found: clean denial, no crash, no fallback", async () => {
    const db = new MockClient(() => ({
      data: null,
      error: {
        message: "Could not find the function public.is_admin in the schema cache",
        code: "PGRST202",
      },
    }));
    const res = await checkAdminAccess(db);
    assert.equal(res.status, "denied");
    assert.match(res.message, /Admin verification is not available yet/);
    assert.match(res.message, /is_admin check has not been enabled/);
    // No fallback: exactly one call, and it was the RPC, not a table read.
    assert.equal(db.calls.length, 1);
    assert.equal(db.calls[0].rpc, "is_admin");
  });

  test("RPC errors with function-not-found by code alone: clean denial", async () => {
    const db = new MockClient(() => ({
      data: null,
      error: { message: "Not found", code: "PGRST202" },
    }));
    const res = await checkAdminAccess(db);
    assert.equal(res.status, "denied");
    assert.match(res.message, /not been enabled/);
  });

  test("other RPC error is a check failure, not a denial", async () => {
    const db = new MockClient(() => ({
      data: null,
      error: { message: "Failed to fetch" },
    }));
    const res = await checkAdminAccess(db);
    assert.equal(res.status, "error");
    assert.match(res.message, /Failed to fetch/);
  });

  test("RPC throws: error, not a denial", async () => {
    const db = new MockClient(() => {
      throw new Error("network down");
    });
    const res = await checkAdminAccess(db);
    assert.equal(res.status, "error");
    assert.match(res.message, /network down/);
  });

  test("check never queries site_settings at all, it only calls the RPC", async () => {
    const db = new MockClient(() => ({ data: true, error: null }));
    await checkAdminAccess(db);
    assert.equal(db.calls.length, 1);
    assert.equal(db.calls[0].mode, "rpc");
    assert.equal(db.calls[0].rpc, "is_admin");
    assert.equal(db.calls[0].table, undefined);
    // A successful read returning zero rows is not used as proof:
    // the check does not read any table, so an empty table cannot
    // make it return admin. The only admin answer is RPC true.
    const emptyDb = new MockClient(() => ({ data: false, error: null }));
    const res = await checkAdminAccess(emptyDb);
    assert.equal(res.status, "denied");
  });
});

// ---------- Stats ----------

describe("loadDashboardStats", () => {
  const counts = {
    "tools|": 494,
    "tools|has_free=true": 354,
    "tools|has_free=false": 140,
    "tools|comm_status=\"no\"": 41,
    "tools|comm_status=\"yes\"": 45,
    "tools|comm_status=\"yes-caveat\"": 33,
    "tools|comm_status=\"na\"": 361,
    "tools|comm_status=\"paid\"": 14,
    "newsletter_subscribers|": 0,
    "submissions|status=\"pending\"": 0,
    [`price_changes|change_date__gte="${firstOfMonthString()}"`]: 12,
  };

  test("all eleven counts come from the database, none hardcoded", async () => {
    const db = countClient(counts);
    const { stats, error } = await loadDashboardStats(db);
    assert.equal(error, null);
    assert.equal(stats.total, 494);
    assert.equal(stats.free, 354);
    assert.equal(stats.noFree, 140);
    assert.equal(stats.blocked, 41);
    assert.equal(stats.allowed, 45);
    assert.equal(stats.condAllowed, 33);
    assert.equal(stats.notConfirmed, 361);
    assert.equal(stats.paidOnly, 14);
    assert.equal(stats.subscribers, 0);
    assert.equal(stats.pending, 0);
    assert.equal(stats.changesMonth, 12);
  });

  test("commercial buckets add up to the total", async () => {
    const db = countClient(counts);
    const { stats } = await loadDashboardStats(db);
    assert.equal(
      stats.blocked + stats.allowed + stats.condAllowed + stats.notConfirmed + stats.paidOnly,
      stats.total
    );
  });

  test("a zero count is returned as zero, not as an error", async () => {
    const db = countClient(counts);
    const { stats, error } = await loadDashboardStats(db);
    assert.equal(error, null);
    assert.equal(stats.subscribers, 0);
    assert.equal(stats.pending, 0);
  });

  test("a failed request returns an error naming the request", async () => {
    const db = countClient(counts, "tools|comm_status=\"yes\"");
    const { stats, error } = await loadDashboardStats(db);
    assert.equal(stats, null);
    assert.match(error, /Commercial allowed on free/);
    assert.match(error, /permission denied/);
  });

  test("newest tools and latest changes surface load errors", async () => {
    const db = new MockClient(() => fail("boom"));
    const n = await loadNewestTools(db);
    assert.equal(n.error, "Could not load newest tools: boom");
    assert.deepEqual(n.items, []);
    const l = await loadLatestChanges(db);
    assert.equal(l.error, "Could not load latest price changes: boom");
    assert.deepEqual(l.items, []);
  });

  test("newest tools returns rows in order when the read works", async () => {
    const rows = [
      { slug: "b", name: "B", category: "Chat & Writing", added_at: "2026-12-02" },
      { slug: "a", name: "A", category: "Chat & Writing", added_at: "2026-12-01" },
    ];
    const db = new MockClient(() => okRows(rows));
    const n = await loadNewestTools(db);
    assert.equal(n.error, null);
    assert.deepEqual(n.items, rows);
  });
});

// ---------- Field validation ----------

describe("field validation", () => {
  test("comm_status allowlist has exactly the five live values", () => {
    assert.deepEqual([...COMM_STATUS_VALUES].sort(), [
      "na",
      "no",
      "paid",
      "yes",
      "yes-caveat",
    ]);
    for (const v of ["na", "no", "yes", "yes-caveat", "paid"]) {
      assert.equal(isValidCommStatus(v), true);
    }
    for (const v of ["YES", "maybe", "", "free", null, undefined]) {
      assert.equal(isValidCommStatus(v), false);
    }
  });

  test("commStatusLabel never shows a raw unknown code as a fact", () => {
    assert.equal(commStatusLabel("yes"), "Allowed");
    assert.equal(commStatusLabel("yes-caveat"), "Allowed with conditions");
    assert.equal(commStatusLabel("na"), "Not confirmed");
    assert.equal(commStatusLabel("no"), "Banned on free plan");
    assert.equal(commStatusLabel("paid"), "Paid plans only");
    assert.equal(commStatusLabel("weird"), "Unknown");
  });

  test("parsePaidNum: empty means no price, numbers pass, junk fails", () => {
    assert.deepEqual(parsePaidNum(""), { ok: true, value: null });
    assert.deepEqual(parsePaidNum(null), { ok: true, value: null });
    assert.deepEqual(parsePaidNum("20"), { ok: true, value: 20 });
    assert.deepEqual(parsePaidNum("19.99"), { ok: true, value: 19.99 });
    assert.deepEqual(parsePaidNum("0"), { ok: true, value: 0 });
    assert.equal(parsePaidNum("abc").ok, false);
    assert.equal(parsePaidNum("12abc").ok, false);
    assert.equal(parsePaidNum("-5").ok, false);
    assert.equal(parsePaidNum("Infinity").ok, false);
    assert.equal(parsePaidNum("NaN").ok, false);
  });

  test("isValidHttpUrl accepts http and https only", () => {
    assert.equal(isValidHttpUrl("https://example.com/pricing"), true);
    assert.equal(isValidHttpUrl("http://example.com"), true);
    assert.equal(isValidHttpUrl("ftp://example.com"), false);
    assert.equal(isValidHttpUrl("example.com"), false);
    assert.equal(isValidHttpUrl(""), false);
    assert.equal(isValidHttpUrl("   "), false);
    assert.equal(isValidHttpUrl(null), false);
  });

  test("isValidGa4Id accepts empty or G- plus alphanumerics", () => {
    assert.equal(isValidGa4Id(""), true);
    assert.equal(isValidGa4Id("G-TSTM8FKTDH"), true);
    assert.equal(isValidGa4Id("G-123456"), true);
    assert.equal(isValidGa4Id("GTSTM8FKTDH"), false);
    assert.equal(isValidGa4Id("G-"), false);
    assert.equal(isValidGa4Id("G-abc def"), false);
    assert.equal(isValidGa4Id("UA-123456"), false);
  });
});

// ---------- Fact diff ----------
// NOTE (Task 05B corrections, Point 2): buildHistoryText was removed.
// History text is now written only by the database trigger, so the
// dashboard no longer builds history text. diffFactFields still
// decides what changed. The save tests below assert the save never
// touches price_changes and returns no history fields.

describe("diffFactFields", () => {
  test("detects changed fields with old and new values", () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    form.comm_status = "yes";
    const changes = diffFactFields(tool, form, FACT_FIELDS);
    assert.equal(changes.length, 2);
    const labels = changes.map((c) => c.key).sort();
    assert.deepEqual(labels, ["comm_status", "paid_label"]);
    const paid = changes.find((c) => c.key === "paid_label");
    assert.equal(paid.oldValue, "Plus $20/mo");
    assert.equal(paid.newValue, "Plus $25/mo");
  });

  test("no changes returns an empty list", () => {
    const tool = toolFixture();
    const changes = diffFactFields(tool, formFromTool(tool), FACT_FIELDS);
    assert.deepEqual(changes, []);
  });

  test("paid_num compares numerically: '20' and 20 are the same", () => {
    const tool = toolFixture({ paid_num: 20 });
    const form = formFromTool(tool);
    form.paid_num = "20";
    assert.deepEqual(diffFactFields(tool, form, FACT_FIELDS), []);
    form.paid_num = "25";
    const changes = diffFactFields(tool, form, FACT_FIELDS);
    assert.equal(changes.length, 1);
    assert.equal(changes[0].key, "paid_num");
  });
});

// ---------- Tool save flow ----------

describe("saveToolFacts", () => {
  test("unchanged save writes nothing: no update, no history, no date bump", async () => {
    const tool = toolFixture();
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form: formFromTool(tool),
      factFields: FACT_FIELDS,
      reverify: false,
      source: "",
    });
    assert.equal(result.saved, false);
    assert.equal(result.reason, "no-changes");
    assert.equal(db.calls.length, 0);
  });

  test("changed facts update the row, preserve last_checked, and never touch price_changes (the trigger writes history)", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    form.comm_status = "yes";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "https://chatgpt.com/pricing",
    });
    assert.equal(result.saved, true);
    // No client-side history insert at all: exactly one write, the
    // tools update. The database trigger writes the history row in the
    // same transaction. The freeze pre-check adds one read (a
    // site_settings select), so the call count is 2 while the write
    // count stays 1.
    assert.equal(db.calls.filter((c) => c.table === "price_changes").length, 0);
    assert.equal(db.calls.filter((c) => c.mode === "insert").length, 0);
    assert.equal(db.calls.filter((c) => c.mode === "update" || c.mode === "insert" || c.mode === "delete").length, 1);
    assert.equal(db.calls.filter((c) => c.table === "site_settings" && c.mode === "select").length, 1);
    // No history fields in the result: the save never claims history
    // was written, because the dashboard no longer writes it.
    assert.equal("historyWritten" in result, false);
    assert.equal("historyError" in result, false);
    assert.deepEqual(
      result.changes.map((c) => c.key).sort(),
      ["comm_status", "paid_label"]
    );
    const update = db.calls.find((c) => c.mode === "update");
    assert.ok(update);
    assert.equal(update.table, "tools");
    assert.equal(update.patch.paid_label, "Plus $25/mo");
    assert.equal(update.patch.comm_status, "yes");
    // Verification date is preserved on a fact change without re-verify.
    assert.equal("last_checked" in update.patch, false);
    // Partial edit: only the changed fields are sent, nothing else.
    assert.deepEqual(Object.keys(update.patch).sort(), [
      "comm_status",
      "paid_label",
    ]);
  });

  test("reverify only with a source: updates last_checked, writes no history row", async () => {
    const tool = toolFixture();
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form: formFromTool(tool),
      factFields: FACT_FIELDS,
      reverify: true,
      source: "https://chatgpt.com/pricing",
    });
    assert.equal(result.saved, true);
    assert.equal(db.calls.filter((c) => c.mode === "insert").length, 0);
    assert.equal("historyWritten" in result, false);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal(update.patch.last_checked, todayString());
    assert.deepEqual(Object.keys(update.patch), ["last_checked"]);
  });

  test("invalid comm_status is rejected before any write", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.comm_status = "maybe";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /Commercial use must be one of/);
    assert.equal(db.calls.length, 0);
  });

  test("non-numeric paid price is rejected before any write", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_num = "abc";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /must be a number/);
    assert.equal(db.calls.length, 0);
  });

  test("bad source URL is rejected before any write", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "not-a-url",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /Source URL must be a valid/);
    assert.equal(db.calls.length, 0);
  });

  test("failed tool update writes no history row", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient((q) => {
      if (q.mode === "update") return fail("row-level security", "42501");
      return okRows([]);
    });
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /Save failed/);
    assert.equal(db.calls.filter((c) => c.mode === "insert").length, 0);
    assert.equal("historyWritten" in result, false);
    assert.equal("historyError" in result, false);
  });

  test("a failed tool update is a plain save failure, never a partial success (a trigger failure aborts the transaction)", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient((q) => {
      if (q.mode === "update") {
        return fail("trigger failed: insert blocked", "500");
      }
      return okRows([]);
    });
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /Save failed/);
    // The save reports failure, not "saved but history missing": with
    // the trigger, a failed history write aborts the tool update too.
    assert.equal("historyWritten" in result, false);
    assert.equal("historyError" in result, false);
    assert.doesNotMatch(result.error, /history/i);
  });

  test("website and logo_url unchanged are not in the save patch (partial edit)", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.free_short = "Free tier";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "",
    });
    assert.equal(result.saved, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal("website" in update.patch, false);
    assert.equal("logo_url" in update.patch, false);
  });
});

// ---------- Verification dates (Point 2) ----------

describe("validateLastChecked", () => {
  test("a valid past date on or after added_at passes", () => {
    assert.deepEqual(validateLastChecked("2026-12-01", "2026-11-29"), { ok: true });
    assert.deepEqual(validateLastChecked("2026-11-29", "2026-11-29"), { ok: true });
    assert.deepEqual(validateLastChecked("2026-12-01", null), { ok: true });
  });

  test("a future date is refused", () => {
    const future = "2999-01-01";
    const res = validateLastChecked(future, "2026-11-29");
    assert.equal(res.ok, false);
    assert.match(res.error, /future/);
  });

  test("an invalid date is refused", () => {
    for (const bad of ["", "not-a-date", "2026-13-01", "2026-02-30", "2026-1-5", "12/01/2026", "2026-00-10"]) {
      const res = validateLastChecked(bad, "2026-11-29");
      assert.equal(res.ok, false, bad);
      assert.match(res.error, /YYYY-MM-DD/);
    }
  });

  test("a date before added_at is refused", () => {
    const res = validateLastChecked("2026-11-01", "2026-11-29");
    assert.equal(res.ok, false);
    assert.match(res.error, /before the tool was added/);
  });

  test("today passes when added_at is today or earlier", () => {
    assert.equal(validateLastChecked(todayString(), todayString()).ok, true);
  });
});

describe("saveToolFacts verification dates and partial edits", () => {
  test("an unrelated edit leaves last_checked unchanged", async () => {
    const tool = toolFixture({ last_checked: "2026-12-01" });
    const form = formFromTool(tool);
    form.best_for = "Writing and research";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(result.saved, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal("last_checked" in update.patch, false);
    assert.deepEqual(Object.keys(update.patch), ["best_for"]);
  });

  test("a fact change without re-verify leaves last_checked unchanged", async () => {
    const tool = toolFixture({ last_checked: "2026-12-01" });
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(result.saved, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal("last_checked" in update.patch, false);
  });

  test("a re-verify with a source advances the date; the source is not written to history by the dashboard (the trigger owns history and cannot record a source)", async () => {
    const tool = toolFixture({ last_checked: "2026-12-01" });
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: true, source: "https://chatgpt.com/pricing",
    });
    assert.equal(result.saved, true);
    assert.equal(db.calls.filter((c) => c.mode === "insert").length, 0);
    assert.equal("historyWritten" in result, false);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal(update.patch.last_checked, todayString());
  });

  test("a re-verify without a source is refused and writes nothing", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: true, source: "",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /source URL/);
    assert.equal(db.calls.length, 0);
  });

  test("a re-verify without a source is refused even when nothing else changed", async () => {
    const tool = toolFixture();
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form: formFromTool(tool), factFields: FACT_FIELDS, reverify: true, source: "   ",
    });
    assert.equal(result.saved, false);
    assert.equal(db.calls.length, 0);
  });

  test("a fact change with a source but no re-verify keeps last_checked and writes no history row itself", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.free_short = "Free tier";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "https://chatgpt.com/pricing",
    });
    assert.equal(result.saved, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal("last_checked" in update.patch, false);
    assert.equal(db.calls.filter((c) => c.mode === "insert").length, 0);
  });

  test("existing history is preserved: the save writes no history row itself and never updates or deletes old rows", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.free_short = "Free tier";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(result.saved, true);
    assert.equal(db.calls.filter((c) => c.mode === "insert" && c.table === "price_changes").length, 0);
    assert.equal(db.calls.filter((c) => c.mode === "update" && c.table === "price_changes").length, 0);
    assert.equal(db.calls.filter((c) => c.mode === "delete").length, 0);
  });

  test("website and logo_url are editable, validated, and empty stores null", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.website = "https://chatgpt.com/new";
    form.logo_url = "";
    // logo_url empty while stored value exists: clearing it stores null.
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(result.saved, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal(update.patch.website, "https://chatgpt.com/new");
    assert.equal(update.patch.logo_url, null);
  });

  test("a bad website or logo_url is rejected before any write", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.website = "not-a-url";
    const db = new MockClient(() => okRows([]));
    const badSite = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(badSite.saved, false);
    assert.match(badSite.error, /Website must be a valid/);
    assert.equal(db.calls.length, 0);
    const form2 = formFromTool(tool);
    form2.logo_url = "htp:/bad";
    const badLogo = await saveToolFacts(db, {
      slug: tool.slug, tool, form: form2, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(badLogo.saved, false);
    assert.match(badLogo.error, /Logo URL must be a valid/);
    assert.equal(db.calls.length, 0);
  });

  test("paid_num change is stored numerically in a partial patch", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_num = "25";
    const db = new MockClient(() => okRows([]));
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(result.saved, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.deepEqual(update.patch, { paid_num: 25 });
  });
});

// ---------- Add Tool ----------

describe("validateAddTool and addTool", () => {
  function addForm(overrides = {}) {
    return {
      slug: "new-tool",
      name: "New Tool",
      category: "Chat & Writing",
      vendor: "",
      official_url: "https://newtool.example.com/pricing",
      logo_url: "",
      free_detail: "Free tier",
      free_short: "Free",
      paid_label: "Pro $10/mo",
      paid_num: "10",
      comm_status: "na",
      comm_label: "",
      catch_text: "",
      best_for: "",
      has_free: true,
      card_required: false,
      ...overrides,
    };
  }

  test("valid tool inserts with website derived and logo and card flag stored", async () => {
    const db = new MockClient((q) => {
      if (q.mode === "select") return okRows([]);
      return okRows([]);
    });
    const result = await addTool(db, addForm({ logo_url: "https://newtool.example.com/logo.png", card_required: true }));
    assert.equal(result.ok, true);
    assert.equal(result.slug, "new-tool");
    const insert = db.calls.find((c) => c.mode === "insert");
    assert.ok(insert);
    assert.equal(insert.row.website, "https://newtool.example.com");
    assert.equal(insert.row.logo_url, "https://newtool.example.com/logo.png");
    assert.equal(insert.row.card_required, true);
    assert.equal(insert.row.paid_num, 10);
    assert.equal(insert.row.added_at, todayString());
    assert.equal(insert.row.last_checked, todayString());
  });

  test("duplicate slug is rejected and nothing is inserted", async () => {
    const db = new MockClient((q) => {
      if (q.mode === "select") return okRows([{ slug: "new-tool" }]);
      return okRows([]);
    });
    const result = await addTool(db, addForm());
    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /already exists/);
    assert.equal(db.calls.filter((c) => c.mode === "insert").length, 0);
  });

  test("missing official URL is rejected", async () => {
    const db = new MockClient(() => okRows([]));
    const result = await addTool(db, addForm({ official_url: "" }));
    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /Official pricing page URL is required/);
    assert.equal(db.calls.length, 0);
  });

  test("bad official URL is rejected", async () => {
    const db = new MockClient(() => okRows([]));
    const result = await addTool(db, addForm({ official_url: "not-a-url" }));
    assert.equal(result.ok, false);
    assert.equal(db.calls.length, 0);
  });

  test("bad comm_status, bad paid price, and bad logo URL are each rejected", async () => {
    const db = new MockClient(() => okRows([]));
    const badComm = await addTool(db, addForm({ comm_status: "sometimes" }));
    assert.equal(badComm.ok, false);
    const badPaid = await addTool(db, addForm({ paid_num: "free" }));
    assert.equal(badPaid.ok, false);
    const badLogo = await addTool(db, addForm({ logo_url: "htp:/bad" }));
    assert.equal(badLogo.ok, false);
    assert.equal(db.calls.length, 0);
  });

  test("missing slug and name are rejected", () => {
    const v = validateAddTool(addForm({ slug: "", name: "  " }));
    assert.ok(v.errors.length >= 2);
    assert.match(v.errors.join(" "), /Slug is required/);
    assert.match(v.errors.join(" "), /Tool name is required/);
  });

  test("slug is cleaned to lowercase letters, numbers, and hyphens", () => {
    const v = validateAddTool(addForm({ slug: "My New Tool!" }));
    assert.equal(v.errors.length, 0);
    assert.equal(v.slug, "my-new-tool-");
  });
});

// ---------- Submissions ----------

describe("checkSubmission and approveSubmission", () => {
  const tools = [
    toolFixture(),
    toolFixture({ slug: "midjourney", name: "Midjourney", official_url: "https://www.midjourney.com/pricing", website: "https://www.midjourney.com" }),
  ];
  const subs = [
    { id: 1, name: "ChatGPT", url: "https://chatgpt.com/pricing", category: "Chat & Writing", status: "pending" },
  ];

  test("clean submission has no issues and no warnings", () => {
    const s = { id: 9, name: "Brand New", url: "https://brandnew.example.com/", category: "Chat & Writing" };
    const res = checkSubmission(s, tools, subs);
    assert.deepEqual(res.issues, []);
    assert.deepEqual(res.warnings, []);
  });

  test("missing name and missing URL are flagged", () => {
    const res = checkSubmission({ id: 9, name: "", url: "" }, tools, subs);
    assert.ok(res.issues.includes("Missing tool name."));
    assert.ok(res.issues.includes("Missing URL."));
  });

  test("invalid URL is flagged", () => {
    const res = checkSubmission({ id: 9, name: "X", url: "notaurl" }, tools, subs);
    assert.ok(res.issues.includes("URL is not a valid http(s) address."));
  });

  test("URL already in the directory is flagged as a possible duplicate", () => {
    const s = { id: 9, name: "Chat GPT", url: "https://chatgpt.com/pricing" };
    const res = checkSubmission(s, tools, subs);
    assert.ok(res.warnings.some((w) => w.includes("already in the directory")));
  });

  test("name already in the directory is flagged as a possible duplicate", () => {
    const s = { id: 9, name: "midjourney", url: "https://other.example.com/" };
    const res = checkSubmission(s, tools, subs);
    assert.ok(res.warnings.some((w) => w.includes("already in the directory")));
  });

  test("same URL in another submission is flagged", () => {
    const s = { id: 9, name: "ChatGPT", url: "https://chatgpt.com/pricing" };
    const res = checkSubmission(s, tools, subs);
    assert.ok(res.warnings.some((w) => w.includes("Another submission already lists this URL")));
  });

  test("approve sets status approved with a note and returns the prefill", async () => {
    const s = { id: 7, name: "New Tool", url: "https://newtool.example.com/", category: "Productivity" };
    const db = new MockClient(() => okRows([]));
    const res = await approveSubmission(db, s);
    assert.equal(res.ok, true);
    assert.deepEqual(res.prefill, {
      name: "New Tool",
      official_url: "https://newtool.example.com/",
      category: "Productivity",
    });
    const update = db.calls.find((c) => c.mode === "update");
    assert.ok(update);
    assert.equal(update.table, "submissions");
    assert.equal(update.patch.status, "approved");
    assert.match(update.patch.reason, /Approved by admin/);
    assert.equal(update.filters.id, 7);
  });

  test("failed approve update reports the error and returns no prefill", async () => {
    const s = { id: 7, name: "New Tool", url: "https://newtool.example.com/" };
    const db = new MockClient(() => fail("denied", "42501"));
    const res = await approveSubmission(db, s);
    assert.equal(res.ok, false);
    assert.match(res.error, /Approve failed/);
    assert.equal(res.prefill, undefined);
  });
});

// ---------- Point 4: slug case, published marking, delete, failed saves ----------

describe("addTool slug uniqueness is case-insensitive", () => {
  function addForm(overrides = {}) {
    return {
      slug: "ChatGPT",
      name: "ChatGPT Copy",
      category: "Chat & Writing",
      vendor: "",
      official_url: "https://example.com/pricing",
      logo_url: "",
      free_detail: "",
      free_short: "",
      paid_label: "",
      paid_num: "",
      comm_status: "na",
      comm_label: "",
      catch_text: "",
      best_for: "",
      has_free: true,
      card_required: false,
      ...overrides,
    };
  }

  test("an existing slug in a different case blocks the add", async () => {
    const db = new MockClient((q) => {
      if (q.mode === "select") return okRows([{ slug: "ChatGPT" }]);
      return okRows([]);
    });
    const result = await addTool(db, addForm());
    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /already exists/);
    assert.equal(db.calls.filter((c) => c.mode === "insert").length, 0);
  });

  test("the slug check uses ilike, not a case-sensitive eq", async () => {
    const db = new MockClient((q) => {
      if (q.mode === "select") return okRows([]);
      return okRows([]);
    });
    const result = await addTool(db, addForm({ slug: "New-Tool" }));
    assert.equal(result.ok, true);
    const check = db.calls.find((c) => c.mode === "select");
    assert.ok(check);
    assert.equal(check.ilikeUsed, true);
    assert.equal(check.filters.slug, "new-tool");
  });
});

describe("markSubmissionPublished", () => {
  // Fixture live sitemap: the live deployed catalog. chatgpt and claude
  // are published; nothing else is. The /alternatives/ URLs must not
  // count as publication evidence.
  const LIVE_SITEMAP_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://theaifact.com/</loc></url>
<url><loc>https://theaifact.com/chatgpt-review/</loc></url>
<url><loc>https://theaifact.com/alternatives/chatgpt/</loc></url>
<url><loc>https://theaifact.com/claude-review/</loc></url>
<url><loc>https://theaifact.com/alternatives/claude/</loc></url>
<url><loc>https://theaifact.com/chatgpt-plus-review/</loc></url>
</urlset>`;
  const liveOpts = { sitemapText: LIVE_SITEMAP_FIXTURE };

  test("marks published only when the tool exists AND is in the live catalog, with slug, today, and evidence", async () => {
    const db = new MockClient((q) => {
      if (q.table === "tools" && q.mode === "select") return okRows([{ slug: "chatgpt" }]);
      return okRows([]);
    });
    const res = await markSubmissionPublished(db, 7, "chatgpt", liveOpts);
    assert.equal(res.ok, true);
    assert.equal(res.status, "published");
    assert.equal(res.published_slug, "chatgpt");
    assert.equal(res.published_at, todayString());
    assert.match(res.published_evidence, /theaifact\.com\/sitemap\/reviews\.xml/);
    assert.match(res.published_evidence, /chatgpt-review/);
    assert.match(res.published_evidence, new RegExp(todayString()));
    const update = db.calls.find((c) => c.mode === "update" && c.table === "submissions");
    assert.ok(update);
    assert.equal(update.patch.published_slug, "chatgpt");
    assert.equal(update.patch.published_at, todayString());
    assert.equal(update.patch.published_evidence, res.published_evidence);
    assert.equal(update.filters.id, 7);
  });

  test("refuses and sets nothing when the tool does not exist, and never calls the live check", async () => {
    const db = new MockClient((q) => {
      if (q.table === "tools") return okRows([]);
      return okRows([]);
    });
    const res = await markSubmissionPublished(db, 7, "missing-tool", {
      liveCatalogCheck: () => {
        throw new Error("live check must not run when the tool is missing");
      },
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /no tool with slug "missing-tool" exists/);
    assert.equal(db.calls.filter((c) => c.mode === "update").length, 0);
  });

  test("approve alone never sets published_slug or published_at", async () => {
    const s = { id: 7, name: "New Tool", url: "https://newtool.example.com/", category: "Productivity" };
    const db = new MockClient(() => okRows([]));
    const res = await approveSubmission(db, s);
    assert.equal(res.ok, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal("published_slug" in update.patch, false);
    assert.equal("published_at" in update.patch, false);
  });

  test("a failed tool check reports the error and sets nothing", async () => {
    const db = new MockClient(() => fail("denied", "42501"));
    const res = await markSubmissionPublished(db, 7, "chatgpt", liveOpts);
    assert.equal(res.ok, false);
    assert.match(res.error, /Tool check failed/);
    assert.equal(db.calls.filter((c) => c.mode === "update").length, 0);
  });

  test("an empty slug is refused", async () => {
    const db = new MockClient(() => okRows([]));
    const res = await markSubmissionPublished(db, 7, "   ", liveOpts);
    assert.equal(res.ok, false);
    assert.equal(db.calls.length, 0);
  });
});

// ---------- Point 3 corrections: live catalog publication evidence ----------

describe("checkPublishedInLiveCatalog and live catalog states", () => {
  const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://theaifact.com/</loc></url>
<url><loc>https://theaifact.com/chatgpt-review/</loc></url>
<url><loc>https://theaifact.com/alternatives/chatgpt/</loc></url>
<url><loc>https://theaifact.com/claude-review/</loc></url>
<url><loc>https://theaifact.com/chatgpt-plus-review/</loc></url>
</urlset>`;

  test("the live catalog URL is the deployed sitemap", () => {
    assert.equal(LIVE_CATALOG_URL, "https://www.theaifact.com/sitemap/reviews.xml");
    assert.equal(liveReviewUrl("chatgpt"), "https://theaifact.com/chatgpt-review/");
  });

  test("parseLiveCatalogSlugs extracts review slugs only, never alternatives or the homepage", () => {
    assert.deepEqual(parseLiveCatalogSlugs(SITEMAP), [
      "chatgpt",
      "chatgpt-plus",
      "claude",
    ]);
    assert.deepEqual(parseLiveCatalogSlugs(""), []);
    assert.deepEqual(parseLiveCatalogSlugs(null), []);
  });

  test("a slug in the live sitemap is published, with sitemap URL, review URL, and check date as evidence", async () => {
    const res = await checkPublishedInLiveCatalog("chatgpt", {
      sitemapText: SITEMAP,
    });
    assert.equal(res.status, "published");
    assert.equal(res.slug, "chatgpt");
    assert.match(res.evidence, /theaifact\.com\/sitemap\/reviews\.xml/);
    assert.match(res.evidence, /chatgpt-review/);
    assert.match(res.evidence, new RegExp(todayString()));
    assert.equal(res.matchedUrl, "https://theaifact.com/chatgpt-review/");
    assert.equal(res.checkedAt, todayString());
  });

  test("a slug absent from the live sitemap is pending, not published", async () => {
    const res = await checkPublishedInLiveCatalog("midjourney", {
      sitemapText: SITEMAP,
    });
    assert.equal(res.status, "pending");
    assert.match(res.evidence, /does not list/);
    assert.match(res.evidence, /midjourney-review/);
  });

  test("a slug is matched exactly: chatgpt-plus-review does not prove chatgpt", async () => {
    const plusOnly = SITEMAP.replace(
      "https://theaifact.com/chatgpt-review/",
      "https://theaifact.com/chatgpt-plus-review/"
    );
    const res = await checkPublishedInLiveCatalog("chatgpt", {
      sitemapText: plusOnly,
    });
    assert.equal(res.status, "pending");
  });

  test("an alternatives URL alone does not prove publication", async () => {
    const altOnly = `<?xml version="1.0"?><urlset><url><loc>https://theaifact.com/alternatives/chatgpt/</loc></url></urlset>`;
    const res = await checkPublishedInLiveCatalog("chatgpt", {
      sitemapText: altOnly,
    });
    assert.equal(res.status, "pending");
  });

  test("a failing fetch is unknown, never published and never pending", async () => {
    const throwing = await checkPublishedInLiveCatalog("chatgpt", {
      fetchImpl: () => {
        throw new Error("network down");
      },
    });
    assert.equal(throwing.status, "unknown");
    assert.match(throwing.evidence, /could not fetch/);
    const badStatus = await checkPublishedInLiveCatalog("chatgpt", {
      fetchImpl: () => Promise.resolve({ ok: false, status: 503, text: () => Promise.resolve("") }),
    });
    assert.equal(badStatus.status, "unknown");
    assert.match(badStatus.evidence, /503/);
  });

  test("fixture sitemap text wins over fetch: a throwing fetch is never called", async () => {
    const res = await checkPublishedInLiveCatalog("chatgpt", {
      sitemapText: SITEMAP,
      fetchImpl: () => {
        throw new Error("fetch must not run when sitemap text is supplied");
      },
    });
    assert.equal(res.status, "published");
  });

  test("markSubmissionPublished: tool in Supabase but absent from the live catalog stays Pending Publication", async () => {
    const db = new MockClient((q) => {
      if (q.table === "tools" && q.mode === "select") return okRows([{ slug: "midjourney" }]);
      return okRows([]);
    });
    const res = await markSubmissionPublished(db, 7, "midjourney", {
      sitemapText: SITEMAP,
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, "pending");
    assert.match(res.error, /Not published yet/);
    assert.match(res.error, /live catalog/);
    assert.equal(db.calls.filter((c) => c.mode === "update").length, 0);
  });

  test("markSubmissionPublished: an unreachable live catalog stays Publication Unknown and sets nothing", async () => {
    const db = new MockClient((q) => {
      if (q.table === "tools" && q.mode === "select") return okRows([{ slug: "chatgpt" }]);
      return okRows([]);
    });
    const res = await markSubmissionPublished(db, 7, "chatgpt", {
      fetchImpl: () => {
        throw new Error("network down");
      },
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, "unknown");
    assert.match(res.error, /could not be verified/);
    assert.equal(db.calls.filter((c) => c.mode === "update").length, 0);
  });

  test("markSubmissionPublished: an injected live-catalog check result is honoured", async () => {
    const db = new MockClient((q) => {
      if (q.table === "tools" && q.mode === "select") return okRows([{ slug: "chatgpt" }]);
      return okRows([]);
    });
    const res = await markSubmissionPublished(db, 7, "chatgpt", {
      liveCatalogCheck: (slug) =>
        Promise.resolve({
          status: "published",
          slug,
          evidence: "fixture evidence",
          checkedAt: todayString(),
          catalogUrl: LIVE_CATALOG_URL,
          matchedUrl: liveReviewUrl(slug),
        }),
    });
    assert.equal(res.ok, true);
    assert.equal(res.status, "published");
    assert.equal(res.published_evidence, "fixture evidence");
  });

  test("markSubmissionPublished: a failed submissions update reports the error and keeps the published status out", async () => {
    const db = new MockClient((q) => {
      if (q.table === "tools" && q.mode === "select") return okRows([{ slug: "chatgpt" }]);
      if (q.table === "submissions" && q.mode === "update") return fail("column does not exist", "42703");
      return okRows([]);
    });
    const res = await markSubmissionPublished(db, 7, "chatgpt", {
      sitemapText: SITEMAP,
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, "error");
    assert.match(res.error, /Mark published failed/);
  });
});

describe("deleteTool", () => {
  test("deletes the tool by slug", async () => {
    const db = new MockClient((q) =>
      q.mode === "delete" ? okRows([{ slug: "chatgpt" }]) : okRows([{ value: "off" }])
    );
    const res = await deleteTool(db, "chatgpt");
    assert.equal(res.ok, true);
    const del = db.calls.find((c) => c.mode === "delete");
    assert.ok(del);
    assert.equal(del.table, "tools");
    assert.equal(del.filters.slug, "chatgpt");
    assert.equal(del.cols, "slug");
  });

  test("a zero-row delete is reported, not treated as success", async () => {
    const db = new MockClient((q) =>
      q.mode === "delete" ? okRows([]) : okRows([{ value: "off" }])
    );
    const res = await deleteTool(db, "chatgpt");
    assert.equal(res.ok, false);
    assert.match(res.error, /no tool was deleted/);
  });

  test("a failed delete reports the error", async () => {
    const db = new MockClient((q) => {
      if (q.table === "site_settings" && q.mode === "select") return okRows([{ value: "off" }]);
      return fail("denied", "42501");
    });
    const res = await deleteTool(db, "chatgpt");
    assert.equal(res.ok, false);
    assert.match(res.error, /Delete failed/);
  });
});

describe("catalog-write freeze pre-check", () => {
  test("saveToolFacts refuses when frozen and attempts no write", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient((q) => {
      if (q.table === "site_settings" && q.mode === "select") return okRows([{ value: "on" }]);
      return okRows([]);
    });
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "https://chatgpt.com/pricing",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /Catalog writes are paused/);
    assert.equal(db.calls.filter((c) => c.mode === "update" || c.mode === "insert" || c.mode === "delete").length, 0);
  });

  test("deleteTool refuses when frozen and attempts no delete", async () => {
    const db = new MockClient((q) => {
      if (q.table === "site_settings" && q.mode === "select") return okRows([{ value: "on" }]);
      return okRows([]);
    });
    const res = await deleteTool(db, "chatgpt");
    assert.equal(res.ok, false);
    assert.match(res.error, /Catalog writes are paused/);
    assert.equal(db.calls.filter((c) => c.mode === "delete").length, 0);
  });

  test("a freeze-check error fails closed and attempts no write", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const db = new MockClient((q) => {
      if (q.table === "site_settings" && q.mode === "select") return fail("denied", "42501");
      return okRows([]);
    });
    const result = await saveToolFacts(db, {
      slug: tool.slug,
      tool,
      form,
      factFields: FACT_FIELDS,
      reverify: false,
      source: "https://chatgpt.com/pricing",
    });
    assert.equal(result.saved, false);
    assert.match(result.error, /Could not check whether catalog writes are paused/);
    assert.equal(db.calls.filter((c) => c.mode === "update" || c.mode === "insert" || c.mode === "delete").length, 0);
  });
});

describe("failed saves keep form data", () => {
  test("a failed tool save does not mutate the form values", async () => {
    const tool = toolFixture();
    const form = formFromTool(tool);
    form.paid_label = "Plus $25/mo";
    const before = { ...form };
    const db = new MockClient((q) => {
      if (q.mode === "update") return fail("row-level security", "42501");
      return okRows([]);
    });
    const result = await saveToolFacts(db, {
      slug: tool.slug, tool, form, factFields: FACT_FIELDS, reverify: false, source: "",
    });
    assert.equal(result.saved, false);
    assert.deepEqual(form, before);
  });

  test("a failed add keeps the form values for retry", async () => {
    const form = {
      slug: "new-tool", name: "New Tool", category: "Chat & Writing", vendor: "",
      official_url: "https://newtool.example.com/pricing", logo_url: "",
      free_detail: "Free tier", free_short: "Free", paid_label: "Pro $10/mo",
      paid_num: "10", comm_status: "na", comm_label: "", catch_text: "",
      best_for: "", has_free: true, card_required: false,
    };
    const before = { ...form };
    const db = new MockClient((q) => {
      if (q.mode === "select") return okRows([]);
      if (q.mode === "insert") return fail("insert failed", "500");
      return okRows([]);
    });
    const result = await addTool(db, form);
    assert.equal(result.ok, false);
    assert.match(result.errors.join(" "), /Add failed/);
    assert.deepEqual(form, before);
  });

  test("component keeps form state on a failed save: error path sets only the error", () => {
    // Static check on the shipped component: neither save error path
    // resets the form, so the admin can retry with values intact.
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const component = readFileSync(path.join(root, "components", "AdminDashboard.jsx"), "utf8");
    assert.match(component, /setErr\(result\.error\)/);
    assert.match(component, /setErr\(result\.errors\.join\(" "\)\)/);
    assert.doesNotMatch(component, /setForm\(empty\)/);
  });
});

// ---------- Point 5: CSV formula injection ----------

describe("csvEscape formula injection", () => {
  test("cells starting with =, +, -, @, tab, or carriage return get a leading single quote", () => {
    assert.equal(csvEscape("=2+2"), "'=2+2");
    assert.equal(csvEscape("@SUM(A1:A2)"), "'@SUM(A1:A2)");
    assert.equal(csvEscape("+cmd"), "'+cmd");
    assert.equal(csvEscape("-2+3"), "'-2+3");
    assert.equal(csvEscape("\t=cmd"), "'\t=cmd");
    // A leading carriage return is also quoted, because the cell
    // contains a line break character, with the quote prefix inside.
    assert.equal(csvEscape("\r=cmd"), "\"'\r=cmd\"");
  });

  test("normal cells are unchanged", () => {
    assert.equal(csvEscape("ana@example.com"), "ana@example.com");
    assert.equal(csvEscape("footer"), "footer");
    assert.equal(csvEscape(""), "");
    assert.equal(csvEscape(null), "");
    assert.equal(csvEscape("hello world"), "hello world");
  });

  test("cells with commas or quotes are still quoted, with the quote prefix inside", () => {
    assert.equal(csvEscape("a,b"), '"a,b"');
    assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
    assert.equal(csvEscape("=2+2,foo"), "\"'=2+2,foo\"");
    assert.equal(csvEscape("line1\nline2"), '"line1\nline2"');
  });

  test("malicious subscriber email and source values are sanitized", () => {
    assert.equal(csvEscape("=2+2@example.com"), "'=2+2@example.com");
    assert.equal(csvEscape("@SUM(A1:A2)"), "'@SUM(A1:A2)");
    const rows = [["email", "source"]].concat([
      ["=2+2@example.com", "@SUM(A1:A2)"],
    ]);
    const csv = rows.map((r) => r.map(csvEscape).join(",")).join("\n");
    assert.match(csv, /'=2\+2@example\.com/);
    assert.match(csv, /'@SUM\(A1:A2\)/);
  });
});

// ---------- Newsletter and settings ----------

describe("filterSubscribers and canSaveSettings", () => {
  test("search matches email and source, case-insensitive", () => {
    assert.equal(filterSubscribers(SUBSCRIBERS, "ANA").length, 1);
    assert.equal(filterSubscribers(SUBSCRIBERS, "ana")[0].email, "ana@example.com");
    assert.equal(filterSubscribers(SUBSCRIBERS, "quiz").length, 1);
    assert.equal(filterSubscribers(SUBSCRIBERS, "footer").length, 2);
    assert.equal(filterSubscribers(SUBSCRIBERS, "zzz").length, 0);
  });

  test("empty search returns every subscriber", () => {
    assert.equal(filterSubscribers(SUBSCRIBERS, "").length, 3);
    assert.equal(filterSubscribers(SUBSCRIBERS, "   ").length, 3);
  });

  test("settings save is blocked until loaded", () => {
    const g = canSaveSettings(false, "", "G-ABC123");
    assert.equal(g.ok, false);
    assert.match(g.reason, /not loaded yet/);
  });

  test("settings save is blocked after a failed load", () => {
    const g = canSaveSettings(false, "Could not load settings: boom", "");
    assert.equal(g.ok, false);
    assert.match(g.reason, /failed to load/);
  });

  test("settings save is blocked by a bad GA4 ID", () => {
    const g = canSaveSettings(true, "", "not-a-ga4-id");
    assert.equal(g.ok, false);
    assert.match(g.reason, /GA4 measurement ID must look like/);
  });

  test("settings save is allowed when loaded with a valid GA4 ID", () => {
    assert.equal(canSaveSettings(true, "", "G-TSTM8FKTDH").ok, true);
    assert.equal(canSaveSettings(true, "", "").ok, true);
  });
});

// ---------- Static checks on the component and CSS ----------
// These read the shipped files. They prove the UI pieces exist; they are
// not a substitute for a rendered browser check (see the report: real
// rendering at 390px, 768px, and desktop is BLOCKED, no browser here).

describe("dashboard component static checks", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const component = readFileSync(
    path.join(root, "components", "AdminDashboard.jsx"),
    "utf8"
  );
  const css = readFileSync(path.join(root, "app", "globals.css"), "utf8");

  test("publishing banner explains saved vs pending vs published", () => {
    assert.match(component, /Publishing:/);
    assert.match(component, /pending publication until the next site\s+build/);
    assert.match(component, /cannot confirm a published/);
  });

  test("access-denied screen exists and loads no dashboard data first", () => {
    assert.match(component, /Access denied/);
    assert.match(component, /No dashboard data was loaded/);
    assert.match(component, /checkAdminAccess/);
    assert.match(component, /Verifying admin access/);
    assert.doesNotMatch(component, /probeAdminAccess/);
  });

  test("admin check uses the is_admin RPC and shows its not-enabled denial", () => {
    assert.match(component, /is_admin/);
    assert.match(component, /deniedMsg/);
  });

  test("session check handles failure instead of hanging", () => {
    assert.match(component, /Could not check the session/);
    assert.match(component, /Try again/);
  });

  test("tool detail shows website and logo as editable fields and a reverify control", () => {
    assert.match(component, /Website and logo URL are editable below/);
    assert.match(component, /Mark re-verified today/);
    assert.match(component, /the checked date only advances when a\s+source is supplied/);
    assert.match(component, /A source URL is required to mark a tool re-verified/);
    assert.doesNotMatch(component, /Website and logo URL are shown read-only/);
  });

  test("destructive actions have a confirmation step before they run", () => {
    // Tool delete: window.confirm gates deleteTool.
    assert.match(component, /Delete tool/);
    assert.match(component, /window\.confirm\(`Delete /);
    assert.match(component, /deleteTool\(supabase, slug\)/);
    // Submission reject: Reject opens a Confirm rejection step.
    assert.match(component, /Confirm rejection/);
    // Newsletter delete: window.confirm gates the delete.
    assert.match(component, /window\.confirm\(`Delete \$\{emailAddr\}/);
  });

  test("approved submissions show a Mark published affordance, pending ones do not", () => {
    assert.match(component, /Mark published/);
    assert.match(component, /markSubmissionPublished\(supabase, s\.id, slug\)/);
    assert.match(component, /Published tool slug/);
  });

  test("submissions show all three publication states, never Supabase existence alone", () => {
    assert.match(component, /Pending Publication/);
    assert.match(component, /Publication Unknown/);
    assert.match(component, /Published with evidence/);
    assert.match(component, /live site sitemap/);
    assert.match(component, /published_evidence/);
  });

  test("tool detail says history is written by the database trigger in one transaction, not two separate writes", () => {
    assert.match(component, /database trigger writes the history row/);
    assert.match(component, /one transaction/);
    assert.doesNotMatch(component, /two separate\s+writes/);
    assert.doesNotMatch(component, /historyWritten/);
    assert.doesNotMatch(component, /historyError/);
  });

  test("newsletter CSV export uses the formula-safe csvEscape", () => {
    assert.match(component, /csvEscape/);
    assert.match(component, /r\.map\(csvEscape\)/);
  });

  test("submissions explain that approval alone publishes nothing", () => {
    assert.match(component, /Nothing publishes until the admin saves verified facts/);
  });

  test("admin CSS stacks the shell under 720px", () => {
    assert.match(css, /@media \(max-width: 720px\)/);
    assert.match(css, /\.admin-shell \{ flex-direction: column; \}/);
    assert.match(css, /\.admin-sidebar \{ width: 100%; position: static; \}/);
  });

  test("admin CSS scrolls wide tables instead of overflowing", () => {
    assert.match(css, /\.admin-table-wrap \{ overflow-x: auto; \}/);
  });

  test("admin stats grid reflows with a 160px minimum card", () => {
    assert.match(css, /repeat\(auto-fill, minmax\(160px, 1fr\)\)/);
  });

  test("banner and warning styles exist", () => {
    assert.match(css, /\.admin-banner \{/);
    assert.match(css, /\.admin-warning \{/);
  });
});

// ---------- Tools list filtering and submission rejection ----------

describe("filterTools and rejectSubmission", () => {
  const list = [
    { slug: "chatgpt", name: "ChatGPT", category: "Chat & Writing", has_free: true, comm_status: "yes" },
    { slug: "midjourney", name: "Midjourney", category: "Image & Design", has_free: false, comm_status: "paid" },
    { slug: "notion-ai", name: "Notion AI", category: "Productivity", has_free: true, comm_status: "na" },
    { slug: "runway", name: "Runway", category: "Video & Audio", has_free: true, comm_status: "no" },
  ];

  test("no filters returns every tool", () => {
    assert.equal(filterTools(list, { q: "", cat: "", freeFilter: "", commFilter: "" }).length, 4);
  });

  test("search matches name or slug, case-insensitive", () => {
    assert.deepEqual(filterTools(list, { q: "chat", cat: "", freeFilter: "", commFilter: "" }).map((t) => t.slug), ["chatgpt"]);
    assert.deepEqual(filterTools(list, { q: "MIDJOURNEY", cat: "", freeFilter: "", commFilter: "" }).map((t) => t.slug), ["midjourney"]);
    assert.deepEqual(filterTools(list, { q: "notion-ai", cat: "", freeFilter: "", commFilter: "" }).map((t) => t.slug), ["notion-ai"]);
    assert.equal(filterTools(list, { q: "zzz", cat: "", freeFilter: "", commFilter: "" }).length, 0);
  });

  test("category filter narrows the list", () => {
    assert.deepEqual(filterTools(list, { q: "", cat: "Video & Audio", freeFilter: "", commFilter: "" }).map((t) => t.slug), ["runway"]);
  });

  test("free-plan filter splits has-free from no-free", () => {
    assert.equal(filterTools(list, { q: "", cat: "", freeFilter: "yes", commFilter: "" }).length, 3);
    assert.deepEqual(filterTools(list, { q: "", cat: "", freeFilter: "no", commFilter: "" }).map((t) => t.slug), ["midjourney"]);
  });

  test("commercial-status filter uses the exact status value", () => {
    assert.deepEqual(filterTools(list, { q: "", cat: "", freeFilter: "", commFilter: "na" }).map((t) => t.slug), ["notion-ai"]);
    assert.deepEqual(filterTools(list, { q: "", cat: "", freeFilter: "", commFilter: "no" }).map((t) => t.slug), ["runway"]);
    assert.deepEqual(filterTools(list, { q: "", cat: "", freeFilter: "", commFilter: "paid" }).map((t) => t.slug), ["midjourney"]);
    assert.equal(filterTools(list, { q: "", cat: "", freeFilter: "", commFilter: "yes-caveat" }).length, 0);
  });

  test("filters combine", () => {
    const res = filterTools(list, { q: "", cat: "", freeFilter: "yes", commFilter: "yes" });
    assert.deepEqual(res.map((t) => t.slug), ["chatgpt"]);
  });

  test("reject sets status rejected with the reason", async () => {
    const db = new MockClient(() => okRows([]));
    const res = await rejectSubmission(db, 5, "Not a real tool");
    assert.equal(res.ok, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal(update.table, "submissions");
    assert.equal(update.patch.status, "rejected");
    assert.equal(update.patch.reason, "Not a real tool");
    assert.equal(update.filters.id, 5);
  });

  test("reject without a reason stores null, and a failed reject reports the error", async () => {
    const db = new MockClient(() => okRows([]));
    const res = await rejectSubmission(db, 5, "   ");
    assert.equal(res.ok, true);
    const update = db.calls.find((c) => c.mode === "update");
    assert.equal(update.patch.reason, null);
    const bad = new MockClient(() => fail("denied", "42501"));
    const failed = await rejectSubmission(bad, 5, "x");
    assert.equal(failed.ok, false);
    assert.match(failed.error, /Reject failed/);
  });
});
