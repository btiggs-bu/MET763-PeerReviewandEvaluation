import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";

test("JWT verification allows RS256 and ES256 and rejects invalid claims, algorithms, and signatures", async () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwks = {
    keys: [
      { ...rsa.publicKey.export({ format: "jwk" }), kid: "rsa", use: "sig", alg: "RS256" },
      { ...ec.publicKey.export({ format: "jwk" }), kid: "ec", use: "sig", alg: "ES256" },
    ],
  };
  const jwksServer = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(jwks));
  });
  await new Promise<void>((resolve) => jwksServer.listen(0, "127.0.0.1", resolve));
  const address = jwksServer.address();
  assert.ok(address && typeof address !== "string");
  process.env.JWKS_URL = `http://127.0.0.1:${address.port}/jwks`;
  process.env.JWT_ISSUER = "https://issuer.example";
  process.env.JWT_AUDIENCE = "review-service";

  try {
    const { verifyAccessToken } = await import("../src/auth");
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: process.env.JWT_ISSUER,
      sub: "20000000-0000-4000-8000-000000000001",
      aud: process.env.JWT_AUDIENCE,
      iat: now,
      nbf: now,
      exp: now + 60,
      jti: "test-id",
      roles: ["student"],
    };
    const issue = (algorithm: string, key: typeof rsa.privateKey, payload = claims) => {
      const kid = algorithm === "ES256" ? "ec" : "rsa";
      const head = Buffer.from(JSON.stringify({ alg: algorithm, kid, typ: "JWT" })).toString("base64url");
      const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const message = `${head}.${body}`;
      const signature = sign(algorithm === "RS256" ? "RSA-SHA256" : "sha256", Buffer.from(message), {
        key,
        ...(algorithm === "ES256" ? { dsaEncoding: "ieee-p1363" as const } : {}),
      });
      return `${message}.${signature.toString("base64url")}`;
    };
    assert.deepEqual(await verifyAccessToken(issue("RS256", rsa.privateKey)), {
      sub: claims.sub,
      roles: ["student_peer"],
    });
    const ecToken = issue("ES256", ec.privateKey);
    assert.deepEqual((await verifyAccessToken(ecToken)).roles, ["student_peer"]);

    const malformedHeader = Buffer.from(JSON.stringify({ alg: "none", kid: "rsa" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    await assert.rejects(verifyAccessToken(`${malformedHeader}.${payload}.`));
    const hsHeader = Buffer.from(JSON.stringify({ alg: "HS256", kid: "rsa" })).toString("base64url");
    const hsMessage = `${hsHeader}.${payload}`;
    const hs = createHmac("sha256", "attacker-controlled").update(hsMessage).digest("base64url");
    await assert.rejects(verifyAccessToken(`${hsMessage}.${hs}`));
    await assert.rejects(verifyAccessToken(issue("RS256", rsa.privateKey, { ...claims, iss: "wrong" })));
    await assert.rejects(verifyAccessToken(issue("RS256", rsa.privateKey, { ...claims, aud: "wrong" })));
    await assert.rejects(verifyAccessToken(issue("RS256", rsa.privateKey, { ...claims, exp: now - 1 })));
    await assert.rejects(verifyAccessToken(issue("RS256", rsa.privateKey, { ...claims, nbf: now + 60 })));
    await assert.rejects(verifyAccessToken(issue("RS256", rsa.privateKey, { ...claims, roles: ["unknown"] })));
    const ecSegments = ecToken.split(".");
    const mutatedSignature = `${ecSegments[2][0] === "A" ? "B" : "A"}${ecSegments[2].slice(1)}`;
    await assert.rejects(verifyAccessToken(`${ecSegments[0]}.${ecSegments[1]}.${mutatedSignature}`));
    const [headerPart, claimsPart] = issue("RS256", rsa.privateKey).split(".");
    await assert.rejects(verifyAccessToken(`${headerPart}.${Buffer.from(JSON.stringify({ ...claims, sub: "tampered" })).toString("base64url")}.${issue("RS256", rsa.privateKey).split(".")[2]}`));
    await assert.rejects(verifyAccessToken(`${headerPart}.${claimsPart}.${"A".repeat(342)}`));
  } finally {
    await new Promise<void>((resolve, reject) => jwksServer.close((error) => error ? reject(error) : resolve()));
  }
});
