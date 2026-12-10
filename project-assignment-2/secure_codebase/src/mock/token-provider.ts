// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/auth.test.ts, tests/api.test.ts

import { createHmac, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import express from "express";

const ISSUER = process.env.JWT_ISSUER ?? "peer-review-mock";
const AUDIENCE = process.env.JWT_AUDIENCE ?? "peer-review-api";
const PORT = Number.parseInt(process.env.TOKEN_PROVIDER_PORT ?? "4000", 10);
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const keys: Record<string, { privateKey: KeyObject; publicKey: KeyObject; algorithm: "RS256" | "ES256" }> = {
  rsa: { ...rsa, algorithm: "RS256" },
  ec: { ...ec, algorithm: "ES256" },
};

function b64(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function token(payload: Record<string, unknown>, algorithm: "RS256" | "ES256"): string {
  const kid = algorithm === "RS256" ? "mock-rsa-2048" : "mock-ec-p256";
  const key = keys[algorithm === "RS256" ? "rsa" : "ec"];
  const header = b64(JSON.stringify({ alg: algorithm, typ: "JWT", kid }));
  const claims = b64(JSON.stringify(payload));
  const message = `${header}.${claims}`;
  const signature = sign(algorithm === "RS256" ? "RSA-SHA256" : "sha256", Buffer.from(message), {
    key: key.privateKey,
    ...(algorithm === "ES256" ? { dsaEncoding: "ieee-p1363" as const } : {}),
  });
  return `${message}.${signature.toString("base64url")}`;
}

function createClaims(sub: string, roles: string[], overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: ISSUER,
    sub,
    aud: AUDIENCE,
    iat: now,
    nbf: now,
    exp: now + 3600,
    jti: randomBytes(16).toString("hex"),
    roles,
    ...overrides,
  };
}

function issueBadTokens(sub: string, roles: string[]) {
  const standard = createClaims(sub, roles);
  const expired = token({ ...standard, exp: Math.floor(Date.now() / 1000) - 60 }, "RS256");
  const wrongIssuer = token({ ...standard, iss: "https://wrong.example" }, "RS256");
  const wrongAudience = token({ ...standard, aud: "wrong-audience" }, "RS256");
  const notYetValid = token({ ...standard, nbf: Math.floor(Date.now() / 1000) + 3600 }, "RS256");
  const valid = token(standard, "RS256").split(".");
  const tampered = `${valid[0]}.${b64(JSON.stringify({ ...standard, sub: "tampered" }))}.${valid[2]}`;
  const badSignature = `${valid[0]}.${valid[1]}.${b64(randomBytes(256))}`;
  const noneHeader = b64(JSON.stringify({ alg: "none", typ: "JWT", kid: "mock-rsa-2048" }));
  const none = `${noneHeader}.${b64(JSON.stringify(standard))}.`;
  const publicPem = keys.rsa.publicKey.export({ type: "spki", format: "pem" });
  const hsHeader = b64(JSON.stringify({ alg: "HS256", typ: "JWT", kid: "mock-rsa-2048" }));
  const hsPayload = b64(JSON.stringify(standard));
  const hsMessage = `${hsHeader}.${hsPayload}`;
  const confusion = createHmac("sha256", publicPem).update(hsMessage).digest("base64url");
  return {
    expired,
    wrong_issuer: wrongIssuer,
    wrong_audience: wrongAudience,
    not_yet_valid: notYetValid,
    alg_none: none,
    hs256_confusion: `${hsMessage}.${confusion}`,
    bad_signature: badSignature,
    tampered_payload: tampered,
  };
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "4kb" }));

app.get("/health", (_req, res) => res.json({ status: "ok" }));
app.get("/.well-known/jwks.json", (_req, res) => {
  res.json({
    keys: [
      { ...keys.rsa.publicKey.export({ format: "jwk" }), kid: "mock-rsa-2048", use: "sig", alg: "RS256" },
      { ...keys.ec.publicKey.export({ format: "jwk" }), kid: "mock-ec-p256", use: "sig", alg: "ES256" },
    ],
  });
});
app.post("/token", (req, res) => {
  const { sub, roles, alg } = req.body as { sub?: unknown; roles?: unknown; alg?: unknown };
  if (typeof sub !== "string" || sub.length === 0 || !Array.isArray(roles)
    || !roles.length || !roles.every((role) => ["admin", "faculty_instructor", "student"].includes(role))
    || alg !== undefined && alg !== "RS256" && alg !== "ES256") {
    res.status(400).json({ error: "sub, valid roles, and optional supported alg are required" });
    return;
  }
  const selected = alg === "ES256" ? "ES256" : "RS256";
  res.json({ access_token: token(createClaims(sub, roles), selected), token_type: "Bearer", expires_in: 3600 });
});
app.post("/bad-tokens", (req, res) => {
  const { sub, roles } = req.body as { sub?: unknown; roles?: unknown };
  if (typeof sub !== "string" || !Array.isArray(roles) || !roles.every((role) => typeof role === "string")) {
    res.status(400).json({ error: "sub and roles are required" });
    return;
  }
  res.json(issueBadTokens(sub, roles));
});

app.listen(PORT, "0.0.0.0", () => console.log(`Mock token provider listening on ${PORT}`));
