// Tool: GitHub Copilot
// AI Contribution: 100%
// Verification: tests/auth.test.ts, tests/api.test.ts

import { createPublicKey, verify as verifySignature } from "node:crypto";
import type { JsonWebKey } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { HttpError } from "./errors";

export type AppRole = "admin" | "faculty_instructor" | "student_peer";

export interface Caller {
  sub: string;
  roles: AppRole[];
}

interface Jwks {
  keys: Array<JsonWebKey & { kid?: string; alg?: string; use?: string; key_ops?: string[]; kty?: string; crv?: string; n?: string }>;
}

interface JwtHeader {
  alg: string;
  kid: string;
  typ?: string;
  crit?: unknown;
  b64?: unknown;
}

interface JwtClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  iat: number;
  nbf: number;
  exp: number;
  jti: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request {
      caller?: Caller;
    }
  }
}

const ISSUER = process.env.JWT_ISSUER ?? "peer-review-mock";
const AUDIENCE = process.env.JWT_AUDIENCE ?? "peer-review-api";
const JWKS_URL = process.env.JWKS_URL ?? "http://mock-token-provider:4000/.well-known/jwks.json";
const ALLOWED_ALGORITHMS = new Set(["RS256", "ES256"]);
const ALLOWED_ROLES = new Set<AppRole>(["admin", "faculty_instructor", "student_peer"]);
let cachedJwks: Jwks | undefined;
let cachedAt = 0;
let pendingFetch: Promise<Jwks> | undefined;

function decodeBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Malformed base64url");
  return Buffer.from(value, "base64url");
}

function parseJsonSegment<T>(value: string): T {
  return JSON.parse(decodeBase64Url(value).toString("utf8")) as T;
}

async function loadJwks(force = false): Promise<Jwks> {
  if (!force && cachedJwks && Date.now() - cachedAt < 5 * 60 * 1000) return cachedJwks;
  if (pendingFetch) return pendingFetch;
  pendingFetch = (async () => {
    const response = await fetch(JWKS_URL, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`JWKS endpoint responded with ${response.status}`);
    const document: unknown = await response.json();
    if (document === null || typeof document !== "object"
      || !Array.isArray((document as { keys?: unknown }).keys)) throw new Error("Invalid JWKS document");
    const keys = (document as { keys: unknown[] }).keys;
    if (keys.some((key) => key === null || typeof key !== "object")) throw new Error("Invalid JWK");
    cachedJwks = document as Jwks;
    cachedAt = Date.now();
    return cachedJwks;
  })();
  try {
    return await pendingFetch;
  } finally {
    pendingFetch = undefined;
  }
}

function isClaims(value: unknown): value is JwtClaims {
  if (!value || typeof value !== "object") return false;
  const claims = value as Record<string, unknown>;
  return typeof claims.iss === "string"
    && typeof claims.sub === "string" && claims.sub.length > 0
    && (typeof claims.aud === "string" || Array.isArray(claims.aud)
      && claims.aud.every((item) => typeof item === "string"))
    && Number.isInteger(claims.iat) && Number.isInteger(claims.nbf) && Number.isInteger(claims.exp)
    && typeof claims.jti === "string" && claims.jti.length > 0
    && Array.isArray(claims.roles) && claims.roles.length > 0
    && claims.roles.every((role) => typeof role === "string");
}

function validKeyForAlgorithm(key: Jwks["keys"][number], algorithm: string): boolean {
  if (key.use !== undefined && key.use !== "sig") return false;
  if (key.key_ops !== undefined && !key.key_ops.includes("verify")) return false;
  if (key.alg !== undefined && key.alg !== algorithm) return false;
  if (algorithm === "RS256") {
    return key.kty === "RSA" && typeof key.n === "string"
      && Buffer.from(key.n, "base64url").length >= 256;
  }
  return algorithm === "ES256" && key.kty === "EC" && key.crv === "P-256";
}

export function normalizeRole(role: string): AppRole | undefined {
  if (role === "student") return "student_peer";
  return ALLOWED_ROLES.has(role as AppRole) ? role as AppRole : undefined;
}

export async function verifyAccessToken(token: string): Promise<Caller> {
  const segments = token.split(".");
  if (segments.length !== 3 || segments.some((segment) => segment.length === 0)) throw new Error("Malformed JWT");
  const header = parseJsonSegment<JwtHeader>(segments[0]);
  if (!header || !ALLOWED_ALGORITHMS.has(header.alg) || typeof header.kid !== "string"
    || header.crit !== undefined || header.b64 === false) throw new Error("Disallowed JWT header");
  const message = Buffer.from(`${segments[0]}.${segments[1]}`, "ascii");
  const signature = decodeBase64Url(segments[2]);
  let jwks = await loadJwks();
  let key = jwks.keys.find((candidate) => candidate.kid === header.kid);
  if (!key || !validKeyForAlgorithm(key, header.alg)) {
    jwks = await loadJwks(true);
    key = jwks.keys.find((candidate) => candidate.kid === header.kid);
  }
  if (!key || !validKeyForAlgorithm(key, header.alg)) throw new Error("No matching signing key");

  const publicKey = createPublicKey({ key, format: "jwk" });
  const verified = header.alg === "RS256"
    ? verifySignature("RSA-SHA256", message, publicKey, signature)
    : verifySignature("sha256", message, { key: publicKey, dsaEncoding: "ieee-p1363" }, signature);
  if (!verified) throw new Error("Invalid JWT signature");

  const claims: unknown = parseJsonSegment(segments[1]);
  if (!isClaims(claims)) throw new Error("Invalid required JWT claims");
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== ISSUER
    || !(typeof claims.aud === "string" ? claims.aud === AUDIENCE : claims.aud.includes(AUDIENCE))
    || claims.exp <= now || claims.nbf > now || claims.iat > now) {
    throw new Error("JWT claims validation failed");
  }
  const roles = claims.roles.map(normalizeRole);
  if (roles.some((role) => role === undefined)) throw new Error("Invalid role claim");
  return { sub: claims.sub, roles: [...new Set(roles as AppRole[])] };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const authorization = req.header("authorization");
  if (!authorization || !authorization.startsWith("Bearer ")) {
    next(new HttpError(401, "Bearer token required"));
    return;
  }
  try {
    req.caller = await verifyAccessToken(authorization.slice(7));
    next();
  } catch {
    next(new HttpError(401, "Invalid or expired access token"));
  }
}

export function hasRole(caller: Caller | undefined, ...roles: AppRole[]): boolean {
  return Boolean(caller && caller.roles.some((role) => roles.includes(role)));
}
