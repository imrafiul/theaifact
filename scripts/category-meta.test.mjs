import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import {
  categorySlug,
  categoryPath,
  trimMetaDescription,
} from "../lib/meta.js";
import { quickAnswer } from "../lib/derived.js";

const tools = JSON.parse(fs.readFileSync("data/tools.json", "utf8"));
const meta = JSON.parse(fs.readFileSync("data/meta.json", "utf8"));

test("every catalog category has a unique listing slug, including Productivity", () => {
  const categories = [
    ...new Set([...meta.categories, ...tools.map((t) => t.category)]),
  ];
  assert.ok(categories.includes("Productivity"));
  const slugs = categories.map(categorySlug);
  assert.equal(new Set(slugs).size, categories.length);
  assert.ok(slugs.every((s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)));
  assert.equal(categoryPath("Productivity"), "/category/productivity/");
  assert.equal(categoryPath("Video & Audio"), "/category/video-audio/");
  assert.equal(categoryPath("Automation & Agents"), "/category/automation-agents/");
});

test("meta descriptions trim to 160 chars at a word boundary", () => {
  assert.equal(trimMetaDescription("Short text."), "Short text.");
  const long = "word ".repeat(80).trim();
  const trimmed = trimMetaDescription(long);
  assert.ok(trimmed.length <= 160, trimmed.length);
  assert.ok(trimmed.endsWith("..."));
  assert.ok(!trimmed.slice(0, -3).endsWith(" "));
});

test("every review meta description fits 160 chars after trimming", () => {
  for (const tool of tools) {
    const description = trimMetaDescription(quickAnswer(tool));
    assert.ok(
      description.length <= 160,
      `${tool.slug}: ${description.length}`
    );
  }
});
