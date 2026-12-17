import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { breadcrumbJsonLd, homeBreadcrumb } from "../lib/breadcrumb.js";
import { reviewJsonLd } from "../lib/growth.js";

const SITE = "https://www.theaifact.com";

function assertValidTrail(bl, finalItem) {
  assert.equal(bl["@type"], "BreadcrumbList");
  const items = bl.itemListElement;
  assert.ok(items.length >= 2);
  items.forEach((it, i) => {
    assert.equal(it["@type"], "ListItem");
    assert.equal(it.position, i + 1);
    assert.ok(typeof it.name === "string" && it.name.trim());
    // Google: only the final item may omit `item`.
    if (i < items.length - 1) assert.ok(it.item, `item ${i + 1} missing item URL`);
    if (it.item) assert.match(it.item, /^https:\/\/www\.theaifact\.com(\/|$)/);
  });
  assert.equal(items[items.length - 1].item, finalItem);
}

test("review breadcrumb category level links to the category page", () => {
  const tools = JSON.parse(fs.readFileSync(new URL("../data/tools.json", import.meta.url)));
  for (const tool of [tools[0], tools[tools.length - 1]]) {
    const j = reviewJsonLd(tool, SITE);
    assertValidTrail(j.breadcrumb, `${SITE}/${tool.slug}-review/`);
    assert.equal(j.breadcrumb.itemListElement.length, 3);
    assert.equal(j.breadcrumb.itemListElement[1].name, tool.category);
    assert.match(
      j.breadcrumb.itemListElement[1].item,
      /^https:\/\/www\.theaifact\.com\/category\/[a-z0-9-]+\/$/
    );
  }
});

test("article and interactive trails are valid", () => {
  assertValidTrail(
    homeBreadcrumb(SITE, "Best Free AI Tools for Students", "/best-for/students/"),
    `${SITE}/best-for/students/`
  );
  assertValidTrail(
    breadcrumbJsonLd([
      { name: "Home", item: `${SITE}/` },
      { name: "Free AI Tools by Job", item: `${SITE}/free-ai-tools/` },
      { name: "Writing", item: `${SITE}/free-ai-tools/writing/` },
    ]),
    `${SITE}/free-ai-tools/writing/`
  );
});

test("builder rejects the GSC missing-item shape", () => {
  assert.throws(
    () =>
      breadcrumbJsonLd([
        { name: "Home", item: `${SITE}/` },
        { name: "Productivity" },
        { name: "Cursor Review", item: `${SITE}/cursor-review/` },
      ]),
    /not final and has no item URL/
  );
  assert.throws(
    () => breadcrumbJsonLd([{ name: "Home", item: "https://theaifact.com/" }, { name: "X", item: `${SITE}/x/` }]),
    /absolute canonical www URL/
  );
});
