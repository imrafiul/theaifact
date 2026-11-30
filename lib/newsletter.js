export const EMAIL_SERVICE_PLACEHOLDER =
  "EMAIL SERVICE NOT CONNECTED YET: signups are stored in this browser only (localStorage). Connect an email service at deploy time and replace saveSignup in lib/newsletter.js with a real API call.";

export function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

export function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const KEY = "theaifact-newsletter-signups";

export function loadSignups() {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

export function saveSignup(email, source) {
  const clean = normalizeEmail(email);
  if (!validEmail(clean)) return { ok: false, reason: "invalid" };
  const list = loadSignups();
  if (list.some((s) => s.email === clean)) {
    return { ok: false, reason: "duplicate" };
  }
  list.push({ email: clean, source, at: new Date().toISOString() });
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    return { ok: false, reason: "storage" };
  }
  return { ok: true };
}
