<!-- AI_USAGE_LOG -->
## AI Usage Log

| Item | Value |
|---|---|
| Document | `/.ai_logs/security_remediation_journal.md` (PA3) |
| AI tool / model | Claude (Anthropic), `claude-opus-5-5`, Claude desktop app |
| Conceptual AI contribution | **~60% AI drafted / ~40% human**. Claude drafted the explanations from the final code, the README reference table and the generated evidence files; the test runs, CI checks and runtime checks in section 2 were run by me or by the agent sessions as noted. |
| Prompt summary | "Finish all of the write-ups accordingly" (after the post-measured hardening session) |
| Session links | https://claude.ai/code/session_01Mj79JHhfec4iD2vf2QU8jp · hardening run: https://claude.ai/code/cshk_01Mj79JFa6fiKwgMyQmtb6faGdDkQZTVqFbQ29DXotcSGt |

---
<!-- /AI_USAGE_LOG -->

# PHASE 3 SECURITY REMEDIATION & AI TELEMETRY LOG

- **Student Name:** Saniya Bhambhvani
- **Track A (Own Service):** Domain 3: Peer Review & Evaluation Gateway | Node.js 22 / TypeScript / Express 5 / PostgreSQL 17
- **Track B (Swapped Service):** Domain 4: Research Blog & Project Discussion Board | Python / FastAPI / SQLAlchemy / PostgreSQL 16 (fork of btiggs-bu/CS763-Project-F26)
- **AI Tools / Models Used (if changed from Phase 2):** Same as Phase 2: Claude Code agent in the Claude desktop app, `claude-opus-5-5` (Auto mode permissions for the PA3 runs)
- **Telemetry Log Files / Links:** `/.ai_logs/phase3_trackA.md` | `/.ai_logs/phase3_trackB.md` | `/.ai_logs/pa3-hardening-report.md`

---

## 1. Defensive Architecture & Crypto Verification (How the Fixes Work)

All paths are relative to `secure-codebase/`. Exact line ranges are in the "JWT / authorization reference" table of `secure-codebase/README.md`.

**Authentication middleware (V-01; PA3 requirements 1 and 2).**
`src/security/auth.ts` runs before every `/api/v1/evaluations` route (mounted in `src/app.ts`). It reads `Authorization: Bearer <token>`; anything else (missing header, other scheme, extra parts) gets a generic `401`. The token goes to `createTokenVerifier` in `src/security/jwt.ts`, which calls `jose.jwtVerify` with:
- `algorithms: ["RS256", "ES256"]`: an explicit allowlist, so `alg: none`, HS256 (including the HS256 "key confusion" attack that signs with the public key as an HMAC secret) and every other algorithm are rejected before any signature check.
- A key resolver that accepts only keys from the configured `JWKS_URL`, selected by the token's `kid`. Header fields that point to other keys (`jku`, `x5u`, an embedded `jwk`) are ignored, and a token without a `kid` is rejected.
- `issuer` = `JWT_ISSUER`, `audience` = `JWT_AUDIENCE`, `requiredClaims: exp, iss, aud, sub`, and 60 seconds of clock tolerance, so expired, not-yet-valid, wrong-issuer and wrong-audience tokens fail.
- After verification, the caller is `{ sub, roles }`: `sub` from the token, and `roles` only from the `roles` claim, which must be a JSON array of strings (otherwise `401`). Unknown roles are ignored.
`src/config.ts` refuses to start if the JWT settings are missing, and requires the JWKS URL to be `https`. Plain `http` is allowed only for loopback or for a host listed in `JWKS_ALLOW_HTTP_HOSTS`, which is empty by default and set only in `docker-compose.e2e.yml` for the mock issuer.

**Row-level authorization (V-02, V-03, V-04, V-06; PA3 requirement 3).**
All decisions about the primary resource, Review, are in `src/authz/reviewPolicy.ts`, and the services call them before touching a row:
- **Create** (`authorizeReviewCreate`): the review type comes from the token role (exactly one of `faculty_instructor` or `student_peer`), the caller must be a known user, may not be a member of the project (no self-review), and faculty must teach the project's course or lab. The reviewer is stored as `reviewer_sub` from the token; `reviewer_id`, `reviewer_role` and `created_by` in a body are rejected with `400`. A `UNIQUE (project_id, reviewer_sub)` constraint enforces one review per reviewer (`409` on a second).
- **Read** (`canReadReview`): admin, the review's own author (`review.reviewer_sub === caller.sub`), or faculty who teach that project. Anyone else gets `404`, so the response does not reveal that the review exists.
- **Update/delete** (`assertCanModifyReview`): only the author or admin. Faculty who can read a review but don't own it get `403`.
- **Lists** use `reviewListScope`: admin and the project's faculty see all reviews; everyone else sees only their own.
- **Peer anonymity (T-22):** `canSeeReviewerIdentity` returns a peer reviewer's id only to admin. Peer timestamps are rounded to the day, the summary's peer block is `null` until 3 peer reviews exist, and non-admin lists are ordered by day and then by the random review id (also for `?sort=created_at`).
- Who teaches which course or lab comes only from the local mock data (`src/mock/data.ts`, read through `src/authz/directory.ts`), never from token claims. Rubric management and reports have their own policies (`rubricPolicy.ts`, `reportPolicy.ts`): only faculty of that scope or admin.

**Field encryption (V-12; PA3 requirement 4).**
`src/security/crypto.ts` encrypts the review `comment` (and per-criterion `feedback`) in application code before the INSERT/UPDATE, with Node's `crypto` AES-256-GCM: a fresh random 12-byte nonce per value, a 16-byte authentication tag, and associated data that binds the ciphertext to its review (and criterion), so a ciphertext copied to another row fails to decrypt. The stored format is `v1:<base64 nonce>:<base64 ciphertext+tag>`. The 32-byte key comes only from the `FIELD_ENCRYPTION_KEY` environment variable (base64); the app refuses to start if it is missing, a placeholder or the wrong length. Values are decrypted only after the authorization check, so an unauthorized caller never reaches the decrypt step.

**Input validation and the other CWE fixes (PA3 requirement 5).**
`src/validation.ts` uses strict zod schemas on every write body (types, lengths, ranges, unknown fields rejected) and on path and query parameters. Scores must be finite and `0 ≤ score ≤ max_points`, only leaves of the governing rubric can be scored, and each leaf once (V-05). Rubric nesting is checked iteratively before any recursive code (depth ≤ 5, ≤ 200 nodes; V-10 CWE-674), bodies are limited to 100 kB, lists and `/reports` are paginated (V-10 CWE-770). The rubric "in use" check and governing-rubric lookup run inside the write transaction with `SELECT … FOR UPDATE` / `FOR SHARE` (V-07). `csvCell` prefixes `'` to cells starting with `= + - @`, tab or CR (V-08). The error handler returns only known 4xx messages and a generic `500` (V-09). A one-shot `migrate` service runs DDL as the database owner, and the app connects as `prg_runtime`, which can only read and write the service tables and only INSERT/SELECT the append-only `audit_log` (V-11, T-06). Writes and `/reports` are rate-limited per token `sub`, returning `429` (T-12).

**How I checked that no hardcoded keys or weak algorithms were left.**
- `git grep` for private-key blocks on `a83edce` (`pa3-measured`): none. No `.env`, `keys/` or `.pem` file is tracked. `.env.example` contains only empty values and the placeholder `REPLACE_WITH_BASE64_32_BYTE_KEY`.
- The final hardening run repeated this on the whole repository with Trivy's secret scanner plus `git grep` for private keys, JWTs, private JWK members, 32-byte base64 literals and password/secret/token assignments: 0 secrets. The only base64 strings in the post-tag diff are the two ciphertexts shown on purpose in `docs/encryption-proof.md`.
- Test keys are generated in memory at test start; the mock issuer's keys stayed in its Docker volume and were never copied into the repository.
- The only algorithm list in the code is `ALLOWED_JWT_ALGORITHMS = ["RS256", "ES256"]`, and the e2e run proves `alg_none`, `hs256_key_confusion` and `alg_not_allowed` tokens are rejected.

---

## 2. Manual Security Verification & Negative Testing Log

The measured run's own tests were my first evidence, but the agent wrote those tests itself. So I re-ran the suites, read each fix against my PA2 finding, and added two independent checks after the measured run: an end-to-end script against the course mock issuer (a separate key pair and token format the agent did not write) and a database-level encryption proof. The scanners could not confirm the logic fixes: Semgrep reported 0 findings both on the PA2 code and after, and SonarQube's only PA2 finding closed because the PA2 folder left the scan scope. My conclusion is the same as in PA2: for authorization flaws, the negative tests are the evidence, not the SAST counts.

At `pa3-measured`, two rows were only partly fixed even though the agent called them "Fixed": `/reports` had no pagination (V-10, CWE-770) and exact creation times still showed peer review order (T-22). Both were fixed after the tag (`b4c45ae`, `13ba3ec`), each with a test that fails on the earlier code.

**Who ran what:** the first three rows are my own runs. The e2e, encryption, pagination, T-22 ordering, Trivy and full re-run rows were executed by the post-measured hardening session (`scripts/e2e-auth.sh`, `scripts/encryption-proof.sh`, the test suites); I reviewed the generated evidence in `docs/e2e-auth-results.md`, `docs/encryption-proof.md` and `docs/trivy-base-image.md`. The peer row is my own runtime check.

| Date | Target Endpoint / CWE | Negative Test / Re-Scan Method | Verified Outcome |
|---|---|---|---|
| [2026-12-01] | All V-01 to V-12, T-06/T-12/T-22 at `pa3-measured` | Re-ran `npm run test:unit` and `npm run test:integration` myself | Unit 23/23, integration 50/50 (20 PA2 tests updated for auth + 30 security tests) |
| [2026-12-01] | Semgrep, SonarQube, Trivy at `pa3-measured` | CI run 46580076929 + local Semgrep 1.150.0 (CI rulesets) | Semgrep 0 (PA2 also 0). SonarQube 0 open issues, 0 hotspots (PA2: 1, SQ-01; closed only by scope change). Trivy: 0 dependency, 0 Dockerfile; 34 base-image findings (out of scope) |
| [2026-12-01] | Secrets | `git grep` for private-key blocks; tracked `.env`/`.pem` check on `a83edce` | None found; `.env.example` has only placeholders |
| [2026-12-01] | JWT middleware (CWE-347, CWE-287) | `scripts/e2e-auth.sh` with every token from `mock_issuer.py negative`: `alg_none`, `hs256_key_confusion`, `alg_not_allowed`, `bad_signature`, `tampered_payload`, `unknown_kid`, `jku_injection`, `expired`, `expired_2min`, `not_yet_valid`, `missing_exp`, `wrong_issuer`, `wrong_audience`, `malformed` → `GET /rubrics` | All 14 → **401 Unauthorized**. Controls `valid`, `valid_aud_array`, `valid_other_user` → 200 |
| [2026-12-01] | Bearer header handling (V-01, CWE-306) | No header, empty header, `Bearer` with no token, `Basic`, wrong scheme, no scheme, trailing garbage, two-part token, truncated signature; no header on `POST /reviews` and `GET /reports` | All → **401** |
| [2026-12-01] | `GET/PUT/DELETE /projects/{id}/reviews/{rid}` (V-02, CWE-639) | Student B's token (and the issuer's `valid_other_user`) against student A's review | **404** for read, update and delete; B's list does not contain A's review; A's comment unchanged; A can still read it (200) |
| [2026-12-01] | `/reports`, `/rubrics` (V-04, CWE-862) | Student token on `GET /reports`, `POST/PUT/DELETE /rubrics`; student creating a rubric for a course nobody assigned them | **403** for all |
| [2026-12-01] | Review update/delete by non-owner faculty (V-02) | Faculty of the course `PUT`/`DELETE` student A's review | **403** (faculty may read, not modify) |
| [2026-12-01] | Peer anonymity (T-22) | Admin vs. faculty `GET` of A's peer review | Admin sees `reviewer_id`; faculty gets `reviewer_id: null` |
| [2026-12-01] | Field encryption (V-12, CWE-312) | `scripts/encryption-proof.sh`: create a review via the API, read the raw row with `psql`, then read it via the API as author, faculty and another student | Stored `comment` and `feedback` start with `v1:` and contain no plaintext; 0 rows contain the plaintext; author and course faculty get the plaintext; another student gets **404** (15/15 assertions) |
| [2026-12-01] | `GET /reports` pagination (V-10, CWE-770) | Integration test with 12 bad `limit`/`offset` values for JSON and CSV; paging through `limit=3` | Bad values → **400**; pages are disjoint and together equal the full set |
| [2026-12-01] | Peer review order (T-22) | Integration test: 5 peer reviews in two opposite orders within a day; compare non-admin output (default, `?sort=created_at` asc/desc, report comments) | Non-admin output identical in both orders (review-id order); admin still sees the real order. Test fails on the `pa3-measured` code |
| [2026-12-01] | Base image (Trivy) | `aquasec/trivy:0.69.3` image scan before/after pinning `node:22.23.5-alpine3.24` and removing npm/npx from the runtime stage | **34 → 0** (OS 11 → 0, Node 23 → 0) |
| [2026-12-01] | Full re-run after hardening | Compose build, unit, integration, Semgrep, Trivy, secrets; CI run 46594590807 | Unit 24/24, integration 52/52, e2e 50/50, encryption 15/15, Semgrep 0, Trivy 0, secrets 0; CI success on all jobs |
| [2026-12-01] | Peer repo: container user (PS-01, CWE-250) | `docker compose exec app id` on the peer's `pa3-measured` build; Semgrep re-scan | `uid=10001(rbpdb)`, not root; Semgrep 1 → 0 findings |
