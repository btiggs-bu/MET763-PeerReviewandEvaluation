// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", threat T-06 request log (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security.test.ts ("T-06 request log line has no body, comment or token")
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: one structured JSON log line per request: time, request id,
//   method, path WITHOUT query string, status, duration and caller sub. Never
//   logs bodies, comments, query strings, headers or tokens.
// =============================================================================

import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { Principal } from "./jwt";

export type LogSink = (line: string) => void;

export const consoleSink: LogSink = (line) => {
  process.stdout.write(`${line}\n`);
};

export function requestLogger(sink: LogSink) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = process.hrtime.bigint();
    const requestId = randomUUID();
    res.setHeader("X-Request-Id", requestId);
    res.on("finish", () => {
      const principal = res.locals.principal as Principal | undefined;
      const path = req.originalUrl.split("?")[0].slice(0, 512);
      sink(
        JSON.stringify({
          level: "info",
          msg: "request",
          time: new Date().toISOString(),
          request_id: requestId,
          method: req.method,
          path,
          status: res.statusCode,
          duration_ms: Number((process.hrtime.bigint() - start) / 1_000_000n),
          sub: principal?.sub ?? null,
        }),
      );
    });
    next();
  };
}
