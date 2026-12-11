// Publishing pipeline: QA gate, consolidated approval, manifest and
// rollback plan. Automatic publication is disabled by configuration.
import { createHash } from "node:crypto";
import { validateCandidateImport } from "../sync-lib/qa-validate.mjs";
import { AUTO_PUBLISH_ENABLED } from "./config.mjs";

export function buildPublicationManifest({ catalog, candidates, approvals = [], generatedAt = new Date().toISOString() }) {
  const qa = validateCandidateImport(catalog, candidates);
  const approved = new Set(approvals);
  const unapproved = candidates.map((c) => c.slug).filter((s) => !approved.has(s));
  const status = qa.errors.length ? "blocked-qa" : unapproved.length ? "awaiting-approval" : "ready";
  const manifest = {
    version: 1, generatedAt, status, autoPublishEnabled: AUTO_PUBLISH_ENABLED,
    additions: candidates.map((c) => c.slug),
    qaErrors: qa.errors, qaWarnings: qa.warnings, unapproved,
    catalogSizeBefore: catalog.length,
    catalogSizeAfter: catalog.length + candidates.length,
  };
  manifest.checksum = createHash("sha256").update(JSON.stringify({ ...manifest, checksum: undefined })).digest("hex");
  manifest.rollback = buildRollbackPlan(catalog, candidates);
  return manifest;
}

export function buildRollbackPlan(catalog, candidates) {
  const existing = new Set(catalog.map((t) => t.slug));
  return {
    removeSlugs: candidates.map((c) => c.slug).filter((s) => !existing.has(s)),
    restoreSlugs: candidates.map((c) => c.slug).filter((s) => existing.has(s)),
    steps: [
      "Take a verified backup before publication",
      "Remove added slugs listed in removeSlugs",
      "Restore previous rows for restoreSlugs from the pre-publication backup",
      "Re-run catalog QA and sitemap count check",
    ],
  };
}

export function publish(manifest) {
  if (!AUTO_PUBLISH_ENABLED) throw new Error("automatic publication is disabled; consolidated approval and separate activation required");
  if (manifest.status !== "ready") throw new Error(`manifest not ready: ${manifest.status}`);
  throw new Error("publication executor is not wired in Stage 03 local implementation");
}
