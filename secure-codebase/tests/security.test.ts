// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 built-in test runner + fetch + pg
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layers C1/D2/D3, findings V-01..V-12, threats
//   T-06, T-12, T-22 (verbatim in /.ai_logs/); PA3 post-measured hardening
//   (verbatim in /.ai_logs/pa3-hardening-prompt.md): task 1 /reports paging
//   negative tests (V-10); task 2 non-admin callers cannot recover peer review
//   creation order (T-22)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - npm run test:integration (PostgreSQL from docker compose up --build;
//     throwaway keys and JWKS from tests/helpers/harness.ts)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: negative / security integration tests over HTTP against the
//   real app and database. Each test fails on the PA2 behaviour and passes on
//   the hardened service. Tests run in order and share state.
// =============================================================================

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Harness, type Json, P, U } from "./helpers/harness";

let h: Harness;
const UNKNOWN = "99999999-0000-4000-8000-000000000000";
const GENERIC_401 = { error: { message: "Unauthorized" } };

const s: {
  rubric?: Json;
  leaf: Record<string, string>;
  nonLeaf?: string;
  otherRubric?: Json;
  ec544Rubric?: Json;
  avaReview?: Json;
  facultyReview?: Json;
} = { leaf: {} };

const scores = (a = 5, b = 5, c = 10) => [
  { criterion_id: s.leaf.F, score: a, feedback: "feedback-secret-F" },
  { criterion_id: s.leaf.Q, score: b },
  { criterion_id: s.leaf.P, score: c },
];

before(async () => {
  h = await Harness.start();
  const r = await h.call("POST", "/rubrics", U.RUIZ, {
    title: "CS763 security-test rubric",
    scope_type: "course",
    scope_id: "CS763",
    criteria: [
      { title: "Tech", weight: 60, subcriteria: [{ title: "F", weight: 70, max_points: 10 }, { title: "Q", weight: 30, max_points: 10 }] },
      { title: "+Presentation", weight: 40, max_points: 20 },
    ],
  });
  assert.equal(r.status, 201);
  s.rubric = r.body;
  s.nonLeaf = r.body.criteria[0].id;
  s.leaf.F = r.body.criteria[0].subcriteria[0].id;
  s.leaf.Q = r.body.criteria[0].subcriteria[1].id;
  s.leaf.P = r.body.criteria[1].id;
  const other = await h.call("POST", "/rubrics", U.LEE, { title: "CS501", scope_type: "course", scope_id: "CS501", criteria: [{ title: "X", max_points: 5 }] });
  assert.equal(other.status, 201);
  s.otherRubric = other.body;
});

after(async () => {
  await h.close();
});

// ============================ B1/B2 authentication (V-01) ============================

test("V-01 missing or malformed Authorization -> 401 generic on every business route; probes stay public", async () => {
  const routes: Array<[string, string]> = [
    ["GET", "/rubrics"],
    ["POST", "/rubrics"],
    ["GET", `/rubrics/${UNKNOWN}`],
    ["PUT", `/rubrics/${UNKNOWN}`],
    ["DELETE", `/rubrics/${UNKNOWN}`],
    ["GET", `/projects/${P.P2}/summary`],
    ["GET", `/projects/${P.P2}/reviews`],
    ["POST", `/projects/${P.P2}/reviews`],
    ["GET", `/projects/${P.P2}/reviews/${UNKNOWN}`],
    ["PUT", `/projects/${P.P2}/reviews/${UNKNOWN}`],
    ["DELETE", `/projects/${P.P2}/reviews/${UNKNOWN}`],
    ["GET", "/reports"],
  ];
  for (const [m, p] of routes) {
    const res = await h.call(m, p, null);
    assert.equal(res.status, 401, `${m} ${p}`);
    assert.deepEqual(res.body, GENERIC_401);
  }
  for (const header of ["Basic dXNlcjpwYXNz", "Bearer", "Bearer not-a-jwt", "bearer a.b", `Token ${await h.token(U.RUIZ)}`]) {
    const res = await h.call("GET", "/rubrics", `raw:${header}`);
    assert.equal(res.status, 401, header);
    assert.deepEqual(res.body, GENERIC_401);
  }
  for (const p of ["/health", "/health/ready", "/api/v1"]) {
    assert.equal((await h.call("GET", `${h.baseUrl}${p}`, null)).status, 200);
  }
});

test("B2 expired token -> 401; expiry within the 60 s skew is accepted; nbf in the future -> 401", async () => {
  const now = Math.floor(Date.now() / 1000);
  const expired = await h.sign(h.claims(U.RUIZ, { exp: now - 120 }));
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${expired}`)).status, 401);
  const inSkew = await h.sign(h.claims(U.RUIZ, { exp: now - 20 }));
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${inSkew}`)).status, 200);
  const notYet = await h.sign(h.claims(U.RUIZ, { nbf: now + 300 }));
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${notYet}`)).status, 401);
  const noExp = await h.sign(h.claims(U.RUIZ, { exp: undefined }));
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${noExp}`)).status, 401);
});

test("B2 wrong iss / wrong aud / missing iss, aud or sub -> 401; aud array containing ours -> 200", async () => {
  const cases: Array<[Record<string, unknown>, number]> = [
    [{ iss: "https://evil.example/" }, 401],
    [{ iss: undefined }, 401],
    [{ aud: "some-other-service" }, 401],
    [{ aud: undefined }, 401],
    [{ sub: undefined }, 401],
    [{ roles: "admin" }, 401],
    [{ aud: ["some-other-service", "peer-review-evaluation-gateway-test"] }, 200],
  ];
  for (const [over, expected] of cases) {
    const t = await h.sign(h.claims(U.RUIZ, over));
    const res = await h.call("GET", "/rubrics", `raw:Bearer ${t}`);
    assert.equal(res.status, expected, JSON.stringify(over));
    if (expected === 401) assert.deepEqual(res.body, GENERIC_401);
  }
});

test("B1 signature from a different key (same kid), jku and embedded jwk headers -> 401", async () => {
  const foreign = await h.sign(h.claims(U.RUIZ), { key: "rogue" });
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${foreign}`)).status, 401);
  const jku = await h.sign(h.claims(U.RUIZ), { key: "rogue", extraHeader: { jku: "http://127.0.0.1:1/evil-jwks.json" } });
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${jku}`)).status, 401);
  const embedded = await h.sign(h.claims(U.RUIZ), { key: "rogue", extraHeader: { jwk: await h.roguePublicJwk() } });
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${embedded}`)).status, 401);
  const noKid = await h.sign(h.claims(U.RUIZ), { kid: null });
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${noKid}`)).status, 401);
  const es = await h.sign(h.claims(U.RUIZ), { alg: "ES256" });
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${es}`)).status, 200);
});

test('B1 alg "none" -> 401', async () => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  for (const alg of ["none", "None", "NONE"]) {
    const t = `${b64({ alg, typ: "JWT", kid: "rs-1" })}.${b64(h.claims(U.ADMIN))}.`;
    assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${t}`)).status, 401, alg);
  }
});

test("B1 HS256 signed with the RSA public key as the HMAC secret -> 401", async () => {
  const { SignJWT } = await import("jose");
  const secret = new TextEncoder().encode(await h.trustedPublicPem());
  const t = await new SignJWT(h.claims(U.ADMIN)).setProtectedHeader({ alg: "HS256", kid: "rs-1" }).sign(secret);
  assert.equal((await h.call("GET", "/rubrics", `raw:Bearer ${t}`)).status, 401);
});

// ============================ V-04 rubric management ============================

test("V-04 lower-privilege roles cannot create, update or delete rubrics (403)", async () => {
  const body = { title: "Sneaky", scope_type: "course", scope_id: "CS763", criteria: [{ title: "A", max_points: 1 }] };
  assert.equal((await h.call("POST", "/rubrics", U.AVA, body)).status, 403);
  assert.equal((await h.call("POST", "/rubrics", U.LEE, body)).status, 403); // faculty, not of CS763
  assert.equal((await h.call("POST", "/rubrics", U.LEE, { ...body, scope_type: "project", scope_id: P.P2 })).status, 403);
  assert.equal((await h.call("PUT", `/rubrics/${s.rubric!.id}`, U.AVA, { title: "x" })).status, 403);
  assert.equal((await h.call("PUT", `/rubrics/${s.rubric!.id}`, U.LEE, { title: "x" })).status, 403);
  assert.equal((await h.call("DELETE", `/rubrics/${s.rubric!.id}`, U.BEN)).status, 403);
  assert.equal((await h.call("DELETE", `/rubrics/${s.rubric!.id}`, U.LEE)).status, 403);
  // Moving a rubric into a scope you do not teach is also refused.
  assert.equal((await h.call("PUT", `/rubrics/${s.otherRubric!.id}`, U.LEE, { scope_type: "course", scope_id: "CS763" })).status, 403);
  const still = await h.call("GET", `/rubrics/${s.rubric!.id}`, U.AVA);
  assert.equal(still.status, 200);
  assert.equal(still.body.title, "CS763 security-test rubric");
  // admin may do everything
  const adminCreate = await h.call("POST", "/rubrics", U.ADMIN, { ...body, scope_type: "lab", scope_id: "lab_hci", title: "Admin lab rubric" });
  assert.equal(adminCreate.status, 201);
  assert.equal(adminCreate.body.created_by, U.ADMIN);
  assert.equal((await h.call("DELETE", `/rubrics/${adminCreate.body.id}`, U.ADMIN)).status, 204);
});

test("V-03 created_by / reviewer_id / reviewer_role in a body -> 400 (identity only from the token)", async () => {
  const body = { title: "R", scope_type: "course", scope_id: "CS763", criteria: [{ title: "A", max_points: 1 }], created_by: U.LEE };
  const res = await h.call("POST", "/rubrics", U.RUIZ, body);
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /created_by/);
  for (const extra of [{ reviewer_id: U.RUIZ }, { reviewer_role: "faculty_instructor" }, { reviewer_sub: U.RUIZ }]) {
    const r = await h.call("POST", `/projects/${P.P2}/reviews`, U.AVA, { scores: scores(), ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra));
  }
  const q = await h.call("GET", `/projects/${P.P2}/reviews?reviewer_sub=${U.AVA}`, U.BEN);
  assert.equal(q.status, 400);
});

// ============================ reviews: creation rules ============================

test("V-03 review type comes from the token role; reviewer is the token sub", async () => {
  const res = await h.call("POST", `/projects/${P.P2}/reviews`, U.AVA, { comment: "Top-secret peer comment", scores: scores() });
  assert.equal(res.status, 201);
  assert.equal(res.body.reviewer_role, "student_peer");
  assert.equal(res.body.reviewer_id, null);
  assert.equal(res.body.comment, "Top-secret peer comment");
  s.avaReview = res.body;
  const fac = await h.call("POST", `/projects/${P.P2}/reviews`, U.RUIZ, { comment: "Faculty view", scores: scores(9, 8, 15) });
  assert.equal(fac.status, 201);
  assert.equal(fac.body.reviewer_role, "faculty_instructor");
  assert.equal(fac.body.reviewer_id, U.RUIZ);
  s.facultyReview = fac.body;
});

test("V-06 one review per reviewer per project (409) and no self-review by project members (403)", async () => {
  const again = await h.call("POST", `/projects/${P.P2}/reviews`, U.AVA, { scores: scores() });
  assert.equal(again.status, 409);
  const self = await h.call("POST", `/projects/${P.P2}/reviews`, U.CHLOE, { scores: scores() }); // Chloe is in P2
  assert.equal(self.status, 403);
  const notTeaching = await h.call("POST", `/projects/${P.P2}/reviews`, U.LEE, { scores: scores() });
  assert.equal(notTeaching.status, 403);
  const admin = await h.call("POST", `/projects/${P.P2}/reviews`, U.ADMIN, { scores: scores() });
  assert.equal(admin.status, 403);
  const count = await h.adminPool.query("SELECT count(*)::int AS n FROM reviews WHERE project_id = $1 AND reviewer_sub = $2", [P.P2, U.AVA]);
  assert.equal(count.rows[0].n, 1);
});

// ============================ B3 row-level authorization (V-02) ============================

test("V-02 another student cannot read, update or delete someone else's review (404)", async () => {
  const path = `/projects/${P.P2}/reviews/${s.avaReview!.id}`;
  assert.equal((await h.call("GET", path, U.BEN)).status, 404);
  assert.equal((await h.call("PUT", path, U.BEN, { comment: "hijacked" })).status, 404);
  assert.equal((await h.call("DELETE", path, U.BEN)).status, 404);
  assert.equal((await h.call("GET", path, U.LEE)).status, 404); // faculty of another course
  const mine = await h.call("GET", path, U.AVA);
  assert.equal(mine.status, 200);
  assert.equal(mine.body.comment, "Top-secret peer comment");
});

test("V-02 faculty of the course reads all reviews but may not update or delete another reviewer's (403)", async () => {
  const path = `/projects/${P.P2}/reviews/${s.avaReview!.id}`;
  const read = await h.call("GET", path, U.RUIZ);
  assert.equal(read.status, 200);
  assert.equal(read.body.comment, "Top-secret peer comment");
  assert.equal((await h.call("PUT", path, U.RUIZ, { comment: "edited by faculty" })).status, 403);
  assert.equal((await h.call("DELETE", path, U.RUIZ)).status, 403);
  // Students cannot update a faculty review they cannot read.
  assert.equal((await h.call("PUT", `/projects/${P.P2}/reviews/${s.facultyReview!.id}`, U.AVA, { comment: "x" })).status, 404);
  const unchanged = await h.call("GET", path, U.AVA);
  assert.equal(unchanged.body.comment, "Top-secret peer comment");
});

test("V-02 lists return only readable records: a student sees only their own reviews", async () => {
  const ben = await h.call("GET", `/projects/${P.P2}/reviews`, U.BEN);
  assert.equal(ben.status, 200);
  assert.equal(ben.body.count, 0);
  const ava = await h.call("GET", `/projects/${P.P2}/reviews`, U.AVA);
  assert.deepEqual(ava.body.data.map((r: Json) => r.id), [s.avaReview!.id]);
  const lee = await h.call("GET", `/projects/${P.P2}/reviews`, U.LEE);
  assert.equal(lee.body.count, 0);
  const ruiz = await h.call("GET", `/projects/${P.P2}/reviews`, U.RUIZ);
  assert.equal(ruiz.body.count, 2);
  const admin = await h.call("GET", `/projects/${P.P2}/reviews`, U.ADMIN);
  assert.equal(admin.body.count, 2);
});

test("V-02 admin may update and delete any review", async () => {
  const create = await h.call("POST", `/projects/${P.P3}/reviews`, U.EMMA, { scores: scores() });
  assert.equal(create.status, 201);
  const path = `/projects/${P.P3}/reviews/${create.body.id}`;
  const upd = await h.call("PUT", path, U.ADMIN, { comment: "moderated" });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.reviewer_id, U.EMMA); // admin sees the peer reviewer
  assert.equal((await h.call("DELETE", path, U.ADMIN)).status, 204);
});

// ============================ T-22 de-anonymization ============================

test("T-22 reviewer_sub of a student_peer review is never returned except to admin; timestamps rounded to the day", async () => {
  const sources = [
    await h.call("GET", `/projects/${P.P2}/reviews`, U.RUIZ),
    await h.call("GET", `/projects/${P.P2}/reviews/${s.avaReview!.id}`, U.RUIZ),
    await h.call("GET", `/projects/${P.P2}/summary`, U.RUIZ),
    await h.call("GET", `/projects/${P.P2}/summary`, U.CHLOE),
    await h.call("GET", "/reports?course_id=CS763&include_comments=true&format=json", U.RUIZ),
    await h.call("GET", "/reports?course_id=CS763&include_comments=true", U.RUIZ),
  ];
  for (const r of sources) {
    assert.equal(r.status, 200);
    assert.ok(!r.text.includes(U.AVA), "peer reviewer identity leaked");
  }
  const peer = sources[1].body;
  assert.match(peer.created_at, /T00:00:00\.000Z$/);
  assert.match(peer.updated_at, /T00:00:00\.000Z$/);
  const comments = sources[4].body.comments.filter((c: Json) => c.reviewer_role === "student_peer");
  assert.ok(comments.length > 0 && comments.every((c: Json) => c.created_at.endsWith("T00:00:00.000Z")));
  const admin = await h.call("GET", `/projects/${P.P2}/reviews/${s.avaReview!.id}`, U.ADMIN);
  assert.equal(admin.body.reviewer_id, U.AVA);
});

test("T-22 summary omits the peer block until 3 peer reviews exist; only members, course faculty and admin may read it", async () => {
  const one = await h.call("GET", `/projects/${P.P2}/summary`, U.CHLOE);
  assert.equal(one.status, 200);
  assert.equal(one.body.peer_reviews, null);
  assert.equal(one.body.composite_score, one.body.faculty_evaluations.mean_score);
  assert.equal((await h.call("GET", `/projects/${P.P2}/summary`, U.BEN)).status, 404); // not a member
  assert.equal((await h.call("GET", `/projects/${P.P2}/summary`, U.LEE)).status, 404);
  for (const u of [U.BEN, U.DIEGO]) {
    assert.equal((await h.call("POST", `/projects/${P.P2}/reviews`, u, { scores: scores(10, 10, 20) })).status, 201);
  }
  const three = await h.call("GET", `/projects/${P.P2}/summary`, U.CHLOE);
  assert.equal(three.body.peer_reviews.review_count, 3);
  assert.notEqual(three.body.composite_score, null);
});

test("T-22 non-admin callers cannot recover the creation order of peer reviews (list, ?sort=created_at, report comments)", async () => {
  const crit = s.otherRubric!.criteria[0].id;
  const peers = [U.AVA, U.BEN, U.CHLOE, U.DIEGO, U.EMMA]; // submitted in exactly this order
  const ids: string[] = [];
  for (const u of peers) {
    const r = await h.call("POST", `/projects/${P.P5}/reviews`, u, { comment: "same comment", scores: [{ criterion_id: crit, score: 3 }] });
    assert.equal(r.status, 201, r.text);
    ids.push(r.body.id);
  }
  // Pin a known submission order inside one UTC day: order[i] at 08:00 + i minutes.
  const pin = async (order: string[]) => {
    for (const [i, id] of order.entries()) {
      const t = new Date(Date.UTC(2026, 10, 20, 8, i));
      await h.adminPool.query("UPDATE reviews SET created_at = $2, updated_at = $2 WHERE id = $1", [id, t]);
    }
  };
  const list = (q: string, who: string) => h.call("GET", `/projects/${P.P5}/reviews${q}`, who);
  const nonAdminViews = async () => {
    const out: Record<string, string[]> = {};
    for (const [name, q] of [["default", ""], ["asc", "?sort=created_at&order=asc"], ["desc", "?sort=created_at&order=desc"]]) {
      const r = await list(q, U.LEE); // faculty of CS501: sees every review of P5
      assert.equal(r.status, 200);
      for (const rev of r.body.data) {
        assert.equal(rev.reviewer_id, null);
        assert.equal(rev.reviewer_display, "Anonymous Peer");
        assert.equal(rev.created_at, "2026-11-20T00:00:00.000Z");
      }
      out[name] = r.body.data.map((x: Json) => x.id);
    }
    const rep = await h.call("GET", `/reports?project_id=${P.P5}&include_comments=true&format=json`, U.LEE);
    assert.equal(rep.status, 200);
    out.report = rep.body.comments.map((c: Json) => c.review_id);
    for (const r of [rep, await h.call("GET", `/projects/${P.P5}/summary`, U.FARAH)]) {
      for (const u of peers) assert.ok(!r.text.includes(u), "peer reviewer identity leaked");
    }
    return out;
  };

  await pin(ids); // A: submitted ids[0], ids[1], ...
  const a = await nonAdminViews();
  const adminA = (await list("?sort=created_at", U.ADMIN)).body.data.map((x: Json) => x.id);
  await pin([...ids].reverse()); // B: the opposite submission order
  const b = await nonAdminViews();
  const adminB = (await list("?sort=created_at", U.ADMIN)).body.data.map((x: Json) => x.id);

  // Sanity: the stored data does encode the order (admin sees it change).
  assert.deepEqual(adminA, ids);
  assert.deepEqual(adminB, [...ids].reverse());
  // Non-admin output is identical under both orders, and is just the id order.
  const byId = [...ids].sort();
  assert.deepEqual(a, b);
  for (const view of Object.values(a)) assert.deepEqual(view, byId);
  // The peer block is shown now that there are >= 3 peer reviews (rule kept).
  const sum = await h.call("GET", `/projects/${P.P5}/summary`, U.FARAH);
  assert.equal(sum.body.peer_reviews.review_count, peers.length);
});

// ============================ B5 validation (V-05, V-09, V-10) ============================

test("V-05 scores must be finite, 0 <= score <= max_points, leaves of the governing rubric, each scored once", async () => {
  const post = (body: unknown) => h.call("POST", `/projects/${P.P3}/reviews`, U.FARAH, body);
  const cases: unknown[] = [
    { scores: [{ criterion_id: s.leaf.F, score: 11 }] }, // > max_points 10
    { scores: [{ criterion_id: s.leaf.F, score: -1 }] },
    { scores: [{ criterion_id: s.leaf.F, score: "10" }] },
    { scores: [{ criterion_id: s.nonLeaf, score: 1 }] }, // parent criterion
    { scores: [{ criterion_id: s.otherRubric!.criteria[0].id, score: 1 }] }, // other rubric
    { scores: [{ criterion_id: s.leaf.F, score: 1 }, { criterion_id: s.leaf.F, score: 2 }] },
    { scores: [{ criterion_id: "not-a-uuid", score: 1 }] },
    { scores: "all of them" },
    { comment: "x".repeat(5001), scores: [] },
    { scores: [], colour: "blue" },
  ];
  for (const body of cases) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    assert.ok(typeof res.body.error.message === "string");
  }
  const inf = await h.call("POST", `/projects/${P.P3}/reviews`, U.FARAH, undefined, {
    rawBody: `{"scores":[{"criterion_id":"${s.leaf.F}","score":1e400}]}`,
  });
  assert.equal(inf.status, 400);
  const none = await h.adminPool.query("SELECT count(*)::int AS n FROM reviews WHERE reviewer_sub = $1", [U.FARAH]);
  assert.equal(none.rows[0].n, 0);
});

test("V-05/V-10 rubric numbers and nesting: weights > 0, max_points > 0, depth <= 5, bounded size", async () => {
  const base = { title: "R", scope_type: "course", scope_id: "CS763" };
  const bad = [
    [{ title: "A", weight: 0, max_points: 1 }],
    [{ title: "A", weight: -1, max_points: 1 }],
    [{ title: "A", max_points: 0 }],
    [{ title: "A" }],
    [{ title: "A", weight: "heavy", max_points: 1 }],
  ];
  for (const criteria of bad) assert.equal((await h.call("POST", "/rubrics", U.RUIZ, { ...base, criteria })).status, 400);
  let nested: Json = { title: "leaf", max_points: 1 };
  for (let i = 0; i < 5; i++) nested = { title: `lvl${i}`, subcriteria: [nested] };
  assert.equal((await h.call("POST", "/rubrics", U.RUIZ, { ...base, criteria: [nested] })).status, 400);
  // ~3000 levels of nesting: 400 (not a 500 / stack overflow).
  let deep = '{"title":"leaf","max_points":1}';
  for (let i = 0; i < 3000; i++) deep = `{"title":"n","subcriteria":[${deep}]}`;
  const deepRes = await h.call("POST", "/rubrics", U.RUIZ, undefined, { rawBody: `{"title":"R","scope_type":"course","scope_id":"CS763","criteria":[${deep}]}` });
  assert.equal(deepRes.status, 400);
  const scope = await h.call("POST", "/rubrics", U.ADMIN, { ...base, scope_id: "NOPE999", criteria: [{ title: "A", max_points: 1 }] });
  assert.equal(scope.status, 400);
});

test("V-10 JSON body limit is 100kb (413) and lists are paginated/bounded", async () => {
  const big = await h.call("POST", `/projects/${P.P3}/reviews`, U.FARAH, { comment: "x".repeat(120_000), scores: [] });
  assert.equal(big.status, 413);
  for (const q of ["limit=0", "limit=101", "offset=-1", "offset=10001", "limit=abc", "limit=1&limit=2"]) {
    assert.equal((await h.call("GET", `/rubrics?${q}`, U.RUIZ)).status, 400, q);
  }
  const page = await h.call("GET", "/rubrics?limit=1&offset=0", U.RUIZ);
  assert.equal(page.status, 200);
  assert.equal(page.body.count, 1);
  const page2 = await h.call("GET", "/rubrics?limit=1&offset=1", U.RUIZ);
  assert.notEqual(page2.body.data[0].id, page.body.data[0].id);
});

test("V-10 /reports is paged: limit default 20, max 100, offset >= 0, bad values -> 400, JSON and CSV bounded alike", async () => {
  const bad = ["limit=0", "limit=101", "limit=-1", "limit=1.5", "limit=abc", "limit=", "offset=-1", "offset=abc", "offset=1e3", "offset=10001", "limit=1&limit=2", "offset=0&offset=1"];
  for (const q of bad) {
    for (const fmt of ["&format=json", ""]) {
      const r = await h.call("GET", `/reports?${q}${fmt}`, U.ADMIN);
      assert.equal(r.status, 400, `${q}${fmt}`);
      assert.doesNotMatch(r.text, /stack|at .*\.js/);
    }
  }
  const all = await h.call("GET", "/reports?format=json", U.ADMIN);
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.paging, { limit: 20, offset: 0, total: 7, returned: 7, has_more: false, next_offset: null });
  assert.equal(all.body.project_count, 7);
  assert.equal((await h.call("GET", "/reports?limit=100&format=json", U.ADMIN)).body.paging.limit, 100);

  // Walk the pages: disjoint, in the requested order, together the full set.
  const seen: string[] = [];
  for (let offset = 0, n = 0; offset !== null && n < 10; n++) {
    const r = await h.call("GET", `/reports?limit=3&offset=${offset}&format=json`, U.ADMIN);
    assert.equal(r.status, 200);
    assert.ok(r.body.projects.length <= 3);
    assert.equal(r.body.paging.returned, r.body.projects.length);
    seen.push(...r.body.projects.map((p: Json) => p.project_id));
    offset = r.body.paging.next_offset;
  }
  assert.deepEqual(seen, all.body.projects.map((p: Json) => p.project_id));
  const past = await h.call("GET", "/reports?offset=100&format=json", U.ADMIN);
  assert.equal(past.status, 200);
  assert.deepEqual(past.body.projects, []);
  assert.equal(past.body.paging.has_more, false);

  // Comments are limited to the projects on the page.
  const one = await h.call("GET", "/reports?course_id=CS763&limit=1&include_comments=true&format=json", U.RUIZ);
  assert.equal(one.body.projects.length, 1);
  assert.ok(one.body.comments.every((c: Json) => c.project_id === one.body.projects[0].project_id));

  // CSV: same bound, paging recorded in a header line.
  const csv = await h.call("GET", "/reports?limit=2&offset=1", U.ADMIN);
  assert.equal(csv.status, 200);
  assert.match(csv.text, /^# paging,limit,2,offset,1,total,7,returned,2,next_offset,3$/m);
  const summary = csv.text.split("[PROJECT SUMMARY]\n")[1].split("\n\n")[0].split("\n");
  assert.equal(summary.length, 1 + 2); // header + 2 project rows
});

test("V-09 malformed input never returns DB/runtime errors or stack traces", async () => {
  const probes = [
    await h.call("GET", `/projects/not-a-uuid/reviews`, U.RUIZ),
    await h.call("GET", `/projects/${P.P2}/reviews/1' OR '1'='1`, U.RUIZ),
    await h.call("GET", `/rubrics/abc`, U.RUIZ),
    await h.call("GET", `/projects/${P.P2}/reviews?min_score=abc`, U.RUIZ),
    await h.call("GET", `/reports?course_id=CS763&sort=__proto__`, U.RUIZ),
    await h.call("POST", "/rubrics", U.RUIZ, undefined, { rawBody: '{"title": "unterminated' }),
    await h.call("POST", "/rubrics", U.RUIZ, undefined, { rawBody: "[1,2,3]" }),
    await h.call("DELETE", `/rubrics/${UNKNOWN}`, U.RUIZ, { surprise: true }),
  ];
  for (const r of probes) {
    assert.equal(r.status, 400, r.text);
    assert.doesNotMatch(r.text, /invalid input syntax|SyntaxError|at .*\.js|\bpg\b|relation|column|stack/i);
  }
  const unknownProject = await h.call("GET", `/projects/${UNKNOWN}/reviews`, U.RUIZ);
  assert.equal(unknownProject.status, 404);
});

// ============================ B4 / V-12 encryption at rest ============================

test("V-12 comment and feedback are stored as AES-256-GCM ciphertext and returned decrypted to authorized callers", async () => {
  const row = await h.adminPool.query("SELECT comment FROM reviews WHERE id = $1", [s.avaReview!.id]);
  const stored: string = row.rows[0].comment;
  assert.match(stored, /^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/=]+$/);
  assert.ok(!stored.includes("Top-secret"));
  const fb = await h.adminPool.query("SELECT feedback FROM review_scores WHERE review_id = $1 AND feedback IS NOT NULL", [s.avaReview!.id]);
  assert.equal(fb.rows.length, 1);
  assert.match(fb.rows[0].feedback, /^v1:/);
  assert.ok(!fb.rows[0].feedback.includes("feedback-secret"));
  const api = await h.call("GET", `/projects/${P.P2}/reviews/${s.avaReview!.id}`, U.AVA);
  assert.equal(api.body.comment, "Top-secret peer comment");
  assert.equal(api.body.scores.find((x: Json) => x.feedback !== null).feedback, "feedback-secret-F");
  // A ciphertext copied onto another review does not decrypt (AAD binds it to its row).
  const nonce1 = stored.split(":")[1];
  const fac = await h.adminPool.query("SELECT comment FROM reviews WHERE id = $1", [s.facultyReview!.id]);
  assert.notEqual(fac.rows[0].comment.split(":")[1], nonce1);
});

test("B4 comment keyword search: faculty only, inside a project/course/lab filter, decrypted after authorization", async () => {
  const hit = await h.call("GET", "/reports?course_id=CS763&comment_contains=top-secret&format=json", U.RUIZ);
  assert.equal(hit.status, 200);
  assert.deepEqual(hit.body.comments.map((c: Json) => c.review_id), [s.avaReview!.id]);
  const miss = await h.call("GET", "/reports?course_id=CS763&comment_contains=nothing-matches&format=json", U.RUIZ);
  assert.equal(miss.body.comments.length, 0);
  assert.equal((await h.call("GET", "/reports?comment_contains=top-secret&format=json", U.RUIZ)).status, 400);
  assert.equal((await h.call("GET", "/reports?course_id=CS763&comment_contains=top-secret", U.AVA)).status, 403);
  assert.equal((await h.call("GET", "/reports?course_id=CS763&comment_contains=top-secret", U.LEE)).status, 403);
});

// ============================ V-04 reports ============================

test("V-04 reports: students 403, faculty only for their own courses/labs, admin everything", async () => {
  assert.equal((await h.call("GET", "/reports?course_id=CS763", U.AVA)).status, 403);
  assert.equal((await h.call("GET", "/reports", U.AVA)).status, 403);
  assert.equal((await h.call("GET", "/reports?course_id=CS763", U.LEE)).status, 403);
  assert.equal((await h.call("GET", `/reports?project_id=${P.P2}`, U.LEE)).status, 403);
  const lee = await h.call("GET", "/reports?format=json", U.LEE);
  assert.equal(lee.status, 200);
  const ids = lee.body.projects.map((p: Json) => p.project_id);
  assert.ok(ids.includes(P.P4) && ids.includes(P.P5));
  assert.ok(!ids.includes(P.P2) && !ids.includes(P.P7));
  const admin = await h.call("GET", "/reports?format=json", U.ADMIN);
  assert.equal(admin.body.project_count, 7);
});

// ============================ V-08 CSV formula injection ============================

test("V-08 CSV export prefixes cells that start with = + - @ TAB CR", async () => {
  const r = await h.call("POST", `/projects/${P.P3}/reviews`, U.RUIZ, { comment: "=HYPERLINK(\"http://evil\",\"x\")", scores: scores() });
  assert.equal(r.status, 201);
  const csv = await h.call("GET", "/reports?course_id=CS763&include_comments=true", U.RUIZ);
  assert.equal(csv.status, 200);
  assert.ok(csv.text.includes(`"'=HYPERLINK(""http://evil"",""x"")"`));
  assert.ok(csv.text.includes(",'+Presentation,"));
  assert.ok(!/(^|,)"?[=+@]/m.test(csv.text.replace(/^#.*$/gm, "")), "unescaped formula cell");
});

// ============================ T-06 audit trail ============================

test("T-06 every rubric and review create/update/delete writes an audit row with the token sub", async () => {
  const create = await h.call("POST", `/projects/${P.P3}/reviews`, U.FARAH, { scores: scores() });
  assert.equal(create.status, 201);
  const id = create.body.id;
  assert.equal((await h.call("PUT", `/projects/${P.P3}/reviews/${id}`, U.FARAH, { comment: "edit" })).status, 200);
  assert.equal((await h.call("DELETE", `/projects/${P.P3}/reviews/${id}`, U.FARAH)).status, 204);
  const rows = await h.appPool.query("SELECT actor_sub, action, object_type FROM audit_log WHERE object_id = $1 ORDER BY id", [id]);
  assert.deepEqual(rows.rows, [
    { actor_sub: U.FARAH, action: "create", object_type: "review" },
    { actor_sub: U.FARAH, action: "update", object_type: "review" },
    { actor_sub: U.FARAH, action: "delete", object_type: "review" },
  ]);
  const rubricRows = await h.appPool.query("SELECT actor_sub, action FROM audit_log WHERE object_id = $1", [s.rubric!.id]);
  assert.deepEqual(rubricRows.rows, [{ actor_sub: U.RUIZ, action: "create" }]);
  // A refused write leaves no audit row.
  const before = await h.appPool.query("SELECT count(*)::int AS n FROM audit_log");
  await h.call("PUT", `/rubrics/${s.rubric!.id}`, U.LEE, { title: "x" });
  const afterRows = await h.appPool.query("SELECT count(*)::int AS n FROM audit_log");
  assert.equal(afterRows.rows[0].n, before.rows[0].n);
});

test("T-06/V-11 the app's DB role may only INSERT and SELECT audit_log, cannot run DDL and is not a superuser", async () => {
  const code = async (sql: string) => {
    try {
      await h.appPool.query(sql);
      return "ok";
    } catch (err) {
      return (err as { code?: string }).code;
    }
  };
  assert.equal(await code("UPDATE audit_log SET action = 'create'"), "42501");
  assert.equal(await code("DELETE FROM audit_log"), "42501");
  assert.equal(await code("TRUNCATE audit_log"), "42501");
  assert.equal(await code("CREATE TABLE pwned (id int)"), "42501");
  assert.equal(await code("DROP TABLE reviews"), "42501");
  assert.equal(await code("ALTER TABLE reviews ADD COLUMN x int"), "42501");
  assert.equal(await code("INSERT INTO users (id, name, email, role) VALUES (gen_random_uuid(), 'x', 'x@x', 'student_peer')"), "42501");
  const su = await h.appPool.query("SELECT rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = current_user");
  assert.deepEqual(su.rows[0], { rolsuper: false, rolcreatedb: false, rolcreaterole: false });
});

test("T-06 request log lines are structured and contain no bodies, comments, query strings or tokens", async () => {
  const token = await h.token(U.RUIZ);
  h.logs.length = 0;
  await h.call("GET", "/reports?course_id=CS763&comment_contains=top-secret&format=json", U.RUIZ);
  await h.call("PUT", `/projects/${P.P2}/reviews/${s.facultyReview!.id}`, U.RUIZ, { comment: "very-private-comment-text" });
  assert.ok(h.logs.length >= 2);
  for (const line of h.logs) {
    const entry = JSON.parse(line);
    assert.ok(entry.method && entry.path && entry.status && entry.request_id);
    assert.ok(!line.includes(token) && !line.includes("Bearer"));
    assert.ok(!line.includes("very-private") && !line.includes("top-secret") && !line.includes("?"));
  }
  assert.ok(h.logs.some((l) => JSON.parse(l).sub === U.RUIZ));
});

// ============================ V-07 locking ============================

test("V-07 rubric in-use check runs inside the write transaction (blocks on an in-flight review and then refuses)", async () => {
  const created = await h.call("POST", "/rubrics", U.NAIR, { title: "EC544", scope_type: "course", scope_id: "EC544", criteria: [{ title: "Demo", max_points: 10 }] });
  assert.equal(created.status, 201);
  s.ec544Rubric = created.body;
  const client = await h.adminPool.connect();
  try {
    // Simulate a review transaction that has locked the governing rubric FOR SHARE.
    await client.query("BEGIN");
    await client.query("SELECT id FROM rubrics WHERE id = $1 FOR SHARE", [created.body.id]);
    let settled = false;
    const put = h.call("PUT", `/rubrics/${created.body.id}`, U.NAIR, { title: "EC544 v2" }).then((r) => {
      settled = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(settled, false, "rubric update did not wait for the in-flight review");
    await client.query(
      `INSERT INTO reviews (id, project_id, rubric_id, reviewer_sub, reviewer_role, total_score, grade_points, letter_grade)
       VALUES (gen_random_uuid(), $1, $2, $3, 'student_peer', 0, 0, 'F')`,
      [P.P7, created.body.id, U.AVA],
    );
    await client.query("COMMIT");
    const res = await put;
    assert.equal(res.status, 409);
  } finally {
    client.release();
  }
});

test("V-07 concurrent review submission and rubric edit never both succeed against different rubric versions", async () => {
  const created = await h.call("POST", "/rubrics", U.RUIZ, { title: "P1 race", scope_type: "project", scope_id: P.P1, criteria: [{ title: "Old", max_points: 10 }] });
  assert.equal(created.status, 201);
  const oldLeaf = created.body.criteria[0].id;
  const [review, edit] = await Promise.all([
    h.call("POST", `/projects/${P.P1}/reviews`, U.DIEGO, { scores: [{ criterion_id: oldLeaf, score: 7 }] }),
    h.call("PUT", `/rubrics/${created.body.id}`, U.RUIZ, { criteria: [{ title: "New", max_points: 10 }] }),
  ]);
  assert.ok(!(review.status === 201 && edit.status === 200), `both succeeded: ${review.status}/${edit.status}`);
  assert.ok([201, 400].includes(review.status) && [200, 409].includes(edit.status));
});

// ============================ T-12 rate limiting ============================

test("T-12 per-user rate limit on write routes and /reports returns 429 (limit lowered for this test)", async () => {
  const base = await h.startApp({ RATE_LIMIT_WRITE_MAX: "2", RATE_LIMIT_REPORTS_MAX: "1" });
  const bad = { title: "" }; // invalid on purpose: no side effects
  const statuses: number[] = [];
  for (let i = 0; i < 3; i++) statuses.push((await h.call("POST", "/rubrics", U.RUIZ, bad, { base })).status);
  assert.deepEqual(statuses, [400, 400, 429]);
  const limited = await h.call("PUT", `/rubrics/${UNKNOWN}`, U.RUIZ, bad, { base });
  assert.equal(limited.status, 429);
  assert.deepEqual(limited.body, { error: { message: "Too many requests" } });
  // Per user: another caller is unaffected; reads are not write-limited.
  assert.equal((await h.call("POST", "/rubrics", U.LEE, bad, { base })).status, 400);
  assert.equal((await h.call("GET", "/rubrics", U.RUIZ, undefined, { base })).status, 200);
  assert.equal((await h.call("GET", "/reports?format=json", U.RUIZ, undefined, { base })).status, 200);
  assert.equal((await h.call("GET", "/reports?format=json", U.RUIZ, undefined, { base })).status, 429);
});
