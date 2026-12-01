// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layer B3, findings V-02, V-03, V-06, threat T-22
//   (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security-unit.test.ts (policy table) and tests/security.test.ts
//     (BOLA read/update/delete, self-review, duplicate review, de-anonymization)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: THE row-level authorization policy for the primary resource
//   Review (and the project summary derived from it). Every review read,
//   update, delete, list and create goes through a function in this file.
//   Denied-access policy: 404 for a single record the caller may not read,
//   403 for an operation the caller's role may not perform.
// =============================================================================

import { forbidden, notFound } from "../errors";
import type { Principal } from "../security/jwt";
import { isKnownUser, isProjectMember, teachesProject } from "./directory";

export type ReviewerRole = "faculty_instructor" | "student_peer";

/** The fields of a stored review that authorization needs. */
export interface ReviewOwnership {
  project_id: string;
  reviewer_sub: string;
  reviewer_role: ReviewerRole;
}

export const isAdmin = (p: Principal): boolean => p.roles.has("admin");

/**
 * May the caller submit a review for this project, and as which review type?
 * The review type comes from the token role, never from the body.
 */
export function authorizeReviewCreate(p: Principal, projectId: string): ReviewerRole {
  const faculty = p.roles.has("faculty_instructor");
  const peer = p.roles.has("student_peer");
  // Exactly one reviewer role, otherwise the review type is ambiguous.
  if (faculty === peer) throw forbidden();
  // Reviews are stored against a user in the directory (FK to users).
  if (!isKnownUser(p.sub)) throw forbidden();
  // Project members may not review their own project.
  if (isProjectMember(p.sub, projectId)) throw forbidden();
  // Faculty evaluations only by faculty of the project's course or lab.
  if (faculty && !teachesProject(p.sub, projectId)) throw forbidden();
  return faculty ? "faculty_instructor" : "student_peer";
}

/** Read rule for one review: owner, admin, or faculty of the project's course/lab. */
export function canReadReview(p: Principal, review: ReviewOwnership): boolean {
  if (isAdmin(p)) return true;
  if (review.reviewer_sub === p.sub) return true;
  return p.roles.has("faculty_instructor") && teachesProject(p.sub, review.project_id);
}

/** 404 when the caller may not read the record. */
export function assertCanReadReview(p: Principal, review: ReviewOwnership): void {
  if (!canReadReview(p, review)) throw notFound("Review");
}

/** Update/delete: only the reviewer (owner) or admin. 404 if unreadable, 403 if readable but not theirs. */
export function assertCanModifyReview(p: Principal, review: ReviewOwnership): void {
  assertCanReadReview(p, review);
  if (!isAdmin(p) && review.reviewer_sub !== p.sub) throw forbidden();
}

/** What a list of a project's reviews may contain for this caller. */
export type ReviewListScope = { kind: "all" } | { kind: "own"; sub: string };

export function reviewListScope(p: Principal, projectId: string): ReviewListScope {
  if (isAdmin(p)) return { kind: "all" };
  if (p.roles.has("faculty_instructor") && teachesProject(p.sub, projectId)) return { kind: "all" };
  return { kind: "own", sub: p.sub };
}

/** reviewer identity of a student_peer review: only admin sees it (T-22). */
export function canSeeReviewerIdentity(p: Principal, review: ReviewOwnership): boolean {
  return review.reviewer_role !== "student_peer" || isAdmin(p);
}

/** Aggregated project summary: admin, faculty of the course/lab, members of the project. */
export function assertCanReadProjectSummary(p: Principal, projectId: string): void {
  if (isAdmin(p)) return;
  if (p.roles.has("faculty_instructor") && teachesProject(p.sub, projectId)) return;
  if (isProjectMember(p.sub, projectId)) return;
  throw notFound("Project");
}
