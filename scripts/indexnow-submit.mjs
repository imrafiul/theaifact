// IndexNow submission for theaifact.com (Bing, Yandex and other
// participating search engines; Google does not use IndexNow).
//
// The key is public by design: search engines fetch
// https://www.theaifact.com/<key>.txt and check that it contains the
// same key sent here. Keep INDEXNOW_KEY below in sync with the file
// public/c4558a44c98c1cf640804a39dfd07f78.txt in this repo.
//
// Usage:
//   node scripts/indexnow-submit.mjs --dry-run
//   node scripts/indexnow-submit.mjs
//   node scripts/indexnow-submit.mjs --url https://www.theaifact.com/new-page/
//   node scripts/indexnow-submit.mjs --sitemap out/sitemap.xml --dry-run
//
// Options:
//   --dry-run            List what would be sent, submit nothing.
//   --sitemap <url|path> Sitemap to read (default: live sitemap).
//   --url <url>          Submit this URL instead of the sitemap.
//                        Repeatable. Positional URLs work too.
//   --batch-size <n>     URLs per request (default 1000, max 10000).
//   --limit <n>          Submit at most n URLs.
//   --help               Show this usage.
//
// Only run this after the key file is live on the site, otherwise
// IndexNow returns 403 because it cannot verify ownership.
// No em dash anywhere in this file.

import { readFile } from "node:fs/promises";

const HOST = "www.theaifact.com";
const INDEXNOW_KEY = process.env.INDEXNOW_KEY || "c4558a44c98c1cf640804a39dfd07f78";
const KEY_LOCATION = `https://${HOST}/${INDEXNOW_KEY}.txt`;
const ENDPOINT = "https://api.indexnow.org/indexnow";
const DEFAULT_SITEMAP = `https://${HOST}/sitemap.xml`;
const MAX_BATCH_SIZE = 10000;

function usage() {
  console.log(
    [
      "Usage: node scripts/indexnow-submit.mjs [--dry-run]",
      "       node scripts/indexnow-submit.mjs --url <url> [--url <url> ...]",
      "       node scripts/indexnow-submit.mjs --sitemap <url|path> [--batch-size <n>] [--limit <n>]",
    ].join("\n")
  );
}

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    sitemap: DEFAULT_SITEMAP,
    urls: [],
    batchSize: 1000,
    limit: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[i];
    };
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--sitemap") opts.sitemap = next();
    else if (arg === "--url") opts.urls.push(next());
    else if (arg === "--batch-size") opts.batchSize = Number(next());
    else if (arg === "--limit") opts.limit = Number(next());
    else if (arg.startsWith("https://") || arg.startsWith("http://")) opts.urls.push(arg);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(opts.batchSize) || opts.batchSize < 1) {
    throw new Error("--batch-size must be a positive integer");
  }
  opts.batchSize = Math.min(opts.batchSize, MAX_BATCH_SIZE);
  if (opts.limit !== null && (!Number.isInteger(opts.limit) || opts.limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }
  return opts;
}

function decodeXml(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function parseLocs(xml) {
  const locs = [];
  const pattern = /<loc>\s*([^<]+?)\s*<\/loc>/g;
  let match;
  while ((match = pattern.exec(xml)) !== null) {
    locs.push(decodeXml(match[1]));
  }
  return locs;
}

async function readSitemapSource(source) {
  if (source.startsWith("https://") || source.startsWith("http://")) {
    const res = await fetch(source, {
      headers: { "user-agent": "theaifact-indexnow-submit/1.0" },
    });
    if (!res.ok) {
      throw new Error(`Sitemap fetch failed: ${res.status} ${source}`);
    }
    return res.text();
  }
  const path = source.startsWith("file://") ? new URL(source).pathname : source;
  return readFile(path, "utf8");
}

// Reads a sitemap, following one level of sitemap index if present.
async function collectSitemapUrls(source, depth = 0) {
  const xml = await readSitemapSource(source);
  const locs = parseLocs(xml);
  if (depth === 0 && xml.includes("<sitemapindex")) {
    const nested = [];
    for (const child of locs) {
      nested.push(...(await collectSitemapUrls(child, depth + 1)));
    }
    return nested;
  }
  return locs;
}

function cleanUrls(urls) {
  const seen = new Set();
  const clean = [];
  let skipped = 0;
  for (const raw of urls) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      skipped += 1;
      continue;
    }
    if (parsed.host !== HOST || parsed.protocol !== "https:") {
      skipped += 1;
      continue;
    }
    const url = parsed.toString();
    if (seen.has(url)) continue;
    seen.add(url);
    clean.push(url);
  }
  return { clean, skipped };
}

async function submitBatch(urlList, batchNumber, batchCount) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      host: HOST,
      key: INDEXNOW_KEY,
      keyLocation: KEY_LOCATION,
      urlList,
    }),
  });
  const body = (await res.text()).trim();
  // IndexNow: 200 OK, 202 Accepted (key validation pending).
  const ok = res.status === 200 || res.status === 202;
  console.log(
    `Batch ${batchNumber}/${batchCount}: ${urlList.length} URLs, ` +
      `HTTP ${res.status}${body ? `, ${body.slice(0, 200)}` : ""}`
  );
  if (!ok) {
    const hints = {
      400: "Bad request. Check the JSON payload and URL format.",
      403: "Forbidden. The key file is probably not live yet at " + KEY_LOCATION,
      422: "URLs do not belong to the host, or the key does not match.",
      429: "Too many requests. Wait before submitting again.",
    };
    throw new Error(hints[res.status] || `IndexNow submission failed with HTTP ${res.status}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return;
  }

  const sourceUrls =
    opts.urls.length > 0 ? opts.urls : await collectSitemapUrls(opts.sitemap);
  const { clean, skipped } = cleanUrls(sourceUrls);
  const urls = opts.limit === null ? clean : clean.slice(0, opts.limit);

  if (urls.length === 0) {
    throw new Error("No valid URLs for this host to submit.");
  }

  const batches = [];
  for (let i = 0; i < urls.length; i += opts.batchSize) {
    batches.push(urls.slice(i, i + opts.batchSize));
  }

  console.log(
    `${urls.length} URLs for ${HOST} in ${batches.length} batch(es) of up to ${opts.batchSize}` +
      (skipped ? `, ${skipped} skipped (other host or invalid)` : "")
  );
  console.log(`Key location: ${KEY_LOCATION}`);

  if (opts.dryRun) {
    batches.forEach((batch, index) => {
      console.log(
        `Dry run batch ${index + 1}/${batches.length}: ${batch.length} URLs, ` +
          `first ${batch[0]}, last ${batch[batch.length - 1]}`
      );
    });
    console.log("Dry run only. Nothing submitted.");
    return;
  }

  for (let i = 0; i < batches.length; i += 1) {
    await submitBatch(batches[i], i + 1, batches.length);
  }
  console.log(`Submitted ${urls.length} URLs to IndexNow.`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
