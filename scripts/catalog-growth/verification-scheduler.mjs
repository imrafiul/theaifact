// Verification priority, confidence, retry queue and checkpoints.
import { LIMITS, backoffMs } from "./config.mjs";

export function confidenceFor(sourceType) {
  return { official: "high", documentation: "high", announcement: "medium", secondary: "low" }[sourceType] || "none";
}

export function ageDays(tool, now) {
  const checked = Date.parse(tool.lastChecked || "");
  if (Number.isNaN(checked)) return 999;
  return Math.max(0, Math.floor((now - checked) / 86400000));
}

export function priorityScore(tool, { now = Date.now(), changeCounts = {} } = {}) {
  const age = ageDays(tool, now);
  const changes = changeCounts[tool.slug] || 0;
  const missingMeta = (!tool.website ? 5 : 0) + (!tool.logoUrl ? 5 : 0);
  return age + changes * 15 + missingMeta;
}

export function buildVerificationQueue(tools, { now = Date.now(), intervalDays = LIMITS.verificationIntervalDays, limit = 50, changeCounts = {} } = {}) {
  return tools
    .map((t) => ({ slug: t.slug, ageDays: ageDays(t, now), score: priorityScore(t, { now, changeCounts }) }))
    .filter((t) => t.ageDays >= intervalDays)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export class RetryQueue {
  constructor(items = []) { this.items = items; }
  fail(slug, error, now = Date.now(), limits = LIMITS) {
    const existing = this.items.find((i) => i.slug === slug);
    const attempts = (existing?.attempts || 0) + 1;
    const item = { slug, attempts, lastError: String(error), lastFailedAt: new Date(now).toISOString(),
      nextRetryAt: attempts > limits.maxRetries ? null : new Date(now + backoffMs(attempts, limits)).toISOString(),
      exhausted: attempts > limits.maxRetries };
    if (existing) Object.assign(existing, item); else this.items.push(item);
    return item;
  }
  due(now = Date.now()) { return this.items.filter((i) => !i.exhausted && Date.parse(i.nextRetryAt) <= now); }
  succeed(slug) { this.items = this.items.filter((i) => i.slug !== slug); }
  toJSON() { return { version: 1, items: this.items }; }
}

export function makeCheckpoint(state) {
  return { version: 1, savedAt: new Date().toISOString(), ...state };
}
