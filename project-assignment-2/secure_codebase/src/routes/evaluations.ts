// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/api.test.ts

// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: "build every Domain 3 requirement and endpoint from
//   ProjectPortalDomainServices.pdf in functional-codebase/" (PA2 happy-path
//   prompt; full verbatim text in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - CI: API integration tests (tests/api.test.ts)
//   - Human review: signed off by the student (Saniya Bhambhvani), 2026-11-17
// Confidence: Medium
// File purpose: REST routes for every Domain 3 endpoint under /api/v1/evaluations.
// =============================================================================

// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/api.test.ts

import { Router, type Request, type Response } from "express";
import type { Pool } from "pg";
import { authenticate, hasRole, type Caller } from "../auth";
import { canAccessCourse, canAccessLab, canAccessProjectReport, projectContext } from "../authorization";
import { HttpError, notFound } from "../errors";
import { buildReport, projectSummary, reportToCsv } from "../services/aggregation";
import { createReview, deleteReview, getReview, listReviews, updateReview } from "../services/reviews";
import { createRubric, deleteRubric, getRubric, listRubrics, updateRubric } from "../services/rubrics";
import { validateReviewBody, validateRubricBody } from "../validation";

function qs(value: unknown): string | undefined {
  if (Array.isArray(value)) return qs(value[0]);
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function qnum(value: unknown): number | undefined {
  const s = qs(value);
  return s === undefined ? undefined : Number(s);
}

function param(req: Request, name: string): string {
  return String(req.params[name]);
}

function caller(req: Request): Caller {
  if (!req.caller) throw new HttpError(401, "Authentication required");
  return req.caller;
}

function requireRole(req: Request, ...roles: Array<"admin" | "faculty_instructor" | "student_peer">): Caller {
  const identity = caller(req);
  if (!hasRole(identity, ...roles)) throw new HttpError(403, "Insufficient role");
  return identity;
}

export function evaluationsRouter(pool: Pool): Router {
  const router = Router();
  router.use(authenticate);

  // ---- Rubrics -------------------------------------------------------------
  router.post("/rubrics", async (req: Request, res: Response) => {
    const identity = requireRole(req, "admin", "faculty_instructor");
    const body = validateRubricBody(req.body);
    if (identity.roles.includes("faculty_instructor") && !identity.roles.includes("admin")) {
      const permitted = body.scope_type === "course" ? canAccessCourse(identity, body.scope_id!)
        : body.scope_type === "lab" ? canAccessLab(identity, body.scope_id!)
          : Boolean(body.scope_id && canAccessProjectReport(identity, body.scope_id));
      if (!permitted) throw notFound("Rubric scope");
    }
    const rubric = await createRubric(pool, { ...body, created_by: identity.sub });
    res.status(201).location(`/api/v1/evaluations/rubrics/${rubric.id}`).json(rubric);
  });

  router.get("/rubrics", async (req: Request, res: Response) => {
    requireRole(req, "admin", "faculty_instructor", "student_peer");
    const rubrics = await listRubrics(pool, {
      project_id: qs(req.query.project_id),
      course_id: qs(req.query.course_id),
      lab_id: qs(req.query.lab_id),
    });
    res.json({ data: rubrics, count: rubrics.length });
  });

  router.get("/rubrics/:rubric_id", async (req: Request, res: Response) => {
    requireRole(req, "admin", "faculty_instructor", "student_peer");
    res.json(await getRubric(pool, param(req, "rubric_id")));
  });

  router.put("/rubrics/:rubric_id", async (req: Request, res: Response) => {
    const identity = requireRole(req, "admin", "faculty_instructor");
    const existing = await getRubric(pool, param(req, "rubric_id"));
    if (identity.roles.includes("faculty_instructor") && !identity.roles.includes("admin")) {
      const permitted = existing.scope_type === "course" ? canAccessCourse(identity, existing.scope_id)
        : existing.scope_type === "lab" ? canAccessLab(identity, existing.scope_id)
          : Boolean(projectContext(existing.scope_id) && canAccessProjectReport(identity, existing.scope_id));
      if (!permitted) throw notFound("Rubric");
    }
    const body = validateRubricBody(req.body, true);
    if (Object.keys(body).length === 0) throw new HttpError(400, "At least one rubric field is required");
    res.json(await updateRubric(pool, param(req, "rubric_id"), body));
  });

  router.delete("/rubrics/:rubric_id", async (req: Request, res: Response) => {
    const identity = requireRole(req, "admin", "faculty_instructor");
    const rubricId = param(req, "rubric_id");
    const existing = await getRubric(pool, rubricId);
    if (identity.roles.includes("faculty_instructor") && !identity.roles.includes("admin")) {
      const permitted = existing.scope_type === "course" ? canAccessCourse(identity, existing.scope_id)
        : existing.scope_type === "lab" ? canAccessLab(identity, existing.scope_id)
          : Boolean(projectContext(existing.scope_id) && canAccessProjectReport(identity, existing.scope_id));
      if (!permitted) throw notFound("Rubric");
    }
    await deleteRubric(pool, rubricId);
    res.status(204).end();
  });

  // ---- Project summary -----------------------------------------------------
  router.get("/projects/:project_id/summary", async (req: Request, res: Response) => {
    const identity = caller(req);
    if (!canAccessProjectReport(identity, param(req, "project_id"))) throw notFound("Project");
    res.json(await projectSummary(pool, param(req, "project_id")));
  });

  // ---- Reviews -------------------------------------------------------------
  router.post("/projects/:project_id/reviews", async (req: Request, res: Response) => {
    const projectId = param(req, "project_id");
    const identity = requireRole(req, "admin", "faculty_instructor", "student_peer");
    const body = validateReviewBody(req.body);
    const review = await createReview(pool, projectId, body, identity);
    res.status(201).location(`/api/v1/evaluations/projects/${projectId}/reviews/${review.id}`).json(review);
  });

  router.get("/projects/:project_id/reviews", async (req: Request, res: Response) => {
    const identity = caller(req);
    const projectId = param(req, "project_id");
    const reviews = await listReviews(pool, projectId, {
      min_score: qnum(req.query.min_score),
      reviewer_role: qs(req.query.reviewer_role),
      sort: qs(req.query.sort),
      order: qs(req.query.order),
    }, identity);
    res.json({ data: reviews, count: reviews.length });
  });

  router.get("/projects/:project_id/reviews/:review_id", async (req: Request, res: Response) => {
    res.json(await getReview(pool, param(req, "project_id"), param(req, "review_id"), caller(req)));
  });

  router.put("/projects/:project_id/reviews/:review_id", async (req: Request, res: Response) => {
    const body = validateReviewBody(req.body, true);
    if (Object.keys(body).length === 0) throw new HttpError(400, "At least one review field is required");
    res.json(await updateReview(pool, param(req, "project_id"), param(req, "review_id"), body, caller(req)));
  });

  router.delete("/projects/:project_id/reviews/:review_id", async (req: Request, res: Response) => {
    await deleteReview(pool, param(req, "project_id"), param(req, "review_id"), caller(req));
    res.status(204).end();
  });

  // ---- Consolidated reports ------------------------------------------------
  router.get("/reports", async (req: Request, res: Response) => {
    const identity = requireRole(req, "admin", "faculty_instructor");
    const courseId = qs(req.query.course_id);
    const labId = qs(req.query.lab_id);
    if (courseId && !canAccessCourse(identity, courseId)) throw notFound("Report");
    if (labId && !canAccessLab(identity, labId)) throw notFound("Report");
    const projectId = qs(req.query.project_id);
    const commentSearch = qs(req.query.comment_search);
    if (projectId && (!projectContext(projectId) || !canAccessProjectReport(identity, projectId))) throw notFound("Report");
    if (!courseId && !labId && !projectId && !identity.roles.includes("admin")) throw new HttpError(403, "A course, lab, or project scope is required");
    if (commentSearch && commentSearch.length > 200) throw new HttpError(400, "comment_search cannot exceed 200 characters");
    if (commentSearch && qs(req.query.include_comments) !== "true") {
      throw new HttpError(400, "comment_search requires include_comments=true");
    }
    const report = await buildReport(pool, {
      course_id: courseId,
      lab_id: labId,
      project_id: projectId,
      min_score: qnum(req.query.min_score),
      sort: qs(req.query.sort),
      order: qs(req.query.order),
      include_comments: qs(req.query.include_comments) === "true",
      comment_search: commentSearch,
      caller: identity,
    });
    if (qs(req.query.format) === "json") {
      res.json(report);
      return;
    }
    const scope = qs(req.query.course_id) ?? qs(req.query.lab_id) ?? qs(req.query.project_id) ?? "all";
    res.attachment(`evaluation-report-${scope}.csv`);
    res.type("text/csv").send(reportToCsv(report));
  });

  return router;
}
