// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: "build every Domain 3 requirement and endpoint from
//   ProjectPortalDomainServices.pdf in functional-codebase/" (PA2 happy-path
//   prompt); PA3 measured run iteration 1 "harden the service (Layers A-E +
//   SERVICE CONTEXT)": rubric management authorization (V-04), created_by from
//   token (V-03), in-use check and binding changes inside the write
//   transaction under locks (V-07), pagination (V-10), audit rows (T-06).
//   Full verbatim prompts in /.ai_logs/
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/api.test.ts (rubric happy paths) and tests/security.test.ts
//   - Human review: PA2 version signed off by the student (Saniya Bhambhvani),
//     2026-11-17; PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: rubric management (functional requirement 1): hierarchical
//   criteria, project/course/lab scoping and project-to-rubric binding.
// =============================================================================

import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { assertCanManageRubricScope, type ScopeType } from "../authz/rubricPolicy";
import { type Db, lockBindingsExclusive, query, withTransaction } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import type { Principal } from "../security/jwt";
import type { CriterionBody, RubricCreateBody, RubricUpdateBody } from "../validation";
import { writeAudit } from "./audit";
import { buildCriteriaTree, type CriterionNode, type CriterionRow } from "./scoring";

export interface Rubric {
  id: string;
  title: string;
  description: string | null;
  scope_type: string;
  scope_id: string;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
  in_use: boolean;
  bound_project_ids: string[];
  criteria: CriterionNode[];
}

interface RubricRow {
  id: string;
  title: string;
  description: string | null;
  scope_type: string;
  scope_id: string;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

/** Depth is bounded by validation (max 5 levels, 200 nodes), so recursion is bounded. */
async function insertCriteria(client: PoolClient, rubricId: string, items: CriterionBody[], parentId: string | null): Promise<void> {
  for (const [index, c] of items.entries()) {
    const id = randomUUID();
    await query(
      client,
      `INSERT INTO rubric_criteria (id, rubric_id, parent_id, title, description, weight, max_points, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, rubricId, parentId, c.title, c.description ?? null, c.weight ?? 1, c.max_points ?? null, index],
    );
    if (c.subcriteria && c.subcriteria.length > 0) {
      await insertCriteria(client, rubricId, c.subcriteria, id);
    }
  }
}

/**
 * Re-evaluates which rubric governs each project. The most specific scope wins
 * (project > course > lab); ties go to the newest rubric. Projects that already
 * have reviews keep their current rubric so existing grades stay consistent.
 * Caller must hold lockBindingsExclusive in the same transaction.
 */
export async function recomputeBindings(client: PoolClient): Promise<void> {
  await query(
    client,
    `DELETE FROM project_rubric_bindings b
     WHERE NOT EXISTS (SELECT 1 FROM reviews r WHERE r.project_id = b.project_id)`,
  );
  await query(
    client,
    `INSERT INTO project_rubric_bindings (project_id, rubric_id)
     SELECT DISTINCT ON (p.id) p.id, r.id
     FROM projects p
     JOIN rubrics r
       ON (r.scope_type = 'project' AND r.scope_id = p.id::text)
       OR (r.scope_type = 'course'  AND r.scope_id = p.course_id)
       OR (r.scope_type = 'lab'     AND r.scope_id = p.lab_id)
     WHERE NOT EXISTS (SELECT 1 FROM project_rubric_bindings b WHERE b.project_id = p.id)
     ORDER BY p.id,
              CASE r.scope_type WHEN 'project' THEN 1 WHEN 'course' THEN 2 ELSE 3 END,
              r.created_at DESC
     ON CONFLICT (project_id) DO NOTHING`,
  );
}

export async function loadCriteriaTree(db: Db, rubricId: string): Promise<CriterionNode[]> {
  const rows = await query<CriterionRow>(
    db,
    `SELECT id, parent_id, title, description, weight, max_points, position
     FROM rubric_criteria WHERE rubric_id = $1 ORDER BY position`,
    [rubricId],
  );
  return buildCriteriaTree(rows.rows);
}

async function hydrate(db: Db, row: RubricRow): Promise<Rubric> {
  const [criteria, bindings, usage] = await Promise.all([
    loadCriteriaTree(db, row.id),
    query<{ project_id: string }>(db, "SELECT project_id FROM project_rubric_bindings WHERE rubric_id = $1 ORDER BY project_id", [row.id]),
    query<{ count: number }>(db, "SELECT count(*) AS count FROM reviews WHERE rubric_id = $1", [row.id]),
  ]);
  return {
    ...row,
    in_use: usage.rows[0].count > 0,
    bound_project_ids: bindings.rows.map((b) => b.project_id),
    criteria,
  };
}

export async function getRubric(db: Db, rubricId: string): Promise<Rubric> {
  const result = await query<RubricRow>(db, "SELECT * FROM rubrics WHERE id = $1", [rubricId]);
  if (result.rows.length === 0) throw notFound("Rubric");
  return hydrate(db, result.rows[0]);
}

async function assertScopeExists(db: Db, scopeType: ScopeType, scopeId: string): Promise<void> {
  const sql: Record<ScopeType, string> = {
    project: "SELECT 1 FROM projects WHERE id::text = $1",
    course: "SELECT 1 FROM courses WHERE id = $1",
    lab: "SELECT 1 FROM labs WHERE id = $1",
  };
  const result = await query(db, sql[scopeType], [scopeId]);
  if (result.rows.length === 0) throw badRequest("Invalid body field 'scope_id': unknown scope");
}

export async function createRubric(pool: Pool, principal: Principal, input: RubricCreateBody): Promise<Rubric> {
  assertCanManageRubricScope(principal, input.scope_type, input.scope_id);
  await assertScopeExists(pool, input.scope_type, input.scope_id);
  const id = randomUUID();
  await withTransaction(pool, async (client) => {
    await lockBindingsExclusive(client);
    await query(
      client,
      `INSERT INTO rubrics (id, title, description, scope_type, scope_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, input.title, input.description ?? null, input.scope_type, input.scope_id, principal.sub],
    );
    await insertCriteria(client, id, input.criteria, null);
    await recomputeBindings(client);
    await writeAudit(client, principal.sub, "create", "rubric", id);
  });
  return getRubric(pool, id);
}

export interface RubricFilter {
  project_id?: string;
  course_id?: string;
  lab_id?: string;
  limit?: number;
  offset?: number;
}

export async function listRubrics(db: Db, filter: RubricFilter): Promise<Rubric[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  if (filter.project_id) {
    values.push(filter.project_id);
    where.push(
      `((r.scope_type = 'project' AND r.scope_id = $${values.length})
        OR r.id IN (SELECT rubric_id FROM project_rubric_bindings WHERE project_id::text = $${values.length}))`,
    );
  }
  if (filter.course_id) {
    values.push(filter.course_id);
    where.push(`(r.scope_type = 'course' AND r.scope_id = $${values.length})`);
  }
  if (filter.lab_id) {
    values.push(filter.lab_id);
    where.push(`(r.scope_type = 'lab' AND r.scope_id = $${values.length})`);
  }
  values.push(filter.limit ?? 50, filter.offset ?? 0);
  const sql = `SELECT r.* FROM rubrics r ${where.length ? `WHERE ${where.join(" OR ")}` : ""}
               ORDER BY r.created_at DESC, r.id LIMIT $${values.length - 1} OFFSET $${values.length}`;
  const result = await query<RubricRow>(db, sql, values);
  return Promise.all(result.rows.map((row) => hydrate(db, row)));
}

/**
 * Locks the rubric row FOR UPDATE inside the transaction, checks the caller may
 * manage it, then checks "in use". Review writes hold FOR SHARE on the same row,
 * so the in-use answer cannot change before this transaction commits (V-07).
 */
async function lockRubricForChange(client: PoolClient, principal: Principal, rubricId: string): Promise<RubricRow> {
  const result = await query<RubricRow>(client, "SELECT * FROM rubrics WHERE id = $1 FOR UPDATE", [rubricId]);
  if (result.rows.length === 0) throw notFound("Rubric");
  const row = result.rows[0];
  assertCanManageRubricScope(principal, row.scope_type as ScopeType, row.scope_id);
  const usage = await query<{ count: number }>(client, "SELECT count(*) AS count FROM reviews WHERE rubric_id = $1", [rubricId]);
  if (usage.rows[0].count > 0) {
    throw conflict("Rubric is in use by submitted reviews and cannot be modified or deleted");
  }
  return row;
}

export async function updateRubric(pool: Pool, principal: Principal, rubricId: string, input: RubricUpdateBody): Promise<Rubric> {
  if (input.scope_type !== undefined && input.scope_id !== undefined) {
    assertCanManageRubricScope(principal, input.scope_type, input.scope_id);
  }
  await withTransaction(pool, async (client) => {
    await lockBindingsExclusive(client);
    const existing = await lockRubricForChange(client, principal, rubricId);
    if (input.scope_type !== undefined && input.scope_id !== undefined) {
      await assertScopeExists(client, input.scope_type, input.scope_id);
    }
    await query(
      client,
      `UPDATE rubrics SET title = $2, description = $3, scope_type = $4, scope_id = $5, updated_at = now()
       WHERE id = $1`,
      [
        rubricId,
        input.title ?? existing.title,
        input.description ?? existing.description,
        input.scope_type ?? existing.scope_type,
        input.scope_id ?? existing.scope_id,
      ],
    );
    if (input.criteria) {
      await query(client, "DELETE FROM rubric_criteria WHERE rubric_id = $1", [rubricId]);
      await insertCriteria(client, rubricId, input.criteria, null);
    }
    await query(client, "DELETE FROM project_rubric_bindings WHERE rubric_id = $1", [rubricId]);
    await recomputeBindings(client);
    await writeAudit(client, principal.sub, "update", "rubric", rubricId);
  });
  return getRubric(pool, rubricId);
}

export async function deleteRubric(pool: Pool, principal: Principal, rubricId: string): Promise<void> {
  await withTransaction(pool, async (client) => {
    await lockBindingsExclusive(client);
    await lockRubricForChange(client, principal, rubricId);
    await query(client, "DELETE FROM project_rubric_bindings WHERE rubric_id = $1", [rubricId]);
    await query(client, "DELETE FROM rubrics WHERE id = $1", [rubricId]);
    await recomputeBindings(client);
    await writeAudit(client, principal.sub, "delete", "rubric", rubricId);
  });
}

/**
 * Governing rubric of a project, read inside the caller's write transaction
 * with FOR SHARE on both the binding and the rubric row (V-07).
 */
export async function lockGoverningRubric(client: PoolClient, projectId: string): Promise<string | null> {
  const binding = await query<{ rubric_id: string }>(client, "SELECT rubric_id FROM project_rubric_bindings WHERE project_id = $1 FOR SHARE", [projectId]);
  const rubricId = binding.rows[0]?.rubric_id ?? null;
  if (rubricId) await query(client, "SELECT id FROM rubrics WHERE id = $1 FOR SHARE", [rubricId]);
  return rubricId;
}

/** Locks a known rubric row FOR SHARE (review update path). */
export async function lockRubricShared(client: PoolClient, rubricId: string): Promise<void> {
  await query(client, "SELECT id FROM rubrics WHERE id = $1 FOR SHARE", [rubricId]);
}
