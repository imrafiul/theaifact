import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { checkCannibalization } from "../lib/content-engine.js";
const queue = JSON.parse(fs.readFileSync("data/content-queue.json", "utf8"));
const articles = JSON.parse(fs.readFileSync("data/articles.json", "utf8"));
const tools = JSON.parse(fs.readFileSync("data/tools.json", "utf8"));
const list = Array.isArray(tools) ? tools : tools.tools;
const slugs = new Set(list.map((t) => t.slug));
test("28 topics, 14 per section, unique slug and intent", () => {
  assert.equal(queue.length, 28);
  assert.equal(queue.filter((q) => q.section === "best-for").length, 14);
  assert.equal(queue.filter((q) => q.section === "free-by-job").length, 14);
  assert.equal(new Set(queue.map((q) => q.slug)).size, 28);
  assert.equal(new Set(queue.map((q) => q.keyword)).size, 28);
  assert.deepEqual(checkCannibalization(queue, ["students", "writing"]), []);
});
test("articles reference real catalog tools with verified fields only", () => {
  assert.equal(articles.length, 28);
  for (const a of articles) {
    assert.ok(a.tools.length >= 3 && a.tools.length <= 8);
    for (const t of a.tools) {
      assert.ok(slugs.has(t.slug), t.slug);
      const src = list.find((x) => x.slug === t.slug);
      assert.equal(t.freeShort, src.freeShort);
      assert.equal(t.paidLabel, src.paidLabel);
      assert.ok(t.officialUrl && t.lastChecked);
    }
    assert.ok(!JSON.stringify(a).includes("\u2014"));
  }
});
test("no invented volume, staggered publish dates 2+2 per day", () => {
  assert.ok(queue.every((q) => q.volume === null));
  const byDate = {};
  for (const a of articles) byDate[a.publishDate] = (byDate[a.publishDate] || 0) + 1;
  assert.ok(Object.values(byDate).every((n) => n === 4));
  assert.equal(Object.keys(byDate).length, 7);
});
