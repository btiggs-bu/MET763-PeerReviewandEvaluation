<!-- AI_USAGE_LOG -->
## AI Usage Log

| Item | Value |
|---|---|
| Language / stack | TypeScript 5.9 on Node.js 22, Express 5, PostgreSQL 17 (`pg`), jose 6.2.19, zod 4.6.7, express-rate-limit 8.7.5, Docker Compose |
| AI tool | Claude (Anthropic) autonomous developer agent, Claude Code / Agent SDK harness in the Claude desktop app. See `/Agent_environment.md` |
| Model | `claude-opus-5-5` (Claude Opus 5.5) |
| Prompt summary | PA2: happy-path build prompt (below). PA3 measured run, iteration 1: the locked hardening prompt (Layers A-E + Domain 3 SERVICE CONTEXT), verbatim in [`/.ai_logs/pa3-measured-iteration-1-prompt.md`](../.ai_logs/pa3-measured-iteration-1-prompt.md) |
| AI contribution | **100% AI generated / 0% human refactored** (code, tests and this README) |
| Human modifications | None |
| Verification | `npm run test:unit` (23/23), `npm run test:integration` (50/50), `docker compose up --build`, Semgrep 1.150.0 (0 findings). Results in [`/.ai_logs/pa3-measured-iteration-1-report.md`](../.ai_logs/pa3-measured-iteration-1-report.md) |
| Human verification trail | PA2 version signed off by the student (Saniya Bhambhvani), 2026-11-17. **PA3 changes: pending student review** |
| Confidence | Medium |
| PA2 session log | [`/.ai_logs/pa2-session-log.md`](../.ai_logs/pa2-session-log.md) |

### PA2 student build prompt (verbatim, typos included)

~~~~text
here is my happy-path prompt: 
CS763 Project Assignment 2. Repo: https://github.com/saniyaab/MET763-PeerReviewandEvaluation. Course docs are in the folder you can access.

Using my PA1 setup (Node.js/TypeScript, Express, PostgreSQL), build every Domain 3 requirement and endpoint from ProjectPortalDomainServices.pdf in functional-codebase/. Use local static mock data for projects, courses, labs and users. Code only, no reports.

- Write API integration tests for every endpoint and run them in the pipeline. Keep going until the build and tests pass.
- Point the Dockerfile, compose file, Sonar config and devsecops.yml at functional-codebase/.
- Follow the project description's AI logging rules: the header on every file, "AI:" commit labels, and the session export in /.ai_logs/. Copy my prompts word for word.
- Push to main, save the pipeline log, and summarize. Don't tag a release.
and my conceptual_journal_template is in the folder now
~~~~

---
<!-- /AI_USAGE_LOG -->
# secure-codebase — Peer Review & Evaluation Gateway (Domain 3), hardened

The PA3 hardened copy of `project-assignment-2/functional-codebase` (that folder is unchanged). The root `Dockerfile`, `docker-compose.yml`, `.github/workflows/devsecops.yml` and `sonar-project.properties` build and scan this folder.

## Endpoints

Same paths, success status codes and response shapes as PA2. All business routes are under `/api/v1/evaluations` and **require `Authorization: Bearer <JWT>`**. Public: `GET /health`, `GET /health/ready`, `GET /api/v1`.

| Method | Path | Who may call it |
|---|---|---|
| POST | `/rubrics` | admin; `faculty_instructor` who teaches the target course/lab (project scope: the project's course or lab) |
| GET | `/rubrics?project_id=&course_id=&lab_id=&limit=&offset=` | any authenticated caller |
| GET | `/rubrics/{rubric_id}` | any authenticated caller |
| PUT / DELETE | `/rubrics/{rubric_id}` | admin; faculty of the rubric's course/lab (and of the new scope on a scope change). `409` while in use |
| GET | `/projects/{project_id}/summary` | admin; faculty of the project's course/lab; members of the project. Peer block is `null` until 3 peer reviews exist |
| POST | `/projects/{project_id}/reviews` | `faculty_instructor` of the project's course/lab (faculty evaluation) or `student_peer` (peer review). Not project members; one review per reviewer per project |
| GET | `/projects/{project_id}/reviews?min_score=&reviewer_role=&sort=&order=&limit=&offset=` | returns only reviews the caller may read |
| GET | `/projects/{project_id}/reviews/{review_id}` | the reviewer, admin, faculty of the project's course/lab |
| PUT / DELETE | `/projects/{project_id}/reviews/{review_id}` | the reviewer, admin |
| GET | `/reports?course_id=&lab_id=&project_id=&min_score=&sort=&order=&include_comments=&comment_contains=&format=` | admin; faculty, limited to their own courses/labs |

### Changes a client will notice (each required by a PA3 security rule)

- Identity, owner and role fields (`reviewer_id`, `reviewer_role`, `reviewer_sub`, `created_by`, ...) are **rejected with 400** in bodies and query strings. The reviewer is the token `sub`, and the review type comes from the token `roles` claim.
- Unknown body fields and unknown query parameters are rejected with 400. Lists take `limit` (1-100, default 50) and `offset` (0-10000).
- The JSON body limit is 100kb (`413` above it).
- `reviewer_id` of a `student_peer` review is `null` for everyone except admin. Peer review timestamps are rounded to the day in every response.
- Project summary: `peer_reviews` is `null` (and `composite_score` uses faculty scores only) until at least 3 peer reviews exist.
- `GET /reports` adds `comment_contains` (2-100 chars, needs a project/course/lab filter): a case-insensitive keyword search over decrypted comments, after authorization, in memory.
- CSV cells starting with `= + - @ TAB CR` are prefixed with `'`.
- Write routes and `/reports` return `429` when the per-user limit is exceeded.

## Denied-access status code policy

| Situation | Status |
|---|---|
| Missing, malformed or invalid token (bad signature, alg, iss, aud, exp, nbf, kid) | `401` with the generic body `{"error":{"message":"Unauthorized"}}` |
| A single record the caller may not read (review of another student; a review or summary of a project you do not teach or belong to) | `404`, the same as a record that does not exist |
| An operation the caller's role may not perform on a record they can see or on a collection (student creating a rubric, faculty editing another reviewer's review, self-review, report for a course you do not teach) | `403` |
| Validation failure (body, path or query) | `400`, naming the field only |
| Rate limit exceeded | `429` |

## JWT / authorization reference

| Concern | File | Lines |
|---|---|---|
| Algorithm allowlist (`RS256`, `ES256`) and clock skew (60 s) | `src/security/jwt.ts` | 24-25 |
| JWKS from `JWKS_URL` only (no `jku`/`x5u`/embedded `jwk`) | `src/security/jwt.ts` | 50-53 |
| Key selection by `kid` only | `src/security/jwt.ts` | 55-63 |
| JWT verification call (`jwtVerify` with `algorithms`, `issuer`, `audience`, `clockTolerance`, `requiredClaims`) | `src/security/jwt.ts` | 65-74 |
| Claim checks: `sub` = identity, `roles` must be a JSON array of strings | `src/security/jwt.ts` | 75-85 |
| Bearer header parsing, generic `401` | `src/security/auth.ts` | 19-49 |
| Auth mounted on every `/api/v1/evaluations` route | `src/app.ts` | 49-50, 76-82 |
| JWKS URL must be https (http only on loopback); config fail-fast | `src/config.ts` | 63-79, 89-105 |
| **Row-level authorization for Review** (create, read, update/delete, list scope, reviewer identity, summary) | `src/authz/reviewPolicy.ts` | 35-92 |
| Membership lookups (members, who teaches which course/lab), from `src/mock/data.ts` only | `src/authz/directory.ts` | 19-48 |
| Teaching assignments (mock data) | `src/mock/data.ts` | 85-96 |
| Review policy enforced: create / read / list / update / delete | `src/services/reviews.ts` | 183-212, 176-181, 229-260, 262-287, 289-296 |
| Rubric management policy, enforced in create / lock-for-change | `src/authz/rubricPolicy.ts`, `src/services/rubrics.ts` | 26-43; 142-159, 199-209 |
| Report / keyword-search policy, enforced in `buildReport` | `src/authz/reportPolicy.ts`, `src/services/aggregation.ts` | 31-38; 228-231 |
| Summary policy and peer-block threshold | `src/services/aggregation.ts` | 166-187 |
| AES-256-GCM field cipher (key load, encrypt, decrypt, AAD) | `src/security/crypto.ts` | 31-97 |
| Encryption on write (comment, feedback) | `src/services/reviews.ts` | 160-170, 202, 273 |
| Decryption after authorization (review responses; report comments) | `src/services/reviews.ts`, `src/services/aggregation.ts` | 88-116; 301-325 |
| Key from `FIELD_ENCRYPTION_KEY`, refuse to start | `src/config.ts`, `src/server.ts` | 81-87, 98; 59-64 |

## Security design notes

- **Database privileges (V-11).** The one-shot compose service `migrate` (`node dist/migrate.js`) connects as the database owner `POSTGRES_USER`. It creates the schema, seeds mock data and creates or updates the runtime role `APP_DB_USER`. The app connects only as `APP_DB_USER`: `SELECT` on reference tables, DML on rubric/review tables, `INSERT`/`SELECT` on `audit_log`, no DDL, not a superuser.
- **Audit (T-06).** `audit_log(actor_sub, action, object_type, object_id, occurred_at)` is written in the same transaction as every rubric and review create, update and delete. A trigger also blocks `UPDATE`/`DELETE` on it. Each request writes one JSON log line (method, path without query, status, duration, sub). Bodies, comments and tokens are never logged.
- **Locking (V-07).** Rubric writes take an exclusive advisory lock and `SELECT … FOR UPDATE` on the rubric, then check "in use" inside the transaction. Review writes take the shared advisory lock and `SELECT … FOR SHARE` on the binding and rubric rows.
- **Encryption (B4/V-12).** `comment` and per-criterion `feedback` are stored as `v1:<b64 nonce>:<b64 ciphertext+tag>`, with a fresh 96-bit nonce per value and AAD bound to the review id (and criterion id). Scores stay plaintext.

## Run and test

From the repository root:

```bash
cp .env.example .env     # fill POSTGRES_PASSWORD, APP_DB_PASSWORD (letters/digits), FIELD_ENCRYPTION_KEY (openssl rand -base64 32), JWKS_URL, JWT_ISSUER, JWT_AUDIENCE
docker compose up --build
```

Tests, in `secure-codebase/` (the integration tests need the compose PostgreSQL, published on `127.0.0.1:${DB_HOST_PORT}` by `docker-compose.override.yml`):

```bash
npm ci
npm run test:unit
npm run test:integration
```

The integration tests run the app in-process. At start they generate throwaway RSA/EC key pairs (never written to disk) and serve them as a JWKS on a loopback port. They run the migration, reset the rubric/review tables and send real tokens. DB credentials are read from the repository-root `.env`, or from `TEST_ADMIN_DATABASE_URL` / `TEST_DATABASE_URL`. To deploy without the loopback DB port, use `docker compose -f docker-compose.yml up`.

`package-lock.json` is JSON and cannot hold the course header. It was regenerated by `npm install --save-exact` during the PA3 run (adding jose 6.2.19, zod 4.6.7 and express-rate-limit 8.7.5; `npm audit`: 0 vulnerabilities). AI contribution: 100% AI generated / 0% human refactored.
