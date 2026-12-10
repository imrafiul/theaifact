// Pre-import QA validation (Task 08A). This closes the gaps the sync
// validator (validate.mjs) deliberately does not cover: category whitelist,
// slug format/case variants, duplicate names, officialUrl format and
// duplicates, alternative references, and the em dash rule.
//
// Scope rule: problems in candidate rows, or between a candidate and the
// existing catalog, are errors. Problems that already exist inside the
// existing catalog alone are warnings, so a legacy issue never blocks an
// unrelated import and is never silently hidden either.
//
// Nothing here writes files, fetches data, or invents values.
//
// Phase 2 Task 02 integrates this validator into every sync mode. The
// full-catalog gate below treats the whole catalog as candidates, with one
// narrow exception: the three documented legacy duplicate officialUrl
// groups in the approved baseline stay warnings. The exception matches the
// exact normalized URL and exact slug set, so an expanded or changed group
// is an error again.

export const TOOL_CATEGORIES = [
  "Chat & Writing",
  "Image & Design",
  "Video & Audio",
  "Developer Tools",
  "Developer APIs",
  "Automation & Agents",
  "Marketing & SEO",
  "Meetings & Transcription",
  "Presentations",
  "Productivity",
  "Research",
  "Translation",
];

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EM_DASH = "\u2014";

function normName(name) {
  return typeof name === "string" ? name.trim().toLowerCase().replace(/\s+/g, " ") : "";
}

// Normalized officialUrl key for duplicate detection: lowercase scheme and
// host, leading www. removed, trailing slash removed. Query is kept, so
// distinct pricing URLs that differ only by query stay distinct.
export function normalizeOfficialUrl(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.protocol.toLowerCase()}//${host}${path}${url.search}`;
}

function urlProblem(value, { required }) {
  if (value === null || value === undefined || value === "") {
    return required ? "is missing" : null;
  }
  if (typeof value !== "string") return "must be a string";
  let url;
  try {
    url = new URL(value);
  } catch {
    return `is not a valid URL: ${JSON.stringify(value)}`;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return `must use http or https: ${JSON.stringify(value)}`;
  }
  if (!url.hostname.includes(".")) {
    return `host has no dot: ${JSON.stringify(value)}`;
  }
  if (url.username || url.password) {
    return `must not carry credentials: ${JSON.stringify(value)}`;
  }
  if (/(^|\.)example\.(invalid|com|net|org)$/.test(url.hostname) || url.hostname === "localhost") {
    return `is a placeholder host: ${JSON.stringify(value)}`;
  }
  return null;
}

function emDashFields(tool) {
  const hits = [];
  const walk = (value, at) => {
    if (typeof value === "string") {
      if (value.includes(EM_DASH)) hits.push(at);
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, `${at}[${i}]`));
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(v, at ? `${at}.${k}` : k);
    }
  };
  walk(tool, "");
  return hits;
}

// Validate candidate rows against the existing catalog. `categories`
// defaults to TOOL_CATEGORIES; pass meta.json categories to check against
// the live whitelist. Returns { errors, warnings, summary }.
export function validateCandidateImport(existing, candidates, options = {}) {
  const errors = [];
  const warnings = [];
  const categories = options.categories || TOOL_CATEGORIES;
  const categorySet = new Set(categories);
  const today = options.today || new Date().toISOString().slice(0, 10);

  if (!Array.isArray(existing) || !Array.isArray(candidates)) {
    return { errors: ["existing and candidates must both be arrays."], warnings, summary: null };
  }

  const merged = [...existing, ...candidates];
  const mergedBySlug = new Map();
  for (const tool of merged) {
    if (tool && typeof tool.slug === "string" && !mergedBySlug.has(tool.slug)) {
      mergedBySlug.set(tool.slug, tool);
    }
  }
  const candidateSlugs = new Set(candidates.map((t) => t && t.slug));

  // Duplicate detection over the merged catalog, split by scope.
  const dupGroups = (keyFn) => {
    const groups = new Map();
    for (const tool of merged) {
      const key = keyFn(tool);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(tool.slug);
    }
    return [...groups.entries()].filter(([, slugs]) => slugs.length > 1);
  };
  const reportDups = (label, keyFn) => {
    for (const [key, slugs] of dupGroups(keyFn)) {
      const involvesCandidate = slugs.some((s) => candidateSlugs.has(s));
      const msg = `${label} ${JSON.stringify(key)} is shared by ${slugs.join(", ")}.`;
      if (involvesCandidate) errors.push(msg);
      else warnings.push(`pre-existing: ${msg}`);
    }
  };
  reportDups("duplicate slug (case-insensitive)", (t) =>
    typeof t.slug === "string" ? t.slug.toLowerCase() : null
  );
  reportDups("duplicate name (normalized)", (t) => normName(t.name) || null);
  reportDups("duplicate officialUrl (normalized)", (t) => normalizeOfficialUrl(t.officialUrl));

  let alternativeRefs = 0;
  candidates.forEach((tool, i) => {
    const label =
      tool && typeof tool.slug === "string" && tool.slug ? tool.slug : `candidates[${i}]`;
    if (!tool || typeof tool !== "object" || Array.isArray(tool)) {
      errors.push(`${label}: record is not an object.`);
      return;
    }
    if (typeof tool.slug !== "string" || !SLUG_RE.test(tool.slug)) {
      errors.push(
        `${label}: slug must be lowercase letters, digits and single hyphens: ${JSON.stringify(tool.slug)}.`
      );
    }
    if (!categorySet.has(tool.category)) {
      errors.push(`${label}: category ${JSON.stringify(tool.category)} is not in the whitelist.`);
    }
    const official = urlProblem(tool.officialUrl, { required: true });
    if (official) errors.push(`${label}: officialUrl ${official}.`);
    for (const field of ["website", "logoUrl"]) {
      // Task 08: locally hosted logos use a site-relative /logos/ path.
      if (field === "logoUrl" && typeof tool[field] === "string" && /^\/logos\/[a-z0-9-]+\.(png|webp|svg|ico|jpeg|gif)$/.test(tool[field])) continue;
      const problem = urlProblem(tool[field], { required: false });
      if (problem) errors.push(`${label}: ${field} ${problem}.`);
    }
    if (typeof tool.addedAt === "string" && tool.addedAt > today) {
      errors.push(`${label}: addedAt ${tool.addedAt} is in the future (today ${today}).`);
    }
    for (const field of emDashFields(tool)) {
      errors.push(`${label}: em dash found in ${field}.`);
    }
    if (Array.isArray(tool.alternatives)) {
      const seenAlt = new Set();
      tool.alternatives.forEach((alt, j) => {
        alternativeRefs += 1;
        const at = `${label}: alternatives[${j}]`;
        if (!alt || typeof alt.slug !== "string" || alt.slug === "") {
          errors.push(`${at} needs a slug.`);
          return;
        }
        if (alt.slug === tool.slug) errors.push(`${at} points at itself.`);
        if (seenAlt.has(alt.slug)) errors.push(`${at} duplicates alternative ${alt.slug}.`);
        seenAlt.add(alt.slug);
        if (!categorySet.has(alt.category)) {
          errors.push(`${at} category ${JSON.stringify(alt.category)} is not in the whitelist.`);
        }
        const target = mergedBySlug.get(alt.slug);
        if (!target) {
          errors.push(`${at} target ${JSON.stringify(alt.slug)} does not exist in the merged catalog.`);
          return;
        }
        if (alt.name !== target.name) {
          errors.push(
            `${at} name ${JSON.stringify(alt.name)} does not match target name ${JSON.stringify(target.name)}.`
          );
        }
        if (alt.category !== target.category) {
          errors.push(
            `${at} category ${JSON.stringify(alt.category)} does not match target category ${JSON.stringify(target.category)}.`
          );
        }
      });
    }
  });

  // Pre-existing em dashes are warnings only (candidates checked above).
  for (const tool of existing) {
    const hits = emDashFields(tool);
    if (hits.length > 0) {
      warnings.push(`pre-existing: ${tool.slug}: em dash found in ${hits.join(", ")}.`);
    }
  }

  return {
    errors,
    warnings,
    summary: {
      existing: existing.length,
      candidates: candidates.length,
      merged: merged.length,
      candidateAlternativeRefs: alternativeRefs,
      categories: categories.length,
    },
  };
}

export const KNOWN_LEGACY_OFFICIAL_URL_DUPLICATES = [
  { url: "https://claude.com/pricing", slugs: ["claude", "claude-code"] },
  { url: "https://devin.ai/pricing", slugs: ["devin", "windsurf"] },
  { url: "https://huggingface.co/pricing", slugs: ["hugging-face", "huggingchat"] },
];

function isKnownLegacyOfficialUrlDuplicate(message) {
  const match = message.match(
    /^duplicate officialUrl \(normalized\) "([^"]+)" is shared by ([^.]+)\.$/
  );
  if (!match) return false;
  const slugs = match[2].split(", ").sort();
  return KNOWN_LEGACY_OFFICIAL_URL_DUPLICATES.some(
    (known) =>
      known.url === match[1] &&
      known.slugs.length === slugs.length &&
      [...known.slugs].sort().every((slug, i) => slug === slugs[i])
  );
}

// Full-catalog QA gate for sync and build. Every record is checked for
// category whitelist, slug format, duplicate slugs and names, URL validity,
// alternative references and em dashes. Only the exact documented legacy
// duplicate officialUrl groups above are downgraded to warnings.
export function validateCatalog(tools, options = {}) {
  const result = validateCandidateImport([], tools, options);
  const errors = [];
  const warnings = [...result.warnings];
  for (const error of result.errors) {
    if (isKnownLegacyOfficialUrlDuplicate(error)) {
      warnings.push(`documented legacy: ${error}`);
    } else {
      errors.push(error);
    }
  }
  return {
    errors,
    warnings,
    summary: result.summary
      ? {
          tools: Array.isArray(tools) ? tools.length : 0,
          alternativeRefs: result.summary.candidateAlternativeRefs,
          categories: result.summary.categories,
        }
      : null,
  };
}
