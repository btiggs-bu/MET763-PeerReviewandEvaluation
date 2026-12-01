// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 (node:crypto)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layer B4 field encryption / finding V-12
//   (full verbatim prompt in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security-unit.test.ts (round trip, fresh nonce, tamper, wrong AAD,
//     key loading); tests/security.test.ts (ciphertext at rest in PostgreSQL)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: AES-256-GCM application-level field encryption for review
//   comments and per-criterion feedback. Uses Node's OpenSSL-backed
//   node:crypto; no primitive is implemented here. Stored format:
//   "v1:<base64 96-bit nonce>:<base64 ciphertext||16-byte tag>". The key never
//   leaves this module and is never logged.
// =============================================================================

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** Parses FIELD_ENCRYPTION_KEY (base64). Throws without echoing the value. */
export function loadFieldKey(raw: string | undefined): Buffer {
  if (raw === undefined || raw.trim() === "") {
    throw new Error("Missing required environment variable FIELD_ENCRYPTION_KEY");
  }
  const value = raw.trim();
  if (!BASE64_RE.test(value) || value.length % 4 !== 0) {
    throw new Error("FIELD_ENCRYPTION_KEY must be base64");
  }
  const key = Buffer.from(value, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error("FIELD_ENCRYPTION_KEY must decode to exactly 32 bytes");
  }
  return key;
}

export class FieldCipher {
  readonly #key: Buffer;

  constructor(key: Buffer) {
    if (key.length !== KEY_BYTES) throw new Error("Field encryption key must be 32 bytes");
    this.#key = Buffer.from(key);
  }

  /** Encrypts with a fresh random nonce. `aad` binds the value to its row/column. */
  encrypt(plaintext: string, aad: string): string {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.#key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(aad, "utf8"));
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
    return `${VERSION}:${nonce.toString("base64")}:${ct.toString("base64")}`;
  }

  decrypt(stored: string, aad: string): string {
    const parts = stored.split(":");
    if (parts.length !== 3 || parts[0] !== VERSION) throw new Error("Unsupported encrypted field format");
    const nonce = Buffer.from(parts[1], "base64");
    const data = Buffer.from(parts[2], "base64");
    if (nonce.length !== NONCE_BYTES || data.length < TAG_BYTES) throw new Error("Malformed encrypted field");
    const decipher = createDecipheriv(ALGORITHM, this.#key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(data.subarray(data.length - TAG_BYTES));
    return Buffer.concat([decipher.update(data.subarray(0, data.length - TAG_BYTES)), decipher.final()]).toString("utf8");
  }

  encryptNullable(plaintext: string | null | undefined, aad: string): string | null {
    return plaintext === null || plaintext === undefined ? null : this.encrypt(plaintext, aad);
  }

  decryptNullable(stored: string | null, aad: string): string | null {
    return stored === null ? null : this.decrypt(stored, aad);
  }
}

// AAD strings: a ciphertext copied to another review or column fails to decrypt.
export const commentAad = (reviewId: string): string => `review:${reviewId}:comment`;
export const feedbackAad = (reviewId: string, criterionId: string): string => `review:${reviewId}:score:${criterionId}:feedback`;

let active: FieldCipher | undefined;

export function initFieldCipher(key: Buffer): void {
  active = new FieldCipher(key);
}

export function fieldCipher(): FieldCipher {
  if (!active) throw new Error("Field cipher not initialised");
  return active;
}
