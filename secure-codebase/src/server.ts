// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: "build every Domain 3 requirement and endpoint from
//   ProjectPortalDomainServices.pdf in functional-codebase/" (PA2 happy-path
//   prompt); PA3 measured run iteration 1 "harden the service (Layers A-E +
//   SERVICE CONTEXT)": refuse to start on bad config (B4), no DDL at start
//   (V-11). Full verbatim prompts in /.ai_logs/
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - docker compose up --build; tests/security-unit.test.ts (config)
//   - Human review: PA2 version signed off by the student (Saniya Bhambhvani),
//     2026-11-17; PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: process entry point: validate config, wait for the database,
//   start HTTP. Schema and seed data are created by src/migrate.ts (compose
//   service "migrate"), never by this process.
// =============================================================================

import { createApp, SERVICE_NAME } from "./app";
import { ConfigError, loadConfig } from "./config";
import { closePool, getPool, pingDatabase } from "./db";

function logLine(level: "info" | "error", msg: string, extra: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...extra });
  if (level === "error") console.error(line);
  else console.log(line);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = getPool(config.databaseUrl);

  // The database container can take a moment to accept connections.
  for (let attempt = 1; !(await pingDatabase(pool)); attempt++) {
    if (attempt >= 30) throw new Error("Database not reachable");
    logLine("info", "database not ready, retrying", { attempt });
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  const app = createApp(pool, config);
  const server = app.listen(config.port, () => {
    logLine("info", `${SERVICE_NAME} listening`, { port: config.port });
  });

  const shutdown = (signal: string): void => {
    logLine("info", "shutting down", { signal });
    server.close(() => {
      closePool()
        .catch(() => logLine("error", "error closing DB pool"))
        .finally(() => process.exit(0));
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err: unknown) => {
  // ConfigError messages name the variable, never its value.
  const message = err instanceof ConfigError ? err.message : "Fatal startup error";
  logLine("error", message, { name: (err as Error)?.name ?? "Error" });
  process.exit(1);
});
