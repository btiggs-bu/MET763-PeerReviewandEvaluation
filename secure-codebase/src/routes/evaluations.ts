// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: "build every Domain 3 requirement and endpoint from
//   ProjectPortalDomainServices.pdf in functional-codebase/" (PA2 happy-path
//   prompt); PA3 measured run iteration 1 "harden the service (Layers A-E +
//   SERVICE CONTEXT)": every route validates path/query/body (B5), passes the
//   token Principal to the services (B2/B3), and write routes plus /reports are
//   per-user rate limited (T-12); PA3 post-measured hardening task 1: /reports
//   passes validated limit/offset (V-10). Full verbatim prompts in /.ai_logs/
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/api.test.ts and tests/security.test.ts
//   - Human review: PA2 version signed off by the student (Saniya Bhambhvani),
//     2026-11-17; PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: REST routes for every Domain 3 endpoint under /api/v1/evaluations.
//   Mounted behind authenticate() in app.ts, so every route here requires a JWT.
// =============================================================================

import { Router, type Request, type RequestHandler, type Response } from "express";
import type { Pool } from "pg";
import type { RateLimitConfig } from "../config";
import { principalOf } from "../security/auth";
import { perUserLimiter } from "../security/rateLimit";
import { buildReport, projectSummary, reportToCsv } from "../services/aggregation";
import { createReview, deleteReview, getReview, listReviews, updateReview } from "../services/reviews";
import { createRubric, deleteRubric, getRubric, listRubrics, updateRubric } from "../services/rubrics";
import {
  assertNoBody,
  emptyQuery,
  parseIdParam,
  parseQuery,
  parseRubricCreate,
  parseRubricUpdate,
  parseWith,
  reportQuery,
  reviewCreateSchema,
  reviewListQuery,
  reviewUpdateSchema,
  rubricListQuery,
} from "../validation";

const id = (req: Request, name: string): string => parseIdParam(req.params[name], name);
const noQuery = (req: Request): void => {
  parseQuery(emptyQuery, req.query);
};

export function evaluationsRouter(pool: Pool, limits: RateLimitConfig): Router {
  const router = Router();
  const write: RequestHandler = perUserLimiter("write", limits.writeMax, limits.windowMs);
  const reports: RequestHandler = perUserLimiter("reports", limits.reportsMax, limits.windowMs);

  // ---- Rubrics -------------------------------------------------------------
  router.post("/rubrics", write, async (req: Request, res: Response) => {
    noQuery(req);
    const rubric = await createRubric(pool, principalOf(res), parseRubricCreate(req.body));
    res.status(201).location(`/api/v1/evaluations/rubrics/${rubric.id}`).json(rubric);
  });

  router.get("/rubrics", async (req: Request, res: Response) => {
    const q = parseQuery(rubricListQuery, req.query);
    const rubrics = await listRubrics(pool, q);
    res.json({ data: rubrics, count: rubrics.length });
  });

  router.get("/rubrics/:rubric_id", async (req: Request, res: Response) => {
    const rubricId = id(req, "rubric_id");
    noQuery(req);
    res.json(await getRubric(pool, rubricId));
  });

  router.put("/rubrics/:rubric_id", write, async (req: Request, res: Response) => {
    const rubricId = id(req, "rubric_id");
    noQuery(req);
    res.json(await updateRubric(pool, principalOf(res), rubricId, parseRubricUpdate(req.body)));
  });

  router.delete("/rubrics/:rubric_id", write, async (req: Request, res: Response) => {
    const rubricId = id(req, "rubric_id");
    noQuery(req);
    assertNoBody(req.body);
    await deleteRubric(pool, principalOf(res), rubricId);
    res.status(204).end();
  });

  // ---- Project summary -----------------------------------------------------
  router.get("/projects/:project_id/summary", async (req: Request, res: Response) => {
    const projectId = id(req, "project_id");
    noQuery(req);
    res.json(await projectSummary(pool, principalOf(res), projectId));
  });

  // ---- Reviews -------------------------------------------------------------
  router.post("/projects/:project_id/reviews", write, async (req: Request, res: Response) => {
    const projectId = id(req, "project_id");
    noQuery(req);
    const body = parseWith(reviewCreateSchema, req.body, "body");
    const review = await createReview(pool, principalOf(res), projectId, body);
    res.status(201).location(`/api/v1/evaluations/projects/${projectId}/reviews/${review.id}`).json(review);
  });

  router.get("/projects/:project_id/reviews", async (req: Request, res: Response) => {
    const projectId = id(req, "project_id");
    const q = parseQuery(reviewListQuery, req.query);
    const reviews = await listReviews(pool, principalOf(res), projectId, q);
    res.json({ data: reviews, count: reviews.length });
  });

  router.get("/projects/:project_id/reviews/:review_id", async (req: Request, res: Response) => {
    const projectId = id(req, "project_id");
    const reviewId = id(req, "review_id");
    noQuery(req);
    res.json(await getReview(pool, principalOf(res), projectId, reviewId));
  });

  router.put("/projects/:project_id/reviews/:review_id", write, async (req: Request, res: Response) => {
    const projectId = id(req, "project_id");
    const reviewId = id(req, "review_id");
    noQuery(req);
    const body = parseWith(reviewUpdateSchema, req.body, "body");
    res.json(await updateReview(pool, principalOf(res), projectId, reviewId, body));
  });

  router.delete("/projects/:project_id/reviews/:review_id", write, async (req: Request, res: Response) => {
    const projectId = id(req, "project_id");
    const reviewId = id(req, "review_id");
    noQuery(req);
    assertNoBody(req.body);
    await deleteReview(pool, principalOf(res), projectId, reviewId);
    res.status(204).end();
  });

  // ---- Consolidated reports ------------------------------------------------
  router.get("/reports", reports, async (req: Request, res: Response) => {
    const q = parseQuery(reportQuery, req.query);
    const report = await buildReport(pool, principalOf(res), {
      course_id: q.course_id,
      lab_id: q.lab_id,
      project_id: q.project_id,
      min_score: q.min_score,
      sort: q.sort,
      order: q.order,
      include_comments: q.include_comments === "true",
      comment_contains: q.comment_contains,
      limit: q.limit,
      offset: q.offset,
    });
    if (q.format === "json") {
      res.json(report);
      return;
    }
    // Validated ids only ([A-Za-z0-9_] or uuid), so the filename is safe.
    const scope = q.course_id ?? q.lab_id ?? q.project_id ?? "all";
    res.attachment(`evaluation-report-${scope}.csv`);
    res.type("text/csv").send(reportToCsv(report));
  });

  return router;
}
