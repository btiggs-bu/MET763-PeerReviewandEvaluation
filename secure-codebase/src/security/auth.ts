// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layer B1, finding V-01 (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security.test.ts (missing/malformed/invalid token -> 401)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: Express middleware that requires a Bearer JWT and stores the
//   verified Principal in res.locals. Any failure -> 401 with a generic body.
// =============================================================================

import type { NextFunction, Request, Response } from "express";
import type { Principal, TokenVerifier } from "./jwt";

const BEARER_RE = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*)$/i;
const MAX_TOKEN_LENGTH = 8192;

function unauthorized(res: Response): void {
  res.setHeader("WWW-Authenticate", 'Bearer realm="api"');
  res.status(401).json({ error: { message: "Unauthorized" } });
}

export function authenticate(verify: TokenVerifier) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization;
    if (typeof header !== "string" || header.length > MAX_TOKEN_LENGTH) {
      unauthorized(res);
      return;
    }
    const match = BEARER_RE.exec(header.trim());
    if (!match) {
      unauthorized(res);
      return;
    }
    let principal: Principal;
    try {
      principal = await verify(match[1]);
    } catch {
      unauthorized(res);
      return;
    }
    res.locals.principal = principal;
    next();
  };
}

export function principalOf(res: Response): Principal {
  const p = res.locals.principal as Principal | undefined;
  if (!p) throw new Error("Route reached without authentication");
  return p;
}
