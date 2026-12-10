// Task 08 website and logo metadata discovery (local only).
// SSRF-safe fetching: https only, DNS resolved and checked against
// private/reserved ranges, redirects followed manually with the same
// checks on every hop, response size capped, image magic bytes checked.
import { lookup } from "node:dns/promises";
import { createHash } from "node:crypto";

export const MAX_HTML_BYTES = 512 * 1024;
export const MAX_IMAGE_BYTES = 512 * 1024;
export const MAX_REDIRECTS = 3;

export function isPrivateIp(ip) {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    return v === "::1" || v.startsWith("fe80:") || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertPublicHttpsUrl(raw, lookupFn = lookup) {
  const url = new URL(raw);
  if (url.protocol !== "https:") throw new Error("https only");
  if (url.username || url.password) throw new Error("credentials in URL blocked");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("local host blocked");
  const addrs = await lookupFn(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("private address blocked");
  return url;
}

export async function safeFetch(raw, { fetchFn = fetch, lookupFn = lookup, maxBytes = MAX_HTML_BYTES } = {}) {
  let url = await assertPublicHttpsUrl(raw, lookupFn);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchFn(url, { redirect: "manual", signal: AbortSignal.timeout(10000), headers: { "user-agent": "theaifact-metadata-check/1.0" } });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      if (!loc || hop === MAX_REDIRECTS) throw new Error("redirect limit");
      url = await assertPublicHttpsUrl(new URL(loc, url).href, lookupFn);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error("response too large");
    return { url: url.href, status: res.status, contentType: res.headers.get("content-type") || "", body: buf };
  }
  throw new Error("redirect limit");
}

export function candidateHomepage(tool) {
  if (tool.website) return { url: tool.website, source: "website" };
  if (tool.officialUrl) return { url: new URL(tool.officialUrl).origin + "/", source: "officialUrl-origin" };
  return null;
}

export function extractIconLinks(html, baseUrl) {
  const out = [];
  const re = /<link[^>]+rel=["'][^"']*(?:icon|apple-touch-icon)[^"']*["'][^>]*>/gi;
  for (const tag of html.match(re) || []) {
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    const sizes = tag.match(/sizes=["'](\d+)x(\d+)["']/i);
    try { out.push({ url: new URL(href, baseUrl).href, size: sizes ? Number(sizes[1]) : 0 }); } catch {}
  }
  out.push({ url: new URL("/favicon.ico", baseUrl).href, size: 0 });
  return [...new Map(out.map((o) => [o.url, o])).values()].sort((a, b) => b.size - a.size);
}

export function sniffImage(buf) {
  if (buf.length > MAX_IMAGE_BYTES) return { ok: false, reason: "too large" };
  if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { ok: true, type: "png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) return { ok: true, type: "jpeg" };
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return { ok: true, type: "webp" };
  if (buf.subarray(0, 4).toString() === "GIF8") return { ok: true, type: "gif", width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  const head = buf.subarray(0, 512).toString("utf8").trimStart();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) {
    if (/<script|on\w+\s*=|javascript:/i.test(buf.toString("utf8"))) return { ok: false, reason: "unsafe svg" };
    return { ok: true, type: "svg" };
  }
  if (buf.readUInt16LE(0) === 0 && buf.readUInt16LE(2) === 1) return { ok: true, type: "ico" };
  return { ok: false, reason: "unknown image type" };
}

export async function discoverTool(tool, deps = {}) {
  const cand = candidateHomepage(tool);
  const base = { slug: tool.slug, name: tool.name, existingWebsite: tool.website || null, existingLogoUrl: tool.logoUrl || null, officialUrl: tool.officialUrl || null, checkedAt: new Date().toISOString().slice(0, 10) };
  if (!cand) return { ...base, status: "no-source" };
  try {
    const page = await safeFetch(cand.url, deps);
    if (page.status !== 200) return { ...base, status: "homepage-unavailable", homepage: cand.url, httpStatus: page.status };
    const icons = extractIconLinks(page.body.toString("utf8"), page.url);
    for (const icon of icons.slice(0, 5)) {
      try {
        const img = await safeFetch(icon.url, { ...deps, maxBytes: MAX_IMAGE_BYTES });
        if (img.status !== 200) continue;
        const sniff = sniffImage(img.body);
        if (!sniff.ok) continue;
        return { ...base, status: "candidate", homepage: page.url, homepageSource: cand.source, logoSourceUrl: img.url, logoType: sniff.type, logoBytes: img.body.length, logoWidth: sniff.width || null, logoHeight: sniff.height || null, logoSha256: createHash("sha256").update(img.body).digest("hex") };
      } catch {}
    }
    return { ...base, status: "no-valid-logo", homepage: page.url, homepageSource: cand.source };
  } catch (e) {
    return { ...base, status: "fetch-failed", homepage: cand.url, error: String(e.message || e).slice(0, 120) };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const tools = JSON.parse(readFileSync("data/tools.json", "utf8"));
  const slugs = process.argv[2]?.split(",").filter(Boolean);
  const selected = slugs?.length ? tools.filter((t) => slugs.includes(t.slug)) : tools;
  const results = [];
  for (const tool of selected) { results.push(await discoverTool(tool)); console.error(tool.slug, results.at(-1).status); }
  const hashes = new Map();
  for (const r of results) if (r.logoSha256) { r.duplicateOf = hashes.get(r.logoSha256) || null; hashes.set(r.logoSha256, r.slug); }
  writeFileSync(process.argv[3] || "metadata-candidates.json", JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results.map((r) => [r.slug, r.status])));
}
