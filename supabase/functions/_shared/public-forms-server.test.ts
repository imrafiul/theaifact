// Unit tests for the public-form Edge Function handlers
// (Phase 1, Task 05B, Point 5 corrections).
// Run: deno test supabase/functions/_shared/public-forms-server.test.ts
// No database, no network, no credential: the fake adapter records
// inserts and rate-limit counts in memory.

import {
  assertEquals,
  assert,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  handleNewsletterSignup,
  handleSubmitTool,
  clientIp,
  isAllowedOrigin,
  corsHeadersFor,
  corsPreflightHeaders,
  readJsonBody,
  createPublicFormHandler,
  MAX_REQUEST_BODY_BYTES,
  type FormDb,
} from "./public-forms-server.ts";

const NOW = new Date("2026-12-04T12:00:00.000Z");
const OLD = "2026-12-04T11:59:00.000Z"; // 60 seconds before NOW: not too fast
const FAST = "2026-12-04T11:59:59.000Z"; // 1 second before NOW: too fast

function headers(ip = "203.0.113.10"): Headers {
  return new Headers({ "x-forwarded-for": ip });
}

// Fake adapter: counts rate-limit calls per (endpoint, scope, hash,
// window) and records inserts. insertErrorCode, when set, is
// returned as the insert failure code for the next insert.
function makeFake(): FormDb & {
  inserts: Array<{ table: string; row: Record<string, unknown> }>;
  counts: Map<string, number>;
  insertErrorCode: string | undefined;
} {
  const fake = {
    inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
    counts: new Map<string, number>(),
    insertErrorCode: undefined as string | undefined,
    async insertNewsletter(row: { email: string; source: string | null }) {
      if (fake.insertErrorCode) {
        return { ok: false as const, code: fake.insertErrorCode };
      }
      fake.inserts.push({ table: "newsletter_subscribers", row });
      return { ok: true as const };
    },
    async insertSubmission(row: {
      name: string;
      url: string;
      category: string | null;
      notes: string | null;
    }) {
      if (fake.insertErrorCode) {
        return { ok: false as const, code: fake.insertErrorCode };
      }
      fake.inserts.push({ table: "submissions", row });
      return { ok: true as const };
    },
    async checkRateLimit(args: {
      endpoint: string;
      scope: string;
      keyHash: string;
      windowStart: Date;
      limit: number;
    }) {
      const key = [
        args.endpoint,
        args.scope,
        args.keyHash,
        args.windowStart.toISOString(),
      ].join("|");
      const next = (fake.counts.get(key) ?? 0) + 1;
      fake.counts.set(key, next);
      return next <= args.limit;
    },
  };
  return fake;
}

function logged(): { calls: string[]; log: (m: string) => void } {
  const calls: string[] = [];
  return { calls, log: (m: string) => calls.push(m) };
}

Deno.test("newsletter: valid signup inserts normalized email and returns 200 ok", async () => {
  const db = makeFake();
  const res = await handleNewsletterSignup(
    { email: "  New@Example.com ", source: "footer", honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res, { status: 200, body: { ok: true } });
  assertEquals(db.inserts.length, 1);
  assertEquals(db.inserts[0].row, { email: "new@example.com", source: "footer" });
});

Deno.test("newsletter: duplicate email (23505) returns the identical generic success", async () => {
  const db = makeFake();
  const fresh = await handleNewsletterSignup(
    { email: "dup@example.com", source: null, honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  db.insertErrorCode = "23505";
  const dup = await handleNewsletterSignup(
    { email: "dup@example.com", source: null, honeypot: "", rendered_at: OLD },
    headers("203.0.113.11"),
    db,
    { now: NOW },
  );
  assertEquals(dup, fresh);
  assertEquals(dup, { status: 200, body: { ok: true } });
  assertEquals(db.inserts.length, 1, "duplicate must not insert a second row");
});

Deno.test("newsletter: invalid email returns 400, empty email returns 400", async () => {
  const db = makeFake();
  const bad = await handleNewsletterSignup(
    { email: "not-an-email", honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(bad.status, 400);
  assertEquals(bad.body.ok, false);
  const empty = await handleNewsletterSignup(
    { email: "   ", honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(empty.status, 400);
  assertEquals(db.inserts.length, 0);
});

Deno.test("newsletter: email over 254 characters returns 400, exactly 254 passes", async () => {
  const db = makeFake();
  const over = "a".repeat(243) + "@example.com"; // 255 chars
  assertEquals(over.length, 255);
  const resOver = await handleNewsletterSignup(
    { email: over, honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(resOver.status, 400);
  const at = "a".repeat(242) + "@example.com"; // 254 chars
  assertEquals(at.length, 254);
  const resAt = await handleNewsletterSignup(
    { email: at, honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(resAt.status, 200);
  assertEquals(db.inserts.length, 1);
});

Deno.test("newsletter: source over 100 characters returns 400", async () => {
  const db = makeFake();
  const res = await handleNewsletterSignup(
    { email: "a@example.com", source: "s".repeat(101), honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res.status, 400);
  assertEquals(db.inserts.length, 0);
});

Deno.test("newsletter: honeypot returns generic success, inserts nothing, logs nothing", async () => {
  const db = makeFake();
  const log = logged();
  const res = await handleNewsletterSignup(
    { email: "bot@example.com", honeypot: "http://spam.example", rendered_at: OLD },
    headers(),
    db,
    { now: NOW, log: log.log },
  );
  assertEquals(res, { status: 200, body: { ok: true } });
  assertEquals(db.inserts.length, 0);
  assertEquals(log.calls.length, 0, "honeypot payload must not be logged");
});

Deno.test("newsletter: missing, unparseable, and too-fast rendered_at all return generic success with no insert", async () => {
  for (const rendered_at of [undefined, "not-a-date", FAST]) {
    const db = makeFake();
    const log = logged();
    const body: Record<string, unknown> = { email: "a@example.com", honeypot: "" };
    if (rendered_at !== undefined) body.rendered_at = rendered_at;
    const res = await handleNewsletterSignup(body, headers(), db, {
      now: NOW,
      log: log.log,
    });
    assertEquals(res, { status: 200, body: { ok: true } });
    assertEquals(db.inserts.length, 0);
    assertEquals(log.calls.length, 0);
  }
});

Deno.test("newsletter: rendered_at exactly 3000 ms old is accepted", async () => {
  const db = makeFake();
  const res = await handleNewsletterSignup(
    { email: "a@example.com", honeypot: "", rendered_at: "2026-12-04T11:59:57.000Z" },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res.status, 200);
  assertEquals(db.inserts.length, 1);
});

Deno.test("newsletter: IP rate limit allows 5, 6th returns generic success with no insert", async () => {
  const db = makeFake();
  let last;
  for (let i = 0; i < 6; i++) {
    last = await handleNewsletterSignup(
      { email: `user${i}@example.com`, honeypot: "", rendered_at: OLD },
      headers(),
      db,
      { now: NOW },
    );
  }
  assertEquals(last, { status: 200, body: { ok: true } });
  assertEquals(db.inserts.length, 5);
});

Deno.test("newsletter: email rate limit allows 3 per day, 4th returns generic success with no insert", async () => {
  const db = makeFake();
  let last;
  for (let i = 0; i < 4; i++) {
    // Different IP each time so only the email limit can trigger.
    last = await handleNewsletterSignup(
      { email: "same@example.com", honeypot: "", rendered_at: OLD },
      headers(`203.0.113.${20 + i}`),
      db,
      { now: NOW },
    );
  }
  assertEquals(last, { status: 200, body: { ok: true } });
  assertEquals(db.inserts.length, 3);
});

Deno.test("newsletter: non-duplicate database error returns generic 500 with no database text", async () => {
  const db = makeFake();
  db.insertErrorCode = "42501";
  const res = await handleNewsletterSignup(
    { email: "a@example.com", honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res, {
    status: 500,
    body: { ok: false, error: "Something went wrong. Please try again." },
  });
  assert(!JSON.stringify(res.body).includes("42501"));
});

Deno.test("newsletter: privileged fields in the body are never stored", async () => {
  const db = makeFake();
  const res = await handleNewsletterSignup(
    {
      email: "a@example.com",
      honeypot: "",
      rendered_at: OLD,
      created_at: "2999-01-01T00:00:00.000Z",
      status: "approved",
      reason: "sneaky",
    },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res.status, 200);
  assertEquals(db.inserts.length, 1);
  assertEquals(Object.keys(db.inserts[0].row).sort(), ["email", "source"]);
});

Deno.test("submission: valid submission inserts only public fields and returns 200 ok", async () => {
  const db = makeFake();
  const res = await handleSubmitTool(
    { name: "Good Tool", url: "https://example.com/pricing", category: "Research", notes: "Check free plan.", honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res, { status: 200, body: { ok: true } });
  assertEquals(db.inserts.length, 1);
  assertEquals(db.inserts[0].row, {
    name: "Good Tool",
    url: "https://example.com/pricing",
    category: "Research",
    notes: "Check free plan.",
  });
});

Deno.test("submission: empty category and notes become null", async () => {
  const db = makeFake();
  const res = await handleSubmitTool(
    { name: "T", url: "https://example.com", honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res.status, 200);
  assertEquals(db.inserts[0].row.category, null);
  assertEquals(db.inserts[0].row.notes, null);
});

Deno.test("submission: invalid inputs return 400 (empty name, bad URL, ftp URL)", async () => {
  for (const body of [
    { name: "   ", url: "https://example.com", honeypot: "", rendered_at: OLD },
    { name: "T", url: "", honeypot: "", rendered_at: OLD },
    { name: "T", url: "ftp://example.com", honeypot: "", rendered_at: OLD },
    { name: "T", url: "example.com", honeypot: "", rendered_at: OLD },
  ]) {
    const db = makeFake();
    const res = await handleSubmitTool(body, headers(), db, { now: NOW });
    assertEquals(res.status, 400);
    assertEquals(db.inserts.length, 0);
  }
});

Deno.test("submission: each length limit passes at the limit and fails one over", async () => {
  const cases: Array<{ field: string; body: Record<string, unknown>; over: boolean }> = [
    { field: "name", body: { name: "n".repeat(100), url: "https://example.com", honeypot: "", rendered_at: OLD }, over: false },
    { field: "name", body: { name: "n".repeat(101), url: "https://example.com", honeypot: "", rendered_at: OLD }, over: true },
    { field: "url", body: { name: "T", url: "https://example.com/" + "a".repeat(2028), honeypot: "", rendered_at: OLD }, over: false },
    { field: "url", body: { name: "T", url: "https://example.com/" + "a".repeat(2029), honeypot: "", rendered_at: OLD }, over: true },
    { field: "category", body: { name: "T", url: "https://example.com", category: "c".repeat(100), honeypot: "", rendered_at: OLD }, over: false },
    { field: "category", body: { name: "T", url: "https://example.com", category: "c".repeat(101), honeypot: "", rendered_at: OLD }, over: true },
    { field: "notes", body: { name: "T", url: "https://example.com", notes: "n".repeat(2000), honeypot: "", rendered_at: OLD }, over: false },
    { field: "notes", body: { name: "T", url: "https://example.com", notes: "n".repeat(2001), honeypot: "", rendered_at: OLD }, over: true },
  ];
  for (const c of cases) {
    const db = makeFake();
    const res = await handleSubmitTool(c.body, headers(), db, { now: NOW });
    assertEquals(res.status, c.over ? 400 : 200, `${c.field} over=${c.over}`);
    assertEquals(db.inserts.length, c.over ? 0 : 1, `${c.field} over=${c.over}`);
  }
});

Deno.test("submission: honeypot and too-fast return generic success with no insert and no log", async () => {
  for (const body of [
    { name: "T", url: "https://example.com", honeypot: "x", rendered_at: OLD },
    { name: "T", url: "https://example.com", honeypot: "", rendered_at: FAST },
    { name: "T", url: "https://example.com", honeypot: "" },
  ]) {
    const db = makeFake();
    const log = logged();
    const res = await handleSubmitTool(body, headers(), db, { now: NOW, log: log.log });
    assertEquals(res, { status: 200, body: { ok: true } });
    assertEquals(db.inserts.length, 0);
    assertEquals(log.calls.length, 0);
  }
});

Deno.test("submission: IP rate limit allows 10, 11th returns 429", async () => {
  const db = makeFake();
  let last;
  for (let i = 0; i < 11; i++) {
    last = await handleSubmitTool(
      { name: `Tool ${i}`, url: "https://example.com", honeypot: "", rendered_at: OLD },
      headers(),
      db,
      { now: NOW },
    );
  }
  assertEquals(last, {
    status: 429,
    body: { ok: false, error: "Please try again later." },
  });
  assertEquals(db.inserts.length, 10);
});

Deno.test("submission: privileged fields in the body are never stored", async () => {
  const db = makeFake();
  const res = await handleSubmitTool(
    {
      name: "T",
      url: "https://example.com",
      honeypot: "",
      rendered_at: OLD,
      created_at: "2999-01-01T00:00:00.000Z",
      status: "approved",
      reason: "sneaky",
      published_slug: "chatgpt",
    },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res.status, 200);
  assertEquals(Object.keys(db.inserts[0].row).sort(), ["category", "name", "notes", "url"]);
});

Deno.test("submission: database error returns generic 500 with no database text", async () => {
  const db = makeFake();
  db.insertErrorCode = "23514";
  const res = await handleSubmitTool(
    { name: "T", url: "https://example.com", honeypot: "", rendered_at: OLD },
    headers(),
    db,
    { now: NOW },
  );
  assertEquals(res.status, 500);
  assert(!JSON.stringify(res.body).includes("23514"));
});

Deno.test("hashing: same input gives the same hash, different salt gives a different hash, raw value is not in the hash", async () => {
  const { sha256Hex } = await import("./public-forms-server.ts");
  const a = await sha256Hex("203.0.113.10", "test-salt");
  const b = await sha256Hex("203.0.113.10", "test-salt");
  const c = await sha256Hex("203.0.113.10", "other-salt");
  assertEquals(a, b);
  assert(a !== c);
  assert(!a.includes("203.0.113"));
  assertEquals(a.length, 64);
});

// ---------- Task 08, Stage 6 blocker fixes ----------

Deno.test("clientIp: cf-connecting-ip wins over a spoofed x-forwarded-for", () => {
  const h = new Headers({
    "x-forwarded-for": "1.2.3.4, 5.6.7.8",
    "cf-connecting-ip": "203.0.113.55",
    "x-real-ip": "203.0.113.56",
  });
  assertEquals(clientIp(h), "203.0.113.55");
});

Deno.test("clientIp: x-real-ip is used when cf-connecting-ip is absent", () => {
  const h = new Headers({
    "x-forwarded-for": "1.2.3.4",
    "x-real-ip": "203.0.113.57",
  });
  assertEquals(clientIp(h), "203.0.113.57");
});

Deno.test("clientIp: x-forwarded-for first entry is only the last-resort fallback", () => {
  const h = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
  assertEquals(clientIp(h), "1.2.3.4");
  assertEquals(clientIp(new Headers()), "unknown");
});

Deno.test("clientIp: a spoofed x-forwarded-for is ignored when cf-connecting-ip is present", async () => {
  // The spoofed value must never become the rate-limit key when the
  // gateway-supplied header is present: two requests with different
  // forged x-forwarded-for values but the same cf-connecting-ip must
  // share one rate-limit bucket.
  const db = makeFake();
  const body = (email: string) => ({
    email,
    honeypot: "",
    rendered_at: OLD,
  });
  const spoofedA = new Headers({
    "x-forwarded-for": "9.9.9.9",
    "cf-connecting-ip": "203.0.113.60",
  });
  const spoofedB = new Headers({
    "x-forwarded-for": "8.8.8.8",
    "cf-connecting-ip": "203.0.113.60",
  });
  for (let i = 0; i < 5; i++) {
    const res = await handleNewsletterSignup(body(`spoof${i}@example.com`), i % 2 ? spoofedB : spoofedA, db, { now: NOW });
    assertEquals(res.status, 200);
  }
  // 6th signup from the same real IP is rate-limited (generic success,
  // no insert), even though the forged header changed every time.
  const sixth = await handleNewsletterSignup(body("spoof5@example.com"), spoofedA, db, { now: NOW });
  assertEquals(sixth, { status: 200, body: { ok: true } });
  assertEquals(db.inserts.length, 5);
});

Deno.test("cors: only the two production origins are allowed, never a wildcard or reflection", () => {
  assertEquals(isAllowedOrigin("https://theaifact.com"), true);
  assertEquals(isAllowedOrigin("https://www.theaifact.com"), true);
  assertEquals(isAllowedOrigin("https://evil.example.com"), false);
  assertEquals(isAllowedOrigin("https://theaifact.com.evil.example"), false);
  assertEquals(isAllowedOrigin("http://theaifact.com"), false);
  assertEquals(isAllowedOrigin(null), false);
  assertEquals(isAllowedOrigin(""), false);
});

Deno.test("cors: allowed origin gets Allow-Origin and Vary, unapproved origin gets Vary only", () => {
  const allowed = corsHeadersFor("https://theaifact.com");
  assertEquals(allowed["Access-Control-Allow-Origin"], "https://theaifact.com");
  assertEquals(allowed["Vary"], "Origin");
  const denied = corsHeadersFor("https://evil.example.com");
  assertEquals("Access-Control-Allow-Origin" in denied, false);
  assertEquals(denied["Vary"], "Origin");
  assertEquals("Access-Control-Allow-Origin" in corsHeadersFor(null), false);
});

Deno.test("cors: preflight headers allow POST and OPTIONS with the frontend headers, for allowed origins only", () => {
  const allowed = corsPreflightHeaders("https://www.theaifact.com");
  assertEquals(allowed["Access-Control-Allow-Origin"], "https://www.theaifact.com");
  assertEquals(allowed["Access-Control-Allow-Methods"], "POST, OPTIONS");
  assertEquals(allowed["Access-Control-Allow-Headers"], "authorization, x-client-info, apikey, content-type");
  assertEquals(allowed["Access-Control-Max-Age"], "86400");
  assertEquals(allowed["Vary"], "Origin");
  const denied = corsPreflightHeaders("https://evil.example.com");
  assertEquals("Access-Control-Allow-Origin" in denied, false);
  assertEquals("Access-Control-Allow-Methods" in denied, false);
});

function jsonRequest(body: unknown, extraHeaders: Record<string, string> = {}): Request {
  return new Request("https://example.com/functions/v1/newsletter-signup", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
}

Deno.test("body: readJsonBody accepts valid JSON", async () => {
  const res = await readJsonBody(jsonRequest({ email: "a@example.com" }));
  assertEquals(res, { ok: true, body: { email: "a@example.com" } });
});

Deno.test("body: oversized request with Content-Length is rejected 413 before reading", async () => {
  const big = "x".repeat(MAX_REQUEST_BODY_BYTES + 1);
  const req = new Request("https://example.com/functions/v1/submit-tool", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(big.length + 20),
    },
    body: JSON.stringify({ name: "T", padding: big }),
  });
  const res = await readJsonBody(req);
  assertEquals(res.ok, false);
  if (!res.ok) {
    assertEquals(res.status, 413);
    assertEquals(res.error, "Request body too large.");
  }
});

Deno.test("body: oversized chunked request without Content-Length is rejected 413 on actual bytes", async () => {
  // A ReadableStream body has no Content-Length; the cap must be
  // enforced on the bytes actually received.
  const payload = JSON.stringify({ name: "T", padding: "x".repeat(MAX_REQUEST_BODY_BYTES) });
  assert(payload.length > MAX_REQUEST_BODY_BYTES);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const bytes = new TextEncoder().encode(payload);
      // Deliver in two chunks so the cap is hit mid-stream.
      controller.enqueue(bytes.subarray(0, 9000));
      controller.enqueue(bytes.subarray(9000));
      controller.close();
    },
  });
  const req = new Request("https://example.com/functions/v1/submit-tool", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stream,
    duplex: "half",
  } as RequestInit);
  const res = await readJsonBody(req);
  assertEquals(res.ok, false);
  if (!res.ok) assertEquals(res.status, 413);
});

Deno.test("body: exactly 16 KiB is accepted, one byte more is rejected", async () => {
  // Build a JSON body of exactly MAX_REQUEST_BODY_BYTES bytes.
  const base = JSON.stringify({ padding: "" });
  const padLen = MAX_REQUEST_BODY_BYTES - base.length;
  const exact = JSON.stringify({ padding: "x".repeat(padLen) });
  assertEquals(new TextEncoder().encode(exact).length, MAX_REQUEST_BODY_BYTES);
  const resExact = await readJsonBody(jsonRequest(JSON.parse(exact)));
  assertEquals(resExact.ok, true);
  const over = JSON.stringify({ padding: "x".repeat(padLen + 1) });
  assertEquals(new TextEncoder().encode(over).length, MAX_REQUEST_BODY_BYTES + 1);
  const resOver = await readJsonBody(jsonRequest(JSON.parse(over)));
  assertEquals(resOver.ok, false);
  if (!resOver.ok) assertEquals(resOver.status, 413);
});

Deno.test("body: malformed JSON returns 400, unsupported and missing content types return 415", async () => {
  const malformed = new Request("https://example.com/functions/v1/newsletter-signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  const resBad = await readJsonBody(malformed);
  assertEquals(resBad.ok, false);
  if (!resBad.ok) assertEquals(resBad.status, 400);
  const plain = new Request("https://example.com/functions/v1/newsletter-signup", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "{}",
  });
  const resPlain = await readJsonBody(plain);
  assertEquals(resPlain.ok, false);
  if (!resPlain.ok) assertEquals(resPlain.status, 415);
  const noType = new Request("https://example.com/functions/v1/newsletter-signup", {
    method: "POST",
    body: "{}",
  });
  // A Request built with a string body defaults to text/plain, so
  // this also exercises the non-JSON content-type path.
  const resNoType = await readJsonBody(noType);
  assertEquals(resNoType.ok, false);
  if (!resNoType.ok) assertEquals(resNoType.status, 415);
});

Deno.test("body: a maximum-length legitimate submission passes the 16 KiB cap", async () => {
  const db = makeFake();
  const handler = createPublicFormHandler(handleSubmitTool, () => db);
  const body = {
    name: "n".repeat(100),
    url: "https://example.com/" + "a".repeat(2028),
    category: "c".repeat(100),
    notes: "n".repeat(2000),
    honeypot: "",
    rendered_at: OLD,
  };
  const raw = JSON.stringify(body);
  assert(raw.length < MAX_REQUEST_BODY_BYTES, `max body ${raw.length} must fit under the cap`);
  const res = await handler(jsonRequest(body));
  assertEquals(res.status, 200);
  assertEquals(db.inserts.length, 1);
});

Deno.test("handler: OPTIONS preflight from an allowed origin returns 200 with CORS headers", async () => {
  const db = makeFake();
  const handler = createPublicFormHandler(handleNewsletterSignup, () => db);
  const res = await handler(new Request("https://example.com/functions/v1/newsletter-signup", {
    method: "OPTIONS",
    headers: {
      Origin: "https://theaifact.com",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, apikey, content-type",
    },
  }));
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "https://theaifact.com");
  assertEquals(res.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  assertEquals(res.headers.get("Access-Control-Allow-Headers"), "authorization, x-client-info, apikey, content-type");
  assertEquals(res.headers.get("Vary"), "Origin");
  assertEquals(db.inserts.length, 0, "a preflight must not insert");
});

Deno.test("handler: OPTIONS preflight from an unapproved origin is rejected with no CORS headers", async () => {
  const db = makeFake();
  const handler = createPublicFormHandler(handleNewsletterSignup, () => db);
  const res = await handler(new Request("https://example.com/functions/v1/newsletter-signup", {
    method: "OPTIONS",
    headers: {
      Origin: "https://evil.example.com",
      "Access-Control-Request-Method": "POST",
    },
  }));
  assertEquals(res.status, 403);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), null);
  assertEquals(db.inserts.length, 0);
});

Deno.test("handler: non-POST methods return 405 with CORS headers for allowed origins", async () => {
  const db = makeFake();
  const handler = createPublicFormHandler(handleSubmitTool, () => db);
  for (const method of ["GET", "PUT", "DELETE", "PATCH"]) {
    const res = await handler(new Request("https://example.com/functions/v1/submit-tool", {
      method,
      headers: { Origin: "https://www.theaifact.com" },
    }));
    assertEquals(res.status, 405, method);
    assertEquals(res.headers.get("Access-Control-Allow-Origin"), "https://www.theaifact.com", method);
    assertEquals(res.headers.get("Vary"), "Origin", method);
  }
  assertEquals(db.inserts.length, 0);
});

Deno.test("handler: POST from an allowed origin carries CORS headers; from an unapproved origin it is processed without them", async () => {
  const db = makeFake();
  const handler = createPublicFormHandler(handleNewsletterSignup, () => db);
  const good = await handler(jsonRequest(
    { email: "a@example.com", honeypot: "", rendered_at: OLD },
    { Origin: "https://theaifact.com" },
  ));
  assertEquals(good.status, 200);
  assertEquals(good.headers.get("Access-Control-Allow-Origin"), "https://theaifact.com");
  assertEquals(good.headers.get("Vary"), "Origin");
  // CORS is not authentication: an unapproved origin is still
  // processed (validated and rate-limited), but the browser cannot
  // read the response because no allow header is returned.
  const bad = await handler(jsonRequest(
    { email: "b@example.com", honeypot: "", rendered_at: OLD },
    { Origin: "https://evil.example.com" },
  ));
  assertEquals(bad.status, 200);
  assertEquals(bad.headers.get("Access-Control-Allow-Origin"), null);
  assertEquals(bad.headers.get("Vary"), "Origin");
  assertEquals(db.inserts.length, 2);
});

Deno.test("handler: oversized POST returns 413 with CORS headers and no insert", async () => {
  const db = makeFake();
  const handler = createPublicFormHandler(handleSubmitTool, () => db);
  const res = await handler(jsonRequest(
    { name: "T", url: "https://example.com", notes: "n".repeat(MAX_REQUEST_BODY_BYTES), honeypot: "", rendered_at: OLD },
    { Origin: "https://theaifact.com" },
  ));
  assertEquals(res.status, 413);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "https://theaifact.com");
  assertEquals(db.inserts.length, 0);
});

Deno.test("handler: malformed JSON returns 400 and a missing secret returns generic 500", async () => {
  const db = makeFake();
  const handler = createPublicFormHandler(handleNewsletterSignup, () => db);
  const malformed = new Request("https://example.com/functions/v1/newsletter-signup", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://theaifact.com" },
    body: "{not json",
  });
  const resBad = await handler(malformed);
  assertEquals(resBad.status, 400);
  assertEquals(resBad.headers.get("Access-Control-Allow-Origin"), "https://theaifact.com");
  const noSecret = createPublicFormHandler(handleNewsletterSignup, () => {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY secrets are not set.");
  });
  const resSecret = await noSecret(jsonRequest(
    { email: "a@example.com", honeypot: "", rendered_at: OLD },
    { Origin: "https://theaifact.com" },
  ));
  assertEquals(resSecret.status, 500);
  assertEquals(await resSecret.json(), { ok: false, error: "Something went wrong. Please try again." });
  assertEquals(resSecret.headers.get("Access-Control-Allow-Origin"), "https://theaifact.com");
  assertEquals(db.inserts.length, 0);
});

Deno.test("handler: rate-limit RPC failure returns generic 500 and blocks the submit (fail-closed)", async () => {
  const failingDb: FormDb = {
    async insertNewsletter() {
      throw new Error("must not be called");
    },
    async insertSubmission() {
      throw new Error("must not be called");
    },
    async checkRateLimit() {
      throw new Error("rate limit RPC failed: 500");
    },
  };
  const newsletter = createPublicFormHandler(handleNewsletterSignup, () => failingDb);
  const resN = await newsletter(jsonRequest(
    { email: "a@example.com", honeypot: "", rendered_at: OLD },
    { Origin: "https://theaifact.com" },
  ));
  assertEquals(resN.status, 500);
  assertEquals(await resN.json(), { ok: false, error: "Something went wrong. Please try again." });
  const submission = createPublicFormHandler(handleSubmitTool, () => failingDb);
  const resS = await submission(jsonRequest(
    { name: "T", url: "https://example.com", honeypot: "", rendered_at: OLD },
    { Origin: "https://theaifact.com" },
  ));
  assertEquals(resS.status, 500);
  assertEquals(await resS.json(), { ok: false, error: "Something went wrong. Please try again." });
});
