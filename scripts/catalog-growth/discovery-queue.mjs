// Persistent discovery queue with dedupe by slug, domain and name.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

export const QUEUE_STATUSES = ["discovered", "pending-verification", "verified", "rejected", "duplicate", "published"];

export function normalizeSlug(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
export function normalizeName(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}
export function domainOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

export class DiscoveryQueue {
  constructor(entries = []) { this.entries = entries; }
  add(candidate, catalog = [], now = new Date().toISOString()) {
    const slug = normalizeSlug(candidate.slug || candidate.name);
    const name = normalizeName(candidate.name);
    const domain = domainOf(candidate.website || candidate.officialUrl || "");
    const pools = [
      ...catalog.map((t) => ({ slug: t.slug, name: normalizeName(t.name), domain: domainOf(t.website || t.officialUrl || ""), where: "catalog" })),
      ...this.entries.filter((e) => e.status !== "rejected").map((e) => ({ slug: e.slug, name: normalizeName(e.name), domain: e.domain, where: "queue" })),
    ];
    const dup = pools.find((p) => (slug && p.slug === slug) || (name && p.name === name) || (domain && p.domain === domain));
    const entry = {
      slug, name: candidate.name || slug, domain,
      website: candidate.website || null,
      officialUrl: candidate.officialUrl || null,
      source: candidate.source || "unknown",
      discoveredAt: now,
      status: dup ? "duplicate" : "discovered",
      duplicateOf: dup ? { slug: dup.slug, where: dup.where } : null,
      history: [{ at: now, event: dup ? "duplicate-detected" : "discovered" }],
    };
    this.entries.push(entry);
    return { status: entry.status, entry };
  }
  setStatus(slug, status, now = new Date().toISOString()) {
    if (!QUEUE_STATUSES.includes(status)) throw new Error(`unknown status ${status}`);
    const entry = this.entries.find((e) => e.slug === slug);
    if (!entry) throw new Error(`not in queue: ${slug}`);
    entry.status = status;
    entry.history.push({ at: now, event: `status:${status}` });
    return entry;
  }
  list(status) { return status ? this.entries.filter((e) => e.status === status) : [...this.entries]; }
  toJSON() { return { version: 1, entries: this.entries }; }
  async save(path) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(this.toJSON(), null, 2) + "\n");
  }
  static async load(path) {
    try {
      const data = JSON.parse(await readFile(path, "utf8"));
      return new DiscoveryQueue(Array.isArray(data.entries) ? data.entries : []);
    } catch (err) {
      if (err.code === "ENOENT") return new DiscoveryQueue();
      throw err;
    }
  }
}
