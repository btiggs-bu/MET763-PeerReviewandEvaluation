// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/auth.test.ts, tests/api.test.ts

import type { Caller } from "./auth";
import { PROJECTS } from "./mock/data";

const FACULTY_COURSES: Record<string, string[]> = {
  "10000000-0000-4000-8000-000000000001": ["CS763"],
  "10000000-0000-4000-8000-000000000002": ["CS501"],
  "10000000-0000-4000-8000-000000000003": ["EC544"],
};

const FACULTY_LABS: Record<string, string[]> = {
  "10000000-0000-4000-8000-000000000001": ["lab_cybersec"],
  "10000000-0000-4000-8000-000000000002": ["lab_robotics"],
  "10000000-0000-4000-8000-000000000003": ["lab_robotics"],
};

export function projectContext(projectId: string) {
  return PROJECTS.find((project) => project.id === projectId);
}

export function isProjectMember(caller: Caller, projectId: string): boolean {
  return projectContext(projectId)?.memberIds.includes(caller.sub) ?? false;
}

export function teachesProject(caller: Caller, projectId: string): boolean {
  const project = projectContext(projectId);
  if (!project) return false;
  return (FACULTY_COURSES[caller.sub] ?? []).includes(project.courseId)
    || (project.labId !== null && (FACULTY_LABS[caller.sub] ?? []).includes(project.labId));
}

export function canReadReview(caller: Caller, reviewerSub: string, projectId: string): boolean {
  return caller.roles.includes("admin")
    || caller.sub === reviewerSub
    || (caller.roles.includes("faculty_instructor") && teachesProject(caller, projectId));
}

export function canAccessProjectReport(caller: Caller, projectId: string): boolean {
  return caller.roles.includes("admin")
    || caller.roles.includes("student_peer") && isProjectMember(caller, projectId)
    || caller.roles.includes("faculty_instructor") && teachesProject(caller, projectId);
}

export function canAccessCourse(caller: Caller, courseId: string): boolean {
  if (caller.roles.includes("admin")) return true;
  return caller.roles.includes("faculty_instructor") && (FACULTY_COURSES[caller.sub] ?? []).includes(courseId);
}

export function canAccessLab(caller: Caller, labId: string): boolean {
  if (caller.roles.includes("admin")) return true;
  return caller.roles.includes("faculty_instructor") && (FACULTY_LABS[caller.sub] ?? []).includes(labId);
}

export function canReadPeerIdentity(caller: Caller, reviewerSub: string): boolean {
  return caller.roles.includes("admin") || caller.sub === reviewerSub;
}
