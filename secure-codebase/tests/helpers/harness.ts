// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 test helpers | jose 6.2.19 | pg
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layer D2 (verbatim in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - used by tests/api.test.ts and tests/security.test.ts (npm run test:integration)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: integration-test harness. At start it generates THROWAWAY key
//   pairs (never written to disk), serves their public keys as a JWKS on a
//   loopback port, runs the migration against the compose PostgreSQL
//   (docker-compose.override.yml publishes it on 127.0.0.1), resets the
//   business tables, and starts the real app in-process trusting that JWKS.
//   DB credentials come from TEST_ADMIN_DATABASE_URL / TEST_DATABASE_URL or
//   from the repository-root .env used by docker compose.
// =============================================================================

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { exportJWK, exportSPKI, generateKeyPair, SignJWT, type JWK, type JWTPayload } from "jose";
import { Pool } from "pg";
import { createApp } from "../../src/app";
import { loadConfig } from "../../src/config";
import { runMigration } from "../../src/migrate";

export const ISSUER = "https://issuer.test.local/";
export const AUDIENCE = "peer-review-evaluation-gateway-test";

// Mock users (src/mock/data.ts)
export const U = {
  RUIZ: "10000000-0000-4000-8000-000000000001", // faculty: CS763, lab_cybersec
  LEE: "10000000-0000-4000-8000-000000000002", // faculty: CS501, lab_hci
  NAIR: "10000000-0000-4000-8000-000000000003", // faculty: EC544, lab_robotics
  AVA: "20000000-0000-4000-8000-000000000001", // member P1, P6
  BEN: "20000000-0000-4000-8000-000000000002", // member P1, P7
  CHLOE: "20000000-0000-4000-8000-000000000003", // member P2
  DIEGO: "20000000-0000-4000-8000-000000000004", // member P3
  EMMA: "20000000-0000-4000-8000-000000000005", // member P4
  FARAH: "20000000-0000-4000-8000-000000000006", // member P5
  ADMIN: "40000000-0000-4000-8000-000000000001", // admin (identity only in the token)
} as const;

export const P = {
  P1: "30000000-0000-4000-8000-000000000001", // CS763, lab_cybersec
  P2: "30000000-0000-4000-8000-000000000002", // CS763, lab_cybersec
  P3: "30000000-0000-4000-8000-000000000003", // CS763, no lab
  P4: "30000000-0000-4000-8000-000000000004", // CS501, lab_robotics
  P5: "30000000-0000-4000-8000-000000000005", // CS501, lab_hci
  P7: "30000000-0000-4000-8000-000000000007", // EC544, lab_robotics
} as const;

const ROLE_OF: Record<string, string[]> = {
  [U.RUIZ]: ["faculty_instructor"],
  [U.LEE]: ["faculty_instructor"],
  [U.NAIR]: ["faculty_instructor"],
  [U.AVA]: ["student_peer"],
  [U.BEN]: ["student_peer"],
  [U.CHLOE]: ["student_peer"],
  [U.DIEGO]: ["student_peer"],
  [U.EMMA]: ["student_peer"],
  [U.FARAH]: ["student_peer"],
  [U.ADMIN]: ["admin"],
};

export interface Json {
  [key: string]: any;
}

export interface CallResult {
  status: number;
  body: Json;
  text: string;
  headers: Headers;
}

type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;

export interface SignOptions {
  alg?: "RS256" | "ES256";
  /** "rogue" signs with a key that is NOT in the JWKS (same kid as the real one). */
  key?: "trusted" | "rogue";
  kid?: string | null;
  extraHeader?: Record<string, unknown>;
}

function readRootEnv(): Record<string, string> {
  const file = process.env.TEST_ENV_FILE ?? resolve(process.cwd(), "..", ".env");
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function databaseUrls(): { admin: string; runtime: string; runtimeUser: string; runtimePassword: string } {
  const env = readRootEnv();
  const host = `127.0.0.1:${env.DB_HOST_PORT || "5432"}`;
  const db = env.POSTGRES_DB || "peer_review";
  const runtimeUser = env.APP_DB_USER || "prg_runtime";
  const runtimePassword = process.env.TEST_APP_DB_PASSWORD ?? env.APP_DB_PASSWORD ?? "";
  const admin = process.env.TEST_ADMIN_DATABASE_URL ?? `postgres://${env.POSTGRES_USER || "prg_owner"}:${env.POSTGRES_PASSWORD ?? ""}@${host}/${db}`;
  const runtime = process.env.TEST_DATABASE_URL ?? `postgres://${runtimeUser}:${runtimePassword}@${host}/${db}`;
  return { admin, runtime, runtimeUser, runtimePassword };
}

export class Harness {
  baseUrl = "";
  api = "";
  jwksUrl = "";
  readonly logs: string[] = [];
  adminPool!: Pool;
  appPool!: Pool;
  private servers: Server[] = [];
  private trustedRs!: KeyPair;
  private trustedEs!: KeyPair;
  private rogueRs!: KeyPair;
  private tokens = new Map<string, string>();
  /** One throwaway field key per harness (the cipher is process-wide). */
  readonly fieldKey = randomBytes(32).toString("base64");

  static async start(envOverrides: Record<string, string> = {}): Promise<Harness> {
    const h = new Harness();
    await h.init(envOverrides);
    return h;
  }

  private async init(envOverrides: Record<string, string>): Promise<void> {
    // Throwaway keys, generated per run, never written anywhere.
    this.trustedRs = await generateKeyPair("RS256", { extractable: true });
    this.trustedEs = await generateKeyPair("ES256", { extractable: true });
    this.rogueRs = await generateKeyPair("RS256", { extractable: true });
    const jwks = {
      keys: [
        { ...(await exportJWK(this.trustedRs.publicKey)), kid: "rs-1", alg: "RS256", use: "sig" },
        { ...(await exportJWK(this.trustedEs.publicKey)), kid: "es-1", alg: "ES256", use: "sig" },
      ] as JWK[],
    };
    const jwksServer = createServer((req, res) => {
      if (req.url === "/jwks.json") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(jwks));
      } else {
        res.writeHead(404).end();
      }
    });
    this.jwksUrl = `http://127.0.0.1:${await listen(jwksServer)}/jwks.json`;
    this.servers.push(jwksServer);

    const urls = databaseUrls();
    await runMigration(urls.admin, urls.runtimeUser, urls.runtimePassword);
    this.adminPool = new Pool({ connectionString: urls.admin, max: 2 });
    this.appPool = new Pool({ connectionString: urls.runtime, max: 10 });
    await this.adminPool.query("TRUNCATE review_scores, reviews, project_rubric_bindings, rubric_criteria, rubrics");

    this.baseUrl = await this.startApp(envOverrides);
    this.api = `${this.baseUrl}/api/v1/evaluations`;
  }

  /** Starts another instance of the app (same DB and JWKS) with env overrides. */
  async startApp(envOverrides: Record<string, string> = {}): Promise<string> {
    const config = loadConfig({
      PORT: "3000",
      DATABASE_URL: databaseUrls().runtime,
      JWKS_URL: this.jwksUrl,
      JWT_ISSUER: ISSUER,
      JWT_AUDIENCE: AUDIENCE,
      FIELD_ENCRYPTION_KEY: this.fieldKey,
      RATE_LIMIT_WINDOW_MS: "60000",
      RATE_LIMIT_WRITE_MAX: "100000",
      RATE_LIMIT_REPORTS_MAX: "100000",
      ...envOverrides,
    });
    const app = createApp(this.appPool, config, { log: (line) => this.logs.push(line) });
    const server = createServer(app);
    const port = await listen(server);
    this.servers.push(server);
    return `http://127.0.0.1:${port}`;
  }

  async sign(payload: JWTPayload, opts: SignOptions = {}): Promise<string> {
    const alg = opts.alg ?? "RS256";
    const pair = opts.key === "rogue" ? this.rogueRs : alg === "ES256" ? this.trustedEs : this.trustedRs;
    const kid = opts.kid === undefined ? (alg === "ES256" ? "es-1" : "rs-1") : opts.kid;
    const header: Record<string, unknown> = { alg, typ: "JWT", ...(kid === null ? {} : { kid }), ...opts.extraHeader };
    return new SignJWT(payload).setProtectedHeader(header as { alg: string }).sign(pair.privateKey);
  }

  /** Standard valid claims for a user; `over` overrides or (with undefined) removes claims. */
  claims(sub: string, over: Record<string, unknown> = {}): JWTPayload {
    const now = Math.floor(Date.now() / 1000);
    const base: Record<string, unknown> = { sub, iss: ISSUER, aud: AUDIENCE, iat: now, exp: now + 3600, roles: ROLE_OF[sub] ?? [] };
    for (const [k, v] of Object.entries(over)) {
      if (v === undefined) delete base[k];
      else base[k] = v;
    }
    return base as JWTPayload;
  }

  async token(sub: string): Promise<string> {
    let t = this.tokens.get(sub);
    if (!t) {
      t = await this.sign(this.claims(sub));
      this.tokens.set(sub, t);
    }
    return t;
  }

  /** Public key PEM of the trusted RSA key (for the HS256 key-confusion test). */
  async trustedPublicPem(): Promise<string> {
    return exportSPKI(this.trustedRs.publicKey);
  }

  /** The rogue key's public JWK (for jku / embedded-jwk header tests). */
  async roguePublicJwk(): Promise<JWK> {
    return { ...(await exportJWK(this.rogueRs.publicKey)), kid: "rs-1", alg: "RS256" };
  }

  /**
   * HTTP helper. `auth` is a user id (a valid token is minted), a raw token
   * string prefixed with "raw:", or null for no Authorization header.
   */
  async call(method: string, path: string, auth: string | null, body?: unknown, opts: { base?: string; rawBody?: string; headers?: Record<string, string> } = {}): Promise<CallResult> {
    const headers: Record<string, string> = { ...opts.headers };
    if (auth !== null) {
      headers.authorization = auth.startsWith("raw:") ? auth.slice(4) : `Bearer ${await this.token(auth)}`;
    }
    let payload: string | undefined;
    if (opts.rawBody !== undefined) {
      payload = opts.rawBody;
      headers["content-type"] ??= "application/json";
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers["content-type"] = "application/json";
    }
    const url = path.startsWith("http") ? path : `${opts.base ? `${opts.base}/api/v1/evaluations` : this.api}${path}`;
    const res = await fetch(url, { method, headers, body: payload });
    const text = await res.text();
    let parsed: Json = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = {};
    }
    return { status: res.status, body: parsed, text, headers: res.headers };
  }

  async close(): Promise<void> {
    for (const s of this.servers) {
      s.closeAllConnections();
      await new Promise((r) => s.close(() => r(undefined)));
    }
    await this.adminPool?.end();
    await this.appPool?.end();
  }
}

function listen(server: Server): Promise<number> {
  return new Promise((resolvePort, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolvePort((server.address() as AddressInfo).port));
  });
}
