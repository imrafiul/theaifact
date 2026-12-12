import test from "node:test"; import assert from "node:assert"; import fs from "node:fs";
test("hicreator local facts match approved baseline", () => {
  const tools = JSON.parse(fs.readFileSync(new URL("../data/tools.json", import.meta.url)));
  const h = tools.find(t => t.slug === "hicreator");
  assert.equal(h.paidLabel, "Light $19/mo"); assert.equal(h.paidNum, 19);
  assert.ok(h.freeDetail.includes("100 free credits"));
});
