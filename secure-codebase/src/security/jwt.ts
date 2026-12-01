// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | jose 6.2.19
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: PA3 measured run iteration 1 "harden the service (Layers
//   A-E + SERVICE CONTEXT)", Layers B1/B2, finding V-01
//   (full verbatim prompt in /.ai_logs/)
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security-unit.test.ts (verifier with a local JWKS) and
//     tests/security.test.ts (expired, wrong iss/aud, foreign key, alg none,
//     HS256 key confusion, missing kid)
//   - Human review: PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: Bearer JWT verification. Signature checked by jose against the
//   configured JWKS only; algorithm allowlist RS256/ES256; keys selected by kid
//   from that JWKS (jku, x5u and embedded jwk headers are never used); exp,
//   iss, aud required; 60 s clock skew; identity = sub, roles = "roles" array.
// =============================================================================

import { createRemoteJWKSet, jwtVerify, type JWTHeaderParameters, type JWTVerifyGetKey, type FlattenedJWSInput } from "jose";

/** Explicit allowlist passed to every verification call. */
export const ALLOWED_JWT_ALGORITHMS: string[] = ["RS256", "ES256"];
export const CLOCK_SKEW_SECONDS = 60;

export type Role = "admin" | "faculty_instructor" | "student_peer";
const KNOWN_ROLES: ReadonlySet<string> = new Set<Role>(["admin", "faculty_instructor", "student_peer"]);

export interface Principal {
  sub: string;
  roles: ReadonlySet<Role>;
}

export class TokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenError";
  }
}

export interface VerifierOptions {
  keys: JWTVerifyGetKey;
  issuer: string;
  audience: string;
}

export type TokenVerifier = (token: string) => Promise<Principal>;

/** Remote JWKS from JWKS_URL (cached by jose; fetched only from this URL). */
export function remoteKeySet(jwksUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 5000, cooldownDuration: 30_000, cacheMaxAge: 600_000 });
}

/** Keys are selected only by kid from the configured key set. */
function kidOnly(keys: JWTVerifyGetKey): JWTVerifyGetKey {
  return (header: JWTHeaderParameters, token: FlattenedJWSInput) => {
    if (typeof header.kid !== "string" || header.kid.length === 0 || header.kid.length > 256) {
      throw new TokenError("Token header has no kid");
    }
    return keys(header, token);
  };
}

export function createTokenVerifier(options: VerifierOptions): TokenVerifier {
  const getKey = kidOnly(options.keys);
  return async (token: string): Promise<Principal> => {
    const { payload } = await jwtVerify(token, getKey, {
      algorithms: ALLOWED_JWT_ALGORITHMS,
      issuer: options.issuer,
      audience: options.audience,
      clockTolerance: CLOCK_SKEW_SECONDS,
      requiredClaims: ["exp", "iss", "aud", "sub"],
    });
    const sub = payload.sub;
    if (typeof sub !== "string" || sub.length === 0 || sub.length > 255) {
      throw new TokenError("Invalid sub claim");
    }
    const rawRoles = (payload as Record<string, unknown>).roles;
    if (rawRoles !== undefined && (!Array.isArray(rawRoles) || !rawRoles.every((r) => typeof r === "string"))) {
      throw new TokenError("Invalid roles claim");
    }
    const roles = new Set<Role>(((rawRoles as string[] | undefined) ?? []).filter((r): r is Role => KNOWN_ROLES.has(r)));
    return { sub, roles };
  };
}
