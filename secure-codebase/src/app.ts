// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: "build every Domain 3 requirement and endpoint from
//   ProjectPortalDomainServices.pdf in functional-codebase/" (PA2 happy-path
//   prompt); PA3 measured run iteration 1 "harden the service (Layers A-E +
//   SERVICE CONTEXT)": JWT authentication on every business route (V-01),
//   100kb body limit (V-10), generic error responses (V-09), structured
//   request log (T-06). Full verbatim prompts in /.ai_logs/
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/api.test.ts and tests/security.test.ts
//   - Human review: PA2 version signed off by the student (Saniya Bhambhvani),
//     2026-11-17; PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: Express application: request log, health probes and API index
//   (public), the authenticated /api/v1/evaluations router, 404 and a generic
//   error handler that never returns driver/runtime errors to clients.
// =============================================================================

import express, { type Express, type NextFunction, type Request, type Response } from "express";
import type { Pool } from "pg";
import type { AppConfig } from "./config";
import { pingDatabase } from "./db";
import { HttpError } from "./errors";
import { evaluationsRouter } from "./routes/evaluations";
import { authenticate } from "./security/auth";
import { initFieldCipher } from "./security/crypto";
import { createTokenVerifier, remoteKeySet, type TokenVerifier } from "./security/jwt";
import { consoleSink, type LogSink, requestLogger } from "./security/requestLog";

export const SERVICE_NAME = "peer-review-evaluation-gateway";
export const JSON_BODY_LIMIT = "100kb";

export interface AppDeps {
  /** Overrides the JWKS-backed verifier (unit tests only). */
  verifier?: TokenVerifier;
  log?: LogSink;
}

interface BodyParserError {
  type?: string;
  status?: number;
}

export function createApp(pool: Pool, config: AppConfig, deps: AppDeps = {}): Express {
  initFieldCipher(config.fieldEncryptionKey);
  const verifier =
    deps.verifier ?? createTokenVerifier({ keys: remoteKeySet(config.jwksUrl), issuer: config.jwtIssuer, audience: config.jwtAudience });
  const log = deps.log ?? consoleSink;

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use(requestLogger(log));

  // ---- public: health/readiness and API index ----------------------------------
  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok", service: SERVICE_NAME });
  });

  app.get("/health/ready", async (_req: Request, res: Response) => {
    const dbUp = await pingDatabase(pool);
    res.status(dbUp ? 200 : 503).json({ status: dbUp ? "ready" : "unavailable", database: dbUp ? "up" : "down" });
  });

  app.get("/api/v1", (_req: Request, res: Response) => {
    res.status(200).json({
      service: SERVICE_NAME,
      domain: "Project Portal - Domain 3: Peer Review & Evaluation Gateway",
      version: "0.2.0",
    });
  });

  // ---- authenticated business API ----------------------------------------------
  app.use(
    "/api/v1/evaluations",
    authenticate(verifier),
    express.json({ limit: JSON_BODY_LIMIT, strict: true }),
    evaluationsRouter(pool, config.rateLimit),
  );

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: { message: "Route not found" } });
  });

  // Generic error handler: only HttpError messages (fixed, client-safe strings)
  // reach the client. Anything else is a 500 with a generic body.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { message: err.message } });
      return;
    }
    const bp = err as BodyParserError;
    if (bp?.type === "entity.parse.failed") {
      res.status(400).json({ error: { message: "Malformed JSON body" } });
      return;
    }
    if (bp?.type === "entity.too.large") {
      res.status(413).json({ error: { message: "Request body too large" } });
      return;
    }
    if (typeof bp?.status === "number" && bp.status >= 400 && bp.status < 500) {
      res.status(bp.status).json({ error: { message: "Bad request" } });
      return;
    }
    const e = err as { name?: string; code?: string };
    log(JSON.stringify({ level: "error", msg: "unhandled error", time: new Date().toISOString(), name: e?.name ?? "Error", code: e?.code ?? null }));
    res.status(500).json({ error: { message: "Internal server error" } });
  });

  return app;
}
