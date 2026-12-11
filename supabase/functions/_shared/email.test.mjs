// Stage 02 email unit tests. Run: node --test supabase/functions/_shared/email.test.mjs
// Mocked Brevo mailer and in-memory db. No network, no credential.
import test from "node:test";
import assert from "node:assert/strict";
import { startDoubleOptIn, handleConfirm, handleUnsubscribe, brevoMailer, sha256HexEmail, EMAIL_DAILY_CAP } from "./email.ts";
import { handleNewsletterSignup } from "./public-forms-server.ts";

const NOW = new Date("2026-12-11T12:00:00.000Z");

function makeDb() {
  const subs = new Map();
  const suppressed = new Set();
  const sends = new Map();
  return {
    subs, suppressed, sends,
    add(email, status = "pending") { subs.set(email, { email, status, confirmation_expires_at: null }); },
    async getSubscriberByEmail(email) { return subs.get(email) ?? null; },
    async getSubscriberByConfirmationHash(hash) {
      for (const s of subs.values()) if (s.confirmation_token_hash === hash) return s;
      return null;
    },
    async getSubscriberByUnsubscribeHash(hash) {
      for (const s of subs.values()) if (s.unsubscribe_token_hash === hash) return s;
      return null;
    },
    async updateSubscriber(email, patch) { Object.assign(subs.get(email), patch); },
    async isSuppressed(email) { return suppressed.has(email); },
    async addSuppression(email) { suppressed.add(email); },
    async countSendsToday() { return [...sends.values()].filter((s) => s.status !== "failed").length; },
    async claimSend(row) {
      if (sends.has(row.idempotency_key)) return false;
      sends.set(row.idempotency_key, { ...row, status: "queued" });
      return true;
    },
    async finishSend(key, patch) { Object.assign(sends.get(key), patch); },
  };
}
function makeMailer(fail = false) {
  const sent = [];
  return {
    sent,
    async send(msg) {
      if (fail) throw new Error("mock brevo failure");
      sent.push(msg);
      return { messageId: "mock-1" };
    },
  };
}
function tokenFromUrl(url) { return new URL(url).searchParams.get("token"); }

test("signup stores pending, sends confirmation with hashed token only", async () => {
  const db = makeDb(); db.add("a@example.com");
  const mailer = makeMailer();
  const result = await startDoubleOptIn("a@example.com", "footer", db, mailer, { now: NOW });
  assert.equal(result, "sent");
  assert.equal(mailer.sent.length, 1);
  assert.match(mailer.sent[0].subject, /Confirm/);
  const token = tokenFromUrl(mailer.sent[0].text.match(/https:\/\/\S+/)[0]);
  assert.equal(db.subs.get("a@example.com").confirmation_token_hash, await sha256HexEmail(token));
  assert.notEqual(db.subs.get("a@example.com").confirmation_token_hash, token);
  assert.equal(db.subs.get("a@example.com").status, "pending");
  assert.equal([...db.sends.values()][0].status, "sent");
});

test("no mailer (secret absent): pending stored, nothing sent", async () => {
  const db = makeDb(); db.add("b@example.com");
  assert.equal(await startDoubleOptIn("b@example.com", null, db, null, { now: NOW }), "pending-no-mailer");
  assert.ok(db.subs.get("b@example.com").confirmation_token_hash);
});

test("confirmed, unsubscribed and suppressed get no confirmation email", async () => {
  const db = makeDb();
  db.add("c@example.com", "confirmed");
  db.add("d@example.com", "unsubscribed");
  db.add("e@example.com"); db.suppressed.add("e@example.com");
  const mailer = makeMailer();
  assert.equal(await startDoubleOptIn("c@example.com", null, db, mailer, { now: NOW }), "skipped-confirmed");
  assert.equal(await startDoubleOptIn("d@example.com", null, db, mailer, { now: NOW }), "skipped-unsubscribed");
  assert.equal(await startDoubleOptIn("e@example.com", null, db, mailer, { now: NOW }), "skipped-suppressed");
  assert.equal(mailer.sent.length, 0);
});

test("daily cap 250 stops sending safely", async () => {
  const db = makeDb(); db.add("f@example.com");
  for (let i = 0; i < EMAIL_DAILY_CAP; i++) {
    await db.claimSend({ idempotency_key: `x:${i}`, recipient_hash: "h", kind: "digest" });
  }
  const mailer = makeMailer();
  assert.equal(await startDoubleOptIn("f@example.com", null, db, mailer, { now: NOW }), "skipped-cap");
  assert.equal(mailer.sent.length, 0);
});

test("email failure is logged in send log, signup result unaffected", async () => {
  const db = makeDb(); db.add("g@example.com");
  assert.equal(await startDoubleOptIn("g@example.com", null, db, makeMailer(true), { now: NOW }), "failed");
  assert.equal([...db.sends.values()][0].status, "failed");
});

test("confirm flow: confirms once, sends one welcome, replay is harmless", async () => {
  const db = makeDb(); db.add("h@example.com");
  const mailer = makeMailer();
  await startDoubleOptIn("h@example.com", "footer", db, mailer, { now: NOW });
  const token = tokenFromUrl(mailer.sent[0].text.match(/https:\/\/\S+/)[0]);
  const req = new Request(`https://example.test/confirm-subscription?token=${token}`);
  const res = await handleConfirm(req, db, mailer, { now: NOW });
  assert.match(await res.text(), /Subscription confirmed/);
  assert.equal(db.subs.get("h@example.com").status, "confirmed");
  assert.equal(mailer.sent.length, 2);
  assert.match(mailer.sent[1].subject, /Welcome/);
  assert.ok(mailer.sent[1].unsubscribeUrl.startsWith("https://www.theaifact.com/unsubscribe/?token="));
  const replay = await handleConfirm(req, db, mailer, { now: NOW });
  assert.match(await replay.text(), /not valid or has already been used/);
  assert.equal(mailer.sent.length, 2, "no second welcome");
});

test("expired confirmation token is rejected", async () => {
  const db = makeDb(); db.add("i@example.com");
  const mailer = makeMailer();
  await startDoubleOptIn("i@example.com", null, db, mailer, { now: NOW });
  const token = tokenFromUrl(mailer.sent[0].text.match(/https:\/\/\S+/)[0]);
  const later = new Date(NOW.getTime() + 49 * 60 * 60 * 1000);
  const res = await handleConfirm(new Request(`https://example.test/c?token=${token}`), db, mailer, { now: later });
  assert.match(await res.text(), /expired/);
  assert.equal(db.subs.get("i@example.com").status, "pending");
});

test("unsubscribe sets status, adds suppression, blocks future sends", async () => {
  const db = makeDb(); db.add("j@example.com");
  const mailer = makeMailer();
  await startDoubleOptIn("j@example.com", null, db, mailer, { now: NOW });
  const cToken = tokenFromUrl(mailer.sent[0].text.match(/https:\/\/\S+/)[0]);
  await handleConfirm(new Request(`https://example.test/c?token=${cToken}`), db, mailer, { now: NOW });
  const uToken = tokenFromUrl(mailer.sent[1].unsubscribeUrl);
  const res = await handleUnsubscribe(new Request(`https://example.test/u?token=${uToken}`), db, { now: NOW });
  assert.match(await res.text(), /Unsubscribed/);
  assert.equal(db.subs.get("j@example.com").status, "unsubscribed");
  assert.ok(db.suppressed.has("j@example.com"));
  assert.equal(await startDoubleOptIn("j@example.com", null, db, mailer, { now: NOW }), "skipped-unsubscribed");
});

test("brevoMailer posts to Brevo API with sender and unsubscribe headers", async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return { ok: true, status: 201, json: async () => ({ messageId: "m1" }) };
  };
  const mailer = brevoMailer("test-key-not-real", fetchImpl);
  const out = await mailer.send({ to: "k@example.com", subject: "S", html: "<p>x</p>", text: "x", idempotencyKey: "welcome:abc", unsubscribeUrl: "https://example.test/u?token=t" });
  assert.equal(out.messageId, "m1");
  assert.equal(captured.url, "https://api.brevo.com/v3/smtp/email");
  const body = JSON.parse(captured.init.body);
  assert.equal(body.sender.email, "newsletter@theaifact.com");
  assert.equal(body.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});

test("newsletter handler: hook failure still returns generic success", async () => {
  const formDb = {
    async insertNewsletter() { return { ok: true }; },
    async insertSubmission() { return { ok: true }; },
    async checkRateLimit() { return true; },
    async claimCaptchaToken() { return true; },
  };
  const res = await handleNewsletterSignup(
    { email: "l@example.com", source: "footer", honeypot: "", rendered_at: "2026-12-11T11:59:00.000Z", turnstile_token: "tok" },
    new Headers({ "x-forwarded-for": "203.0.113.10" }),
    formDb,
    {
      now: NOW,
      verifyTurnstile: async () => ({ success: true, hostname: "www.theaifact.com", action: "newsletter-signup", challenge_ts: NOW.toISOString() }),
      onNewsletterSignup: async () => { throw new Error("brevo down"); },
    },
  );
  assert.deepEqual(res, { status: 200, body: { ok: true } });
});

test("email links point at static site pages, not Edge Functions", async () => {
  const db = makeDb(); db.add("m@example.com");
  const mailer = makeMailer();
  await startDoubleOptIn("m@example.com", null, db, mailer, { now: NOW });
  assert.ok(mailer.sent[0].text.includes("https://www.theaifact.com/confirm/?token="));
  assert.ok(!mailer.sent[0].text.includes("supabase.co"));
});

test("JSON body token with Accept json returns JSON and CORS headers", async () => {
  const db = makeDb(); db.add("n@example.com");
  const mailer = makeMailer();
  await startDoubleOptIn("n@example.com", null, db, mailer, { now: NOW });
  const token = tokenFromUrl(mailer.sent[0].text.match(/https:\/\/\S+/)[0]);
  const res = await handleConfirm(new Request("https://example.test/confirm-subscription", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Origin: "https://www.theaifact.com" },
    body: JSON.stringify({ token }),
  }), db, mailer, { now: NOW });
  assert.match(res.headers.get("content-type"), /application\/json/);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://www.theaifact.com");
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.code, "confirmed");
  const pre = await handleUnsubscribe(new Request("https://example.test/unsubscribe", {
    method: "OPTIONS", headers: { Origin: "https://www.theaifact.com" },
  }), db, { now: NOW });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://www.theaifact.com");
});
