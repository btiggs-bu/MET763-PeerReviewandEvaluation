// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", finding V-04 (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security-unit.test.ts and tests/security.test.ts (student and
//     non-teaching faculty -> 403 on rubric create/update/delete)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: authorization policy for rubric management. Only admin or a
//   faculty_instructor who teaches the target course/lab (for a project scope:
//   the project's course or lab) may create, update or delete a rubric.
//   Reading rubrics is open to any authenticated caller (reviewers need them).
// =============================================================================

import { forbidden } from "../errors";
import type { Principal } from "../security/jwt";
import { teachesCourse, teachesLab, teachesProject } from "./directory";
import { isAdmin } from "./reviewPolicy";

export type ScopeType = "project" | "course" | "lab";

export function canManageRubricScope(p: Principal, scopeType: ScopeType, scopeId: string): boolean {
  if (isAdmin(p)) return true;
  if (!p.roles.has("faculty_instructor")) return false;
  switch (scopeType) {
    case "course":
      return teachesCourse(p.sub, scopeId);
    case "lab":
      return teachesLab(p.sub, scopeId);
    case "project":
      return teachesProject(p.sub, scopeId);
    default:
      return false;
  }
}

export function assertCanManageRubricScope(p: Principal, scopeType: ScopeType, scopeId: string): void {
  if (!canManageRubricScope(p, scopeType, scopeId)) throw forbidden();
}
