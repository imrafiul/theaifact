// Phase 5 audience and retention pure logic. Local only: no network,
// no sending, no personal data. Unknown facts stay unknown.
import { parseShortlist, SHORTLIST_MAX } from "./product.js";

export const WATCHLIST_KEY = "theaifact-watchlist-v1";
export const SAVED_COMPARISONS_KEY = "theaifact-saved-comparisons-v1";
export const ALERT_PREFS_KEY = "theaifact-alert-prefs-v1";
export const TOPIC_PREFS_KEY = "theaifact-topic-prefs-v1";
export const INTERESTS_KEY = "theaifact-interests-v1";

const slugOk = (s) => typeof s === "string" && /^[a-z0-9-]+$/.test(s);
export function parseWatchlist(raw) { return parseShortlist(raw); }
export function savedTools(tools, slugs) {
  const by = new Map(tools.map((t) => [t.slug, t]));
  return slugs.filter(slugOk).map((s) => by.get(s)).filter(Boolean).slice(0, SHORTLIST_MAX);
}
export function parseSavedComparisons(raw) {
  try {
    const v = JSON.parse(raw || "[]");
    if (!Array.isArray(v)) return [];
    return v.filter((c) => Array.isArray(c) && c.length >= 2 && c.length <= 3 && c.every(slugOk) && new Set(c).size === c.length).slice(0, 10);
  } catch { return []; }
}
export function addSavedComparison(list, slugs) {
  const clean = [...new Set((slugs || []).filter(slugOk))].slice(0, 3);
  if (clean.length < 2) return list;
  const key = clean.join(",");
  if (list.some((c) => c.join(",") === key)) return list;
  return [clean, ...list].slice(0, 10);
}
export function comparisonPath(slugs) {
  const clean = [...new Set((slugs || []).filter(slugOk))].slice(0, 3);
  if (clean.length < 2) return null;
  return "/compare/custom/?" + clean.map((s, i) => `${"abc"[i]}=${encodeURIComponent(s)}`).join("&");
}

// Alerts: opt-in preferences, matched only against confirmed verified
// changes (pricing-detector output). Unconfirmed or source-failure
// results never produce an alert. Nothing is sent from here.
export const ALERT_FIELDS = ["paidNum", "paidLabel", "hasFree", "freeShort", "commStatus", "cardRequired"];
export function defaultAlertPrefs() {
  return { enabled: false, fields: [...ALERT_FIELDS], slugs: [] };
}
export function parseAlertPrefs(raw) {
  try {
    const v = JSON.parse(raw || "{}");
    return {
      enabled: v.enabled === true,
      fields: Array.isArray(v.fields) ? v.fields.filter((f) => ALERT_FIELDS.includes(f)) : [...ALERT_FIELDS],
      slugs: Array.isArray(v.slugs) ? v.slugs.filter(slugOk).slice(0, SHORTLIST_MAX) : [],
    };
  } catch { return defaultAlertPrefs(); }
}
export function matchAlerts(prefs, detectorResults) {
  if (!prefs?.enabled) return [];
  const wanted = new Set(prefs.slugs || []);
  const fields = new Set(prefs.fields || []);
  const out = [];
  for (const r of detectorResults || []) {
    if (r.confirmed !== true || r.kind !== "change-detected") continue;
    if (wanted.size && !wanted.has(r.slug)) continue;
    const changes = (r.changes || []).filter((c) => fields.has(c.field));
    if (changes.length) out.push({ slug: r.slug, changes, checkedAt: r.checkedAt || null, source: r.source || null, status: "pending-editorial-approval" });
  }
  return out;
}

// Newsletter topic preferences: explicit opt-in topics only.
export const NEWSLETTER_TOPICS = ["new-tools", "pricing-changes", "free-plan-changes", "commercial-use", "api-costs"];
export function parseTopicPrefs(raw) {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? [...new Set(v.filter((t) => NEWSLETTER_TOPICS.includes(t)))] : [];
  } catch { return []; }
}
// Weekly digest from verified data only; draft pending editorial
// approval, respects the 250/day Brevo budget note, never sends.
export function weeklyDigest({ newTools = [], pricingChanges = [], topics = [], generatedAt = new Date().toISOString() } = {}) {
  const want = new Set(topics.length ? topics : NEWSLETTER_TOPICS);
  const verified = want.has("new-tools") ? newTools.filter((t) => t.verified === true) : [];
  const confirmed = (want.has("pricing-changes") || want.has("free-plan-changes"))
    ? pricingChanges.filter((c) => c.confirmed === true && c.changes?.length) : [];
  const lines = ["# The AI Fact weekly digest (draft)", ""];
  for (const t of verified) lines.push(`- New: ${t.name}: ${t.freeShort || "see review page"}`);
  for (const c of confirmed) for (const ch of c.changes) lines.push(`- ${c.slug}: ${ch.field} ${ch.from} to ${ch.to} (checked ${c.checkedAt})`);
  if (!verified.length && !confirmed.length) lines.push("No verified changes this week.");
  return { status: "draft-pending-editorial-approval", generatedAt, topics: [...want],
    subject: "New free AI tools and pricing changes", body: lines.join("\n"),
    includedTools: verified.map((t) => t.slug), includedChanges: confirmed.map((c) => c.slug),
    sendingBudgetPerDay: 250, safeguards: ["double-opt-in", "unsubscribe", "suppression-check", "editorial-approval"] };
}

// Personalized discovery from explicitly selected interests and saved
// tools only. Reasons cite verified fields; no tracking inputs.
export function recommend(tools, { savedSlugs = [], interests = [], budget = "any", limit = 6 } = {}) {
  const saved = new Set(savedSlugs);
  const cats = new Set(tools.filter((t) => saved.has(t.slug)).map((t) => t.category));
  const want = new Set(interests);
  const scored = [];
  for (const t of tools) {
    if (saved.has(t.slug)) continue;
    if (budget === "free" && !t.hasFree) continue;
    if (budget === "cheap" && !(t.hasFree || (t.paidNum > 0 && t.paidNum <= 20))) continue;
    let score = 0; const reasons = [];
    if (cats.has(t.category)) { score += 3; reasons.push(`Same category as a saved tool: ${t.category}`); }
    if (want.has(t.category)) { score += 3; reasons.push(`Matches your selected interest: ${t.category}`); }
    if (t.hasFree) { score += 1; reasons.push(`Has a free plan: ${t.freeShort}`); }
    if (t.cardRequired === false) { score += 1; reasons.push("No card required for the free plan (verified)"); }
    if (t.commStatus === "yes" || t.commStatus === "yes-caveat") { score += 1; reasons.push(`Commercial use on free: ${t.commLabel}`); }
    if (score > 0) scored.push({ tool: t, score, reasons });
  }
  return scored.sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name)).slice(0, limit);
}

// Retention analytics: event definitions (names only, no personal
// data) and an aggregator over actual measured inputs. Missing
// inputs stay null, never estimated.
export const RETENTION_EVENTS = ["watchlist_add", "watchlist_remove", "saved_comparison_open", "stack_save", "alert_opt_in", "newsletter_signup", "interactive_tool_use", "recommendation_click"];
export function trackRetention(name) {
  if (!RETENTION_EVENTS.includes(name)) return false;
  if (typeof window !== "undefined" && typeof window.gtag === "function") window.gtag("event", name);
  return true;
}
export function retentionDashboard(m = {}) {
  const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const visitors = num(m.visitors), returning = num(m.returningVisitors);
  const signups = num(m.newsletterSignups);
  return {
    returningVisitorRate: visitors && returning !== null ? returning / visitors : null,
    newsletterConversionRate: visitors && signups !== null ? signups / visitors : null,
    watchlistAdoption: num(m.watchlistUsers),
    interactiveToolUses: num(m.interactiveToolUses),
    savedComparisons: num(m.savedComparisons),
    savedStacks: num(m.savedStacks),
    alertSubscriptions: num(m.alertSubscriptions),
    newsletterEngagement: num(m.newsletterEngagement),
    source: "actual-measurements-only",
  };
}
