// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 built-in test runner (node:test)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layers C1/D2/D3 (verbatim in /.ai_logs/); PA3
//   post-measured hardening task 4: JWKS_ALLOW_HTTP_HOSTS opt-in tests
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - npm run test:unit (no database, no network: the JWKS is an in-memory
//     local key set built from throwaway keys generated at test start)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: unit tests for the security building blocks: JWT verifier,
//   field cipher and key loading, config fail-fast, validation schemas,
//   score validation, authorization policies and CSV escaping.
// =============================================================================

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { createLocalJWKSet, exportJWK, exportSPKI, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { authorizeReport } from "../src/authz/reportPolicy";
import {
  assertCanModifyReview,
  assertCanReadProjectSummary,
  authorizeReviewCreate,
  canReadReview,
  canSeeReviewerIdentity,
  reviewListScope,
} from "../src/authz/reviewPolicy";
import { canManageRubricScope } from "../src/authz/rubricPolicy";
import { ConfigError, loadConfig, parseAllowHttpHosts, validateJwksUrl } from "../src/config";
import { HttpError } from "../src/errors";
import { csvCell } from "../src/services/aggregation";
import { roundToDay } from "../src/services/reviews";
import { buildCriteriaTree, validateScoresAgainstRubric, type CriterionRow } from "../src/services/scoring";
import { FieldCipher, loadFieldKey } from "../src/security/crypto";
import { ALLOWED_JWT_ALGORITHMS, createTokenVerifier, type Principal, type Role } from "../src/security/jwt";
import {
  assertCriteriaShape,
  parseIdParam,
  parseQuery,
  parseRubricCreate,
  parseWith,
  reportQuery,
  reviewCreateSchema,
  reviewListQuery,
  reviewUpdateSchema,
} from "../src/validation";

const ISS = "https://issuer.unit.test/";
const AUD = "unit-aud";
const RUIZ = "10000000-0000-4000-8000-000000000001";
const LEE = "10000000-0000-4000-8000-000000000002";
const AVA = "20000000-0000-4000-8000-000000000001";
const BEN = "20000000-0000-4000-8000-000000000002";
const CHLOE = "20000000-0000-4000-8000-000000000003";
const P2 = "30000000-0000-4000-8000-000000000002";
const P4 = "30000000-0000-4000-8000-000000000004";
const UUID_A = "c0000000-0000-4000-8000-000000000001";

const who = (sub: string, ...roles: Role[]): Principal => ({ sub, roles: new Set(roles) });

function status(fn: () => unknown): number {
  try {
    fn();
    return 0;
  } catch (err) {
    return err instanceof HttpError ? err.status : -1;
  }
}

// ---- JWT verifier (B1/B2) ---------------------------------------------------------

async function verifierSetup() {
  const rs = await generateKeyPair("RS256", { extractable: true });
  const es = await generateKeyPair("ES256", { extractable: true });
  const rogue = await generateKeyPair("RS256", { extractable: true });
  const rs384 = await generateKeyPair("RS384", { extractable: true });
  const jwks = createLocalJWKSet({
    keys: [
      { ...(await exportJWK(rs.publicKey)), kid: "rs-1", alg: "RS256" },
      { ...(await exportJWK(es.publicKey)), kid: "es-1", alg: "ES256" },
      { ...(await exportJWK(rs384.publicKey)), kid: "rs384-1", alg: "RS384" },
    ],
  });
  const verify = createTokenVerifier({ keys: jwks, issuer: ISS, audience: AUD });
  const now = () => Math.floor(Date.now() / 1000);
  const claims = (over: Record<string, unknown> = {}): JWTPayload => {
    const base: Record<string, unknown> = { sub: AVA, iss: ISS, aud: AUD, exp: now() + 600, roles: ["student_peer"] };
    for (const [k, v] of Object.entries(over)) {
      if (v === undefined) delete base[k];
      else base[k] = v;
    }
    return base;
  };
  const sign = (payload: JWTPayload, header: Record<string, unknown> = { alg: "RS256", kid: "rs-1" }, key = rs.privateKey) =>
    new SignJWT(payload).setProtectedHeader(header as { alg: string }).sign(key);
  return { rs, es, rogue, rs384, verify, claims, sign, now };
}

const rejects = async (p: Promise<unknown>) => assert.rejects(p);

test("B1 algorithm allowlist is exactly RS256 and ES256", () => {
  assert.deepEqual(ALLOWED_JWT_ALGORITHMS, ["RS256", "ES256"]);
});

test("B1/B2 verifier accepts valid RS256 and ES256 tokens and maps sub/roles", async () => {
  const s = await verifierSetup();
  const p = await s.verify(await s.sign(s.claims({ roles: ["student_peer", "unknown_role"] })));
  assert.equal(p.sub, AVA);
  assert.deepEqual([...p.roles], ["student_peer"]);
  const e = await s.verify(await s.sign(s.claims(), { alg: "ES256", kid: "es-1" }, s.es.privateKey));
  assert.equal(e.sub, AVA);
  const arrAud = await s.verify(await s.sign(s.claims({ aud: ["other", AUD] })));
  assert.equal(arrAud.sub, AVA);
});

test("B1 verifier rejects alg none, HS256 with the public key as secret, foreign key and missing kid", async () => {
  const s = await verifierSetup();
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  await rejects(s.verify(`${b64({ alg: "none", typ: "JWT", kid: "rs-1" })}.${b64(s.claims())}.`));
  const pem = await exportSPKI(s.rs.publicKey);
  const hs = await new SignJWT(s.claims()).setProtectedHeader({ alg: "HS256", kid: "rs-1" }).sign(new TextEncoder().encode(pem));
  await rejects(s.verify(hs));
  await rejects(s.verify(await s.sign(s.claims(), { alg: "RS256", kid: "rs-1" }, s.rogue.privateKey)));
  await rejects(s.verify(await s.sign(s.claims(), { alg: "RS256" })));
  // An embedded jwk header carrying the attacker's key is ignored.
  const jwk = await exportJWK(s.rogue.publicKey);
  await rejects(s.verify(await s.sign(s.claims(), { alg: "RS256", kid: "rs-1", jwk }, s.rogue.privateKey)));
  // RS384 is not on the allowlist even when its key is in the JWKS.
  await rejects(s.verify(await s.sign(s.claims(), { alg: "RS384", kid: "rs384-1" }, s.rs384.privateKey)));
});

test("B2 verifier enforces exp, nbf (60 s skew), iss, aud, sub and roles shape", async () => {
  const s = await verifierSetup();
  await rejects(s.verify(await s.sign(s.claims({ exp: s.now() - 120 }))));
  assert.equal((await s.verify(await s.sign(s.claims({ exp: s.now() - 30 })))).sub, AVA); // within skew
  await rejects(s.verify(await s.sign(s.claims({ nbf: s.now() + 300 }))));
  await rejects(s.verify(await s.sign(s.claims({ exp: undefined }))));
  await rejects(s.verify(await s.sign(s.claims({ iss: "https://evil.example/" }))));
  await rejects(s.verify(await s.sign(s.claims({ iss: undefined }))));
  await rejects(s.verify(await s.sign(s.claims({ aud: "other" }))));
  await rejects(s.verify(await s.sign(s.claims({ aud: undefined }))));
  await rejects(s.verify(await s.sign(s.claims({ sub: undefined }))));
  await rejects(s.verify(await s.sign(s.claims({ roles: "admin" }))));
});

// ---- field encryption (B4 / V-12) -------------------------------------------------

test("B4 field cipher: v1 format, fresh nonce per value, round trip", () => {
  const c = new FieldCipher(randomBytes(32));
  const a = c.encrypt("secret comment", "review:1:comment");
  const b = c.encrypt("secret comment", "review:1:comment");
  assert.match(a, /^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/=]+$/);
  assert.notEqual(a, b);
  assert.equal(Buffer.from(a.split(":")[1], "base64").length, 12);
  assert.ok(!a.includes("secret"));
  assert.equal(c.decrypt(a, "review:1:comment"), "secret comment");
});

test("B4 field cipher rejects tampering, wrong AAD and the wrong key", () => {
  const key = randomBytes(32);
  const c = new FieldCipher(key);
  const ct = c.encrypt("hello", "review:1:comment");
  const [v, n, body] = ct.split(":");
  const raw = Buffer.from(body, "base64");
  raw[0] ^= 1;
  assert.throws(() => c.decrypt(`${v}:${n}:${raw.toString("base64")}`, "review:1:comment"));
  assert.throws(() => c.decrypt(ct, "review:2:comment"));
  assert.throws(() => new FieldCipher(randomBytes(32)).decrypt(ct, "review:1:comment"));
  assert.throws(() => c.decrypt("v2:abc:def", "review:1:comment"));
});

test("B4 FIELD_ENCRYPTION_KEY: missing, non-base64 or wrong length refuses to load", () => {
  assert.throws(() => loadFieldKey(undefined));
  assert.throws(() => loadFieldKey(""));
  assert.throws(() => loadFieldKey("REPLACE_WITH_BASE64_32_BYTE_KEY"));
  assert.throws(() => loadFieldKey(randomBytes(16).toString("base64")));
  assert.throws(() => loadFieldKey(randomBytes(31).toString("base64")));
  assert.equal(loadFieldKey(randomBytes(32).toString("base64")).length, 32);
});

test("config refuses to start without JWKS_URL/JWT_ISSUER/JWT_AUDIENCE/key and rejects http JWKS on a non-loopback host", () => {
  const good = {
    DATABASE_URL: "postgres://u:p@h/d",
    JWKS_URL: "https://idp.example.edu/jwks.json",
    JWT_ISSUER: ISS,
    JWT_AUDIENCE: AUD,
    FIELD_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  assert.equal(loadConfig(good).jwtAudience, AUD);
  for (const name of Object.keys(good)) {
    const env: Record<string, string | undefined> = { ...good, [name]: undefined };
    assert.throws(() => loadConfig(env), ConfigError, name);
  }
  assert.throws(() => loadConfig({ ...good, FIELD_ENCRYPTION_KEY: randomBytes(24).toString("base64") }), ConfigError);
  assert.throws(() => loadConfig({ ...good, JWKS_URL: "http://idp.example.edu/jwks.json" }), ConfigError);
  assert.throws(() => loadConfig({ ...good, RATE_LIMIT_WRITE_MAX: "-1" }), ConfigError);
  // The error message never contains the key value.
  const bad = "QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFB";
  try {
    loadConfig({ ...good, FIELD_ENCRYPTION_KEY: bad });
    assert.fail("should throw");
  } catch (err) {
    assert.ok(!(err as Error).message.includes(bad));
  }
});

test("JWKS_ALLOW_HTTP_HOSTS: empty by default (http JWKS only on loopback); opt-in allows plain http for the listed hosts only", () => {
  const good = {
    DATABASE_URL: "postgres://u:p@h/d",
    JWT_ISSUER: "http://localhost:9000",
    JWT_AUDIENCE: "cs763-api",
    FIELD_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const e2eJwks = "http://token-issuer:9000/.well-known/jwks.json";
  // Default (unset or empty): the e2e URL is refused, https and loopback http work.
  for (const allow of [undefined, "", "  "]) {
    assert.throws(() => loadConfig({ ...good, JWKS_URL: e2eJwks, JWKS_ALLOW_HTTP_HOSTS: allow }), ConfigError);
  }
  assert.ok(loadConfig({ ...good, JWKS_URL: "https://idp.example.edu/jwks.json" }));
  assert.ok(loadConfig({ ...good, JWKS_URL: "http://127.0.0.1:9000/jwks.json" }));
  // Opt-in: accepted for exactly the listed host(s).
  assert.equal(loadConfig({ ...good, JWKS_URL: e2eJwks, JWKS_ALLOW_HTTP_HOSTS: "token-issuer" }).jwksUrl, e2eJwks);
  assert.equal(loadConfig({ ...good, JWKS_URL: e2eJwks, JWKS_ALLOW_HTTP_HOSTS: "other, Token-Issuer" }).jwksUrl, e2eJwks);
  for (const url of ["http://evil.example.com/jwks.json", "http://token-issuer.evil.example.com/jwks.json", "http://xtoken-issuer:9000/jwks.json"]) {
    assert.throws(() => loadConfig({ ...good, JWKS_URL: url, JWKS_ALLOW_HTTP_HOSTS: "token-issuer" }), ConfigError, url);
  }
  // The opt-in never weakens other rules: other schemes, credentials still refused.
  assert.throws(() => validateJwksUrl("ftp://token-issuer/jwks.json", new Set(["token-issuer"])), ConfigError);
  assert.throws(() => validateJwksUrl("http://u:p@token-issuer/jwks.json", new Set(["token-issuer"])), ConfigError);
  // Only plain hostnames: no wildcards, schemes, ports, paths or spaces.
  for (const bad of ["*", "*.example.com", "http://token-issuer", "token-issuer:9000", "token issuer", "token-issuer/", ",", "-bad"]) {
    assert.throws(() => parseAllowHttpHosts(bad), ConfigError, bad);
  }
  assert.deepEqual([...parseAllowHttpHosts("a.example, b")], ["a.example", "b"]);
});

// ---- validation (B5 / V-03 / V-05 / V-10) ------------------------------------------

const leaf = (title: string, max = 10, weight = 1) => ({ title, weight, max_points: max });
const goodRubric = { title: "R", scope_type: "course", scope_id: "CS763", criteria: [leaf("A")] };

test("B5 rubric body: required fields, types, lengths, ranges, enums, unknown and identity fields", () => {
  assert.equal(parseRubricCreate(goodRubric).title, "R");
  const bad: unknown[] = [
    { ...goodRubric, title: undefined },
    { ...goodRubric, title: "" },
    { ...goodRubric, title: "x".repeat(201) },
    { ...goodRubric, title: 5 },
    { ...goodRubric, scope_type: "galaxy" },
    { ...goodRubric, scope_id: "CS763; DROP TABLE" },
    { ...goodRubric, scope_type: "project", scope_id: "CS763" },
    { ...goodRubric, criteria: [] },
    { ...goodRubric, criteria: [{ title: "A", weight: 0, max_points: 10 }] },
    { ...goodRubric, criteria: [{ title: "A", weight: -2, max_points: 10 }] },
    { ...goodRubric, criteria: [{ title: "A", weight: 1, max_points: 0 }] },
    { ...goodRubric, criteria: [{ title: "A", weight: 1 }] },
    { ...goodRubric, criteria: [{ title: "A", weight: 1, max_points: 10, subcriteria: [leaf("B")] }] },
    { ...goodRubric, criteria: [{ ...leaf("A"), colour: "red" }] },
    { ...goodRubric, created_by: RUIZ },
    { ...goodRubric, extra: 1 },
    [goodRubric],
    null,
  ];
  for (const b of bad) assert.equal(status(() => parseRubricCreate(b)), 400, JSON.stringify(b));
  try {
    parseRubricCreate({ ...goodRubric, created_by: RUIZ });
  } catch (err) {
    assert.match((err as Error).message, /created_by.*not allowed/);
    assert.ok(!(err as Error).message.includes(RUIZ));
  }
});

test("V-10 criteria nesting depth and size are bounded without recursion", () => {
  let nested: Record<string, unknown> = leaf("leaf");
  for (let i = 0; i < 5; i++) nested = { title: `n${i}`, weight: 1, subcriteria: [nested] };
  assert.equal(status(() => parseRubricCreate({ ...goodRubric, criteria: [nested] })), 400); // 6 levels
  let deep: Record<string, unknown> = leaf("leaf");
  for (let i = 0; i < 100_000; i++) deep = { title: "n", subcriteria: [deep] };
  assert.equal(status(() => assertCriteriaShape([deep])), 400);
  const wide = Array.from({ length: 201 }, (_, i) => leaf(`c${i}`));
  assert.equal(status(() => assertCriteriaShape(wide)), 400);
});

test("B5/V-03/V-05 review bodies: identity fields, score types and ranges, comment length", () => {
  const ok = { scores: [{ criterion_id: UUID_A, score: 5 }] };
  assert.ok(parseWith(reviewCreateSchema, ok, "body"));
  const bad: unknown[] = [
    { ...ok, reviewer_id: AVA },
    { ...ok, reviewer_role: "faculty_instructor" },
    { ...ok, reviewer_sub: AVA },
    { scores: [{ criterion_id: UUID_A, score: "5" }] },
    { scores: [{ criterion_id: UUID_A, score: -1 }] },
    { scores: [{ criterion_id: UUID_A, score: Number.POSITIVE_INFINITY }] },
    { scores: [{ criterion_id: UUID_A, score: Number.NaN }] },
    { scores: [{ criterion_id: "not-a-uuid", score: 1 }] },
    { scores: [{ criterion_id: UUID_A, score: 1, feedback: "x".repeat(2001) }] },
    { scores: [{ criterion_id: UUID_A, score: 1, extra: true }] },
    { ...ok, comment: "x".repeat(5001) },
    { ...ok, comment: 42 },
    { comment: "no scores" },
  ];
  for (const b of bad) assert.equal(status(() => parseWith(reviewCreateSchema, b, "body")), 400, JSON.stringify(b));
  assert.equal(status(() => parseWith(reviewUpdateSchema, {}, "body")), 400);
});

test("B5 path and query parameters: ids well-formed, numbers finite, pagination bounded, unknown/duplicate rejected", () => {
  assert.equal(parseIdParam(UUID_A, "review_id"), UUID_A);
  for (const v of ["abc", "' OR 1=1 --", `${UUID_A}x`, ""]) assert.equal(status(() => parseIdParam(v, "review_id")), 400);
  assert.deepEqual(parseQuery(reviewListQuery, { limit: "10", offset: "0", min_score: "60" }), { limit: 10, offset: 0, min_score: 60 });
  const bad: Record<string, unknown>[] = [
    { limit: "0" },
    { limit: "101" },
    { offset: "-1" },
    { offset: "10001" },
    { min_score: "abc" },
    { min_score: "Infinity" },
    { min_score: "1e400" },
    { min_score: "101" },
    { sort: "reviewer_sub" },
    { order: "sideways" },
    { reviewer_role: "admin" },
    { reviewer_sub: AVA },
    { limit: ["1", "2"] },
  ];
  for (const q of bad) assert.equal(status(() => parseQuery(reviewListQuery, q)), 400, JSON.stringify(q));
  assert.equal(status(() => parseQuery(reportQuery, { comment_contains: "abc" })), 400);
  assert.equal(status(() => parseQuery(reportQuery, { course_id: "=1+1" })), 400);
  assert.ok(parseQuery(reportQuery, { course_id: "CS763", comment_contains: "abc" }));
});

test("V-05 scores must be leaves of the governing rubric, scored once, 0 <= score <= max_points", () => {
  const rows: CriterionRow[] = [
    { id: "a0000000-0000-4000-8000-000000000001", parent_id: null, title: "Parent", description: null, weight: 1, max_points: null, position: 0 },
    { id: "a0000000-0000-4000-8000-000000000002", parent_id: "a0000000-0000-4000-8000-000000000001", title: "Leaf", description: null, weight: 1, max_points: 10, position: 0 },
  ];
  const tree = buildCriteriaTree(rows);
  const leafId = rows[1].id;
  validateScoresAgainstRubric(tree, [{ criterion_id: leafId, score: 10 }]);
  assert.equal(status(() => validateScoresAgainstRubric(tree, [{ criterion_id: leafId, score: 11 }])), 400);
  assert.equal(status(() => validateScoresAgainstRubric(tree, [{ criterion_id: rows[0].id, score: 1 }])), 400);
  assert.equal(status(() => validateScoresAgainstRubric(tree, [{ criterion_id: UUID_A, score: 1 }])), 400);
  assert.equal(status(() => validateScoresAgainstRubric(tree, [{ criterion_id: leafId, score: 1 }, { criterion_id: leafId, score: 2 }])), 400);
  assert.equal(status(() => validateScoresAgainstRubric(tree, [{ criterion_id: leafId, score: -1 }])), 400);
});

// ---- authorization policies (B3 / V-02 / V-04 / V-06 / T-22) -----------------------

test("B3 review policy: owner, admin and faculty of the course/lab may read; others get 404", () => {
  const peerReview = { project_id: P2, reviewer_sub: AVA, reviewer_role: "student_peer" as const };
  assert.ok(canReadReview(who(AVA, "student_peer"), peerReview));
  assert.ok(canReadReview(who("x", "admin"), peerReview));
  assert.ok(canReadReview(who(RUIZ, "faculty_instructor"), peerReview)); // teaches CS763
  assert.ok(!canReadReview(who(LEE, "faculty_instructor"), peerReview)); // does not
  assert.ok(!canReadReview(who(BEN, "student_peer"), peerReview));
  assert.ok(!canReadReview(who(RUIZ, "student_peer"), peerReview)); // teaching data alone is not enough
  assert.equal(status(() => assertCanModifyReview(who(BEN, "student_peer"), peerReview)), 404);
  assert.equal(status(() => assertCanModifyReview(who(RUIZ, "faculty_instructor"), peerReview)), 403);
  assert.equal(status(() => assertCanModifyReview(who(AVA, "student_peer"), peerReview)), 0);
  assert.deepEqual(reviewListScope(who(BEN, "student_peer"), P2), { kind: "own", sub: BEN });
  assert.deepEqual(reviewListScope(who(RUIZ, "faculty_instructor"), P2), { kind: "all" });
  assert.ok(!canSeeReviewerIdentity(who(RUIZ, "faculty_instructor"), peerReview));
  assert.ok(canSeeReviewerIdentity(who("x", "admin"), peerReview));
});

test("V-03/V-06 review creation: type from token role, no self-review, faculty must teach the project", () => {
  assert.equal(authorizeReviewCreate(who(AVA, "student_peer"), P2), "student_peer");
  assert.equal(authorizeReviewCreate(who(RUIZ, "faculty_instructor"), P2), "faculty_instructor");
  assert.equal(status(() => authorizeReviewCreate(who(CHLOE, "student_peer"), P2)), 403); // member of P2
  assert.equal(status(() => authorizeReviewCreate(who(LEE, "faculty_instructor"), P2)), 403);
  assert.equal(status(() => authorizeReviewCreate(who("x", "admin"), P2)), 403);
  assert.equal(status(() => authorizeReviewCreate(who("99999999-0000-4000-8000-000000000009", "student_peer"), P2)), 403);
  assert.equal(status(() => authorizeReviewCreate(who(AVA, "student_peer", "faculty_instructor"), P2)), 403);
});

test("V-04 rubric and report policies; project summary visibility", () => {
  assert.ok(canManageRubricScope(who(RUIZ, "faculty_instructor"), "course", "CS763"));
  assert.ok(canManageRubricScope(who(RUIZ, "faculty_instructor"), "project", P2));
  assert.ok(!canManageRubricScope(who(LEE, "faculty_instructor"), "course", "CS763"));
  assert.ok(!canManageRubricScope(who(AVA, "student_peer"), "course", "CS763"));
  assert.ok(canManageRubricScope(who("x", "admin"), "lab", "lab_hci"));
  assert.equal(status(() => authorizeReport(who(AVA, "student_peer"), {})), 403);
  assert.equal(status(() => authorizeReport(who(LEE, "faculty_instructor"), { course_id: "CS763" })), 403);
  const lee = authorizeReport(who(LEE, "faculty_instructor"), {});
  assert.ok(lee(P4) && !lee(P2));
  assert.equal(status(() => assertCanReadProjectSummary(who(BEN, "student_peer"), P2)), 404);
  assert.equal(status(() => assertCanReadProjectSummary(who(CHLOE, "student_peer"), P2)), 0);
});

// ---- CSV injection (V-08) and timestamps (T-22) -----------------------------------

test("V-08 csvCell neutralises formula-leading cells", () => {
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("+SUM(A1)"), "'+SUM(A1)");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("@cmd"), "'@cmd");
  assert.equal(csvCell("\tx"), "'\tx");
  assert.equal(csvCell("\r=x"), `"'\r=x"`);
  assert.equal(csvCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
  assert.equal(csvCell("plain, text"), '"plain, text"');
  assert.equal(csvCell(82.2), "82.2");
});

test("T-22 roundToDay drops the time of day", () => {
  assert.equal(roundToDay(new Date("2026-11-30T23:59:59.123Z")).toISOString(), "2026-11-30T00:00:00.000Z");
});
