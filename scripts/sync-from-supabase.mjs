// Prebuild: fetch the tools table from Supabase and write data/tools.json,
// so admin edits reach the live site on the next deploy.
// Fail-safe: if the fetch fails, returns zero rows, or returns far fewer
// rows than the local file (partial data), the local tools.json is kept
// untouched and the build continues with a warning. Nothing is invented:
// lastChecked comes only from the fetched rows.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const toolsPath = path.join(root, "data", "tools.json");
const metaPath = path.join(root, "data", "meta.json");

const SUPABASE_URL = "https://grtryeptmwyxidomvzzi.supabase.co";
const SUPABASE_ANON_KEY =
  "sb_publishable_0aXX4rPH81iLfhLl_fytwg_CXcz7Z4W";

function mapRow(r) {
  return {
    slug: r.slug,
    name: r.name,
    category: r.category,
    vendor: r.vendor ?? null,
    tagline: r.tagline ?? null,
    freeShort: r.free_short ?? null,
    paidLabel: r.paid_label ?? null,
    paidNum: r.paid_num ?? null,
    commStatus: r.comm_status ?? null,
    commLabel: r.comm_label ?? null,
    cardRequired: r.card_required ?? false,
    hasFree: r.has_free ?? false,
    catchText: r.catch_text ?? null,
    bestFor: r.best_for ?? null,
    officialUrl: r.official_url ?? null,
    lastChecked: r.last_checked ?? null,
    freeDetail: r.free_detail ?? null,
    freePros: r.free_pros ?? [],
    freeCons: r.free_cons ?? [],
    paidPros: r.paid_pros ?? [],
    paidCons: r.paid_cons ?? [],
    useCases: r.use_cases ?? [],
    alternatives: r.alternatives ?? [],
    updates: r.updates ?? [],
    addedAt: r.added_at ?? null,
  };
}

async function main() {
  let local = [];
  try {
    local = JSON.parse(fs.readFileSync(toolsPath, "utf8"));
  } catch {
    local = [];
  }

  let rows;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/tools?select=*&order=slug.asc&limit=1000`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
    if (!res.ok) {
      console.warn(
        `[sync-from-supabase] Supabase returned HTTP ${res.status}; keeping local tools.json (${local.length} tools).`
      );
      return;
    }
    rows = await res.json();
  } catch (err) {
    console.warn(
      `[sync-from-supabase] Could not reach Supabase (${err.message}); keeping local tools.json (${local.length} tools).`
    );
    return;
  }

  if (!Array.isArray(rows) || rows.length === 0) {
    console.warn(
      `[sync-from-supabase] Supabase returned zero tools; keeping local tools.json (${local.length} tools).`
    );
    return;
  }
  if (local.length > 0 && rows.length < local.length * 0.5) {
    console.warn(
      `[sync-from-supabase] Supabase returned only ${rows.length} tools vs ${local.length} local; keeping local tools.json (looks like partial data).`
    );
    return;
  }

  const tools = rows.map(mapRow);
  fs.writeFileSync(toolsPath, JSON.stringify(tools, null, 1) + "\n");

  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    const withFree = tools.filter((t) => t.hasFree).length;
    const blocked = tools.filter((t) => t.commStatus === "no").length;
    const checked = tools
      .map((t) => t.lastChecked)
      .filter(Boolean)
      .sort();
    meta.stats = {
      total: tools.length,
      withFree,
      noFreeAtAll: tools.length - withFree,
      commercialBlocked: blocked,
      lastChecked:
        checked.length > 0
          ? checked[checked.length - 1]
          : meta.stats?.lastChecked,
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + "\n");
  } catch (err) {
    console.warn(`[sync-from-supabase] Could not update meta.json: ${err.message}`);
  }

  console.log(
    `[sync-from-supabase] Synced ${tools.length} tools from Supabase.`
  );
}

main();
