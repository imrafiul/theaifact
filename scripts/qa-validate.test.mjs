// Task 08A pre-import QA validator tests. Local only, synthetic rows.
// Run: node --test scripts/qa-validate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  validateCandidateImport,
  validateCatalog,
  normalizeOfficialUrl,
} from "./sync-lib/qa-validate.mjs";

const existing = [
  {
    slug: "alpha",
    name: "Alpha",
    category: "Productivity",
    officialUrl: "https://alpha.example-app.com/pricing",
    addedAt: "2026-11-29",
    alternatives: [],
  },
  {
    slug: "beta",
    name: "Beta",
    category: "Research",
    officialUrl: "https://shared.example-app.com/pricing",
    addedAt: "2026-11-29",
    alternatives: [],
  },
  {
    slug: "beta-two",
    name: "Beta Two",
    category: "Research",
    officialUrl: "https://www.shared.example-app.com/pricing/",
    addedAt: "2026-11-29",
    alternatives: [],
  },
];

const good = {
  slug: "gamma-tool",
  name: "Gamma Tool",
  category: "Productivity",
  officialUrl: "https://gamma.example-app.com/pricing",
  addedAt: "2026-12-03",
  tagline: "A plain tagline.",
  alternatives: [{ slug: "alpha", name: "Alpha", category: "Productivity" }],
};

test("clean candidate passes; pre-existing officialUrl duplicate is a warning", () => {
  const r = validateCandidateImport(existing, [good], { today: "2026-12-08" });
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /pre-existing: duplicate officialUrl/);
  assert.equal(r.summary.merged, 4);
  assert.equal(r.summary.candidateAlternativeRefs, 1);
});

test("category outside the whitelist fails, including alternative category", () => {
  const bad = { ...good, category: "Games" };
  assert.match(validateCandidateImport(existing, [bad]).errors.join("\n"), /not in the whitelist/);
  const badAlt = {
    ...good,
    alternatives: [{ slug: "alpha", name: "Alpha", category: "Games" }],
  };
  assert.match(validateCandidateImport(existing, [badAlt]).errors.join("\n"), /alternatives\[0\] category/);
});

test("slug case and format variants fail", () => {
  for (const slug of ["Gamma-Tool", "gamma_tool", "-gamma", "gamma--tool", "gamma tool", "ALPHA"]) {
    const r = validateCandidateImport(existing, [{ ...good, slug }]);
    assert.ok(r.errors.length > 0, slug);
  }
  const caseDup = validateCandidateImport(existing, [{ ...good, slug: "Alpha" }]);
  assert.match(caseDup.errors.join("\n"), /duplicate slug \(case-insensitive\)/);
});

test("duplicate names fail within candidates and against existing", () => {
  const vsExisting = validateCandidateImport(existing, [{ ...good, name: " alpha " }]);
  assert.match(vsExisting.errors.join("\n"), /duplicate name/);
  const within = validateCandidateImport(existing, [
    good,
    { ...good, slug: "gamma-two", officialUrl: "https://gamma2.example-app.com/pricing" },
  ]);
  assert.match(within.errors.join("\n"), /duplicate name/);
});

test("officialUrl must be present, valid, non-placeholder; duplicates fail", () => {
  for (const officialUrl of [null, "", "not a url", "ftp://x.example-app.com", "https://example.invalid/pricing", "https://localhost/pricing"]) {
    const r = validateCandidateImport(existing, [{ ...good, officialUrl }]);
    assert.match(r.errors.join("\n"), /officialUrl/, String(officialUrl));
  }
  const dup = validateCandidateImport(existing, [
    { ...good, officialUrl: "https://www.alpha.example-app.com/pricing/" },
  ]);
  assert.match(dup.errors.join("\n"), /duplicate officialUrl/);
});

test("alternative references must exist and match target name and category", () => {
  const broken = validateCandidateImport(existing, [
    { ...good, alternatives: [{ slug: "nope", name: "Nope", category: "Research" }] },
  ]);
  assert.match(broken.errors.join("\n"), /does not exist/);
  const mismatch = validateCandidateImport(existing, [
    { ...good, alternatives: [{ slug: "alpha", name: "Wrong", category: "Research" }] },
  ]);
  assert.match(mismatch.errors.join("\n"), /does not match target name/);
  assert.match(mismatch.errors.join("\n"), /does not match target category/);
  const self = validateCandidateImport(existing, [
    { ...good, alternatives: [{ slug: "gamma-tool", name: "Gamma Tool", category: "Productivity" }] },
  ]);
  assert.match(self.errors.join("\n"), /points at itself/);
});

test("em dash in any candidate field fails", () => {
  const r = validateCandidateImport(existing, [{ ...good, tagline: "Fast \u2014 very fast." }]);
  assert.match(r.errors.join("\n"), /em dash found in tagline/);
});

test("normalizeOfficialUrl strips www and trailing slash only", () => {
  assert.equal(
    normalizeOfficialUrl("HTTPS://www.Example-App.com/pricing/?plan=pro"),
    "https://example-app.com/pricing?plan=pro"
  );
  assert.equal(normalizeOfficialUrl("not a url"), null);
  assert.equal(normalizeOfficialUrl(null), null);
});

test("full catalog gate rejects invalid category, duplicate slug and name, bad URL and broken alternative", () => {
  const catalog = [
    { ...good, alternatives: [] },
    {
      ...good,
      slug: "gamma-tool",
      name: "Gamma Tool",
      category: "Games",
      officialUrl: "not a url",
      alternatives: [{ slug: "missing", name: "Missing", category: "Research" }],
    },
  ];
  const r = validateCatalog(catalog, { today: "2026-12-09" });
  const text = r.errors.join("\n");
  assert.match(text, /duplicate slug/);
  assert.match(text, /duplicate name/);
  assert.match(text, /category "Games" is not in the whitelist/);
  assert.match(text, /officialUrl is not a valid URL/);
  assert.match(text, /target "missing" does not exist/);
});

test("full catalog gate keeps exact documented legacy officialUrl duplicates as warnings only", () => {
  const legacy = [
    {
      slug: "claude",
      name: "Claude",
      category: "Chat & Writing",
      officialUrl: "https://claude.com/pricing",
      addedAt: "2026-11-29",
      alternatives: [],
    },
    {
      slug: "claude-code",
      name: "Claude Code",
      category: "Developer Tools",
      officialUrl: "https://www.claude.com/pricing/",
      addedAt: "2026-11-29",
      alternatives: [],
    },
  ];
  const ok = validateCatalog(legacy, { today: "2026-12-09" });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.warnings.length, 1);
  assert.match(ok.warnings[0], /documented legacy: duplicate officialUrl/);

  const expanded = validateCatalog(
    [
      ...legacy,
      {
        slug: "claude-extra",
        name: "Claude Extra",
        category: "Chat & Writing",
        officialUrl: "https://claude.com/pricing",
        addedAt: "2026-11-29",
        alternatives: [],
      },
    ],
    { today: "2026-12-09" }
  );
  assert.match(expanded.errors.join("\n"), /duplicate officialUrl/);
});
