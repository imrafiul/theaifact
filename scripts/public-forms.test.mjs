// Public form tests (Phase 1, Task 05B, Point 5, plus Task 07 Point 4
// form switch). Local only: pure helpers plus a mocked fetch for the
// Edge Function client. Nothing here touches production, writes to a
// real database, or needs the network. Run with:
// node --test scripts/public-forms.test.mjs
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  FUNCTION_UNAVAILABLE_MESSAGE,
  GENERIC_FORM_ERROR_MESSAGE,
  MAX_CATEGORY_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_URL_LENGTH,
  MIN_SUBMIT_MS,
  NETWORK_ERROR_MESSAGE,
  NEWSLETTER_SUCCESS_MESSAGE,
  RATE_LIMIT_MESSAGE,
  SUBMIT_THROTTLE_MS,
  buildNewsletterRequestBody,
  buildSubmissionPayload,
  buildSubmissionRequestBody,
  callEdgeFunction,
  edgeFunctionUrl,
  isHoneypotFilled,
  isThrottled,
  isTooFastSubmit,
  isValidEmail,
  isValidHttpUrl,
  submitNewsletterViaEdgeFunction,
  submitToolViaEdgeFunction,
  validateNewsletterEmail,
  validateSubmission,
} from "../lib/public-forms.js";
import { saveSignup } from "../lib/newsletter.js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../lib/supabase.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

// Strip line comments and block comments: comments may name removed
// things (localStorage, direct inserts, privileged fields), but no
// code may use them.
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
}

// ---------- Mock fetch ----------
// Answers with a fixed status and JSON body, recording every call
// (url, init) so tests can check the exact request shape. The body
// is returned as parsed JSON, like a real Response.
function mockFetch({ status = 200, body = { ok: true } } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

function throwingFetch() {
  const fn = async () => {
    throw new Error("network down");
  };
  fn.calls = [];
  return fn;
}

function nonJsonFetch(status = 500) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return {
      status,
      json: async () => {
        throw new Error("not json");
      },
    };
  };
  fn.calls = calls;
  return fn;
}

const OLD_RENDERED_AT = "2020-01-01T00:00:00.000Z";

// ---------- (a) Email enumeration ----------
describe("enumeration: duplicate returns the same success as new", () => {
  test("new email succeeds through the Edge Function", async () => {
    const fetchImpl = mockFetch({ status: 200, body: { ok: true } });
    const res = await saveSignup("new@example.com", "homepage", {
      renderedAt: OLD_RENDERED_AT,
      fetchImpl,
    });
    assert.deepEqual(res, { ok: true, status: 200 });
    assert.equal(fetchImpl.calls.length, 1);
  });

  test("duplicate email (server 200 generic success) returns the identical success response", async () => {
    // The server returns the same 200 { ok: true } for a duplicate as
    // for a new signup, so the two calls are indistinguishable here.
    const fetchImpl = mockFetch({ status: 200, body: { ok: true } });
    const first = await saveSignup("dup@example.com", "homepage", {
      renderedAt: OLD_RENDERED_AT,
      fetchImpl,
    });
    const second = await saveSignup("dup@example.com", "homepage", {
      renderedAt: OLD_RENDERED_AT,
      fetchImpl,
    });
    assert.deepEqual(second, { ok: true, status: 200 });
    assert.deepEqual(second, first);
  });

  test("a failed signup never reports success and stores nothing locally", async () => {
    // Task 07 Point 4: the localStorage success fallback is removed.
    // A network failure returns ok: false, and no code in the form
    // path writes to localStorage at all (see the audit tests below).
    const res = await saveSignup("local@example.com", "homepage", {
      renderedAt: OLD_RENDERED_AT,
      fetchImpl: throwingFetch(),
    });
    assert.equal(res.ok, false);
    assert.equal(res.error, NETWORK_ERROR_MESSAGE);
    assert.equal(res.networkError, true);
  });

  test("invalid email still fails without any fetch (only duplicates are masked)", async () => {
    const fetchImpl = mockFetch();
    const res = await saveSignup("not-an-email", "homepage", {
      renderedAt: OLD_RENDERED_AT,
      fetchImpl,
    });
    assert.deepEqual(res, {
      ok: false,
      status: 400,
      error: "Please enter a valid email address.",
    });
    assert.equal(fetchImpl.calls.length, 0);
  });

  test("newsletter form shows one generic success message, never an already-subscribed message", () => {
    const src = read("components/NewsletterBox.jsx");
    assert.ok(src.includes("NEWSLETTER_SUCCESS_MESSAGE"));
    assert.ok(!src.includes("already on the list"));
    assert.ok(!src.includes("already subscribed"));
    assert.ok(!src.includes('reason === "duplicate"'));
    assert.equal(
      NEWSLETTER_SUCCESS_MESSAGE,
      "Thanks for signing up. Please check your inbox to confirm."
    );
  });
});

// ---------- (b) Name and URL validation ----------
describe("submission name and URL validation", () => {
  const good = { name: "Example Tool", url: "https://example.com/pricing", category: "Research", notes: "Check the free plan." };

  test("valid submission passes", () => {
    assert.equal(validateSubmission(good).ok, true);
  });
  test("empty name fails", () => {
    const r = validateSubmission({ ...good, name: "" });
    assert.equal(r.ok, false);
    assert.ok(r.errors.name);
  });
  test("whitespace-only name fails", () => {
    assert.equal(validateSubmission({ ...good, name: "   " }).ok, false);
  });
  test("name over 100 characters fails", () => {
    assert.equal(validateSubmission({ ...good, name: "n".repeat(101) }).ok, false);
  });
  test("empty URL fails", () => {
    const r = validateSubmission({ ...good, url: "" });
    assert.equal(r.ok, false);
    assert.ok(r.errors.url);
  });
  test("URL without http(s) fails", () => {
    for (const bad of ["example.com", "ftp://example.com", "javascript:alert(1)", "https://"]) {
      assert.equal(validateSubmission({ ...good, url: bad }).ok, false, bad);
    }
  });
  test("http and https URLs pass", () => {
    assert.equal(validateSubmission({ ...good, url: "http://example.com" }).ok, true);
    assert.equal(validateSubmission({ ...good, url: "https://example.com/pricing" }).ok, true);
  });
  test("URL over 2048 characters fails", () => {
    const long = "https://example.com/" + "a".repeat(2030);
    assert.ok(long.length > 2048);
    assert.equal(validateSubmission({ ...good, url: long }).ok, false);
  });
  test("isValidHttpUrl matches the same rules", () => {
    assert.equal(isValidHttpUrl("https://example.com"), true);
    assert.equal(isValidHttpUrl("http://example.com"), true);
    assert.equal(isValidHttpUrl("ftp://example.com"), false);
    assert.equal(isValidHttpUrl("example.com"), false);
    assert.equal(isValidHttpUrl(""), false);
    assert.equal(isValidHttpUrl(null), false);
  });
});

// ---------- (c) Client insert payload has no privileged fields ----------
describe("submission payload contains no privileged fields", () => {
  test("payload has only name, url, category, notes", () => {
    const payload = buildSubmissionPayload({
      name: "Example Tool",
      url: "https://example.com",
      category: "Research",
      notes: "Check it.",
    });
    assert.deepEqual(Object.keys(payload).sort(), ["category", "name", "notes", "url"]);
    assert.equal(payload.name, "Example Tool");
  });

  test("privileged fields on the input are dropped, never passed through", () => {
    const payload = buildSubmissionPayload({
      name: "Example Tool",
      url: "https://example.com",
      status: "approved",
      reason: "because I said so",
      created_at: "2999-01-01T00:00:00Z",
    });
    assert.ok(!("status" in payload));
    assert.ok(!("reason" in payload));
    assert.ok(!("created_at" in payload));
  });

  test("invalid input builds no payload", () => {
    assert.equal(buildSubmissionPayload({ name: "", url: "not a url" }), null);
  });

  test("submit page source sends no status, created_at, or reason, and calls the Edge Function", () => {
    const src = read("app/submit-a-tool/page.jsx");
    // Strip comments first: comments may name the privileged
    // fields, but no code may set them as an object property. The
    // request body is built by submitToolViaEdgeFunction, which only
    // sends the four public fields plus honeypot and rendered_at.
    const code = stripComments(src);
    assert.ok(!code.includes('status: "pending"'));
    assert.ok(!code.includes("status:"));
    assert.ok(!code.includes("reason:"));
    assert.ok(!code.includes("created_at:"));
    assert.ok(code.includes("submitToolViaEdgeFunction"));
    assert.ok(!code.includes(".insert("));
    assert.ok(!code.includes("localStorage"));
    assert.ok(!code.includes("supabase"));
  });
});

// ---------- (e) Length limits ----------
describe("length limits: at the limit passes, one over fails", () => {
  test("name: 100 passes, 101 fails", () => {
    assert.equal(validateSubmission({ name: "n".repeat(100), url: "https://example.com" }).ok, true);
    assert.equal(validateSubmission({ name: "n".repeat(101), url: "https://example.com" }).ok, false);
    assert.equal(MAX_NAME_LENGTH, 100);
  });
  test("email: 254 passes, 255 fails", () => {
    const at = "a".repeat(242) + "@example.com";
    assert.equal(at.length, 254);
    assert.equal(isValidEmail(at), true);
    assert.equal(validateNewsletterEmail(at).ok, true);
    const over = "a".repeat(243) + "@example.com";
    assert.equal(over.length, 255);
    assert.equal(isValidEmail(over), false);
    assert.equal(validateNewsletterEmail(over).ok, false);
    assert.equal(MAX_EMAIL_LENGTH, 254);
  });
  test("URL: 2048 passes, 2049 fails", () => {
    const at = "https://example.com/" + "a".repeat(2028);
    assert.equal(at.length, 2048);
    assert.equal(validateSubmission({ name: "T", url: at }).ok, true);
    const over = "https://example.com/" + "a".repeat(2029);
    assert.equal(over.length, 2049);
    assert.equal(validateSubmission({ name: "T", url: over }).ok, false);
    assert.equal(MAX_URL_LENGTH, 2048);
  });
  test("category: 100 passes, 101 fails", () => {
    const base = { name: "T", url: "https://example.com" };
    assert.equal(validateSubmission({ ...base, category: "c".repeat(100) }).ok, true);
    assert.equal(validateSubmission({ ...base, category: "c".repeat(101) }).ok, false);
    assert.equal(MAX_CATEGORY_LENGTH, 100);
  });
  test("notes: 2000 passes, 2001 fails", () => {
    const base = { name: "T", url: "https://example.com" };
    assert.equal(validateSubmission({ ...base, notes: "n".repeat(2000) }).ok, true);
    assert.equal(validateSubmission({ ...base, notes: "n".repeat(2001) }).ok, false);
    assert.equal(MAX_NOTES_LENGTH, 2000);
  });
});

// ---------- (f) Honeypot, minimum time, throttle ----------
describe("honeypot, minimum time-to-submit, throttle", () => {
  test("honeypot: empty passes, any filled value is caught", () => {
    assert.equal(isHoneypotFilled(""), false);
    assert.equal(isHoneypotFilled("   "), false);
    assert.equal(isHoneypotFilled("http://spam.example"), true);
    assert.equal(isHoneypotFilled(null), false);
    assert.equal(isHoneypotFilled(undefined), false);
  });
  test("minimum time: under 3 seconds is too fast, at 3 seconds is fine", () => {
    assert.equal(MIN_SUBMIT_MS, 3000);
    assert.equal(isTooFastSubmit(1000, 1000 + 2999), true);
    assert.equal(isTooFastSubmit(1000, 1000 + 3000), false);
    assert.equal(isTooFastSubmit(1000, 1000 + 10000), false);
  });
  test("throttle: second submit within 5 seconds is throttled, after is fine", () => {
    assert.equal(SUBMIT_THROTTLE_MS, 5000);
    assert.equal(isThrottled(1000, 1000 + 4999), true);
    assert.equal(isThrottled(1000, 1000 + 5000), false);
    assert.equal(isThrottled(0, 1000), false);
    assert.equal(isThrottled(null, 1000), false);
  });
  test("both public forms wire up the honeypot, minimum time, and throttle", () => {
    for (const rel of ["components/NewsletterBox.jsx", "app/submit-a-tool/page.jsx"]) {
      const src = read(rel);
      assert.ok(src.includes("isHoneypotFilled"), rel);
      assert.ok(src.includes("isTooFastSubmit"), rel);
      assert.ok(src.includes("isThrottled"), rel);
      assert.ok(src.includes("disabled={submitting || !turnstileToken}"), rel);
      assert.ok(src.includes("aria-hidden"), rel);
    }
  });
  test("newsletter form enforces the email length limit", () => {
    const src = read("components/NewsletterBox.jsx");
    assert.ok(src.includes("MAX_EMAIL_LENGTH"));
    assert.ok(src.includes("validateNewsletterEmail"));
  });
  test("submit form enforces the name, URL, and notes length limits", () => {
    const src = read("app/submit-a-tool/page.jsx");
    assert.ok(src.includes("MAX_NAME_LENGTH"));
    assert.ok(src.includes("MAX_URL_LENGTH"));
    assert.ok(src.includes("MAX_NOTES_LENGTH"));
    assert.ok(src.includes("validateSubmission"));
  });
});

// ---------- Task 07 Point 4: Edge Function request shape ----------
describe("Edge Function request shape", () => {
  test("newsletter URL is the project URL plus /functions/v1/newsletter-signup", () => {
    assert.equal(
      edgeFunctionUrl("newsletter-signup"),
      `${SUPABASE_URL}/functions/v1/newsletter-signup`,
    );
    assert.equal(
      edgeFunctionUrl("submit-tool"),
      `${SUPABASE_URL}/functions/v1/submit-tool`,
    );
  });

  test("newsletter request uses POST, JSON, and the anon key headers", async () => {
    const fetchImpl = mockFetch({ status: 200, body: { ok: true } });
    await saveSignup("shape@example.com", "footer", {
      honeypot: "",
        turnstile_token: '',
      renderedAt: OLD_RENDERED_AT,
      fetchImpl,
    });
    assert.equal(fetchImpl.calls.length, 1);
    const call = fetchImpl.calls[0];
    assert.equal(call.url, `${SUPABASE_URL}/functions/v1/newsletter-signup`);
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.headers["Content-Type"], "application/json");
    assert.equal(call.init.headers.apikey, SUPABASE_ANON_KEY);
    assert.equal(call.init.headers.Authorization, `Bearer ${SUPABASE_ANON_KEY}`);
    assert.deepEqual(JSON.parse(call.init.body), {
      email: "shape@example.com",
      source: "footer",
      honeypot: "",
        turnstile_token: '',
      rendered_at: OLD_RENDERED_AT,
    });
  });

  test("submission request sends only the public fields plus honeypot and rendered_at", async () => {
    const fetchImpl = mockFetch({ status: 200, body: { ok: true } });
    const res = await submitToolViaEdgeFunction(
      {
        name: "Shape Tool",
        url: "https://example.com",
        category: "Research",
        notes: "Check it.",
        status: "approved",
        reason: "sneaky",
        created_at: "2999-01-01T00:00:00Z",
      },
      { honeypot: "",
        turnstile_token: '', renderedAt: OLD_RENDERED_AT, fetchImpl },
    );
    assert.deepEqual(res, { ok: true, status: 200 });
    assert.equal(fetchImpl.calls.length, 1);
    const call = fetchImpl.calls[0];
    assert.equal(call.url, `${SUPABASE_URL}/functions/v1/submit-tool`);
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.headers.apikey, SUPABASE_ANON_KEY);
    assert.equal(call.init.headers.Authorization, `Bearer ${SUPABASE_ANON_KEY}`);
    const body = JSON.parse(call.init.body);
    assert.deepEqual(Object.keys(body).sort(), [
      "category",
      "honeypot",
      "name",
      "notes",
      "rendered_at",
      "turnstile_token",
      "url",
    ]);
    assert.equal(body.name, "Shape Tool");
    assert.equal(body.rendered_at, OLD_RENDERED_AT);
  });

  test("request-body builders drop privileged fields", () => {
    const newsletterBody = buildNewsletterRequestBody(
      "a@example.com",
      "footer",
      "",
      OLD_RENDERED_AT,
    );
    assert.deepEqual(Object.keys(newsletterBody).sort(), [
      "email",
      "honeypot",
      "rendered_at",
      "source",
      "turnstile_token",
    ]);
    const submissionBody = buildSubmissionRequestBody(
      {
        name: "T",
        url: "https://example.com",
        status: "approved",
        reason: "x",
        created_at: "2999-01-01T00:00:00Z",
      },
      "",
      OLD_RENDERED_AT,
    );
    assert.ok(!("status" in submissionBody));
    assert.ok(!("reason" in submissionBody));
    assert.ok(!("created_at" in submissionBody));
    assert.equal(buildSubmissionRequestBody({ name: "", url: "bad" }, "", OLD_RENDERED_AT), null);
  });
});

// ---------- Task 07 Point 4: response handling ----------
describe("Edge Function response handling", () => {
  test("200 ok is success", async () => {
    const res = await callEdgeFunction(
      "newsletter-signup",
      { email: "a@example.com" },
      mockFetch({ status: 200, body: { ok: true } }),
    );
    assert.deepEqual(res, { ok: true, status: 200 });
  });

  test("400 returns the server validation message", async () => {
    const res = await callEdgeFunction(
      "newsletter-signup",
      { email: "bad" },
      mockFetch({ status: 400, body: { ok: false, error: "Please enter a valid email address." } }),
    );
    assert.deepEqual(res, {
      ok: false,
      status: 400,
      error: "Please enter a valid email address.",
    });
  });

  test("429 returns the retry message", async () => {
    const res = await callEdgeFunction(
      "submit-tool",
      { name: "T" },
      mockFetch({ status: 429, body: { ok: false, error: "Please try again later." } }),
    );
    assert.deepEqual(res, {
      ok: false,
      status: 429,
      error: RATE_LIMIT_MESSAGE,
      rateLimited: true,
    });
    assert.equal(RATE_LIMIT_MESSAGE, "Too many attempts. Please try again later.");
  });

  test("404 returns the unavailable message, never a success", async () => {
    const res = await callEdgeFunction(
      "newsletter-signup",
      { email: "a@example.com" },
      mockFetch({ status: 404, body: { ok: false, error: "not found" } }),
    );
    assert.deepEqual(res, {
      ok: false,
      status: 404,
      error: FUNCTION_UNAVAILABLE_MESSAGE,
      unavailable: true,
    });
  });

  test("500 returns the generic message, never database text", async () => {
    const res = await callEdgeFunction(
      "submit-tool",
      { name: "T" },
      mockFetch({ status: 500, body: { ok: false, error: "Something went wrong. Please try again." } }),
    );
    assert.deepEqual(res, {
      ok: false,
      status: 500,
      error: "Something went wrong. Please try again.",
    });
  });

  test("a non-JSON error body returns the generic message", async () => {
    const res = await callEdgeFunction("submit-tool", { name: "T" }, nonJsonFetch(500));
    assert.deepEqual(res, {
      ok: false,
      status: 500,
      error: GENERIC_FORM_ERROR_MESSAGE,
    });
  });

  test("a thrown fetch is a network failure, never a success", async () => {
    const res = await callEdgeFunction("newsletter-signup", { email: "a@example.com" }, throwingFetch());
    assert.deepEqual(res, {
      ok: false,
      status: 0,
      error: NETWORK_ERROR_MESSAGE,
      networkError: true,
    });
  });

  test("invalid submission input returns the first field error without any fetch", async () => {
    const fetchImpl = mockFetch();
    const res = await submitToolViaEdgeFunction(
      { name: "n".repeat(101), url: "https://example.com" },
      { renderedAt: OLD_RENDERED_AT, fetchImpl },
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
    assert.equal(res.error, "Tool name must be 100 characters or fewer.");
    assert.equal(fetchImpl.calls.length, 0);
  });

  test("a 429 submission keeps the input: the wrapper reports failure, it never clears anything", async () => {
    // Input preservation itself lives in the components (they only
    // clear on res.ok). This pins the contract they rely on: a 429
    // is ok: false with the retry message.
    const res = await submitToolViaEdgeFunction(
      { name: "T", url: "https://example.com" },
      {
        renderedAt: OLD_RENDERED_AT,
        fetchImpl: mockFetch({ status: 429, body: { ok: false, error: "Please try again later." } }),
      },
    );
    assert.equal(res.ok, false);
    assert.equal(res.rateLimited, true);
    assert.equal(res.error, RATE_LIMIT_MESSAGE);
  });
});

// ---------- Task 07 Point 4: form-path audits ----------
describe("form-path audits: no direct insert, no localStorage success, no service-role key", () => {
  const formFiles = [
    "lib/newsletter.js",
    "lib/public-forms.js",
    "components/NewsletterBox.jsx",
    "app/submit-a-tool/page.jsx",
  ];

  test("no form-path file writes to localStorage in code", () => {
    for (const rel of formFiles) {
      const code = stripComments(read(rel));
      assert.ok(!code.includes("localStorage"), rel);
    }
  });

  test("no form-path file inserts directly into the database", () => {
    for (const rel of formFiles) {
      const code = stripComments(read(rel));
      assert.ok(!code.includes(".from("), rel);
      assert.ok(!code.includes(".insert("), rel);
    }
  });

  test("no form-path file references a service-role key", () => {
    for (const rel of [...formFiles, "lib/supabase.js"]) {
      const code = stripComments(read(rel));
      assert.ok(!code.includes("SUPABASE_SERVICE_ROLE_KEY"), rel);
      assert.ok(!code.includes("service_role"), rel);
      assert.ok(!code.includes("sb_secret_"), rel);
    }
  });

  test("the newsletter form calls saveSignup with honeypot and renderedAt, and keeps the email on failure", () => {
    const code = stripComments(read("components/NewsletterBox.jsx"));
    assert.ok(code.includes("saveSignup(checked.email, source, {"));
    assert.ok(code.includes("honeypot"));
    assert.ok(code.includes("renderedAt:"));
    // setEmail("") appears only in the success branch and the bot
    // branch, never in the failure branch: the failure branch only
    // sets the message.
    const failureBranch = code.split("} else {")[1] || "";
    assert.ok(!failureBranch.includes('setEmail("")'));
    assert.ok(code.includes('setMsg(res.error || "Something went wrong. Please try again.")'));
  });

  test("the submit form only clears on success and keeps every value on failure", () => {
    const code = stripComments(read("app/submit-a-tool/page.jsx"));
    assert.ok(code.includes("submitToolViaEdgeFunction(checked.values, {"));
    assert.ok(code.includes("honeypot"));
    assert.ok(code.includes("renderedAt:"));
    // clearForm() is called in the success path and the bot path, and
    // the failure path returns before reaching it.
    const failureIndex = code.indexOf("if (!res.ok)");
    const clearIndex = code.indexOf("clearForm();", failureIndex);
    const returnIndex = code.indexOf("return;", failureIndex);
    assert.ok(failureIndex > -1);
    assert.ok(returnIndex > -1 && returnIndex < clearIndex);
    assert.ok(code.includes("setMsg(res.error || GENERIC_FORM_ERROR_MESSAGE)"));
  });

  test("the admin dashboard direct inserts are untouched (out of scope)", () => {
    const code = stripComments(read("components/AdminDashboard.jsx"));
    assert.ok(code.includes(".from("));
  });
});
