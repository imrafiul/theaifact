import fs from "node:fs";
import { generateArticle, checkCannibalization } from "../lib/content-engine.js";
const tools = JSON.parse(fs.readFileSync("data/tools.json", "utf8"));
const list = Array.isArray(tools) ? tools : tools.tools;
const queue = JSON.parse(fs.readFileSync("data/content-queue.json", "utf8"));
const existing = ["bloggers","students","video-creators","developers-and-tool-builders","marketers-and-small-teams","writing","image-generation","video-editing","voice-and-audio","coding","research","meetings","presentations","translation","marketing","automation"];
const problems = checkCannibalization(queue, existing);
if (problems.length) { console.error(problems); process.exit(1); }
const start = new Date("2026-12-14T00:00:00Z");
const articles = queue.map((q) => {
  const d = new Date(start.getTime() + q.publishOffsetDays * 86400000);
  return generateArticle(q, list, d.toISOString().slice(0, 10));
});
fs.writeFileSync("data/articles.json", JSON.stringify(articles, null, 2));
console.log(`generated ${articles.length} articles, tools per article: ${articles.map(a=>a.tools.length).join(",")}`);
