// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", finding V-04 report export (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security.test.ts (student -> 403, faculty of another course -> 403,
//     faculty report limited to their courses/labs)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: authorization policy for /reports and comment keyword search.
//   admin: every project. faculty_instructor: only projects of courses/labs they
//   teach, and every requested course_id/lab_id/project_id must be theirs.
//   Everyone else: 403.
// =============================================================================

import { forbidden } from "../errors";
import type { Principal } from "../security/jwt";
import { teachesCourse, teachesLab, teachesProject } from "./directory";
import { isAdmin } from "./reviewPolicy";

export interface ReportScope {
  course_id?: string;
  lab_id?: string;
  project_id?: string;
}

/** Returns the predicate selecting the projects this caller may see in a report. */
export function authorizeReport(p: Principal, scope: ReportScope): (projectId: string) => boolean {
  if (isAdmin(p)) return () => true;
  if (!p.roles.has("faculty_instructor")) throw forbidden();
  if (scope.course_id !== undefined && !teachesCourse(p.sub, scope.course_id)) throw forbidden();
  if (scope.lab_id !== undefined && !teachesLab(p.sub, scope.lab_id)) throw forbidden();
  if (scope.project_id !== undefined && !teachesProject(p.sub, scope.project_id)) throw forbidden();
  return (projectId: string) => teachesProject(p.sub, projectId);
}
