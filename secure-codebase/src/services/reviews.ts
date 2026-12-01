// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: "build every Domain 3 requirement and endpoint from
//   ProjectPortalDomainServices.pdf in functional-codebase/" (PA2 happy-path
//   prompt); PA3 measured run iteration 1 "harden the service (Layers A-E +
//   SERVICE CONTEXT)": owner = token sub (V-03), row-level authorization via
//   authz/reviewPolicy.ts (V-02), one review per reviewer/no self-review
//   (V-06), score validation (V-05), governing rubric locked inside the write
//   transaction (V-07), comment/feedback encryption (V-12), audit (T-06),
//   peer anonymity and day-rounded peer timestamps (T-22), pagination (V-10);
//   PA3 post-measured hardening task 2 (T-22): lists for non-admin callers are
//   ordered by day-rounded created_at, then by the random review id, so
//   creation order within a day is never revealed (also for ?sort=created_at).
//   Full verbatim prompts in /.ai_logs/
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/api.test.ts and tests/security.test.ts (T-22 order test permutes
//     intra-day timestamps and shows non-admin output is unchanged)
//   - Human review: PA2 version signed off by the student (Saniya Bhambhvani),
//     2026-11-17; PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: multi-role review submission and retrieval (functional
//   requirement 2): faculty_instructor evaluations and anonymous student_peer
//   reviews scored against the project's governing rubric.
// =============================================================================

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  assertCanModifyReview,
  assertCanReadReview,
  authorizeReviewCreate,
  canReadReview,
  canSeeReviewerIdentity,
  isAdmin,
  reviewListScope,
  type ReviewerRole,
} from "../authz/reviewPolicy";
import { type Db, lockBindingsShared, query, withTransaction } from "../db";
import { conflict, notFound } from "../errors";
import { commentAad, feedbackAad, fieldCipher } from "../security/crypto";
import type { Principal } from "../security/jwt";
import type { ReviewCreateBody, ReviewUpdateBody, ScoreBody } from "../validation";
import { writeAudit } from "./audit";
import { loadCriteriaTree, lockGoverningRubric, lockRubricShared } from "./rubrics";
import { computeTotalScore, toGrade, validateScoresAgainstRubric } from "./scoring";

export type { ReviewerRole };

interface ReviewRow {
  id: string;
  project_id: string;
  rubric_id: string;
  reviewer_sub: string;
  reviewer_role: ReviewerRole;
  comment: string | null; // ciphertext
  total_score: number;
  grade_points: number;
  letter_grade: string;
  created_at: Date;
  updated_at: Date;
  reviewer_name: string;
}

interface StoredScore {
  criterion_id: string;
  score: number;
  feedback: string | null; // ciphertext
}

export interface Review {
  id: string;
  project_id: string;
  rubric_id: string;
  reviewer_id: string | null;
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

/** T-22: peer review timestamps are rounded to the day in every response. */
export function roundToDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/**
 * Builds the response for ONE review the caller is already authorized to read.
 * Decryption happens only here, i.e. after the authorization check.
 */
function present(principal: Principal, row: ReviewRow, scores: StoredScore[]): Review {
  const anonymous = !canSeeReviewerIdentity(principal, row);
  const peer = row.reviewer_role === "student_peer";
  const cipher = fieldCipher();
  return {
    id: row.id,
    project_id: row.project_id,
    rubric_id: row.rubric_id,
    reviewer_id: anonymous ? null : row.reviewer_sub,
    reviewer_display: peer ? "Anonymous Peer" : row.reviewer_name,
    reviewer_role: row.reviewer_role,
    comment: cipher.decryptNullable(row.comment, commentAad(row.id)),
    total_score: row.total_score,
    grade_points: row.grade_points,
    letter_grade: row.letter_grade,
    scores: scores.map((s) => ({
      criterion_id: s.criterion_id,
      score: s.score,
      feedback: cipher.decryptNullable(s.feedback, feedbackAad(row.id, s.criterion_id)),
    })),
    created_at: peer ? roundToDay(row.created_at) : row.created_at,
    updated_at: peer ? roundToDay(row.updated_at) : row.updated_at,
  };
}

async function loadScores(db: Db, reviewIds: string[]): Promise<Map<string, StoredScore[]>> {
  const map = new Map<string, StoredScore[]>();
  if (reviewIds.length === 0) return map;
  const result = await query<StoredScore & { review_id: string }>(
    db,
    "SELECT review_id, criterion_id, score, feedback FROM review_scores WHERE review_id = ANY($1::uuid[]) ORDER BY criterion_id",
    [reviewIds],
  );
  for (const r of result.rows) {
    const list = map.get(r.review_id) ?? [];
    list.push({ criterion_id: r.criterion_id, score: r.score, feedback: r.feedback });
    map.set(r.review_id, list);
  }
  return map;
}

export async function assertProjectExists(db: Db, projectId: string): Promise<void> {
  const result = await query(db, "SELECT 1 FROM projects WHERE id = $1", [projectId]);
  if (result.rows.length === 0) throw notFound("Project");
}

const REVIEW_SELECT = `SELECT r.*, u.name AS reviewer_name FROM reviews r JOIN users u ON u.id = r.reviewer_sub`;

async function loadReviewRow(db: Db, projectId: string, reviewId: string, forUpdate: boolean): Promise<ReviewRow> {
  const result = await query<ReviewRow>(
    db,
    `${REVIEW_SELECT} WHERE r.id = $1 AND r.project_id = $2${forUpdate ? " FOR UPDATE OF r" : ""}`,
    [reviewId, projectId],
  );
  if (result.rows.length === 0) throw notFound("Review");
  return result.rows[0];
}

/** Validates scores against the rubric tree and computes the grade. */
async function scoreReview(db: Db, rubricId: string, scores: Array<{ criterion_id: string; score: number }>) {
  const tree = await loadCriteriaTree(db, rubricId);
  validateScoresAgainstRubric(tree, scores);
  const total = computeTotalScore(tree, new Map(scores.map((s) => [s.criterion_id.toLowerCase(), s.score])));
  return { total, grade: toGrade(total) };
}

async function insertScores(client: PoolClient, reviewId: string, scores: ScoreBody[]): Promise<void> {
  const cipher = fieldCipher();
  for (const s of scores) {
    const criterionId = s.criterion_id.toLowerCase();
    await query(client, "INSERT INTO review_scores (review_id, criterion_id, score, feedback) VALUES ($1, $2, $3, $4)", [
      reviewId,
      criterionId,
      s.score,
      cipher.encryptNullable(s.feedback, feedbackAad(reviewId, criterionId)),
    ]);
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === "23505";
}

export async function getReview(db: Db, principal: Principal, projectId: string, reviewId: string): Promise<Review> {
  const row = await loadReviewRow(db, projectId, reviewId, false);
  assertCanReadReview(principal, row);
  const scores = await loadScores(db, [reviewId]);
  return present(principal, row, scores.get(reviewId) ?? []);
}

export async function createReview(pool: Pool, principal: Principal, projectId: string, input: ReviewCreateBody): Promise<Review> {
  await assertProjectExists(pool, projectId);
  const reviewerRole = authorizeReviewCreate(principal, projectId);
  // T-22: review ids are RFC 4122 version-4 UUIDs (122 random bits from the
  // CSPRNG, node:crypto randomUUID). The column has no default and no
  // sequence, so an id carries no time or creation-order information and is
  // safe as the tie-breaker of the non-admin ordering below.
  const id = randomUUID();
  try {
    await withTransaction(pool, async (client) => {
      await lockBindingsShared(client);
      const rubricId = await lockGoverningRubric(client, projectId);
      if (!rubricId) throw conflict("Project has no governing rubric");
      if (input.rubric_id && input.rubric_id.toLowerCase() !== rubricId) {
        throw conflict("rubric_id does not match the project's governing rubric");
      }
      const dup = await query(client, "SELECT 1 FROM reviews WHERE project_id = $1 AND reviewer_sub = $2", [projectId, principal.sub]);
      if (dup.rows.length > 0) throw conflict("You have already reviewed this project");
      const { total, grade } = await scoreReview(client, rubricId, input.scores);
      await query(
        client,
        `INSERT INTO reviews (id, project_id, rubric_id, reviewer_sub, reviewer_role, comment, total_score, grade_points, letter_grade)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, projectId, rubricId, principal.sub, reviewerRole, fieldCipher().encryptNullable(input.comment, commentAad(id)), total, grade.points, grade.letter],
      );
      await insertScores(client, id, input.scores);
      await writeAudit(client, principal.sub, "create", "review", id);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("You have already reviewed this project");
    throw err;
  }
  return getReview(pool, principal, projectId, id);
}

export interface ReviewFilter {
  min_score?: number;
  reviewer_role?: string;
  sort?: string;
  order?: string;
  limit?: number;
  offset?: number;
}

const SORT_COLUMNS: Record<string, string> = {
  created_at: "r.created_at",
  total_score: "r.total_score",
  grade_points: "r.grade_points",
};

/**
 * T-22: for non-admin callers "created_at" sorts by the UTC day only; the
 * review id (random UUID) breaks ties, so the order inside a day is unrelated
 * to the order in which reviews were submitted. Admin keeps exact ordering.
 */
const DAY_ROUNDED_CREATED_AT = "date_trunc('day', r.created_at AT TIME ZONE 'UTC')";

export function reviewOrderBy(principal: Principal, sort: string | undefined, order: string | undefined): string {
  const direction = order === "desc" ? "DESC" : "ASC";
  const key = sort ?? "created_at";
  const column = key === "created_at" && !isAdmin(principal) ? DAY_ROUNDED_CREATED_AT : (SORT_COLUMNS[key] ?? DAY_ROUNDED_CREATED_AT);
  return `${column} ${direction}, r.id ASC`;
}

/** Returns only the reviews this caller may read (reviewListScope). */
export async function listReviews(db: Db, principal: Principal, projectId: string, filter: ReviewFilter): Promise<Review[]> {
  await assertProjectExists(db, projectId);
  const scope = reviewListScope(principal, projectId);
  const values: unknown[] = [projectId];
  const where = ["r.project_id = $1"];
  if (scope.kind === "own") {
    values.push(scope.sub);
    where.push(`r.reviewer_sub::text = $${values.length}`);
  }
  if (filter.min_score !== undefined) {
    values.push(filter.min_score);
    where.push(`r.total_score >= $${values.length}`);
  }
  if (filter.reviewer_role) {
    values.push(filter.reviewer_role);
    where.push(`r.reviewer_role = $${values.length}`);
  }
  // Only fixed SQL fragments from reviewOrderBy (allowlisted sort keys) are interpolated.
  const orderBy = reviewOrderBy(principal, filter.sort, filter.order);
  values.push(filter.limit ?? 50, filter.offset ?? 0);
  const result = await query<ReviewRow>(
    db,
    `${REVIEW_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${orderBy}
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  // Defence in depth: never present a row the policy says is unreadable.
  const rows = result.rows.filter((row) => canReadReview(principal, row));
  const scores = await loadScores(db, rows.map((r) => r.id));
  return rows.map((row) => present(principal, row, scores.get(row.id) ?? []));
}

export async function updateReview(pool: Pool, principal: Principal, projectId: string, reviewId: string, input: ReviewUpdateBody): Promise<Review> {
  await withTransaction(pool, async (client) => {
    await lockBindingsShared(client);
    const existing = await loadReviewRow(client, projectId, reviewId, true);
    assertCanModifyReview(principal, existing);
    await lockRubricShared(client, existing.rubric_id);
    let total = existing.total_score;
    let grade = { points: existing.grade_points, letter: existing.letter_grade };
    if (input.scores) {
      ({ total, grade } = await scoreReview(client, existing.rubric_id, input.scores));
    }
    const comment = input.comment !== undefined ? fieldCipher().encrypt(input.comment, commentAad(reviewId)) : existing.comment;
    await query(
      client,
      `UPDATE reviews SET comment = $2, total_score = $3, grade_points = $4, letter_grade = $5, updated_at = now()
       WHERE id = $1`,
      [reviewId, comment, total, grade.points, grade.letter],
    );
    if (input.scores) {
      await query(client, "DELETE FROM review_scores WHERE review_id = $1", [reviewId]);
      await insertScores(client, reviewId, input.scores);
    }
    await writeAudit(client, principal.sub, "update", "review", reviewId);
  });
  return getReview(pool, principal, projectId, reviewId);
}

export async function deleteReview(pool: Pool, principal: Principal, projectId: string, reviewId: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    const existing = await loadReviewRow(client, projectId, reviewId, true);
    assertCanModifyReview(principal, existing);
    await query(client, "DELETE FROM reviews WHERE id = $1", [reviewId]);
    await writeAudit(client, principal.sub, "delete", "review", reviewId);
  });
}
