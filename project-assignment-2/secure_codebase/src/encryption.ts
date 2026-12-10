// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/encryption.test.ts, tests/api.test.ts

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { HttpError } from "./errors";

function encryptionKey(): Buffer {
  const encoded = process.env.FIELD_ENCRYPTION_KEY;
  if (!encoded) throw new Error("FIELD_ENCRYPTION_KEY is required");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("FIELD_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  return key;
}

export function encryptField(value: string | null): string | null {
  if (value === null) return null;
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce, { authTagLength: 16 });
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", nonce.toString("base64"), cipher.getAuthTag().toString("base64"), ciphertext.toString("base64")].join(".");
}

export function decryptField(value: string | null): string | null {
  if (value === null) return null;
  const [version, nonceEncoded, tagEncoded, ciphertextEncoded, ...extra] = value.split(".");
  if (version !== "v1" || !nonceEncoded || !tagEncoded || ciphertextEncoded === undefined || extra.length > 0) {
    throw new HttpError(500, "Stored encrypted field is malformed");
  }
  try {
    const nonce = Buffer.from(nonceEncoded, "base64");
    const tag = Buffer.from(tagEncoded, "base64");
    if (nonce.length !== 12 || tag.length !== 16) throw new Error("Invalid GCM nonce or tag length");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), nonce, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(ciphertextEncoded, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new HttpError(500, "Stored encrypted field could not be authenticated");
  }
}

export function assertEncryptionConfiguration(): void {
  encryptionKey();
}
