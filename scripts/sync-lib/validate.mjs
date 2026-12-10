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
    if (typeof tool.hasFree !== "boolean") {
      errors.push(`${label}: hasFree must be a boolean, got ${typeof tool.hasFree}.`);
    }
    if (tool.cardRequired !== null && typeof tool.cardRequired !== "boolean") {
      errors.push(`${label}: cardRequired must be a boolean or null, got ${typeof tool.cardRequired}.`);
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

// How one value is written inside history text. Mirrors formatValue in
// lib/admin-utils.js and the price-history trigger: null, undefined, and
// the empty string are all shown as "(empty)", anything else as its
// string form. Both producers JSON-quote that string, so a history entry
// always reads: <Label> changed from "<old>" to "<new>".
export function formatHistoryValue(v) {
  if (v === null || v === undefined || v === "") return "(empty)";
  return String(v);
}

// Label phrases a new updates entry must contain to document a change to
// a verified-fact field (Task 05B, point 6a; exact-value parsing added in
// the Task 05B corrections, point 4). The phrases are exactly the labels
// buildHistoryText in lib/admin-utils.js can emit (FACT_FIELDS in
// components/AdminDashboard.jsx) plus the trigger's "First paid price"
// variant. Fields not listed here have no label phrase: a new updates
// entry never authorizes a change to them, only an explicit exact-match
// approval in data/sync-approvals.json does.
export const FIELD_LABEL_PHRASES = {
  freeDetail: ["Free detail"],
  freeShort: ["Free (short)"],
  paidLabel: ["First paid plan"],
  paidNum: ["First paid price", "First paid price (number)"],
  commStatus: ["Commercial use on free"],
  commLabel: ["Commercial label"],
  catchText: ["Catch"],
  bestFor: ["Best for"],
  website: ["Website"],
  logoUrl: ["Logo URL"],
};

// Match one JSON string token at position i of text (sticky). Returns
// { value, end } or null when no valid JSON string starts there.
function scanJsonString(text, i) {
  const re = /"(?:\\.|[^"\\])*"/y;
  re.lastIndex = i;
  const m = re.exec(text);
  if (!m) return null;
  try {
    return { value: JSON.parse(m[0]), end: i + m[0].length };
  } catch {
    return null;
  }
}

// Parse one "<Label> changed from "<old>" to "<new>"" clause out of a
// history entry text, for one label phrase. Returns
// { label, previous, proposed } with the parsed (unquoted) values, or
// null when the text carries no such clause. The "(source: ...)" suffix
// and any other clauses in the entry are ignored. A label-only match
// returns the parsed values so the caller can compare them exactly; it
// never authorizes on the label alone.
export function parseHistoryChange(changeText, phrase) {
  const text = changeText || "";
  const lower = text.toLowerCase();
  const needle = `${phrase.toLowerCase()} changed from `;
  let at = lower.indexOf(needle);
  while (at !== -1) {
    let pos = at + needle.length;
    while (text[pos] === " ") pos += 1;
    const oldTok = scanJsonString(text, pos);
    if (oldTok) {
      let rest = text.slice(oldTok.end);
      const toMatch = rest.match(/^\s+to\s+/);
      if (toMatch) {
        let pos2 = oldTok.end + toMatch[0].length;
        while (text[pos2] === " ") pos2 += 1;
        const newTok = scanJsonString(text, pos2);
        if (newTok) {
          return { label: phrase, previous: oldTok.value, proposed: newTok.value };
        }
      }
    }
    at = lower.indexOf(needle, at + 1);
  }
  return null;
}

// True only when a new updates entry documents this exact field change:
// it names the field's label phrase AND the previous and proposed values
// in the entry text are exactly the local and fetched values. Returns
// the match detail for reporting, or null.
function entryDocumentsFieldChange(changeText, field, localValue, fetchedValue) {
  const phrases = FIELD_LABEL_PHRASES[field];
  if (!phrases) return null;
  const expectedPrevious = formatHistoryValue(localValue);
  const expectedProposed = formatHistoryValue(fetchedValue);
  for (const phrase of phrases) {
    const parsed = parseHistoryChange(changeText, phrase);
    if (!parsed) continue;
    if (parsed.previous === expectedPrevious && parsed.proposed === expectedProposed) {
      return {
        label: phrase,
        previous: parsed.previous,
        proposed: parsed.proposed,
      };
    }
  }
  return null;
}

// How one changed field is accepted: an explicit exact-match approval
// (slug, field, previous, and proposed all matching the actual change)
// wins, otherwise a new updates entry whose change text documents that
// exact field change with the exact previous and proposed values.
// Returns { via, detail } or null (not accepted).
function acceptanceForField(slug, field, localValue, fetchedValue, newEntryTexts, factApprovals) {
  const approval = factApprovals.find(
    (a) =>
      a.slug === slug &&
      a.field === field &&
      deepEqual(a.previous, localValue) &&
      deepEqual(a.proposed, fetchedValue)
  );
  if (approval) {
    return {
      via: "approval",
      detail:
        `approval: exact match (previous ${JSON.stringify(approval.previous)}, ` +
        `proposed ${JSON.stringify(approval.proposed)})`,
    };
  }
  for (const text of newEntryTexts) {
    const documented = entryDocumentsFieldChange(text, field, localValue, fetchedValue);
    if (documented) {
      return {
        via: "updates-entry",
        detail:
          `updates-entry: history documents "${documented.label}" changed from ` +
          `${JSON.stringify(documented.previous)} to ${JSON.stringify(documented.proposed)}`,
      };
    }
  }
  return null;
}

// Exact-match approvals (Task 05B corrections, point 4). An entry must
// carry all four of slug, field, previous value, and proposed value, and
// a change is accepted only when all four match the actual change. The
// old "slug:field" and "slug:*" string forms are REMOVED: string entries
// are dropped here and authorize nothing. previous and proposed are
// catalog values (string, number, boolean, null, array, or object); a
// missing key counts as null, matching the deepEqual used in mapping.
export function normalizeApprovals(raw) {
  const approvals = { allowNewSlugs: [], allowDeleteSlugs: [], allowUnexplainedFactChanges: [] };
  if (!isPlainObject(raw)) return approvals;
  for (const key of ["allowNewSlugs", "allowDeleteSlugs"]) {
    if (Array.isArray(raw[key])) {
      approvals[key] = raw[key].filter((v) => typeof v === "string");
    }
  }
  if (Array.isArray(raw.allowUnexplainedFactChanges)) {
    approvals.allowUnexplainedFactChanges = raw.allowUnexplainedFactChanges.filter(
      (v) =>
        isPlainObject(v) &&
        typeof v.slug === "string" &&
        v.slug !== "" &&
        typeof v.field === "string" &&
        v.field !== "" &&
        "previous" in v &&
        "proposed" in v
    );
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
  const factApprovals = approvals.allowUnexplainedFactChanges;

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
    const fetchedEntries = fetchedRow.updates || [];
    const fetchedKeys = new Set(fetchedEntries.map(updateKey));
    const newEntries = fetchedEntries.filter((e) => !localKeys.has(updateKey(e)));
    const newEntryTexts = newEntries.map((e) =>
      typeof e.change === "string" ? e.change : ""
    );
    const removedEntries = [...localKeys].filter((k) => !fetchedKeys.has(k));

    // Field-level approval (Task 05B, point 6a, exact-match in the Task
    // 05B corrections, point 4): a changed verified-fact field is
    // accepted only if it has an explicit exact-match approval entry
    // (slug, field, previous, and proposed all matching the actual
    // change) or a NEW updates entry whose change text documents that
    // exact field change with the exact previous and proposed values.
    // A label-only match or a generic updates entry authorizes nothing,
    // and the updates field itself is self-documenting: a new entry IS
    // the change to updates, but it authorizes no other field. Removing
    // update history is never auto-accepted by a new entry; it needs an
    // exact-match approval for the updates field.
    const fieldAcceptance = {};
    const fieldAcceptanceDetail = {};
    const failedFields = [];
    for (const field of changedFields) {
      let accepted = null;
      if (field === "updates") {
        if (removedEntries.length > 0) {
          accepted = acceptanceForField(
            slug,
            field,
            localRow[field],
            fetchedRow[field],
            [],
            factApprovals
          );
        } else if (newEntries.length > 0) {
          accepted = { via: "updates-entry", detail: "updates-entry: new history entry" };
        } else {
          accepted = acceptanceForField(
            slug,
            field,
            localRow[field],
            fetchedRow[field],
            [],
            factApprovals
          );
        }
      } else {
        accepted = acceptanceForField(
          slug,
          field,
          localRow[field],
          fetchedRow[field],
          newEntryTexts,
          factApprovals
        );
      }
      if (accepted) {
        fieldAcceptance[field] = accepted.via;
        fieldAcceptanceDetail[field] = accepted.detail;
      } else {
        fieldAcceptance[field] = "failed";
        fieldAcceptanceDetail[field] = "failed: no exact-match approval and no updates entry documenting the exact previous and proposed values";
        failedFields.push(field);
      }
    }
    if (removedEntries.length > 0 && fieldAcceptance.updates === "failed") {
      errors.push(
        `${slug}: update history entries were removed (${removedEntries.length}); history must be preserved unless approved with an exact-match entry for ${slug} field updates (previous and proposed updates arrays).`
      );
    }
    const unexplained = failedFields.filter(
      (f) => !(f === "updates" && removedEntries.length > 0)
    );
    if (unexplained.length > 0) {
      errors.push(
        `${slug}: unexplained change(s) to verified fact(s): ${unexplained.join(", ")}. ` +
          `Add a new updates entry documenting the exact previous and proposed values, or list an exact-match approval (slug, field, previous, proposed) in data/sync-approvals.json.`
      );
    }
    const acceptedVia =
      failedFields.length > 0
        ? "failed"
        : (() => {
            const vias = new Set(Object.values(fieldAcceptance));
            return vias.size === 1 ? [...vias][0] : "mixed";
          })();
    summary.changedRows.push({ slug, fields: changedFields, acceptedVia, fieldAcceptance, fieldAcceptanceDetail });
    if (failedFields.length === 0) {
      const viaEntry = changedFields.filter((f) => fieldAcceptance[f] === "updates-entry");
      if (viaEntry.length > 0) {
        warnings.push(
          `${slug}: ${viaEntry.length} fact field(s) changed with a new updates entry (${viaEntry.join(", ")}).`
        );
      }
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
