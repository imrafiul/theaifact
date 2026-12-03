// Validation for the sync. Every check runs before any file is written, and
// all failures are collected and reported together. Nothing here writes
// files, fetches data, or invents values.

import { COMM_STATUSES, VERIFIED_FACT_FIELDS, deepEqual } from "./mapping.mjs";

export function isValidDateString(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

const STRING_OR_NULL = [
  "vendor",
  "tagline",
  "freeDetail",
  "freeShort",
  "paidLabel",
  "commLabel",
  "catchText",
  "bestFor",
  "officialUrl",
  "website",
  "logoUrl",
];

const STRING_ARRAYS = ["freePros", "freeCons", "paidPros", "paidCons", "useCases"];

// Heuristic warning only, never a failure. Warns when a row says hasFree is
// false but its free text describes a standing free plan. The exclusion list
// keeps one-time credits, trials, and preview-only offers from warning:
// under the directory convention those count as no free plan. This rule is
// deliberately narrow and text-based; a warning means "check manually".
function hasFreeContradiction(tool) {
  if (tool.hasFree !== false) return false;
  const text = `${tool.freeDetail || ""} ${tool.freeShort || ""}`.toLowerCase();
  const positive = /free (plan|tier|account|seat)/.test(text);
  const negated =
    /(no free|standing free|trial|one-?time|never refill|preview only|credits only|credits)/.test(
      text
    );
  return positive && !negated;
}

// Structural validation of a mapped catalog. `context` labels the source in
// error messages ("fetched" or "local").
export function validateStructure(tools, context = "catalog") {
  const errors = [];
  const warnings = [];
  if (!Array.isArray(tools)) {
    return { errors: [`${context}: expected an array of tools, got ${typeof tools}.`], warnings };
  }
  if (tools.length === 0) {
    errors.push(`${context}: empty response, zero tools. Refusing to sync.`);
    return { errors, warnings };
  }
  const seenSlugs = new Map();
  const today = todayUtc();
  tools.forEach((tool, i) => {
    const at = `${context}[${i}]`;
    if (!isPlainObject(tool)) {
      errors.push(`${at}: record is not an object.`);
      return;
    }
    const slug = tool.slug;
    if (typeof slug !== "string" || slug.trim() === "") {
      errors.push(`${at}: slug is missing or empty.`);
    } else {
      seenSlugs.set(slug, (seenSlugs.get(slug) || 0) + 1);
    }
    const label = typeof slug === "string" && slug ? slug : `${at}`;
    for (const field of ["name", "category"]) {
      if (typeof tool[field] !== "string" || tool[field].trim() === "") {
        errors.push(`${label}: ${field} is missing or empty.`);
      }
    }
    for (const field of STRING_OR_NULL) {
      // A missing key counts as null: the local file predates the website
      // and logoUrl fields, so older catalog files stay valid.
      if (
        tool[field] !== null &&
        tool[field] !== undefined &&
        typeof tool[field] !== "string"
      ) {
        errors.push(`${label}: ${field} must be a string or null, got ${typeof tool[field]}.`);
      }
    }
    if (tool.paidNum !== null && tool.paidNum !== undefined) {
      if (typeof tool.paidNum !== "number" || !Number.isFinite(tool.paidNum) || tool.paidNum < 0) {
        errors.push(`${label}: paidNum must be a number >= 0 or null, got ${JSON.stringify(tool.paidNum)}.`);
      }
    } else if (tool.paidNum === undefined) {
      errors.push(`${label}: paidNum is missing.`);
    }
    for (const field of ["hasFree", "cardRequired"]) {
      if (typeof tool[field] !== "boolean") {
        errors.push(`${label}: ${field} must be a boolean, got ${typeof tool[field]}.`);
      }
    }
    if (!isValidDateString(tool.lastChecked)) {
      errors.push(`${label}: lastChecked is not a valid YYYY-MM-DD date: ${JSON.stringify(tool.lastChecked)}.`);
    } else if (tool.lastChecked > today) {
      errors.push(`${label}: lastChecked ${tool.lastChecked} is in the future (today ${today}).`);
    }
    if (!isValidDateString(tool.addedAt)) {
      errors.push(`${label}: addedAt is not a valid YYYY-MM-DD date: ${JSON.stringify(tool.addedAt)}.`);
    }
    for (const field of STRING_ARRAYS) {
      if (!Array.isArray(tool[field])) {
        errors.push(`${label}: ${field} must be an array, got ${typeof tool[field]}.`);
      } else if (tool[field].some((v) => typeof v !== "string")) {
        errors.push(`${label}: ${field} must contain only strings.`);
      }
    }
    if (!Array.isArray(tool.alternatives)) {
      errors.push(`${label}: alternatives must be an array, got ${typeof tool.alternatives}.`);
    } else {
      tool.alternatives.forEach((alt, j) => {
        if (!isPlainObject(alt)) {
          errors.push(`${label}: alternatives[${j}] is not an object.`);
        } else if (
          typeof alt.slug !== "string" ||
          alt.slug.trim() === "" ||
          typeof alt.name !== "string" ||
          alt.name.trim() === "" ||
          typeof alt.category !== "string" ||
          alt.category.trim() === ""
        ) {
          errors.push(`${label}: alternatives[${j}] needs string slug, name and category.`);
        }
      });
    }
    if (!Array.isArray(tool.updates)) {
      errors.push(`${label}: updates must be an array, got ${typeof tool.updates}.`);
    } else {
      tool.updates.forEach((u, j) => {
        if (!isPlainObject(u)) {
          errors.push(`${label}: updates[${j}] is not an object.`);
        } else if (!isValidDateString(u.date)) {
          errors.push(`${label}: updates[${j}].date is not a valid YYYY-MM-DD date: ${JSON.stringify(u.date)}.`);
        } else if (typeof u.change !== "string") {
          errors.push(`${label}: updates[${j}].change must be a string.`);
        }
      });
    }
    if (!COMM_STATUSES.includes(tool.commStatus)) {
      errors.push(
        `${label}: commStatus must be one of ${COMM_STATUSES.join(", ")}, got ${JSON.stringify(tool.commStatus)}.`
      );
    }
    // Narrow pricing rule: a missing paidNum is a failure only when the
    // paid label names a price (non-empty and not a custom-pricing label).
    if (
      (tool.paidNum === null || tool.paidNum === undefined) &&
      typeof tool.paidLabel === "string" &&
      tool.paidLabel.trim() !== "" &&
      !/custom/i.test(tool.paidLabel)
    ) {
      errors.push(
        `${label}: paidNum is missing but paidLabel names a price (${JSON.stringify(tool.paidLabel)}).`
      );
    }
    if (hasFreeContradiction(tool)) {
      warnings.push(
        `${label}: hasFree is false but the free text describes a free plan; check manually.`
      );
    }
  });
  for (const [slug, count] of seenSlugs) {
    if (count > 1) {
      errors.push(`${context}: duplicate slug ${JSON.stringify(slug)} appears ${count} times.`);
    }
  }
  return { errors, warnings };
}

function updateKey(entry) {
  return `${entry.date}::${entry.change}`;
}

export function normalizeApprovals(raw) {
  const approvals = { allowNewSlugs: [], allowDeleteSlugs: [], allowUnexplainedFactChanges: [] };
  if (!isPlainObject(raw)) return approvals;
  for (const key of Object.keys(approvals)) {
    if (Array.isArray(raw[key])) {
      approvals[key] = raw[key].filter((v) => typeof v === "string");
    }
  }
  return approvals;
}

// Compare a fetched catalog against the local catalog. Catches missing and
// unexpected slugs regardless of any row-count threshold, and catches
// unexplained changes to verified facts.
export function validateAgainstLocal(fetched, local, approvalsRaw) {
  const errors = [];
  const warnings = [];
  const approvals = normalizeApprovals(approvalsRaw);
  const allowNew = new Set(approvals.allowNewSlugs);
  const allowDelete = new Set(approvals.allowDeleteSlugs);
  const allowFact = new Set(approvals.allowUnexplainedFactChanges);

  const localBySlug = new Map(local.map((t) => [t.slug, t]));
  const fetchedBySlug = new Map(fetched.map((t) => [t.slug, t]));

  const deletable = [...localBySlug.keys()].filter((s) => allowDelete.has(s)).length;
  const minCount = local.length - deletable;
  const maxCount = local.length + allowNew.size;
  if (fetched.length < minCount) {
    errors.push(
      `Fetched ${fetched.length} tools, fewer than the minimum possible ${minCount} (local ${local.length} minus ${deletable} approved deletions).`
    );
  }
  if (fetched.length > maxCount) {
    errors.push(
      `Fetched ${fetched.length} tools, more than the maximum possible ${maxCount} (local ${local.length} plus ${allowNew.size} approved new slugs).`
    );
  }

  const missing = [...localBySlug.keys()].filter(
    (s) => !fetchedBySlug.has(s) && !allowDelete.has(s)
  );
  if (missing.length > 0) {
    errors.push(
      `Missing ${missing.length} existing slug(s) from the fetched data (not approved for deletion): ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? ` and ${missing.length - 10} more` : ""}.`
    );
  }
  const unexpected = [...fetchedBySlug.keys()].filter(
    (s) => !localBySlug.has(s) && !allowNew.has(s)
  );
  if (unexpected.length > 0) {
    errors.push(
      `Unexpected ${unexpected.length} new slug(s) in the fetched data (not approved): ${unexpected.slice(0, 10).join(", ")}${unexpected.length > 10 ? ` and ${unexpected.length - 10} more` : ""}.`
    );
  }

  const summary = {
    newSlugs: [...fetchedBySlug.keys()].filter((s) => !localBySlug.has(s)),
    deletedSlugs: [...localBySlug.keys()].filter((s) => !fetchedBySlug.has(s)),
    changedRows: [],
    adoptedFields: {},
  };

  // Fields the local row does not carry at all are adopted from the fetch
  // without approval. This is how website and logoUrl first enter the
  // catalog after the mapping fix; it is additive only. Once a field is
  // present in the local file, later changes to it need a new updates entry
  // or approval, like every other verified fact.
  const ADOPTABLE_FIELDS = new Set(["website", "logoUrl"]);

  for (const slug of fetchedBySlug.keys()) {
    const localRow = localBySlug.get(slug);
    if (!localRow) continue;
    const fetchedRow = fetchedBySlug.get(slug);
    const adopted = VERIFIED_FACT_FIELDS.filter(
      (f) => localRow[f] === undefined && ADOPTABLE_FIELDS.has(f) && !deepEqual(localRow[f], fetchedRow[f])
    );
    if (adopted.length > 0) summary.adoptedFields[slug] = adopted;
    const changedFields = VERIFIED_FACT_FIELDS.filter(
      (f) =>
        !(localRow[f] === undefined && ADOPTABLE_FIELDS.has(f)) &&
        !deepEqual(localRow[f], fetchedRow[f])
    );
    if (changedFields.length === 0) continue;

    const localKeys = new Set((localRow.updates || []).map(updateKey));
    const fetchedKeys = new Set((fetchedRow.updates || []).map(updateKey));
    const newEntries = [...fetchedKeys].filter((k) => !localKeys.has(k));
    const removedEntries = [...localKeys].filter((k) => !fetchedKeys.has(k));

    if (removedEntries.length > 0) {
      // Removing update history is never auto-accepted by a new entry.
      if (allowFact.has(`${slug}:updates`) || allowFact.has(`${slug}:*`)) {
        summary.changedRows.push({ slug, fields: changedFields, acceptedVia: "approval" });
      } else {
        errors.push(
          `${slug}: update history entries were removed (${removedEntries.length}); history must be preserved unless approved as ${slug}:updates.`
        );
        const rest = changedFields.filter((f) => f !== "updates");
        for (const field of rest) {
          if (!allowFact.has(`${slug}:${field}`) && !allowFact.has(`${slug}:*`)) {
            errors.push(`${slug}: unexplained change to verified fact ${field}.`);
          }
        }
      }
      continue;
    }
    if (newEntries.length > 0) {
      // A new updates entry documents the change, so the row's changes are
      // accepted. The entry itself is what the next sync will compare against.
      summary.changedRows.push({ slug, fields: changedFields, acceptedVia: "updates-entry" });
      warnings.push(
        `${slug}: ${changedFields.length} fact field(s) changed with a new updates entry (${changedFields.join(", ")}).`
      );
      continue;
    }
    const unapproved = changedFields.filter(
      (f) => !allowFact.has(`${slug}:${f}`) && !allowFact.has(`${slug}:*`)
    );
    if (unapproved.length > 0) {
      errors.push(
        `${slug}: unexplained change(s) to verified fact(s): ${unapproved.join(", ")}. ` +
          `Add a new updates entry for the row or list the change in data/sync-approvals.json.`
      );
    } else {
      summary.changedRows.push({ slug, fields: changedFields, acceptedVia: "approval" });
    }
  }

  return { errors, warnings, summary };
}

export function computeStats(tools) {
  const withFree = tools.filter((t) => t.hasFree).length;
  const blocked = tools.filter((t) => t.commStatus === "no").length;
  const checked = tools.map((t) => t.lastChecked).filter(Boolean).sort();
  return {
    total: tools.length,
    withFree,
    noFreeAtAll: tools.length - withFree,
    commercialBlocked: blocked,
    lastChecked: checked.length > 0 ? checked[checked.length - 1] : null,
  };
}

// Check that meta.json stats match the catalog. The sum of paidNum is never
// treated as a total subscription cost: pricing units and currencies differ,
// so no such sum is computed anywhere in the sync.
export function validateMeta(meta, tools) {
  const errors = [];
  if (!isPlainObject(meta)) {
    return [`meta.json: expected an object, got ${typeof meta}.`];
  }
  if (!isPlainObject(meta.stats)) {
    errors.push("meta.json: stats object is missing.");
    return errors;
  }
  const expected = computeStats(tools);
  for (const key of Object.keys(expected)) {
    if (meta.stats[key] !== expected[key]) {
      errors.push(
        `meta.json: stats.${key} is ${JSON.stringify(meta.stats[key])} but the catalog says ${JSON.stringify(expected[key])}.`
      );
    }
  }
  if (meta.updates !== undefined && !Array.isArray(meta.updates)) {
    errors.push("meta.json: updates must be an array.");
  }
  if (meta.categories !== undefined && !Array.isArray(meta.categories)) {
    errors.push("meta.json: categories must be an array.");
  }
  return errors;
}
