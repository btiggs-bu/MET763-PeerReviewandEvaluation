// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/api.test.ts

import { HttpError } from "./errors";
import type { ReviewInput, ScoreInput } from "./services/reviews";
import type { CriterionInput, RubricInput } from "./services/rubrics";

export function requireObject(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "Request body must be a JSON object");
  }
  return value as Record<string, unknown>;
}

function parseScores(value: unknown): ScoreInput[] {
  if (!Array.isArray(value) || value.length > 100) throw new HttpError(400, "scores must be an array");
  const seen = new Set<string>();
  return value.map((raw) => {
    const score = requireObject(raw);
    if (Object.keys(score).some((key) => !["criterion_id", "score", "feedback"].includes(key))) {
      throw new HttpError(400, "Unexpected score field");
    }
    if (typeof score.criterion_id !== "string" || !score.criterion_id
      || typeof score.score !== "number" || !Number.isFinite(score.score) || score.score < 0
      || (score.feedback !== undefined && (typeof score.feedback !== "string" || score.feedback.length > 5000))) {
      throw new HttpError(400, "Invalid score entry");
    }
    if (seen.has(score.criterion_id)) throw new HttpError(400, "Duplicate criterion_id");
    seen.add(score.criterion_id);
    return {
      criterion_id: score.criterion_id,
      score: score.score,
      ...(typeof score.feedback === "string" ? { feedback: score.feedback } : {}),
    };
  });
}

export function validateReviewBody(value: unknown): ReviewInput;
export function validateReviewBody(value: unknown, partial: true): Partial<ReviewInput>;
export function validateReviewBody(value: unknown, partial = false): ReviewInput | Partial<ReviewInput> {
  const body = requireObject(value);
  if (Object.keys(body).some((key) => !["comment", "scores"].includes(key))) {
    throw new HttpError(400, "Unexpected review field");
  }
  if (body.comment !== undefined && (typeof body.comment !== "string" || body.comment.length > 10000)) {
    throw new HttpError(400, "comment must be a string of at most 10000 characters");
  }
  if (!partial && !("scores" in body)) throw new HttpError(400, "scores are required");
  const scores = "scores" in body ? parseScores(body.scores) : undefined;
  const comment = typeof body.comment === "string" ? body.comment : undefined;
  if (!partial) {
    if (scores === undefined) throw new HttpError(400, "scores are required");
    return { ...(comment === undefined ? {} : { comment }), scores };
  }
  return {
    ...(comment === undefined ? {} : { comment }),
    ...(scores === undefined ? {} : { scores }),
  };
}

function parseCriteria(value: unknown): CriterionInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new HttpError(400, "criteria must contain between 1 and 50 entries");
  }
  let count = 0;
  const parseLevel = (items: unknown[], depth: number): CriterionInput[] => items.map((raw) => {
    count += 1;
    if (count > 100 || depth > 4) throw new HttpError(400, "Rubric criteria hierarchy is too large or deep");
    const item = requireObject(raw);
    if (Object.keys(item).some((key) => !["title", "description", "weight", "max_points", "subcriteria"].includes(key))) {
      throw new HttpError(400, "Unexpected criterion field");
    }
    if (typeof item.title !== "string" || !item.title.trim() || item.title.length > 200) {
      throw new HttpError(400, "Criterion title must be a non-empty string of at most 200 characters");
    }
    if (item.description !== undefined && (typeof item.description !== "string" || item.description.length > 2000)) {
      throw new HttpError(400, "Invalid criterion description");
    }
    const weight = item.weight === undefined ? 1 : item.weight;
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 || weight > 10000) {
      throw new HttpError(400, "Criterion weight must be a positive number");
    }
    if (item.max_points !== undefined && (typeof item.max_points !== "number" || !Number.isFinite(item.max_points)
      || item.max_points <= 0 || item.max_points > 100000)) {
      throw new HttpError(400, "max_points must be a positive number");
    }
    let subcriteria: CriterionInput[] | undefined;
    if (item.subcriteria !== undefined) {
      if (!Array.isArray(item.subcriteria) || item.subcriteria.length === 0) {
        throw new HttpError(400, "subcriteria must be a non-empty array");
      }
      subcriteria = parseLevel(item.subcriteria, depth + 1);
    }
    if (subcriteria && item.max_points !== undefined) throw new HttpError(400, "Only leaf criteria may have max_points");
    if (!subcriteria && item.max_points === undefined) throw new HttpError(400, "Leaf criteria require max_points");
    return {
      title: item.title.trim(),
      ...(typeof item.description === "string" ? { description: item.description } : {}),
      weight,
      ...(typeof item.max_points === "number" ? { max_points: item.max_points } : {}),
      ...(subcriteria ? { subcriteria } : {}),
    };
  });
  return parseLevel(value, 0);
}

export function validateRubricBody(value: unknown): RubricInput;
export function validateRubricBody(value: unknown, partial: true): Partial<RubricInput>;
export function validateRubricBody(value: unknown, partial = false): RubricInput | Partial<RubricInput> {
  const body = requireObject(value);
  const allowed = new Set(["title", "description", "scope_type", "scope_id", "criteria"]);
  if (Object.keys(body).some((key) => !allowed.has(key))) throw new HttpError(400, "Unexpected rubric field");
  if (body.title !== undefined && (typeof body.title !== "string" || !body.title.trim() || body.title.length > 200)) {
    throw new HttpError(400, "title must be a non-empty string of at most 200 characters");
  }
  if (body.description !== undefined && body.description !== null
    && (typeof body.description !== "string" || body.description.length > 2000)) {
    throw new HttpError(400, "description must be a string of at most 2000 characters");
  }
  if (body.scope_type !== undefined && body.scope_type !== "project" && body.scope_type !== "course" && body.scope_type !== "lab") {
    throw new HttpError(400, "Invalid scope_type");
  }
  if (body.scope_id !== undefined && (typeof body.scope_id !== "string" || !body.scope_id)) {
    throw new HttpError(400, "scope_id is required");
  }
  if (!partial && (body.title === undefined || body.scope_type === undefined || body.scope_id === undefined || body.criteria === undefined)) {
    throw new HttpError(400, "title, scope_type, scope_id, and criteria are required");
  }
  const criteria = body.criteria === undefined ? undefined : parseCriteria(body.criteria);
  const description = typeof body.description === "string" ? body.description : undefined;
  if (!partial) {
    if (typeof body.title !== "string" || typeof body.scope_id !== "string"
      || body.scope_type !== "project" && body.scope_type !== "course" && body.scope_type !== "lab"
      || criteria === undefined) throw new HttpError(400, "Invalid rubric");
    return {
      title: body.title.trim(),
      scope_type: body.scope_type,
      scope_id: body.scope_id,
      criteria,
      ...(description === undefined ? {} : { description }),
    };
  }
  return {
    ...(typeof body.title === "string" ? { title: body.title.trim() } : {}),
    ...(body.scope_type === "project" || body.scope_type === "course" || body.scope_type === "lab"
      ? { scope_type: body.scope_type } : {}),
    ...(typeof body.scope_id === "string" ? { scope_id: body.scope_id } : {}),
    ...(criteria === undefined ? {} : { criteria }),
    ...(description === undefined ? {} : { description }),
  };
}
