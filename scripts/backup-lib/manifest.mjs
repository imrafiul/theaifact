// Backup manifests: SHA-256 checksums, file inventory, and verification.
// A manifest is the only record of what a backup contains. Verification
// recomputes every checksum and re-parses every JSON file; any mismatch
// fails the whole backup, and a failed backup never becomes the latest
// verified one.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const BACKUP_FORMAT_VERSION = 1;

export function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest("hex");
}

export function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function buildManifest({
  id,
  createdUtc,
  source,
  database,
  files,
  artifactCatalog,
  mirror,
  encryption,
  completeness,
  completenessReason,
  notes = [],
}) {
  return {
    format_version: BACKUP_FORMAT_VERSION,
    backup_id: id,
    created_utc: createdUtc,
    source,
    database,
    artifact_catalog: artifactCatalog,
    files,
    mirror: mirror || { copied: false, reason: "not attempted" },
    encryption: encryption || { enabled: false, reason: "not recorded" },
    // Task 06C, point 4: "complete" means all five tables were captured
    // from fresh live data. "partial" means at least one required table
    // was NOT CAPTURED (for example a daily run with
    // --allow-missing-private). A partial backup must never replace the
    // latest complete backup, and retention must never delete the
    // latest complete backup.
    completeness: completeness || "unknown",
    completeness_reason: completenessReason || null,
    verification_status: "unverified",
    verified_utc: null,
    notes,
  };
}

// files: [{ rel, bytes, sha256 }] relative to the backup directory.
export function verifyManifest(backupDir, manifest) {
  const problems = [];
  if (!manifest || typeof manifest !== "object") {
    return { ok: false, problems: ["Manifest is missing or not an object."] };
  }
  if (manifest.format_version !== BACKUP_FORMAT_VERSION) {
    problems.push(
      `Unsupported backup format version: ${manifest.format_version}. Expected ${BACKUP_FORMAT_VERSION}.`
    );
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    problems.push("Manifest lists no files.");
  } else {
    for (const entry of manifest.files) {
      if (!entry || typeof entry.rel !== "string" || typeof entry.sha256 !== "string") {
        problems.push(`Manifest has a malformed file entry: ${JSON.stringify(entry)}`);
        continue;
      }
      const full = path.join(backupDir, entry.rel);
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        problems.push(`Missing file: ${entry.rel}`);
        continue;
      }
      if (!stat.isFile()) {
        problems.push(`Not a file: ${entry.rel}`);
        continue;
      }
      if (typeof entry.bytes === "number" && stat.size !== entry.bytes) {
        problems.push(
          `Size mismatch for ${entry.rel}: manifest says ${entry.bytes} bytes, file is ${stat.size}.`
        );
      }
      let actual;
      try {
        actual = sha256File(full);
      } catch (err) {
        problems.push(`Could not hash ${entry.rel}: ${err.message}`);
        continue;
      }
      if (actual !== entry.sha256) {
        problems.push(`Checksum mismatch for ${entry.rel}.`);
      }
      if (entry.rel.endsWith(".json") && !entry.encrypted) {
        try {
          JSON.parse(fs.readFileSync(full, "utf8"));
        } catch (err) {
          problems.push(`Corrupted JSON in ${entry.rel}: ${err.message}`);
        }
      }
    }
  }
  // Unexpected files: anything on disk inside the backup directory that
  // the manifest does not list (other than the manifest itself) means the
  // backup was tampered with or incompletely written. Verification refuses
  // it rather than trusting the listed files alone.
  const listed = new Set((manifest.files || []).map((e) => e.rel));
  const unexpected = [];
  const walkDisk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walkDisk(full);
      else {
        const rel = path.relative(backupDir, full).split(path.sep).join("/");
        if (rel !== "manifest.json" && !listed.has(rel)) unexpected.push(rel);
      }
    }
  };
  try {
    walkDisk(backupDir);
  } catch (err) {
    problems.push(`Could not scan the backup directory for unexpected files: ${err.message}`);
  }
  for (const rel of unexpected) problems.push(`Unexpected file not listed in the manifest: ${rel}`);
  return { ok: problems.length === 0, problems };
}

export function readManifest(backupDir) {
  const file = path.join(backupDir, "manifest.json");
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { manifest: null, error: `No manifest.json in ${backupDir}.` };
  }
  try {
    return { manifest: JSON.parse(text), error: null };
  } catch (err) {
    return { manifest: null, error: `manifest.json is corrupted: ${err.message}` };
  }
}

export function writeManifest(backupDir, manifest) {
  // Atomic write: the manifest is the record of what a backup contains,
  // so a half-written manifest must never be visible. Write to a
  // process-specific temp file in the same directory, then rename over.
  const file = path.join(backupDir, "manifest.json");
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 1) + "\n", "utf8");
  fs.renameSync(tmp, file);
}
