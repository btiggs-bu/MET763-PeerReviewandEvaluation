// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", finding V-11 (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - docker compose up --build (migrate service exits 0 before app starts);
//     tests/security.test.ts (runtime role privileges)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: one-shot migration entry point (compose service "migrate").
//   Connects as the database owner (MIGRATION_DATABASE_URL), creates the
//   schema, seeds mock data and creates/updates the least-privilege runtime
//   role APP_DB_USER. The application process never holds these credentials.
// =============================================================================

import { Pool } from "pg";
import { migrateSchemaAndSeed } from "./schema";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export async function runMigration(adminUrl: string, user: string, password: string): Promise<void> {
  const pool = new Pool({ connectionString: adminUrl, max: 1 });
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const client = await pool.connect();
        try {
          await migrateSchemaAndSeed(client, { user, password });
        } finally {
          client.release();
        }
        return;
      } catch (err) {
        const code = (err as { code?: string }).code;
        const transient = code === "ECONNREFUSED" || code === "57P03" || code === "ENOTFOUND";
        if (!transient || attempt >= 30) throw err;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  runMigration(env("MIGRATION_DATABASE_URL"), env("APP_DB_USER"), env("APP_DB_PASSWORD"))
    .then(() => {
      console.log(JSON.stringify({ level: "info", msg: "migration complete" }));
    })
    .catch((err: unknown) => {
      const e = err as { name?: string; code?: string; message?: string };
      console.error(JSON.stringify({ level: "error", msg: "migration failed", name: e.name, code: e.code ?? null, detail: e.message }));
      process.exit(1);
    });
}
