import assert from "node:assert/strict";
import { test } from "node:test";

test("sensitive values use unique authenticated AES-256-GCM ciphertext", async () => {
  process.env.FIELD_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const { decryptField, encryptField } = await import("../src/encryption");
  const first = encryptField("sensitive comment");
  const second = encryptField("sensitive comment");
  assert.ok(first && second);
  assert.notEqual(first, second);
  assert.ok(!first.includes("sensitive comment"));
  assert.equal(decryptField(first), "sensitive comment");
  assert.equal(decryptField(null), null);
  const segments = first.split(".");
  segments[3] = Buffer.from("tampered").toString("base64");
  assert.throws(() => decryptField(segments.join(".")));
});
