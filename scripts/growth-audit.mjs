// Phase 6 read-only audit. Prints JSON summary, changes nothing.
import { readFileSync } from "node:fs";
import { linkAudit, contentQueue, growthDashboard, cannibalizationCheck } from "../lib/growth.js";

const raw = JSON.parse(readFileSync(new URL("../data/tools.json", import.meta.url), "utf8"));
const tools = Array.isArray(raw) ? raw : raw.tools;
const queue = contentQueue(tools);
console.log(JSON.stringify({
  links: linkAudit(tools),
  queueTop20: queue.slice(0, 20),
  queueScoreDistribution: queue.reduce((m, q) => ((m[q.score] = (m[q.score] || 0) + 1), m), {}),
  keywords: cannibalizationCheck(),
  dashboard: growthDashboard({}),
}, null, 2));
