import { supabase } from "./supabase";

// Signups go to Supabase (newsletter_subscribers table) so the admin
// dashboard can see them. If Supabase is unreachable, the signup falls back
// to this browser only (localStorage), exactly as before.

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

function saveLocal(email, source) {
  const list = loadSignups();
  if (list.some((s) => s.email === email)) {
    return { ok: false, reason: "duplicate" };
  }
  list.push({ email, source, at: new Date().toISOString() });
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    return { ok: false, reason: "storage" };
  }
  return { ok: true };
}

export async function saveSignup(email, source) {
  const clean = normalizeEmail(email);
  if (!validEmail(clean)) return { ok: false, reason: "invalid" };
  try {
    const { error } = await supabase
      .from("newsletter_subscribers")
      .insert({ email: clean, source: source || null });
    if (!error) return { ok: true };
    if (error.code === "23505") return { ok: false, reason: "duplicate" };
    return saveLocal(clean, source);
  } catch {
    return saveLocal(clean, source);
  }
}
