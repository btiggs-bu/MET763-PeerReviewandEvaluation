// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | express-rate-limit 8.7.5
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", threat T-12 (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security.test.ts ("T-12 per-user rate limit returns 429")
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: per-user (token sub) rate limiters for write routes and
//   /reports. Mounted after authentication. Limits come from env vars
//   RATE_LIMIT_WINDOW_MS, RATE_LIMIT_WRITE_MAX, RATE_LIMIT_REPORTS_MAX.
//   In-memory store: limits are per app instance.
// =============================================================================

import type { Request, RequestHandler, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { principalOf } from "./auth";

export function perUserLimiter(name: string, limit: number, windowMs: number): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (_req: Request, res: Response) => `${name}:${principalOf(res).sub}`,
    handler: (_req: Request, res: Response) => {
      res.status(429).json({ error: { message: "Too many requests" } });
    },
  });
}
