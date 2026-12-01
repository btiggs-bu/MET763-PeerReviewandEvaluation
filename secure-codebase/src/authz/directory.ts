// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layer B3 membership data (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security-unit.test.ts (authorization policy)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: read-only lookups over src/mock/data.ts (users, projects,
//   project members, who teaches which course/lab). The only source of
//   membership facts for authorization; token claims are never used for this.
// =============================================================================

import { PROJECTS, TEACHING, USERS, type MockProject } from "../mock/data";

const usersById = new Map(USERS.map((u) => [u.id, u]));
const projectsById = new Map(PROJECTS.map((p) => [p.id, p]));
const teachingByUser = new Map(TEACHING.map((t) => [t.userId, t]));

export function isKnownUser(sub: string): boolean {
  return usersById.has(sub);
}

export function findProject(projectId: string): MockProject | undefined {
  return projectsById.get(projectId);
}

export function isProjectMember(sub: string, projectId: string): boolean {
  return findProject(projectId)?.memberIds.includes(sub) ?? false;
}

export function teachesCourse(sub: string, courseId: string): boolean {
  return teachingByUser.get(sub)?.courseIds.includes(courseId) ?? false;
}

export function teachesLab(sub: string, labId: string): boolean {
  return teachingByUser.get(sub)?.labIds.includes(labId) ?? false;
}

/** Faculty of the project's course OR the project's lab. */
export function teachesProject(sub: string, projectId: string): boolean {
  const p = findProject(projectId);
  if (!p) return false;
  return teachesCourse(sub, p.courseId) || (p.labId !== null && teachesLab(sub, p.labId));
}
