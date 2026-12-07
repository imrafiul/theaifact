// Backup encryption: AES-256-GCM with a key from the environment only.
// The key is never written to disk by this module, never logged, and never
// stored with a backup. Encrypted files carry their own random salt and IV
// in the header, so the same plaintext encrypted twice never produces the
// same bytes.
//
// Key format: BACKUP_ENCRYPTION_KEY must be 64 hex characters (32 bytes),
// or BACKUP_ENCRYPTION_KEY_FILE must point at a file holding exactly that.
// A wrong key fails decryption with an authentication error; the caller
// must treat that as a failed backup, never as a partial success.

import crypto from "node:crypto";
import fs from "node:fs";

const ALGORITHM = "aes-256-gcm";
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_HEX_LEN = 64;
const PBKDF2_ITERATIONS = 210000;

export function loadKeyFromEnv(env = process.env) {
  let raw = env.BACKUP_ENCRYPTION_KEY;
  if ((!raw || raw.trim() === "") && env.BACKUP_ENCRYPTION_KEY_FILE) {
    // Key file path (0600, outside the backup store, never in git). The
    // file holds the 64 hex characters and nothing else. Reading the key
    // from a file keeps it out of shell history and process listings.
    try {
      raw = fs.readFileSync(env.BACKUP_ENCRYPTION_KEY_FILE, "utf8");
    } catch (err) {
      throw new Error(
        `BACKUP_ENCRYPTION_KEY_FILE points at an unreadable file (${env.BACKUP_ENCRYPTION_KEY_FILE}): ${err.message}`
      );
    }
  }
  if (!raw) {
    throw new Error(
      "BACKUP_ENCRYPTION_KEY is not set. Set it to 64 hex characters (32 bytes) before encrypting, or point BACKUP_ENCRYPTION_KEY_FILE at a file holding it."
    );
  }
  const hex = raw.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    throw new Error(
      "BACKUP_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes). Generate one with: node -e \"console.log(require('node:crypto').randomBytes(32).toString('hex'))\""
    );
  }
  return Buffer.from(hex, "hex");
}

// Key fingerprint (Task 06C, point 1): the SHA-256 of the key bytes,
// hex-encoded. It identifies WHICH key encrypted a backup without
// recording the key value. A fingerprint cannot be reversed into the
// key. The owner verifies a key file matches a backup by hashing the
// file's 64 hex characters the same way, without ever displaying the
// key. Recorded in the backup manifest and in archive sidecars.
export function keyFingerprint(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("Key fingerprint needs a 32-byte Buffer key.");
  }
  return crypto.createHash("sha256").update(key).digest("hex");
}

// File layout: magic(4) "BKPE" | version(1) | salt(16) | iv(12) | ciphertext | tag(16)
const MAGIC = Buffer.from("BKPE");
const VERSION = 1;

export function encryptBuffer(plaintext, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("Encryption key must be a 32-byte Buffer.");
  }
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const derived = crypto.pbkdf2Sync(key, salt, PBKDF2_ITERATIONS, 32, "sha256");
  const cipher = crypto.createCipheriv(ALGORITHM, derived, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  if (tag.length !== TAG_LEN) throw new Error("Unexpected GCM tag length.");
  return Buffer.concat([MAGIC, Buffer.from([VERSION]), salt, iv, ciphertext, tag]);
}

export function decryptBuffer(bundle, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error("Decryption key must be a 32-byte Buffer.");
  }
  if (!Buffer.isBuffer(bundle) || bundle.length < 4 + 1 + SALT_LEN + IV_LEN + TAG_LEN) {
    throw new Error("Encrypted backup file is too short or not a backup bundle.");
  }
  if (!bundle.subarray(0, 4).equals(MAGIC)) {
    throw new Error("Encrypted backup file has a bad header. It is not a backup bundle or it is corrupted.");
  }
  if (bundle[4] !== VERSION) {
    throw new Error(`Unsupported encrypted backup version: ${bundle[4]}. Expected ${VERSION}.`);
  }
  const salt = bundle.subarray(5, 5 + SALT_LEN);
  const iv = bundle.subarray(5 + SALT_LEN, 5 + SALT_LEN + IV_LEN);
  const tag = bundle.subarray(bundle.length - TAG_LEN);
  const ciphertext = bundle.subarray(5 + SALT_LEN + IV_LEN, bundle.length - TAG_LEN);
  const derived = crypto.pbkdf2Sync(key, salt, PBKDF2_ITERATIONS, 32, "sha256");
  const decipher = crypto.createDecipheriv(ALGORITHM, derived, iv);
  decipher.setAuthTag(tag);
  let plaintext;
  try {
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error(
      "Decryption failed: wrong key or corrupted backup. The authentication tag did not verify."
    );
  }
  return plaintext;
}

export function isEncryptedBundle(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 5 && buffer.subarray(0, 4).equals(MAGIC);
}
