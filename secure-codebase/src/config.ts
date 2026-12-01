// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA2 happy-path prompt "build every Domain 3 requirement and
//   endpoint ..."; PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)": fail-fast validation of JWT, encryption-key, DB
//   and rate-limit settings; PA3 post-measured hardening task 4: explicit
//   JWKS_ALLOW_HTTP_HOSTS opt-in (empty by default, set only by
//   docker-compose.e2e.yml) for a plain-http JWKS on named non-loopback hosts
//   (full verbatim prompts in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - PA3: tests/security-unit.test.ts (config refuses missing/short key,
//     JWKS_ALLOW_HTTP_HOSTS opt-in accepted only for the listed host),
//     npm run test:integration, Semgrep 1.150.0
//   - Human review: PA2 version signed off by the student (Saniya Bhambhvani),
//     2026-11-17; PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: reads and validates runtime configuration from environment
//   variables. Throws ConfigError (naming the variable, never its value) so the
//   service refuses to start with a missing or malformed setting.
// =============================================================================

import { loadFieldKey } from "./security/crypto";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface RateLimitConfig {
  windowMs: number;
  writeMax: number;
  reportsMax: number;
}

export interface AppConfig {
  port: number;
  databaseUrl: string;
  jwksUrl: string;
  jwtIssuer: string;
  jwtAudience: string;
  fieldEncryptionKey: Buffer;
  rateLimit: RateLimitConfig;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === "") {
    throw new ConfigError(`Missing required environment variable ${name}`);
  }
  return value.trim();
}

function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (!/^\d{1,9}$/.test(raw.trim())) throw new ConfigError(`Environment variable ${name} must be a positive integer`);
  const n = Number.parseInt(raw.trim(), 10);
  if (n < 1) throw new ConfigError(`Environment variable ${name} must be a positive integer`);
  return n;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** One DNS hostname (e.g. a Compose service name). No wildcards, ports, schemes or IP ranges. */
const HOSTNAME_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/**
 * JWKS_ALLOW_HTTP_HOSTS: comma-separated hostnames that may serve the JWKS over
 * plain http. Empty/unset by default, so production requires https. It exists
 * only for the e2e stack (docker-compose.e2e.yml), where the app container
 * reaches the mock issuer as http://token-issuer:9000. The base
 * docker-compose.yml does not pass this variable to the app at all.
 */
export function parseAllowHttpHosts(raw: string | undefined): ReadonlySet<string> {
  if (raw === undefined || raw.trim() === "") return new Set();
  const hosts = raw.split(",").map((h) => h.trim().toLowerCase());
  for (const h of hosts) {
    if (!HOSTNAME_RE.test(h)) throw new ConfigError("Environment variable JWKS_ALLOW_HTTP_HOSTS must be a comma-separated list of hostnames");
  }
  return new Set(hosts);
}

/**
 * JWKS must be fetched over HTTPS; plain HTTP is accepted only for a loopback
 * test server or a host explicitly listed in JWKS_ALLOW_HTTP_HOSTS.
 */
export function validateJwksUrl(raw: string, allowHttpHosts: ReadonlySet<string> = new Set()): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("Environment variable JWKS_URL must be an absolute URL");
  }
  const loopbackHttp = url.protocol === "http:" && (LOOPBACK_HOSTS.has(url.hostname) || allowHttpHosts.has(url.hostname));
  if (url.protocol !== "https:" && !loopbackHttp) {
    throw new ConfigError("Environment variable JWKS_URL must use https");
  }
  if (url.username || url.password) throw new ConfigError("Environment variable JWKS_URL must not contain credentials");
  return url.toString();
}

function fieldKey(env: NodeJS.ProcessEnv): Buffer {
  try {
    return loadFieldKey(env.FIELD_ENCRYPTION_KEY);
  } catch (err) {
    throw new ConfigError((err as Error).message);
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = positiveInt(env, "PORT", 3000);
  if (port > 65535) throw new ConfigError("Environment variable PORT must be a valid port");
  return {
    port,
    databaseUrl: required(env, "DATABASE_URL"),
    jwksUrl: validateJwksUrl(required(env, "JWKS_URL"), parseAllowHttpHosts(env.JWKS_ALLOW_HTTP_HOSTS)),
    jwtIssuer: required(env, "JWT_ISSUER"),
    jwtAudience: required(env, "JWT_AUDIENCE"),
    fieldEncryptionKey: fieldKey(env),
    rateLimit: {
      windowMs: positiveInt(env, "RATE_LIMIT_WINDOW_MS", 60_000),
      writeMax: positiveInt(env, "RATE_LIMIT_WRITE_MAX", 30),
      reportsMax: positiveInt(env, "RATE_LIMIT_REPORTS_MAX", 10),
    },
  };
}
