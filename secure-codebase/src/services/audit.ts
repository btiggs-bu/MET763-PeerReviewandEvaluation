// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", threat T-06 (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security.test.ts (audit rows written; runtime role cannot UPDATE)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: append one audit_log row. Always called with the transaction
//   client of the write it records, so the audit row commits or rolls back
//   together with the change. Never records comments or scores.
// =============================================================================

import type { PoolClient } from "pg";

export type AuditAction = "create" | "update" | "delete";
export type AuditObject = "rubric" | "review";

export async function writeAudit(client: PoolClient, actorSub: string, action: AuditAction, objectType: AuditObject, objectId: string): Promise<void> {
  await client.query("INSERT INTO audit_log (actor_sub, action, object_type, object_id) VALUES ($1, $2, $3, $4)", [actorSub, action, objectType, objectId]);
}
