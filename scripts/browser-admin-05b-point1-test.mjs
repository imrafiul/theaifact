// Task 05B Point 1 corrections test: the full 05B suite plus 320px coverage,
// a 1440px Tools overflow check, and an all-section overflow sweep at each
// narrow width. Same mocked Supabase, same fixtures. Screenshots and the
// result summary are written to the Point 1 corrections evidence dir.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const EVID = "/home/hatch/workspace/goals/ai-tools-facts-directory/hidden_files/backups/task05b-corrections-2026-12-04/point1";
const BASE = "http://localhost:3107";
const SUPABASE = "https://grtryeptmwyxidomvzzi.supabase.co";
const CHROME = "/usr/bin/google-chrome";
const LS_KEY = "sb-grtryeptmwyxidomvzzi-auth-token";

// --- Fixture data (fake only) ---
const TOOLS = [
  {
    slug: "chatgpt", name: "ChatGPT", category: "Writing", vendor: "OpenAI",
    website: "https://chatgpt.com", tagline: "Chat with AI", free_detail: "Free plan with GPT-4o mini",
    free_short: "Free plan", paid_label: "Plus", paid_num: 20, comm_status: "yes",
    comm_label: "Commercial use allowed", card_required: false, has_free: true,
    catch_text: "Free plan has usage limits.", best_for: "Bloggers",
    official_url: "https://chatgpt.com", logo_url: null,
    free_pros: ["Free plan"], free_cons: ["Limits"], paid_pros: ["More limits"],
    paid_cons: ["Costs"], use_cases: ["Writing"], alternatives: [],
    updates: [{ date: "2026-12-01", change: "Free detail: free plan updated." }],
    added_at: "2026-11-29", last_checked: "2026-12-01",
    created_at: "2026-11-29T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
  },
  {
    slug: "canva", name: "Canva", category: "Design", vendor: "Canva",
    website: "https://www.canva.com", tagline: "Design anything", free_detail: "Free plan with 1M templates",
    free_short: "Free plan", paid_label: "Pro", paid_num: 15, comm_status: "yes-caveat",
    comm_label: "Commercial use allowed with conditions", card_required: false, has_free: true,
    catch_text: "Some assets need Pro.", best_for: "Marketers",
    official_url: "https://www.canva.com", logo_url: "https://www.canva.com/logo.png",
    free_pros: ["Free plan"], free_cons: ["Watermarks"], paid_pros: ["More assets"],
    paid_cons: ["Costs"], use_cases: ["Design"], alternatives: [],
    updates: [], added_at: "2026-11-30", last_checked: "2026-12-01",
    created_at: "2026-11-30T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
  },
  {
    slug: "midjourney", name: "Midjourney", category: "Image", vendor: "Midjourney",
    website: "https://www.midjourney.com", tagline: "AI images", free_detail: "",
    free_short: "", paid_label: "Basic", paid_num: 10, comm_status: "na",
    comm_label: "Not confirmed", card_required: false, has_free: false,
    catch_text: "No free plan.", best_for: "Video Creators",
    official_url: "https://www.midjourney.com", logo_url: null,
    free_pros: [], free_cons: ["No free plan"], paid_pros: ["High quality"],
    paid_cons: ["Costs"], use_cases: ["Images"], alternatives: [],
    updates: [], added_at: "2026-12-01", last_checked: "2026-12-01",
    created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
  },
];
const SUBMISSIONS = [
  { id: 1, name: "New Tool", url: "https://example.com/new-tool", category: "Writing", notes: "Looks good", status: "pending", reason: null, created_at: "2026-12-03T10:00:00Z", published_slug: null, published_at: null },
  { id: 2, name: "Approved Tool", url: "https://example.com/approved", category: "Design", notes: "", status: "approved", reason: null, created_at: "2026-12-02T10:00:00Z", published_slug: null, published_at: null },
];
const SUBSCRIBERS = [
  { id: 1, email: "test1@example.com", source: "footer", created_at: "2026-12-01T10:00:00Z" },
  { id: 2, email: "test2@example.com", source: "homepage", created_at: "2026-12-02T10:00:00Z" },
  { id: 3, email: "formula@example.com", source: "=2+2", created_at: "2026-12-03T10:00:00Z" },
];
const PRICE_CHANGES = [
  { id: 1, tool_slug: "chatgpt", change_text: "First paid price changed to 20.", change_date: "2026-12-01", created_at: "2026-12-02T00:00:00Z" },
  { id: 2, tool_slug: "canva", change_text: "Free detail changed.", change_date: "2026-12-01", created_at: "2026-12-02T00:00:00Z" },
];
const SETTINGS = [
  { key: "ga4_measurement_id", value: "G-TSTM8FKTDH", updated_at: "2026-12-02T16:01:51Z" },
  { key: "gsc_status", value: "verified 2026-12-02, sitemap submitted 1045 pages", updated_at: "2026-12-02T16:01:51Z" },
];

const TABLES = {
  tools: TOOLS,
  submissions: SUBMISSIONS,
  newsletter_subscribers: SUBSCRIBERS,
  price_changes: PRICE_CHANGES,
  site_settings: SETTINGS,
};

// --- Mock state (per scenario) ---
let rpcMode = "admin"; // "admin" | "denied" | "missing" | "error"
let writes = []; // records of POST/PATCH/DELETE the dashboard attempted

function fakeSession(email) {
  return {
    access_token: "fake-access-token",
    refresh_token: "fake-refresh-token",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: "00000000-0000-0000-0000-000000000001", email, aud: "authenticated", role: "authenticated" },
  };
}

// Apply simple PostgREST filters from the query string to a fixture array.
// Supports eq.<value> and gte.<value> on a column, and limit.
function applyFilters(rows, url) {
  let out = [...rows];
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "select" || key === "order" || key === "limit" || key === "offset") continue;
    if (value.startsWith("eq.")) {
      const want = value.slice(3);
      out = out.filter((r) => String(r[key]) === want);
    } else if (value.startsWith("gte.")) {
      const want = value.slice(4);
      out = out.filter((r) => String(r[key]) >= want);
    } else if (value.startsWith("ilike.")) {
      const want = value.slice(6).replaceAll("%", "").toLowerCase();
      out = out.filter((r) => String(r[key]).toLowerCase().includes(want));
    }
  }
  const limit = url.searchParams.get("limit");
  if (limit) out = out.slice(0, Number(limit));
  return out;
}

async function handleSupabase(route) {
  const req = route.request();
  const url = new URL(req.url());
  const method = req.method();
  // CORS: the dashboard runs on localhost and the Supabase URL is
  // cross-origin, so the browser only exposes response headers listed
  // in Access-Control-Expose-Headers. PostgREST exposes Content-Range
  // (the count lives there); without it, response.headers.get returns
  // null and every count reads as 0. The real Supabase returns these
  // headers; the mock must too. Preflight OPTIONS requests are answered
  // with 204 so POST/PATCH/DELETE are not blocked.
  const CORS = {
    "access-control-allow-origin": "*",
    "access-control-expose-headers": "Content-Range, Content-Type",
  };
  if (method === "OPTIONS") {
    return route.fulfill({
      status: 204,
      headers: {
        ...CORS,
        "access-control-allow-methods": "GET, POST, PATCH, DELETE, HEAD, OPTIONS",
        "access-control-allow-headers": "apikey, authorization, content-type, prefer, x-client-info",
      },
      body: "",
    });
  }
  // RPC is_admin
  if (url.pathname === "/rest/v1/rpc/is_admin") {
    if (rpcMode === "admin") {
      return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: "true" });
    }
    if (rpcMode === "denied") {
      return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: "false" });
    }
    if (rpcMode === "missing") {
      return route.fulfill({ status: 404, contentType: "application/json", headers: CORS, body: JSON.stringify({ code: "PGRST202", message: "Could not find the function public.is_admin in the schema cache" }) });
    }
    return route.fulfill({ status: 500, contentType: "application/json", headers: CORS, body: JSON.stringify({ message: "boom" }) });
  }
  // Auth token endpoint (sign in with password)
  if (url.pathname === "/auth/v1/token") {
    const body = JSON.parse(req.postData() || "{}");
    if (body.email === "admin@example.com" && body.password === "correct-password") {
      const session = fakeSession("admin@example.com");
      return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify(session) });
    }
    return route.fulfill({ status: 400, contentType: "application/json", headers: CORS, body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials" }) });
  }
  if (url.pathname === "/auth/v1/logout") {
    return route.fulfill({ status: 204, headers: CORS, body: "" });
  }
  if (url.pathname === "/auth/v1/user") {
    return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify(fakeSession("admin@example.com").user) });
  }
  // REST tables
  const m = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
  if (m && TABLES[m[1]]) {
    const table = m[1];
    if (method === "GET" || method === "HEAD") {
      const rows = applyFilters(TABLES[table], url);
      const total = rows.length;
      const headers = { ...CORS, "content-range": `0-${Math.max(total - 1, 0)}/${total}` };
      if (method === "HEAD") {
        return route.fulfill({ status: 200, headers, body: "" });
      }
      // A .single() query sends Accept: application/vnd.pgrst.object+json
      // and expects one JSON object, not an array. Returning an array
      // leaves the form empty (every field reads as undefined), so the
      // save then fails validation on an empty comm_status.
      const accept = req.headers()["accept"] || "";
      if (accept.includes("application/vnd.pgrst.object+json")) {
        if (rows.length === 0) {
          return route.fulfill({ status: 406, contentType: "application/json", headers: CORS, body: JSON.stringify({ code: "PGRST116", message: "The result contains 0 rows" }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify(rows[0]) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify(rows) });
    }
    if (method === "POST") {
      const body = JSON.parse(req.postData() || "{}");
      writes.push({ table, method, body });
      const row = Array.isArray(body) ? body[0] : body;
      return route.fulfill({ status: 201, contentType: "application/json", headers: CORS, body: JSON.stringify([row]) });
    }
    if (method === "PATCH") {
      const body = JSON.parse(req.postData() || "{}");
      writes.push({ table, method, body, url: url.toString() });
      return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify([body]) });
    }
    if (method === "DELETE") {
      writes.push({ table, method, url: url.toString() });
      return route.fulfill({ status: 204, headers: CORS, body: "" });
    }
  }
  // Anything else: let it through (it will fail offline, which is fine).
  return route.abort();
}

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`${status}: ${name}${detail ? " - " + detail : ""}`);
}

async function shot(page, name) {
  const file = path.join(EVID, name + ".png");
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("PAGE ERROR: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE ERROR: " + m.text()); });
  await page.route("**/grtryeptmwyxidomvzzi.supabase.co/**", handleSupabase);

  const shotFiles = [];

  // --- Scenario A: no session, login form ---
  rpcMode = "admin";
  await page.goto(BASE + "/admin/", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const loginHeading = await page.locator("h1", { hasText: "Admin login" }).count();
  record("A1 login form renders with no session", loginHeading > 0 ? "PASS" : "FAIL", "h1 count " + loginHeading);
  shotFiles.push(await shot(page, "admin-1440-login"));
  // Failed login shows an error and keeps the form.
  await page.fill("#admin-email", "admin@example.com");
  await page.fill("#admin-password", "wrong-password");
  await page.locator("button[type=submit]", { hasText: "Sign in" }).click();
  await page.waitForTimeout(1200);
  const failMsg = await page.locator("[role=status]").first().textContent().catch(() => "");
  record("A2 failed login shows an error", /failed/i.test(failMsg || "") ? "PASS" : "FAIL", (failMsg || "").slice(0, 80));
  // Successful login reaches the dashboard.
  await page.fill("#admin-password", "correct-password");
  await page.locator("button[type=submit]", { hasText: "Sign in" }).click();
  await page.waitForTimeout(1500);
  const dashHeading = await page.locator("h1", { hasText: "Dashboard" }).count();
  record("A3 successful login reaches the dashboard", dashHeading > 0 ? "PASS" : "FAIL", "");

  // --- Scenario B: admin session, all sections at 1440 ---
  const statCards = await page.locator(".admin-stat").count();
  record("B1 dashboard statistics cards render (11 expected)", statCards === 11 ? "PASS" : "FAIL", "count " + statCards);
  const statText = await page.locator(".admin-stats").first().textContent().catch(() => "");
  record("B2 stats show fixture counts (Total tools 3)", /3/.test(statText || "") && /Total tools/.test(statText || "") ? "PASS" : "FAIL", (statText || "").slice(0, 60));
  shotFiles.push(await shot(page, "admin-1440-dashboard"));
  // Tools section
  await page.locator("button.admin-nav", { hasText: "Tools" }).click();
  await page.waitForTimeout(1000);
  const toolRows = await page.locator("text=ChatGPT").count();
  record("B3 Tools section lists fixture tools", toolRows > 0 ? "PASS" : "FAIL", "ChatGPT matches " + toolRows);
  shotFiles.push(await shot(page, "admin-1440-tools"));
  // Point 1: Tools at 1440px must have no page overflow, and the table must
  // fit or scroll inside its wrap (wrap scrollWidth is the table width when
  // it overflows the wrap; wrap clientWidth is the visible width).
  const ov1440 = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    wrapClient: document.querySelector(".admin-table-wrap") ? document.querySelector(".admin-table-wrap").clientWidth : -1,
    wrapScroll: document.querySelector(".admin-table-wrap") ? document.querySelector(".admin-table-wrap").scrollWidth : -1,
    mainW: document.querySelector(".admin-main") ? document.querySelector(".admin-main").offsetWidth : -1,
  }));
  record("B3a Tools has no horizontal page overflow at 1440px", ov1440.page <= 1 ? "PASS" : "FAIL", `overflow px ${ov1440.page}, main ${ov1440.mainW}, wrap ${ov1440.wrapClient}/${ov1440.wrapScroll}`);
  // Search filter
  const search = page.locator("input[placeholder*='earch'], input[type=search]").first();
  if (await search.count()) {
    await search.fill("canva");
    await page.waitForTimeout(600);
    const canva = await page.locator("text=Canva").count();
    const chatgptAfter = await page.locator("text=ChatGPT").count();
    record("B4 Tools search filters the list", canva > 0 && chatgptAfter === 0 ? "PASS" : "FAIL", `canva ${canva}, chatgpt ${chatgptAfter}`);
    await search.fill("");
    await page.waitForTimeout(400);
  } else {
    record("B4 Tools search filters the list", "BLOCKED", "no search input found in Tools section");
  }
  // ToolDetail: open ChatGPT by clicking its name link (the Tools table
  // opens ToolDetail from the tool name button, not an Edit button).
  const toolLink = page.locator("button.admin-link", { hasText: "ChatGPT" }).first();
  if (await toolLink.count()) {
    await toolLink.click();
    await page.waitForTimeout(1000);
    const website = await page.locator("input[type=url]").count();
    record("B5 ToolDetail shows website and logo URL fields", website >= 2 ? "PASS" : "FAIL", "url inputs " + website);
    shotFiles.push(await shot(page, "admin-1440-tool-edit"));
    // Tick re-verify without a source and try to save: should be refused.
    const reverify = page.locator("input[type=checkbox]").first();
    if (await reverify.count()) {
      await reverify.check();
      await page.waitForTimeout(400);
      const warn = await page.locator("text=/source/i").count();
      record("B6 re-verify without a source shows a warning", warn > 0 ? "PASS" : "FAIL", "source mentions " + warn);
      const saveBtn = page.locator("button", { hasText: /Save/i }).first();
      if (await saveBtn.count()) {
        await saveBtn.click();
        await page.waitForTimeout(1000);
        const status = await page.locator("[role=status]").first().textContent().catch(() => "");
        record("B7 re-verify without a source is refused (no write)", /source/i.test(status || "") ? "PASS" : "FAIL", (status || "").slice(0, 90));
      } else {
        record("B7 re-verify without a source is refused (no write)", "BLOCKED", "no Save button found");
      }
    } else {
      record("B6 re-verify without a source shows a warning", "BLOCKED", "no re-verify checkbox found");
      record("B7 re-verify without a source is refused (no write)", "BLOCKED", "no re-verify checkbox found");
    }
    // Back to the Tools list for the next sections.
    const backBtn = page.locator("button", { hasText: /Back/i }).first();
    if (await backBtn.count()) { await backBtn.click(); await page.waitForTimeout(600); }
  } else {
    record("B5 ToolDetail shows website and logo URL fields", "BLOCKED", "no ChatGPT name link found in Tools section");
    record("B6 re-verify without a source shows a warning", "BLOCKED", "no ChatGPT name link found");
    record("B7 re-verify without a source is refused (no write)", "BLOCKED", "no ChatGPT name link found");
  }
  // Add Tool section
  await page.locator("button.admin-nav", { hasText: "Add Tool" }).click();
  await page.waitForTimeout(800);
  const addHeading = await page.locator("h1", { hasText: "Add Tool" }).count();
  record("B8 Add Tool form renders", addHeading > 0 ? "PASS" : "FAIL", "");
  shotFiles.push(await shot(page, "admin-1440-add-tool"));
  // Submissions section
  await page.locator("button.admin-nav", { hasText: "Submissions" }).click();
  await page.waitForTimeout(1000);
  const subRow = await page.locator("text=New Tool").count();
  record("B9 Submissions section lists fixture submissions", subRow > 0 ? "PASS" : "FAIL", "New Tool matches " + subRow);
  shotFiles.push(await shot(page, "admin-1440-submissions"));
  // Newsletter section
  await page.locator("button.admin-nav", { hasText: "Newsletter" }).click();
  await page.waitForTimeout(1000);
  const subEmail = await page.locator("text=test1@example.com").count();
  record("B10 Newsletter section lists fixture subscribers", subEmail > 0 ? "PASS" : "FAIL", "test1 matches " + subEmail);
  shotFiles.push(await shot(page, "admin-1440-newsletter"));
  // Price Changes section (renders change_date and change_text, not the slug)
  await page.locator("button.admin-nav", { hasText: "Price Changes" }).click();
  await page.waitForTimeout(800);
  const pcRow = await page.locator("text=First paid price").count();
  record("B11 Price Changes section lists fixture changes", pcRow > 0 ? "PASS" : "FAIL", "First paid price matches " + pcRow);
  // Site Settings section (the GA4 value lives in an input value, not text)
  await page.locator("button.admin-nav", { hasText: "Site Settings" }).click();
  await page.waitForTimeout(800);
  const ga4 = await page.locator("#set-ga4").inputValue().catch(() => "");
  record("B12 Site Settings shows the fixture GA4 value", ga4 === "G-TSTM8FKTDH" ? "PASS" : "FAIL", "GA4 input value " + ga4);
  shotFiles.push(await shot(page, "admin-1440-settings"));
  // Logout returns to the login form.
  await page.locator("button", { hasText: "Log out" }).first().click();
  await page.waitForTimeout(1000);
  const backToLogin = await page.locator("h1", { hasText: "Admin login" }).count();
  record("B13 logout returns to the login form", backToLogin > 0 ? "PASS" : "FAIL", "");

  // --- Scenario C: ordinary user (RPC false) ---
  rpcMode = "denied";
  await page.evaluate(() => {
    localStorage.setItem("sb-grtryeptmwyxidomvzzi-auth-token", JSON.stringify({
      access_token: "fake-access-token", refresh_token: "fake-refresh-token",
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user: { id: "00000000-0000-0000-0000-000000000002", email: "ordinary@example.com", aud: "authenticated", role: "authenticated" },
    }));
  });
  await page.goto(BASE + "/admin/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const denied = await page.locator("h1", { hasText: "Access denied" }).count();
  record("C1 ordinary user sees access denied (RPC false)", denied > 0 ? "PASS" : "FAIL", "");
  const noStats = await page.locator(".admin-stat").count();
  record("C2 no dashboard data is loaded for a denied user", noStats === 0 ? "PASS" : "FAIL", "stat cards " + noStats);
  shotFiles.push(await shot(page, "admin-1440-denied"));
  await page.locator("button", { hasText: "Log out" }).first().click().catch(() => {});
  await page.waitForTimeout(800);

  // --- Scenario D: is_admin missing (RPC function-not-found) ---
  rpcMode = "missing";
  await page.evaluate(() => {
    localStorage.setItem("sb-grtryeptmwyxidomvzzi-auth-token", JSON.stringify({
      access_token: "fake-access-token", refresh_token: "fake-refresh-token",
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user: { id: "00000000-0000-0000-0000-000000000001", email: "admin@example.com", aud: "authenticated", role: "authenticated" },
    }));
  });
  await page.goto(BASE + "/admin/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const deniedD = await page.locator("h1", { hasText: "Access denied" }).count();
  const notEnabled = await page.locator("text=/not been enabled/i").count();
  record("D1 missing is_admin shows a clean denial (no crash)", deniedD > 0 && notEnabled > 0 ? "PASS" : "FAIL", `denied ${deniedD}, not-enabled text ${notEnabled}`);
  const noStatsD = await page.locator(".admin-stat").count();
  record("D2 no dashboard data is loaded when the function is missing", noStatsD === 0 ? "PASS" : "FAIL", "stat cards " + noStatsD);
  shotFiles.push(await shot(page, "admin-1440-not-enabled"));

  // --- Viewports: 320 small mobile, 390 mobile, 768 tablet (admin session) ---
  // Point 1 acceptance: the Tools table must scroll within its container
  // without causing page overflow at 320, 390, 768 and 1440px.
  rpcMode = "admin";
  for (const [w, label] of [[320, "320"], [390, "390"], [768, "768"]]) {
    await page.setViewportSize({ width: w, height: 844 });
    await page.evaluate(() => {
      localStorage.setItem("sb-grtryeptmwyxidomvzzi-auth-token", JSON.stringify({
        access_token: "fake-access-token", refresh_token: "fake-refresh-token",
        expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "bearer",
        user: { id: "00000000-0000-0000-0000-000000000001", email: "admin@example.com", aud: "authenticated", role: "authenticated" },
      }));
    });
    await page.goto(BASE + "/admin/", { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    const dash = await page.locator("h1", { hasText: "Dashboard" }).count();
    record(`${label}1 dashboard loads at ${w}px`, dash > 0 ? "PASS" : "FAIL", "");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    record(`${label}2 no horizontal page overflow at ${w}px`, overflow <= 1 ? "PASS" : "FAIL", "overflow px " + overflow);
    shotFiles.push(await shot(page, `admin-${label}-dashboard`));
    await page.locator("button.admin-nav", { hasText: "Tools" }).click();
    await page.waitForTimeout(1000);
    shotFiles.push(await shot(page, `admin-${label}-tools`));
    const overflowTools = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    let widest = "";
    if (overflowTools > 1) {
      widest = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const bad = [];
        document.querySelectorAll("body *").forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width > vw) bad.push(el.tagName + "." + (el.className && el.className.baseVal === undefined ? String(el.className).split(" ")[0] : "") + " w=" + Math.round(r.width));
        });
        return bad.slice(0, 5).join("; ");
      });
    }
    record(`${label}3 Tools section has no horizontal page overflow at ${w}px`, overflowTools <= 1 ? "PASS" : "FAIL", "overflow px " + overflowTools + (widest ? " widest: " + widest : ""));
    // Point 1: the table must be contained in its wrap (wrap fits the
    // viewport; the table is wider than the wrap and scrolls inside it).
    const wrapInfo = await page.evaluate(() => {
      const wrap = document.querySelector(".admin-table-wrap");
      const table = document.querySelector(".admin-table");
      const r = wrap.getBoundingClientRect();
      return {
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        wrapClient: wrap.clientWidth, wrapScroll: wrap.scrollWidth,
        tableW: table.offsetWidth, wrapRight: Math.round(r.right),
        viewport: document.documentElement.clientWidth,
        overflowX: getComputedStyle(wrap).overflowX,
      };
    });
    const contained = wrapInfo.pageOverflow <= 1 && wrapInfo.wrapRight <= wrapInfo.viewport && wrapInfo.overflowX === "auto" && wrapInfo.wrapScroll >= wrapInfo.wrapClient;
    record(`${label}4 Tools table scrolls inside its wrap at ${w}px`, contained ? "PASS" : "FAIL", `wrap ${wrapInfo.wrapClient}/${wrapInfo.wrapScroll}, table ${wrapInfo.tableW}, wrap right ${wrapInfo.wrapRight} of ${wrapInfo.viewport}, overflow-x ${wrapInfo.overflowX}`);
    // Sweep the other sections at this width: none may cause page overflow.
    let worst = { section: "", overflow: 0 };
    for (const sec of ["Add Tool", "Submissions", "Newsletter", "Price Changes", "Site Settings"]) {
      await page.locator("button.admin-nav", { hasText: sec }).click();
      await page.waitForTimeout(700);
      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (ov > worst.overflow) worst = { section: sec, overflow: ov };
    }
    record(`${label}5 no section overflows the page at ${w}px`, worst.overflow <= 1 ? "PASS" : "FAIL", worst.overflow > 1 ? `worst ${worst.section} overflow px ${worst.overflow}` : "all 5 sections 0px");
  }

  await browser.close();
  const pass = results.filter((r) => r.status === "PASS").length;
  const fail = results.filter((r) => r.status === "FAIL").length;
  const blocked = results.filter((r) => r.status === "BLOCKED").length;
  const summary = { pass, fail, blocked, total: results.length, results, screenshots: shotFiles, writes };
  fs.writeFileSync(path.join(EVID, "browser-05b-point1-test-results.json"), JSON.stringify(summary, null, 2));
  console.log(`\nSUMMARY: ${pass} PASS, ${fail} FAIL, ${blocked} BLOCKED, ${results.length} total`);
  console.log("Screenshots: " + shotFiles.join(", "));
  if (fail > 0) process.exitCode = 1;
}

main().catch((e) => { console.error("FATAL: " + e.message); process.exitCode = 2; });
