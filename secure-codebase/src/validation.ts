// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | zod 4.6.7
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layer B5, findings V-03, V-05, V-10; PA3
//   post-measured hardening task 1 "V-10 (CWE-770): paginate GET /reports"
//   (limit/offset on reportQuery) (verbatim prompts in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security-unit.test.ts (every schema rule with a bad value) and
//     tests/security.test.ts (400 over HTTP, identity fields rejected,
//     /reports limit/offset negative tests)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: strict request schemas for every body, path and query
//   parameter. Unknown fields are rejected, so identity/owner/role fields
//   (reviewer_id, reviewer_role, created_by, ...) can never be supplied by a
//   client. Errors name the field but never echo the value.
// =============================================================================

import { z } from "zod";
import { badRequest } from "./errors";

// ---- limits ------------------------------------------------------------------
export const LIMITS = {
  titleMax: 200,
  descriptionMax: 2000,
  commentMax: 5000,
  feedbackMax: 2000,
  criteriaDepthMax: 5,
  criteriaPerLevelMax: 50,
  criteriaTotalMax: 200,
  weightMax: 1000,
  maxPointsMax: 10000,
  scoresMax: 200,
  pageSizeDefault: 50,
  pageSizeMax: 100,
  offsetMax: 10000,
  searchMin: 2,
  searchMax: 100,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPE_ID_RE = /^[A-Za-z0-9_]{1,64}$/;
/** Fields that carry identity, ownership or role. Always rejected with a 400. */
const IDENTITY_FIELDS = new Set(["reviewer_id", "reviewer_sub", "reviewer_role", "created_by", "owner", "owner_sub", "sub", "roles", "role", "user_id"]);

export const uuid = z.string().regex(UUID_RE);
const scopeId = z.string().regex(SCOPE_ID_RE);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().max(max);

// ---- error formatting ----------------------------------------------------------
function fieldName(path: PropertyKey[]): string {
  return path.length === 0 ? "body" : path.map(String).join(".");
}

function toBadRequest(error: z.ZodError, where: string) {
  const issue = error.issues[0];
  if (issue.code === "unrecognized_keys") {
    const key = issue.keys[0];
    const prefix = issue.path.length ? `${fieldName(issue.path)}.` : "";
    if (IDENTITY_FIELDS.has(key)) {
      return badRequest(`Field '${prefix}${key}' is not allowed: identity and role come from the access token`);
    }
    return badRequest(`Unknown ${where} field '${prefix}${key}'`);
  }
  return badRequest(`Invalid ${where} field '${fieldName(issue.path)}'`);
}

export function parseWith<T>(schema: z.ZodType<T>, value: unknown, where: "body" | "query" | "path"): T {
  if (where === "body" && (value === null || typeof value !== "object" || Array.isArray(value))) {
    throw badRequest("Request body must be a JSON object");
  }
  const result = schema.safeParse(value);
  if (!result.success) throw toBadRequest(result.error, where);
  return result.data;
}

// ---- rubric bodies ---------------------------------------------------------------
export interface CriterionBody {
  title: string;
  description?: string;
  weight?: number;
  max_points?: number;
  subcriteria?: CriterionBody[];
}

const weight = z.number().gt(0).lte(LIMITS.weightMax);
const maxPoints = z.number().gt(0).lte(LIMITS.maxPointsMax);

const criterionSchema: z.ZodType<CriterionBody> = z.lazy(() =>
  z
    .object({
      title: text(LIMITS.titleMax),
      description: optionalText(LIMITS.descriptionMax).optional(),
      weight: weight.optional(),
      max_points: maxPoints.optional(),
      subcriteria: z.array(criterionSchema).max(LIMITS.criteriaPerLevelMax).optional(),
    })
    .strict()
    .superRefine((c, ctx) => {
      const isLeaf = !c.subcriteria || c.subcriteria.length === 0;
      if (isLeaf && c.max_points === undefined) {
        ctx.addIssue({ code: "custom", path: ["max_points"], message: "leaf criteria need max_points" });
      }
      if (!isLeaf && c.max_points !== undefined) {
        ctx.addIssue({ code: "custom", path: ["max_points"], message: "parent criteria are scored by their children" });
      }
    }),
);

/**
 * Iterative (non-recursive) depth/size check that runs BEFORE the recursive
 * schema, so a deeply nested body can never exhaust the stack (V-10).
 */
export function assertCriteriaShape(criteria: unknown): void {
  if (criteria === undefined) return;
  if (!Array.isArray(criteria)) throw badRequest("Invalid body field 'criteria'");
  const stack: Array<{ list: unknown[]; depth: number }> = [{ list: criteria, depth: 1 }];
  let total = 0;
  while (stack.length > 0) {
    const { list, depth } = stack.pop()!;
    if (depth > LIMITS.criteriaDepthMax) throw badRequest(`Invalid body field 'criteria': nesting deeper than ${LIMITS.criteriaDepthMax} levels`);
    total += list.length;
    if (total > LIMITS.criteriaTotalMax) throw badRequest(`Invalid body field 'criteria': more than ${LIMITS.criteriaTotalMax} criteria`);
    for (const item of list) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const sub = (item as Record<string, unknown>).subcriteria;
        if (Array.isArray(sub)) stack.push({ list: sub, depth: depth + 1 });
      }
    }
  }
}

const scopeRefine = (v: { scope_type?: string; scope_id?: string }, ctx: z.RefinementCtx) => {
  if (v.scope_type === undefined || v.scope_id === undefined) return;
  const ok = v.scope_type === "project" ? UUID_RE.test(v.scope_id) : SCOPE_ID_RE.test(v.scope_id);
  if (!ok) ctx.addIssue({ code: "custom", path: ["scope_id"], message: "invalid scope id" });
};

const scopeType = z.enum(["project", "course", "lab"]);

export const rubricCreateSchema = z
  .object({
    title: text(LIMITS.titleMax),
    description: optionalText(LIMITS.descriptionMax).optional(),
    scope_type: scopeType,
    scope_id: z.string().min(1).max(64),
    criteria: z.array(criterionSchema).min(1).max(LIMITS.criteriaPerLevelMax),
  })
  .strict()
  .superRefine(scopeRefine);
export type RubricCreateBody = z.infer<typeof rubricCreateSchema>;

export const rubricUpdateSchema = z
  .object({
    title: text(LIMITS.titleMax).optional(),
    description: optionalText(LIMITS.descriptionMax).optional(),
    scope_type: scopeType.optional(),
    scope_id: z.string().min(1).max(64).optional(),
    criteria: z.array(criterionSchema).min(1).max(LIMITS.criteriaPerLevelMax).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (Object.keys(v).length === 0) ctx.addIssue({ code: "custom", path: [], message: "empty update" });
    if ((v.scope_type === undefined) !== (v.scope_id === undefined)) {
      ctx.addIssue({ code: "custom", path: [v.scope_type === undefined ? "scope_type" : "scope_id"], message: "scope_type and scope_id go together" });
    }
    scopeRefine(v, ctx);
  });
export type RubricUpdateBody = z.infer<typeof rubricUpdateSchema>;

export function parseRubricCreate(body: unknown): RubricCreateBody {
  if (body && typeof body === "object") assertCriteriaShape((body as Record<string, unknown>).criteria);
  return parseWith(rubricCreateSchema, body, "body");
}

export function parseRubricUpdate(body: unknown): RubricUpdateBody {
  if (body && typeof body === "object") assertCriteriaShape((body as Record<string, unknown>).criteria);
  return parseWith(rubricUpdateSchema, body, "body");
}

// ---- review bodies ---------------------------------------------------------------
const scoreSchema = z
  .object({
    criterion_id: uuid,
    score: z.number().gte(0).lte(LIMITS.maxPointsMax),
    feedback: optionalText(LIMITS.feedbackMax).optional(),
  })
  .strict();
export type ScoreBody = z.infer<typeof scoreSchema>;

export const reviewCreateSchema = z
  .object({
    rubric_id: uuid.optional(),
    comment: optionalText(LIMITS.commentMax).optional(),
    scores: z.array(scoreSchema).max(LIMITS.scoresMax),
  })
  .strict();
export type ReviewCreateBody = z.infer<typeof reviewCreateSchema>;

export const reviewUpdateSchema = z
  .object({
    comment: optionalText(LIMITS.commentMax).optional(),
    scores: z.array(scoreSchema).max(LIMITS.scoresMax).optional(),
  })
  .strict()
  .refine((v) => v.comment !== undefined || v.scores !== undefined, { path: [], message: "empty update" });
export type ReviewUpdateBody = z.infer<typeof reviewUpdateSchema>;

/** DELETE takes no body. An empty object (no content-type) is accepted. */
export function assertNoBody(body: unknown): void {
  if (body === undefined) return;
  if (body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 0) return;
  throw badRequest("DELETE does not accept a request body");
}

// ---- path parameters -------------------------------------------------------------
export function parseIdParam(value: unknown, name: string): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) throw badRequest(`Invalid path field '${name}'`);
  return value.toLowerCase();
}

// ---- query parameters -------------------------------------------------------------
/** A single query value given at most once (arrays rejected). */
const q = z.string().max(256);
const finiteNumber = (min: number, max: number) =>
  q.regex(/^-?\d+(\.\d+)?$/).transform(Number).pipe(z.number().gte(min).lte(max));
const intParam = (min: number, max: number) =>
  q.regex(/^\d{1,6}$/).transform(Number).pipe(z.number().int().gte(min).lte(max));
const pagination = {
  limit: intParam(1, LIMITS.pageSizeMax).optional(),
  offset: intParam(0, LIMITS.offsetMax).optional(),
};
const order = z.enum(["asc", "desc"]).optional();

export const rubricListQuery = z
  .object({ project_id: uuid.optional(), course_id: scopeId.optional(), lab_id: scopeId.optional(), ...pagination })
  .strict();

export const reviewListQuery = z
  .object({
    min_score: finiteNumber(0, 100).optional(),
    reviewer_role: z.enum(["faculty_instructor", "student_peer"]).optional(),
    sort: z.enum(["created_at", "total_score", "grade_points"]).optional(),
    order,
    ...pagination,
  })
  .strict();

export const REPORT_SORT_KEYS = [
  "project_title",
  "project_id",
  "course_id",
  "lab_id",
  "grading_status",
  "faculty_review_count",
  "faculty_mean",
  "peer_review_count",
  "peer_mean",
  "composite_score",
] as const;

export const reportQuery = z
  .object({
    course_id: scopeId.optional(),
    lab_id: scopeId.optional(),
    project_id: uuid.optional(),
    min_score: finiteNumber(0, 100).optional(),
    sort: z.enum(REPORT_SORT_KEYS).optional(),
    order,
    include_comments: z.enum(["true", "false"]).optional(),
    comment_contains: z.string().trim().min(LIMITS.searchMin).max(LIMITS.searchMax).optional(),
    format: z.enum(["json", "csv"]).optional(),
    // V-10 (CWE-770): reports are paged over projects (default 20, max 100).
    ...pagination,
  })
  .strict()
  .superRefine((v, ctx) => {
    // Keyword search only inside an explicit project/course/lab filter.
    if (v.comment_contains !== undefined && !v.course_id && !v.lab_id && !v.project_id) {
      ctx.addIssue({ code: "custom", path: ["comment_contains"], message: "needs a project, course or lab filter" });
    }
  });

export const emptyQuery = z.object({}).strict();

export function parseQuery<T>(schema: z.ZodType<T>, query: unknown): T {
  const record = (query ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== "string") throw badRequest(`Invalid query field '${key}'`);
  }
  return parseWith(schema, record, "query");
}
