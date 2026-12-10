// Submission review workflow logic (Phase 2 Task 06, local only).
// Pure functions, no browser or database access, so node --test covers them.
// Published is derived: current schema requires status='approved' when
// published_slug is set, so a published submission stays approved in the
// database and displays as Published. No schema change is assumed here.
export const REVIEW_STATUSES = [
  { value: "pending", label: "Pending" },
  { value: "under_review", label: "Under Review" },
  { value: "needs_information", label: "Needs Information" },
  { value: "duplicate", label: "Duplicate" },
  { value: "rejected", label: "Rejected" },
  { value: "approved", label: "Approved" },
  { value: "published", label: "Published" },
];
export const TRANSITIONS = {
  pending: ["under_review", "needs_information", "duplicate", "rejected", "approved"],
  under_review: ["needs_information", "duplicate", "rejected", "approved", "pending"],
  needs_information: ["under_review", "duplicate", "rejected", "pending"],
  duplicate: ["under_review", "rejected"],
  rejected: ["under_review"],
  approved: [],
  published: [],
};
export function displayStatus(s) {
  if (s?.status === "approved" && s?.published_slug) return "published";
  return REVIEW_STATUSES.some((x) => x.value === s?.status) ? s.status : "pending";
}
export function statusCounts(list) {
  const c = Object.fromEntries(REVIEW_STATUSES.map((s) => [s.value, 0]));
  for (const s of list || []) c[displayStatus(s)]++;
  return c;
}
export function slugify(name) {
  return String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
export function normalizeOfficialUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    if (!["http:", "https:"].includes(u.protocol)) return "";
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^utm_|^ref$|^source$/i.test(k)) u.searchParams.delete(k);
    return u.href.replace(/\/$/, "").toLowerCase();
  } catch { return ""; }
}
export function validateSubmittedUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 2048 || /\s/.test(s)) return { ok: false, error: "URL is missing, too long, or contains spaces." };
  let u; try { u = new URL(s); } catch { return { ok: false, error: "URL is not valid." }; }
  if (!["http:", "https:"].includes(u.protocol)) return { ok: false, error: "Only http(s) URLs are allowed." };
  if (u.username || u.password) return { ok: false, error: "URLs with embedded credentials are not allowed." };
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(u.hostname)) return { ok: false, error: "Private or local URLs are not allowed." };
  return { ok: true, normalized: normalizeOfficialUrl(s) };
}
export function sanitizeText(raw, max = 2000) {
  return String(raw ?? "").replace(/<[^>]*>/g, "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}
export function detectDuplicates(submission, tools = [], submissions = []) {
  const name = String(submission.name || "").trim().toLowerCase();
  const slug = slugify(submission.name);
  const url = normalizeOfficialUrl(submission.url);
  const hits = [];
  for (const t of tools) {
    if (name && String(t.name || "").trim().toLowerCase() === name) hits.push({ type: "name", slug: t.slug });
    else if (slug && t.slug === slug) hits.push({ type: "slug", slug: t.slug });
    else if (url && [t.official_url, t.website].some((x) => normalizeOfficialUrl(x) === url)) hits.push({ type: "url", slug: t.slug });
  }
  for (const s of submissions) {
    if (s.id === submission.id) continue;
    if (url && normalizeOfficialUrl(s.url) === url) hits.push({ type: "submission-url", id: s.id });
    else if (name && String(s.name || "").trim().toLowerCase() === name) hits.push({ type: "submission-name", id: s.id });
  }
  return hits;
}
export function filterQueue(list, { q = "", status = "all", category = "all" } = {}) {
  const needle = q.trim().toLowerCase();
  return (list || []).filter((s) =>
    (status === "all" || displayStatus(s) === status) &&
    (category === "all" || (s.category || "") === category) &&
    (!needle || [s.name, s.url, s.category, s.notes].some((x) => String(x || "").toLowerCase().includes(needle))));
}
export function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}
export function buildFactSheet(submission, edits = {}) {
  // Structured candidate. Unknown card requirement stays null, never false.
  return {
    slug: slugify(edits.name ?? submission.name),
    name: sanitizeText(edits.name ?? submission.name, 100),
    category: edits.category ?? submission.category ?? null,
    officialUrl: String(edits.url ?? submission.url ?? "").trim(),
    website: (() => { try { return new URL(edits.url ?? submission.url).origin; } catch { return null; } })(),
    notes: sanitizeText(edits.notes ?? submission.notes ?? ""),
    cardRequired: edits.cardRequired === undefined ? null : edits.cardRequired,
    hasFree: edits.hasFree ?? null,
    commStatus: edits.commStatus ?? "na",
    sourceVerified: Boolean(edits.sourceVerified),
    officialSourceUrl: edits.officialSourceUrl ?? null,
  };
}
export function validateFactSheet(fact, tools = [], submissions = [], submission = {}) {
  const errors = [];
  if (!fact.name) errors.push("Tool name is required.");
  if (!fact.slug) errors.push("Slug could not be derived.");
  const url = validateSubmittedUrl(fact.officialUrl);
  if (!url.ok) errors.push(url.error);
  if (fact.cardRequired !== null && typeof fact.cardRequired !== "boolean") errors.push("Card requirement must be true, false, or unknown (null).");
  if (!fact.sourceVerified) errors.push("Official source verification is required before approval.");
  const dups = detectDuplicates({ ...submission, name: fact.name, url: fact.officialUrl }, tools, submissions);
  if (dups.length) errors.push("Possible duplicate: " + dups.map((d) => d.type + " " + (d.slug || d.id)).join(", "));
  return { ok: errors.length === 0, errors, duplicates: dups };
}
// Atomic RPC transition: authorization, optimistic concurrency, mutation
// and persistent history recording happen in one database transaction.
export async function transitionSubmission(db, submission, to, reason = "", candidate = null) {
  const from = displayStatus(submission);
  if (!canTransition(from, to)) return { ok: false, error: `Transition ${from} to ${to} is not allowed.` };
  if ((to === "rejected" || to === "needs_information" || to === "duplicate") && !String(reason).trim())
    return { ok: false, error: "A reason is required for this decision." };
  const { data, error } = await db.rpc("review_submission", {
    p_submission_id: submission.id,
    p_expected_version: submission.review_version ?? 1,
    p_to_status: to,
    p_reason: sanitizeText(reason) || null,
    p_candidate: candidate,
  });
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "Concurrent review conflict. Reload before deciding." };
  return { ok: true, row: data[0] };
}
export async function saveCandidateEdits(db, submission, edits) {
  const name = sanitizeText(edits.name ?? submission.name, 100);
  const url = String(edits.url ?? submission.url ?? "").trim();
  const v = validateSubmittedUrl(url);
  if (!name) return { ok: false, error: "Tool name is required." };
  if (!v.ok) return { ok: false, error: v.error };
  const { data, error } = await db.from("submissions")
    .update({ name, url, category: edits.category ?? submission.category ?? null, notes: sanitizeText(edits.notes ?? submission.notes ?? "") || null })
    .eq("id", submission.id).eq("status", submission.status).select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "Concurrent review conflict: reload before editing." };
  return { ok: true };
}
