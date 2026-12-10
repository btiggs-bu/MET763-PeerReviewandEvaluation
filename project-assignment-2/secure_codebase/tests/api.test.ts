import assert from "node:assert/strict";
import { before, test } from "node:test";
import { getPool } from "../src/db";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const TOKEN_URL = process.env.TOKEN_PROVIDER_URL ?? "http://127.0.0.1:4000";
const API = `${BASE_URL}/api/v1/evaluations`;
const FACULTY = "10000000-0000-4000-8000-000000000001";
const STUDENT_AVA = "20000000-0000-4000-8000-000000000001";
const STUDENT_BEN = "20000000-0000-4000-8000-000000000002";
const STUDENT_CHLOE = "20000000-0000-4000-8000-000000000003";
const P1 = "30000000-0000-4000-8000-000000000001";

interface ApiResponse {
  status: number;
  body: Record<string, any>;
  text: string;
}

const tokens = new Map<string, string>();
let rubricId = "";
let criterionId = "";
let avaReviewId = "";
let benReviewId = "";

async function tokenFor(sub: string, role: string, alg = "RS256"): Promise<string> {
  const cacheKey = `${sub}:${role}:${alg}`;
  if (tokens.has(cacheKey)) return tokens.get(cacheKey)!;
  const response = await fetch(`${TOKEN_URL}/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sub, roles: [role], alg }),
  });
  assert.equal(response.status, 200);
  const data = await response.json() as { access_token: string };
  tokens.set(cacheKey, data.access_token);
  return data.access_token;
}

async function call(method: string, path: string, role?: string, sub = STUDENT_AVA, body?: unknown, alg = "RS256"): Promise<ApiResponse> {
  const headers: Record<string, string> = {};
  if (role) headers.authorization = `Bearer ${await tokenFor(sub, role, alg)}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${path.startsWith("http") ? "" : API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: Record<string, any> = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = {};
  }
  return { status: response.status, body: parsed, text };
}

async function waitFor(url: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch { }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Service at ${url} did not become ready`);
}

before(async () => {
  await waitFor(`${BASE_URL}/health/ready`);
  await waitFor(`${TOKEN_URL}/health`);
});

test("JWT middleware requires a token and accepts ES256 tokens", async () => {
  assert.equal((await call("GET", "/rubrics")).status, 401);
  const token = await tokenFor(STUDENT_AVA, "student", "ES256");
  const response = await fetch(`${API}/rubrics`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200);
});

test("rubric writes require faculty/admin and reject caller-supplied identity and malformed input", async () => {
  const rubric = {
    title: "Secure integration rubric",
    scope_type: "course",
    scope_id: "CS763",
    criteria: [{ title: "Overall", weight: 1, max_points: 10 }],
  };
  assert.equal((await call("POST", "/rubrics", "student", STUDENT_AVA, rubric)).status, 403);
  assert.equal((await call("POST", "/rubrics", "faculty_instructor", FACULTY, {
    ...rubric,
    created_by: STUDENT_AVA,
  })).status, 400);
  assert.equal((await call("POST", "/rubrics", "faculty_instructor", FACULTY, {
    ...rubric,
    criteria: [{ title: "Missing max points", weight: 1 }],
  })).status, 400);
  const created = await call("POST", "/rubrics", "faculty_instructor", FACULTY, rubric);
  assert.equal(created.status, 201);
  rubricId = created.body.id;
  criterionId = created.body.criteria[0].id;
  assert.equal(created.body.created_by, FACULTY);
});

test("reviews take the owner and type from verified claims and enforce project membership", async () => {
  const spoofedOwner = await call("POST", `/projects/${P1}/reviews`, "student", STUDENT_AVA, {
    reviewer_sub: STUDENT_BEN,
    scores: [{ criterion_id: criterionId, score: 8 }],
  });
  assert.equal(spoofedOwner.status, 400);
  const invalid = await call("POST", `/projects/${P1}/reviews`, "student", STUDENT_AVA, {
    comment: { nested: "not text" },
    scores: [],
  });
  assert.equal(invalid.status, 400);
  const nonMember = await call("POST", `/projects/${P1}/reviews`, "student", STUDENT_CHLOE, {
    comment: "Not a member",
    scores: [{ criterion_id: criterionId, score: 8 }],
  });
  assert.equal(nonMember.status, 403);

  const ava = await call("POST", `/projects/${P1}/reviews`, "student", STUDENT_AVA, {
    comment: "Ava's private review",
    scores: [{ criterion_id: criterionId, score: 8, feedback: "Clear work" }],
  });
  assert.equal(ava.status, 201);
  assert.equal(ava.body.reviewer_sub, STUDENT_AVA);
  assert.equal(ava.body.reviewer_role, "student_peer");
  assert.equal(ava.body.comment, "Ava's private review");
  assert.equal(ava.body.scores[0].feedback, "Clear work");
  avaReviewId = ava.body.id;

  const ben = await call("POST", `/projects/${P1}/reviews`, "student", STUDENT_BEN, {
    comment: "Ben's private review",
    scores: [{ criterion_id: criterionId, score: 9 }],
  });
  assert.equal(ben.status, 201);
  benReviewId = ben.body.id;
  const owned = await call("GET", `/projects/${P1}/reviews`, "student", STUDENT_AVA);
  assert.equal(owned.body.count, 1);
  assert.equal(owned.body.data[0].id, avaReviewId);
  assert.equal((await call("GET", `/projects/${P1}/reviews/${benReviewId}`, "student", STUDENT_AVA)).status, 404);
  assert.equal((await call("PUT", `/projects/${P1}/reviews/${benReviewId}`, "student", STUDENT_AVA, {
    comment: "Attempted unauthorized update",
  })).status, 404);
  assert.equal((await call("DELETE", `/projects/${P1}/reviews/${benReviewId}`, "student", STUDENT_AVA)).status, 404);
});

test("faculty access is scoped to taught courses and raw peer identities remain anonymous", async () => {
  const facultyList = await call("GET", `/projects/${P1}/reviews`, "faculty_instructor", FACULTY);
  assert.equal(facultyList.status, 200);
  assert.equal(facultyList.body.count, 2);
  assert.ok(facultyList.body.data.every((review: Record<string, unknown>) => review.reviewer_sub === null));
  assert.ok(facultyList.body.data.every((review: Record<string, unknown>) => typeof review.comment === "string"));
  assert.equal((await call("GET", `/projects/${P1}/reviews/${avaReviewId}`, "faculty_instructor",
    "10000000-0000-4000-8000-000000000002")).status, 404);
  assert.equal((await call("PUT", `/projects/${P1}/reviews/${avaReviewId}`, "faculty_instructor", FACULTY, {
    comment: "Faculty cannot edit another reviewer",
  })).status, 404);
  const summary = await call("GET", `/projects/${P1}/summary`, "student", STUDENT_AVA);
  assert.equal(summary.status, 200);
  assert.equal("comments" in summary.body, false);

  const report = await call("GET", "/reports?course_id=CS763&include_comments=true&format=json",
    "faculty_instructor", FACULTY);
  assert.equal(report.status, 200);
  assert.ok(report.body.comments.some((comment: Record<string, unknown>) => comment.comment === "Ava's private review"));
  assert.ok(report.body.comments.every((comment: Record<string, unknown>) => comment.reviewer === "Anonymous Peer"));
  const search = await call("GET", "/reports?course_id=CS763&include_comments=true&comment_search=Ben%27s&format=json",
    "faculty_instructor", FACULTY);
  assert.equal(search.status, 200);
  assert.deepEqual(search.body.comments.map((comment: Record<string, unknown>) => comment.comment), ["Ben's private review"]);
  assert.equal((await call("GET", "/reports?course_id=CS763", "student", STUDENT_AVA)).status, 403);
});

test("only the reviewer or admin may identify a peer reviewer, and stored feedback is encrypted", async () => {
  const adminReview = await call("GET", `/projects/${P1}/reviews/${avaReviewId}`, "admin",
    "90000000-0000-4000-8000-000000000001");
  assert.equal(adminReview.status, 200);
  assert.equal(adminReview.body.reviewer_sub, STUDENT_AVA);
  const pool = getPool(process.env.DATABASE_URL);
  const stored = await pool.query<{ comment: string; feedback: string }>(
    `SELECT r.comment, s.feedback FROM reviews r
     JOIN review_scores s ON s.review_id = r.id
     WHERE r.id = $1 AND s.criterion_id = $2`,
    [avaReviewId, criterionId],
  );
  assert.equal(stored.rows.length, 1);
  assert.match(stored.rows[0].comment, /^v1\./);
  assert.match(stored.rows[0].feedback, /^v1\./);
  assert.ok(!stored.rows[0].comment.includes("Ava's private review"));
  assert.ok(!stored.rows[0].feedback.includes("Clear work"));
});
