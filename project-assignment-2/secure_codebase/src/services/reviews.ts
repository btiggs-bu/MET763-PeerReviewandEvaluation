// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/api.test.ts

import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { Caller } from "../auth";
import { canReadPeerIdentity, canReadReview, isProjectMember, projectContext, teachesProject } from "../authorization";
import { type Db, query, withTransaction } from "../db";
import { decryptField, encryptField } from "../encryption";
import { conflict, HttpError, notFound } from "../errors";
import { governingRubricId, loadCriteriaTree } from "./rubrics";
import { computeTotalScore, leafCriteria, toGrade } from "./scoring";

export type ReviewerRole = "faculty_instructor" | "student_peer";

export interface ScoreInput {
  criterion_id: string;
  score: number;
  feedback?: string;
}

export interface ReviewInput {
  comment?: string;
  scores: ScoreInput[];
}

interface ReviewRow {
  id: string;
  project_id: string;
  rubric_id: string;
  reviewer_sub: string;
  reviewer_role: ReviewerRole;
  comment: string | null;
  total_score: number;
  grade_points: number;
  letter_grade: string;
  created_at: Date;
  updated_at: Date;
}

export interface Review {
  id: string;
  project_id: string;
  rubric_id: string;
  reviewer_sub: string | null;
  reviewer_display: string;
  reviewer_role: ReviewerRole;
  comment: string | null;
  total_score: number;
  grade_points: number;
  letter_grade: string;
  scores: Array<{ criterion_id: string; score: number; feedback: string | null }>;
  created_at: Date;
  updated_at: Date;
}

async function loadScores(db: Db, reviewIds: string[]) {
  const map = new Map<string, Review["scores"]>();
  if (reviewIds.length === 0) return map;
  const result = await query<{ review_id: string; criterion_id: string; score: number; feedback: string | null }>(
    db,
    "SELECT review_id, criterion_id, score, feedback FROM review_scores WHERE review_id = ANY($1::uuid[])",
    [reviewIds],
  );
  for (const row of result.rows) {
    const list = map.get(row.review_id) ?? [];
    list.push({ criterion_id: row.criterion_id, score: Number(row.score), feedback: decryptField(row.feedback) });
    map.set(row.review_id, list);
  }
  return map;
}

export async function assertProjectExists(db: Db, projectId: string): Promise<void> {
  const result = await query(db, "SELECT 1 FROM projects WHERE id::text = $1", [projectId]);
  if (result.rows.length === 0) throw notFound("Project");
}

async function scoreReview(db: Db, rubricId: string, scores: ScoreInput[]) {
  const tree = await loadCriteriaTree(db, rubricId);
  const leaves = leafCriteria(tree);
  const expected = new Map(leaves.map((leaf) => [leaf.id, leaf]));
  if (scores.length !== leaves.length || scores.some((score) => !expected.has(score.criterion_id))) {
    throw new HttpError(400, "A score is required for every leaf criterion and no other criterion");
  }
  for (const score of scores) {
    const maxPoints = expected.get(score.criterion_id)!.max_points;
    if (maxPoints === null || score.score > maxPoints) throw new HttpError(400, "Score exceeds criterion maximum");
  }
  const scoreMap = new Map(scores.map((score) => [score.criterion_id, score.score]));
  const total = computeTotalScore(tree, scoreMap);
  return { total, grade: toGrade(total) };
}

async function present(db: Db, row: ReviewRow & { reviewer_name: string }, caller: Caller): Promise<Review> {
  if (!canReadReview(caller, row.reviewer_sub, row.project_id)) throw notFound("Review");
  const canIdentifyReviewer = row.reviewer_role !== "student_peer" || canReadPeerIdentity(caller, row.reviewer_sub);
  const scores = await loadScores(db, [row.id]);
  return {
    id: row.id,
    project_id: row.project_id,
    rubric_id: row.rubric_id,
    reviewer_sub: canIdentifyReviewer ? row.reviewer_sub : null,
    reviewer_display: canIdentifyReviewer ? row.reviewer_name : "Anonymous Peer",
    reviewer_role: row.reviewer_role,
    comment: decryptField(row.comment),
    total_score: Number(row.total_score),
    grade_points: Number(row.grade_points),
    letter_grade: row.letter_grade,
    scores: scores.get(row.id) ?? [],
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function loadReview(db: Db, projectId: string, reviewId: string) {
  const result = await query<ReviewRow & { reviewer_name: string }>(
    db,
    `SELECT r.*, u.name AS reviewer_name FROM reviews r
     JOIN users u ON u.id::text = r.reviewer_sub
     WHERE r.id::text = $1 AND r.project_id::text = $2`,
    [reviewId, projectId],
  );
  if (result.rows.length === 0) throw notFound("Review");
  return result.rows[0];
}

export async function getReview(db: Db, projectId: string, reviewId: string, caller: Caller): Promise<Review> {
  return present(db, await loadReview(db, projectId, reviewId), caller);
}

export async function createReview(pool: Pool, projectId: string, input: ReviewInput, caller: Caller): Promise<Review> {
  const project = projectContext(projectId);
  if (!project) throw notFound("Project");
  await assertProjectExists(pool, projectId);

  const reviewerRole: ReviewerRole | undefined = caller.roles.includes("faculty_instructor")
    ? "faculty_instructor"
    : caller.roles.includes("student_peer") ? "student_peer" : undefined;
  if (!reviewerRole || caller.roles.includes("admin") && !caller.roles.includes("faculty_instructor")) {
    throw new HttpError(403, "Only faculty_instructor or student may submit reviews");
  }
  if (reviewerRole === "student_peer" && !isProjectMember(caller, projectId)) {
    throw new HttpError(403, "Student is not a member of this project");
  }
  if (reviewerRole === "faculty_instructor" && !teachesProject(caller, projectId)) {
    throw new HttpError(403, "Faculty member does not teach this project");
  }

  const rubricId = await governingRubricId(pool, projectId);
  if (!rubricId) throw conflict("Project has no governing rubric");
  const { total, grade } = await scoreReview(pool, rubricId, input.scores);
  const id = randomUUID();
  await withTransaction(pool, async (client) => {
    await query(
      client,
      `INSERT INTO reviews (id, project_id, rubric_id, reviewer_sub, reviewer_role, comment, total_score, grade_points, letter_grade)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, projectId, rubricId, caller.sub, reviewerRole, encryptField(input.comment ?? null), total, grade.points, grade.letter],
    );
    for (const score of input.scores) {
      await query(
        client,
        "INSERT INTO review_scores (review_id, criterion_id, score, feedback) VALUES ($1, $2, $3, $4)",
        [id, score.criterion_id, score.score, encryptField(score.feedback ?? null)],
      );
    }
  });
  return getReview(pool, projectId, id, caller);
}

export interface ReviewFilter {
  min_score?: number;
  reviewer_role?: string;
  sort?: string;
  order?: string;
}

const SORT_COLUMNS: Record<string, string> = {
  created_at: "r.created_at",
  total_score: "r.total_score",
  grade_points: "r.grade_points",
};

export async function listReviews(db: Db, projectId: string, filter: ReviewFilter, caller: Caller): Promise<Review[]> {
  await assertProjectExists(db, projectId);
  if (!projectContext(projectId)) throw notFound("Project");
  const values: unknown[] = [projectId];
  const where = ["r.project_id::text = $1"];
  if (!caller.roles.includes("admin") && !(caller.roles.includes("faculty_instructor") && teachesProject(caller, projectId))) {
    values.push(caller.sub);
    where.push(`r.reviewer_sub = $${values.length}`);
  }
  if (filter.min_score !== undefined) {
    values.push(filter.min_score);
    where.push(`r.total_score >= $${values.length}`);
  }
  if (filter.reviewer_role) {
    values.push(filter.reviewer_role);
    where.push(`r.reviewer_role = $${values.length}`);
  }
  const sortColumn = SORT_COLUMNS[filter.sort ?? "created_at"] ?? "r.created_at";
  const direction = filter.order?.toLowerCase() === "desc" ? "DESC" : "ASC";
  const result = await query<ReviewRow & { reviewer_name: string }>(
    db,
    `SELECT r.*, u.name AS reviewer_name FROM reviews r
     JOIN users u ON u.id::text = r.reviewer_sub
     WHERE ${where.join(" AND ")} ORDER BY ${sortColumn} ${direction}`,
    values,
  );
  const reviews: Review[] = [];
  for (const row of result.rows) reviews.push(await present(db, row, caller));
  return reviews;
}

export async function updateReview(pool: Pool, projectId: string, reviewId: string, input: Partial<ReviewInput>, caller: Caller): Promise<Review> {
  const row = await loadReview(pool, projectId, reviewId);
  if (row.reviewer_sub !== caller.sub && !caller.roles.includes("admin")) throw notFound("Review");
  const existing = await getReview(pool, projectId, reviewId, caller);
  const scores = input.scores ?? existing.scores.map((score) => ({
    criterion_id: score.criterion_id,
    score: score.score,
    feedback: score.feedback ?? undefined,
  }));
  const { total, grade } = await scoreReview(pool, existing.rubric_id, scores);
  await withTransaction(pool, async (client) => {
    await query(
      client,
      `UPDATE reviews SET comment = $2, total_score = $3, grade_points = $4, letter_grade = $5, updated_at = now()
       WHERE id = $1`,
      [reviewId, "comment" in input ? encryptField(input.comment ?? null) : row.comment, total, grade.points, grade.letter],
    );
    if (input.scores) {
      await query(client, "DELETE FROM review_scores WHERE review_id = $1", [reviewId]);
      for (const score of input.scores) {
        await query(
          client,
          "INSERT INTO review_scores (review_id, criterion_id, score, feedback) VALUES ($1, $2, $3, $4)",
          [reviewId, score.criterion_id, score.score, encryptField(score.feedback ?? null)],
        );
      }
    }
  });
  return getReview(pool, projectId, reviewId, caller);
}

export async function deleteReview(pool: Pool, projectId: string, reviewId: string, caller: Caller): Promise<void> {
  const row = await loadReview(pool, projectId, reviewId);
  if (row.reviewer_sub !== caller.sub && !caller.roles.includes("admin")) throw notFound("Review");
  await query(pool, "DELETE FROM reviews WHERE id::text = $1 AND project_id::text = $2", [reviewId, projectId]);
}
