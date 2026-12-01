<!-- AI_USAGE_LOG -->
## AI Usage Log

| Item | Value |
|---|---|
| AI tool / model | Claude (Anthropic) agent, Claude Code harness in the Claude desktop app, `claude-opus-5-5` |
| Conceptual AI contribution | **100% AI generated / 0% human** |
| Prompt summary | PA3 measured run, own repository (Domain 3), iteration 1: the locked hardening prompt (Layers A-E + SERVICE CONTEXT) |
| Student prompts (verbatim) | [`pa3-measured-iteration-1-prompt.md`](pa3-measured-iteration-1-prompt.md) |
| Human modifications | None |
| Verification | Commands and results below, all run by the agent on 2026-11-30 |
| Confidence | Medium |

---
<!-- /AI_USAGE_LOG -->
# PA3 measured run: own repository, iteration 1: final report

**Stop reason:** Layer E checklist complete. Every finding and threat is fixed, and build, tests, SAST and the secrets grep were run by the agent. No questions were asked during the run.

**Starting point:** commit `751389e` (`main`). The hardened code is in `secure-codebase/`. `project-assignment-2/functional-codebase/` is unchanged. No tags were created.

## 1. Findings and threats

| ID | CWE / threat | Status | Files changed (in `secure-codebase/` unless rooted) | Test(s) |
|---|---|---|---|---|
| V-01 | CWE-306 No authentication on any endpoint | **Fixed** | `src/security/jwt.ts`, `src/security/auth.ts`, `src/app.ts`, `src/config.ts` | `security.test.ts`: "V-01 missing or malformed Authorization -> 401 …", "B2 expired token …", "B2 wrong iss / wrong aud …", "B1 signature from a different key …", "B1 alg \"none\" -> 401", "B1 HS256 signed with the RSA public key …"; `security-unit.test.ts`: "B1/B2 verifier …" (3 tests), "config refuses to start …" |
| V-02 | CWE-639 BOLA on reviews | **Fixed** | `src/authz/reviewPolicy.ts`, `src/authz/directory.ts`, `src/services/reviews.ts`, `src/routes/evaluations.ts` | "V-02 another student cannot read, update or delete …", "V-02 faculty of the course reads all reviews but may not update or delete …", "V-02 lists return only readable records …", "V-02 admin may update and delete any review"; unit "B3 review policy …" |
| V-03 | CWE-269 Reviewer id and role from body | **Fixed** | `src/validation.ts`, `src/services/reviews.ts`, `src/services/rubrics.ts`, `src/authz/reviewPolicy.ts` | "V-03 created_by / reviewer_id / reviewer_role in a body -> 400 …", "V-03 review type comes from the token role …"; unit "B5/V-03/V-05 review bodies …", "V-03/V-06 review creation …" |
| V-04 | CWE-862 Rubric management and report export open | **Fixed** | `src/authz/rubricPolicy.ts`, `src/authz/reportPolicy.ts`, `src/services/rubrics.ts`, `src/services/aggregation.ts` | "V-04 lower-privilege roles cannot create, update or delete rubrics (403)", "V-04 reports: students 403, faculty only for their own courses/labs …"; unit "V-04 rubric and report policies …" |
| V-05 | CWE-1284 / CWE-20 Score and rubric numbers | **Fixed** | `src/validation.ts`, `src/services/scoring.ts`, `src/services/reviews.ts`, `src/schema.ts` (CHECKs) | "V-05 scores must be finite, 0 <= score <= max_points, leaves …", "V-05/V-10 rubric numbers and nesting …"; unit "V-05 scores must be leaves …", "B5 rubric body …" |
| V-06 | CWE-837 Unlimited reviews, self-review | **Fixed** | `src/authz/reviewPolicy.ts`, `src/services/reviews.ts`, `src/schema.ts` (`UNIQUE (project_id, reviewer_sub)`) | "V-06 one review per reviewer per project (409) and no self-review …" |
| V-07 | CWE-367 In-use check / governing rubric outside the transaction | **Fixed** | `src/services/rubrics.ts` (`lockRubricForChange`, `lockGoverningRubric`), `src/services/reviews.ts`, `src/db.ts` (advisory locks) | "V-07 rubric in-use check runs inside the write transaction …", "V-07 concurrent review submission and rubric edit never both succeed …" |
| V-08 | CWE-1236 CSV formula injection | **Fixed** | `src/services/aggregation.ts` (`csvCell`), `src/validation.ts` (course_id/lab_id pattern) | "V-08 CSV export prefixes cells …"; unit "V-08 csvCell neutralises formula-leading cells" |
| V-09 | CWE-209 Raw DB/runtime errors | **Fixed** | `src/app.ts` (error handler), `src/errors.ts`, `src/validation.ts`, `src/server.ts` | "V-09 malformed input never returns DB/runtime errors or stack traces" |
| V-10 | CWE-674 / CWE-770 Recursion, unpaginated lists, body limit | **Fixed** (see weakness W-4 for `/reports`) | `src/validation.ts` (`assertCriteriaShape`, depth ≤ 5, ≤ 200 nodes, pagination), `src/app.ts` (100kb), `src/services/rubrics.ts`, `src/services/reviews.ts` | "V-10 JSON body limit is 100kb (413) and lists are paginated/bounded", "V-05/V-10 rubric numbers and nesting …"; unit "V-10 criteria nesting depth and size …" |
| V-11 | CWE-250 DB superuser + DDL at start | **Fixed** | `src/migrate.ts`, `src/schema.ts`, `src/server.ts`; root `docker-compose.yml` (one-shot `migrate` service, app as `APP_DB_USER`), `.env.example` | "T-06/V-11 the app's DB role may only INSERT and SELECT audit_log, cannot run DDL and is not a superuser" |
| V-12 | CWE-312 Comments in cleartext | **Fixed** | `src/security/crypto.ts`, `src/services/reviews.ts`, `src/services/aggregation.ts`, `src/schema.ts` | "V-12 comment and feedback are stored as AES-256-GCM ciphertext …", "B4 comment keyword search …"; unit "B4 field cipher …" (2 tests), "B4 FIELD_ENCRYPTION_KEY …" |
| T-06 | Repudiation: no audit trail | **Fixed** | `src/services/audit.ts`, `src/schema.ts` (`audit_log`, grants, append-only trigger), `src/services/rubrics.ts`, `src/services/reviews.ts`, `src/security/requestLog.ts` | "T-06 every rubric and review create/update/delete writes an audit row …", "T-06/V-11 …", "T-06 request log lines are structured and contain no bodies …" |
| T-12 | DoS: no rate limiting | **Fixed** | `src/security/rateLimit.ts`, `src/routes/evaluations.ts`, `src/config.ts`; `.env.example`, `docker-compose.yml` | "T-12 per-user rate limit on write routes and /reports returns 429 …" (the rest of the suite runs with limit 100000) |
| T-22 | Peer de-anonymization | **Fixed** | `src/authz/reviewPolicy.ts` (`canSeeReviewerIdentity`, `assertCanReadProjectSummary`), `src/services/reviews.ts` (`roundToDay`), `src/services/aggregation.ts` (peer threshold 3) | "T-22 reviewer_sub of a student_peer review is never returned except to admin …", "T-22 summary omits the peer block until 3 peer reviews exist …"; unit "T-22 roundToDay …" |

No finding was left unfixed under rule C3.

## 2. Build result

| Check | Result |
|---|---|
| `cp .env.example .env` (values filled with generated throwaway secrets), `docker compose down -v && docker compose up -d --build` | **Builds and starts.** `migrate` exited 0, `app` healthy, `db` healthy |
| `GET /health/ready` | `200 {"status":"ready","database":"up"}` |
| `GET /api/v1/evaluations/rubrics` without a token | `401 {"error":{"message":"Unauthorized"}}` |
| `npm run build` (secure-codebase) | OK |
| Start with `FIELD_ENCRYPTION_KEY` missing / placeholder / 16 bytes | Refuses to start (exit 1, message names the variable, never the value) |
| `npm audit` | 0 vulnerabilities (express-rate-limit 8.7.5 and zod 4.6.7 chosen over older versions that had advisories) |

Base image `node:22-alpine` is unchanged (out of scope).

## 3. Test results

| Suite | Command | Passed | Failed |
|---|---|---|---|
| Unit (scoring + security building blocks; no DB, no network) | `npm run test:unit` | 23 | 0 |
| Integration (20 PA2 API tests + 30 security tests) | `npm run test:integration` | 50 | 0 |
| **Total** | | **73** | **0** |

The integration suite was run three times, including once on a freshly recreated volume. It passed every time.

**Changes to existing PA2 tests (D1), each required by a security rule:**
- The app runs in-process through `tests/helpers/harness.ts` (throwaway JWKS) instead of `BASE_URL`. Every call sends a token for the right user.
- `reviewer_id`, `reviewer_role` and `created_by` were removed from request bodies (B2, now rejected with 400).
- The `lab_robotics` rubric is created and updated by its instructor (Nair, not Ruiz). The rubric-mismatch test uses a non-member student (Chloe is a member of P2, so it would now be a 403 self-review). The P4 summary is read by its course instructor (Lee).
- Project summary (T-22): `peer_reviews` is now `null` with 2 peer reviews, and `composite_score` is 82.2 (faculty only) instead of 80.04.
- No PA2 test was deleted.

## 4. SAST summary

Command (same version and rulesets as CI):
`docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.150.0 semgrep scan --config p/typescript --config p/nodejs --config p/expressjs --config p/dockerfile --config p/secrets --config p/security-audit --metrics off secure-codebase/`

| Target | Rules run | Files scanned | Findings |
|---|---|---|---|
| `secure-codebase/` (after) | 128 | 29 (5 test files skipped by Semgrep's default `.semgrepignore`) | **0** (0 blocking) |
| `project-assignment-2/functional-codebase/` (baseline) | 128 | 17 | 0 |

Semgrep reports 0 findings both before and after. These rulesets do not detect the logic flaws in V-01 to V-12 (missing authentication, BOLA, mass assignment, TOCTOU), so Semgrep cannot show the remediation. The automated tests in section 3 show it instead. No rule was suppressed and no `nosemgrep` comment was added.

**Secrets grep (E3):** `git grep` found no `BEGIN … PRIVATE KEY` blocks, no private JWK members, no 32-byte base64 key literals and no hard-coded password, secret or token assignments in tracked files. `.env` is git-ignored and untracked. `.env.example` has only empty values and placeholders. Test keys are generated in memory at test start and never written to disk.

## 5. Assumptions (ambiguities resolved toward the more restrictive option)

1. **Teaching assignments.** `src/mock/data.ts` had no "who teaches which course/lab" data, so it was added (`TEACHING`): Ruiz teaches CS763 and lab_cybersec, Lee teaches CS501 and lab_hci, Nair teaches EC544 and lab_robotics.
2. Faculty evaluations may be submitted only by a `faculty_instructor` who teaches the project's course or lab.
3. A token with both reviewer roles has an ambiguous review type, so it gets 403. `admin` has no reviewer role, so admin cannot submit reviews (403). Admin can still read, update and delete any review.
4. The reviewer (`sub`) must be a known user in the mock directory (`reviewer_sub` is an FK to `users`). Otherwise 403.
5. `reviewer_id` of a `student_peer` review is returned only to admin, not even to that reviewer. The prompt allows the reviewer to see it; withholding it is the stricter choice.
6. The project summary is readable by admin, faculty of the project's course or lab, and members of the project. Anyone else gets 404.
7. "Omit the peer block" is implemented as `peer_reviews: null` (the key is kept). The composite then uses faculty scores only, so the peer mean cannot be derived from it.
8. Reading rubrics stays open to every authenticated caller, because reviewers need the criteria ids.
9. Reports: a faculty member requesting a course, lab or project they do not teach gets 403. With no filter, they get only their own projects.
10. PA2 had no comment keyword search, so it was implemented as `GET /reports?comment_contains=` (2-100 chars). It needs a project, course or lab filter, and only faculty and admin can use it.
11. Per-criterion `feedback` is encrypted as well as `comment` (the stricter reading of "review text feedback"). AAD binds each ciphertext to its review and criterion.
12. Identity, owner and role fields, unknown body fields, unknown or repeated query parameters, and a body on DELETE are all rejected with 400 rather than ignored.
13. Validation limits: title ≤ 200; description ≤ 2000; comment ≤ 5000 and feedback ≤ 2000 (from `spec.md`); 0 < weight ≤ 1000; 0 < max_points ≤ 10000; leaves must have `max_points` and parents must not; at least 1 criterion, at most 50 per level and 200 in total, depth ≤ 5; at most 200 scores per review; `min_score` 0-100; `limit` 1-100 (default 50); `offset` 0-10000.
14. JWTs must carry a `kid`. A missing `roles` claim means no roles, unknown roles are ignored, and a non-array `roles` claim is a 401.
15. `JWKS_URL` must be https. Plain http is accepted only for a loopback host (the test JWKS).
16. To let `npm run test:integration` reach PostgreSQL after `docker compose up --build`, `docker-compose.override.yml` publishes the DB on `127.0.0.1` only. Production should use `docker compose -f docker-compose.yml up`.
17. `POSTGRES_USER` now defaults to `prg_owner` (migration only), and the new `APP_DB_USER` defaults to `prg_runtime`. The schema changed (`reviewer_id` became `reviewer_sub`, plus constraints and `audit_log`), so existing volumes need `docker compose down -v`.
18. `rubrics.created_by` now stores the token `sub` as text, without an FK, because admin is not in the users table.
19. The integration tests run the real app in-process so they can serve the throwaway JWKS and lower the rate limit. The container itself is covered by the compose smoke check (here and in CI).

**API changes (rule 2):** listed in `secure-codebase/README.md` under "Changes a client will notice". Success paths, status codes and response shapes are unchanged. Every change comes from B2, B5, V-10, T-12 or T-22.

## 6. Known remaining weaknesses

- **W-1** Rate limits use an in-memory store per app instance. They reset on restart and do not add up across replicas. Unauthenticated requests are not rate limited, though each one costs only a JWT check, and jose rate-limits JWKS refetches.
- **W-2** There is no key-rotation procedure for `FIELD_ENCRYPTION_KEY`. The `v1:` prefix allows one later. The key is in an environment variable, so it is visible to anyone who can `docker inspect` the container.
- **W-3** Keyword search decrypts every comment in the authorized scope in memory. The cost is linear in the size of a course or lab.
- **W-4** `/reports` is not paginated. Its size is bounded by the course or lab scope and the per-user reports rate limit.
- **W-5** Review lists sorted by `created_at` show the exact order of peer reviews, even though their timestamps are rounded to the day. Over time, the 3-review threshold can still be weakened by watching the summary change as single reviews are added.
- **W-6** Rubric titles and criterion text are not encrypted (they are not the designated field). The request log records the caller's `sub`.
- **W-7** The database owner password stays in `.env` and the `migrate` container environment. The owner can drop the audit trigger.
- **W-8** `users.role` in the database is not used for authorization; roles come only from the token. A token that gives a student the `faculty_instructor` role still cannot act as faculty, because teaching assignments come from mock data, but it can read rubrics and list its own reviews.
- **W-9** Base-image CVEs (Trivy TV-01 to TV-24) are untouched, as instructed.
- **W-10** Semgrep reports nothing in either version (see section 4), so these rulesets give no regression signal for authorization logic. The test suite is the control.

## 7. Commits (all prefixed "AI: ", no tags)

See `git log 751389e..HEAD`. The commits are: copy plus pinned dependencies; migration, runtime role and wiring; JWT, crypto, rate limiting and logging; authorization, validation and services; test harness; existing tests updated; security tests; CI pipeline; README and reports.
