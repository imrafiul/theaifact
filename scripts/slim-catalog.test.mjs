import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";

// lib/data.js imports JSON without attributes (Next handles it, plain
// Node does not), so this test reads the field lists from source and
// applies them to the catalog directly.
const tools = JSON.parse(fs.readFileSync(new URL("../data/tools.json", import.meta.url)));
const source = fs.readFileSync(new URL("../lib/data.js", import.meta.url), "utf8");

function fieldsOf(exportName) {
  const m = source.match(new RegExp(`export const ${exportName} = slimToolsFor\\(\\[([\\s\\S]*?)\\]\\);`));
  assert.ok(m, `${exportName} not found in lib/data.js`);
  return [...m[1].matchAll(/"([a-zA-Z]+)"/g)].map((x) => x[1]);
}

function slim(fields) {
  return tools.map((tool) => {
    const out = {};
    for (const f of fields) out[f] = tool[f] ?? null;
    return out;
  });
}

test("slim catalogs keep every tool and drop heavy fields", () => {
  const heavy = ["freeDetail", "freePros", "freeCons", "paidPros", "paidCons", "alternatives", "updates"];
  const main = source.match(/const SLIM_FIELDS = \[([\s\S]*?)\];/);
  const lists = { slimTools: [...main[1].matchAll(/"([a-zA-Z]+)"/g)].map((x) => x[1]) };
  for (const name of ["pickerTools", "subscriptionTools", "commercialTools", "finderTools", "stackTools", "quizTools", "audienceTools"]) {
    lists[name] = fieldsOf(name);
  }
  for (const [name, fields] of Object.entries(lists)) {
    for (const h of heavy) assert.ok(!fields.includes(h), `${name} still carries ${h}`);
    const list = slim(fields);
    assert.equal(list.length, tools.length);
    assert.deepEqual(list.map((t) => t.slug), tools.map((t) => t.slug));
    assert.ok(JSON.stringify(list).length < JSON.stringify(tools).length / 2, name);
  }
  assert.ok(JSON.stringify(slim(lists.pickerTools)).length < 40000);
});
