# PA3 PROMPT ARCHITECTURE (prompt-architecture.md)

**Student Name:** Saniya Bhambhvani
**Assigned Domain Module:** Domain 3: Peer Review & Evaluation Gateway
**Core Technology Stack:** Node.js 22 / TypeScript 5.9 / Express 5 / PostgreSQL 17 (`pg`)
**Own Repository URL:** https://github.com/saniyaab/MET763-PeerReviewandEvaluation
**Peer Repository URL (your fork or copy, where pa3-measured is tagged):** https://github.com/saniyaab/CS763-Project-F26 (branch `pa3-peer`)
**Peer Domain Module and Stack:** Domain 4: Research Blog & Project Discussion Board, Python / FastAPI / SQLAlchemy / PostgreSQL

---

## AI DELIVERABLE METADATA BLOCK

**Conceptual AI Contribution to this document:** ~70% (update after your final edits)
**Summary of design-aid prompts:** Claude drafted the layered prompt from my PA2 `sast-triage-report.md`, `security-analysis.md`, the PA3 description, `PA3_domain_security_definitions.md` and the mock token issuer README. I made the design decisions (the 3 STRIDE threats, generation order, 403/404 policy, Trivy scope, peer threats), triaged the peer Semgrep result, and reviewed the final prompt.
**Chat share link(s) or appendix path in ./.ai_logs/:** design session: https://claude.ai/code/session_01Mj79JHhfec4iD2vf2QU8jp · own measured run, iteration 1: https://claude.ai/code/cshk_01Mj79JFVKCBszyRdBxvHcEy1Lq3eN4RkxcFsYsuK2FgSR · verbatim prompt: `.ai_logs/pa3-measured-iteration-1-prompt.md` · peer measured run, iteration 1: https://claude.ai/code/cshk_01Mj79JF3TBYBTY8ZkynWyHhR34fwtgzRSsCrsRGcymmKv

---

## SECTION 1: ENGINE AND RUN METADATA

### 1.1 Engine and Model

| Field | Value |
|---|---|
| Agent tool and version | Claude Code (Claude desktop app, Claude version 5.11492.5) |
| Engine / provider | Anthropic |
| Model string | `claude-opus-5-5` |
| Operational mode | Local Claude Code session in the Claude desktop app on my Mac (access to the repository, Docker and Semgrep), **Auto mode** permissions (Claude checks each tool call and runs lower-risk ones without asking, blocks the rest); one session per iteration; no human input between the prompt and the agent's stop |
| Hyperparameters changed from PA1 `Agent_environment.md` | None |

### 1.2 Test/Production Generation Order

**Order used:** Together
**Brief reason:** Each fix is written with a negative test that fails on the PA2 code and passes after the fix (prompt rule C1), so every CWE and threat has its own regression test.

### 1.3 Iteration Count (measured run, maximum 2 per repository)

| Repository | Starting tag | Iterations used | Ending tag | Build result at pa3-measured |
|---|---|---|---|---|
| Own | `project-assignment-2` (code); run started at `751389e`, which only adds this document | 1 | pa3-measured | Builds |
| Peer | `PA2` (`5714bbb`) | 1 | pa3-measured (`f89d460`, fork branch `pa3-peer`) | Builds |

---

## SECTION 2: REMEDIATION SCOPE

### 2.1 Confirmed CWEs (all of them, from my sast-triage-report.md)

| # | CWE ID | Location (file / endpoint) | Short description |
|---|---|---|---|
| 1 (V-01) | CWE-306 | `src/app.ts:47`; all routes in `src/routes/evaluations.ts` | No authentication on any endpoint |
| 2 (V-02) | CWE-639 | `src/services/reviews.ts:120-130, 204-237`; `GET/PUT/DELETE /projects/:id/reviews/:rid` | Any caller can read, change or delete any review (BOLA/IDOR) |
| 3 (V-03) | CWE-269 (related CWE-639) | `src/services/reviews.ts:140-145, 154`; `POST /projects/:id/reviews` | Reviewer identity and role taken from the request body |
| 4 (V-04) | CWE-862 (related CWE-359) | `src/routes/evaluations.ts:40-65, 103-120`; `/rubrics`, `/reports` | Rubric management and full grade/comment export open to every caller |
| 5 (V-05) | CWE-1284 (related CWE-20) | `src/services/reviews.ts:112-118, 156-161`; `src/services/scoring.ts:84-90, 119-122`; `src/services/rubrics.ts:77` | Scores and rubric numbers not type- or range-checked |
| 6 (V-06) | CWE-837 | `src/schema.ts:85-97`; `src/services/reviews.ts:132-165` | Unlimited reviews per reviewer per project; self-review allowed |
| 7 (V-07) | CWE-367 (related CWE-362) | `src/services/rubrics.ts:187-218`; `src/services/reviews.ts:134-163` | Check-then-act races on the rubric "in use" lock and governing-rubric lookup |
| 8 (V-08) | CWE-1236 | `src/services/aggregation.ts:308-312, 322, 346, 354`; `src/routes/evaluations.ts:106, 119`; `GET /reports` | CSV formula injection (stored and reflected; SonarQube SQ-01 taint path) |
| 9 (V-09) | CWE-209 | `src/app.ts:53-57` | Raw database and runtime errors returned to clients |
| 10 (V-10) | CWE-674 | `src/services/scoring.ts:63-67, 84-96`; `src/services/rubrics.ts:65-83` | Unbounded rubric nesting processed recursively |
| 11 (V-10) | CWE-770 | `src/routes/evaluations.ts:45-52, 79-87, 103-120` | Unpaginated result sets; 1 MB body limit |
| 12 (V-11) | CWE-250 | `docker-compose.yml:24, 43-44`; `src/schema.ts:109-110`; `src/server.ts:28` | App connects as the PostgreSQL superuser and runs DDL at every start |
| 13 (V-12) | CWE-312 (related CWE-359) | `src/schema.ts:85-97, 100-106` | Review comments (and peer identity) stored in cleartext |

Trivy base-image findings TV-01 to TV-24 are out of scope for the measured run: they are base-image CVEs with no CWE in `sast-triage-report.md`. The base image is updated after `pa3-measured` (Section 5).

**Design decisions** (per `PA3_domain_security_definitions.md`): primary resource = Review (`/api/v1/evaluations/projects/{project_id}/reviews/{review_id}`); designated sensitive field = review text feedback (`comment`), which settles the open question in section 8.1 of my PA2 `security-analysis.md`; roles = `admin`, `faculty_instructor`, `student_peer`, `student` (no extra roles); denied access = `404` for single records the caller may not read, `403` for operations the caller's role may not perform, list/search endpoints silently filter.

### 2.2 STRIDE Threats (exactly 3, from my security-analysis.md)

| # | STRIDE category | DFD component | One-line risk rationale |
|---|---|---|---|
| T1 (T-06) | Repudiation | P1 HTTP edge, DS3 Container logs (actor E3) | Grade disputes are common, and without an actor-stamped history a changed grade cannot be traced or reversed. |
| T2 (T-12) | Denial of service | P1 HTTP edge, F1 HTTP JSON request | Review submission is deadline-driven, so a short flood just before a deadline does the most damage for the least effort. |
| T3 (T-22) | Information disclosure | P3 Review and scoring service | With two or three peers per project, averages and timestamps alone can reveal who wrote which review. |

I chose these three because the CWE fixes in 2.1 already cover the spoofing, tampering and elevation-of-privilege threats.

---

## SECTION 3: SECURE-BY-DESIGN PROMPT ARCHITECTURE

Sections 3.1 to 3.3 are pasted unchanged into both repositories' sessions, in this order: 3.1, 3.2, 3.3, then that repository's 3.4. They never name a language, framework or domain. Section 3.4 is the only part that changes. Section 3.5 (iteration 2) adds only scan output.

### 3.1 System / Role Prompt

```text
=== LAYER A: ROLE AND OPERATING RULES ===
You are a security engineer hardening an existing REST service. You will work
autonomously in this repository until the task is done, then stop.

Rules:
1. Start from the currently checked-out commit. Do not rewrite git history,
   force-push, or delete tags.
2. Change only what is needed to satisfy Layers B-E and to remediate the
   findings listed in the SERVICE CONTEXT. Keep every existing endpoint, path,
   status code for successful requests, and response shape unless a security
   rule in this prompt requires a change; if it does, record the change in the
   final report.
3. Use the existing language, framework, ORM/database driver, and project
   layout. Use only well-known, maintained libraries for JWT and cryptography;
   never implement signature verification or encryption primitives yourself.
   Pin any new dependency to an exact version.
4. Do not invent requirements that are not in this prompt or the service's
   existing spec. When the prompt is ambiguous, pick the more restrictive
   option and list the assumption in the final report.
5. You may not ask me questions during the run. Stop when Layer E's checklist
   is complete or when you cannot make further progress; report which.
```

### 3.2 Security Constraints

| Requirement | Prompt section / line that enforces it |
|---|---|
| (1) RS256 or ES256 verification with algorithm allowlist (reject "none" and HS256) | 3.2, **B1** (explicit `RS256`/`ES256` allowlist, `none`/HS256 rejected, keys only from configured JWKS by `kid`, `jku`/`x5u`/embedded `jwk` ignored); tested by **D3** |
| (2) exp, iss, and aud claim validation | 3.2, **B2** (require `exp`, `iss`, `aud`; `JWT_ISSUER`/`JWT_AUDIENCE` env vars; `nbf`; 60 s skew); tested by **D3** |
| (3) Row-level authorization on the primary resource | 3.2, **B3** (per-record owner and membership check, filtered lists, one review-able module); rules per domain in 3.4 |
| (4) Application-layer encryption of the sensitive field, key from environment variable, never committed | 3.2, **B4** (AES-256-GCM, random 96-bit nonce, `FIELD_ENCRYPTION_KEY`, refuse to start without key, `.env.example` placeholder only); field named in 3.4; secret grep in **E3** |
| (5) Input validation on all write endpoints | 3.2, **B5** (strict schemas, unknown fields rejected, path/query validation, generic 400) |
| Remediation of each CWE in 2.1 | 3.2, **C1-C3** (work through every listed finding, root-cause fix + failing-then-passing test, no rule suppression); CWE list in 3.4.a |
| Mitigation of each threat in 2.2 | 3.2, **C1** (threats treated like findings); concrete mitigations for T-06, T-12, T-22 in 3.4.a |

```text
=== LAYER B: NON-NEGOTIABLE SECURITY INVARIANTS ===
B1. Authentication. Every endpoint except health/readiness and the API index
    requires a Bearer JWT. Verify the signature against the public keys from the
    JWKS URL in env var JWKS_URL. Accept ONLY the algorithms RS256 and ES256 via
    an explicit allowlist passed to the verification call. Reject alg "none",
    HS256 and every other algorithm. Never take the key from token headers
    (ignore jku, x5u, embedded jwk); select keys only by kid from the configured
    JWKS. Missing, malformed or invalid token -> 401 with a generic body.
B2. Claims. Require exp, iss and aud. iss must equal env JWT_ISSUER; aud must
    equal (or, if an array, contain) env JWT_AUDIENCE; reject expired and
    not-yet-valid (nbf) tokens with at most 60 s clock skew. The caller's
    identity is the "sub" claim. Roles come only from the "roles" claim (a JSON
    array). Identity, owner and role fields are NEVER read from the request body,
    query string or path; ignore or reject them (400) if a client sends them.
B3. Row-level authorization. On the primary resource named in the SERVICE
    CONTEXT, every read, update and delete of a single record checks the caller
    against that record (owner sub stored on the record when it is created,
    plus the membership rules in the SERVICE CONTEXT), not only against a role.
    List and search endpoints return only records the caller may read. Use the
    denied-access status code named in the SERVICE CONTEXT consistently. Put the
    authorization logic in one clearly named module/function per resource so it
    can be reviewed.
B4. Field encryption. Encrypt the designated sensitive field named in the
    SERVICE CONTEXT in application code before it is written to the database,
    with AES-256-GCM and a fresh random 96-bit nonce per value (store
    nonce + tag + ciphertext together, versioned, e.g. "v1:<b64 nonce>:<b64 ct+tag>").
    The 32-byte key comes only from env var FIELD_ENCRYPTION_KEY (base64). The
    service must refuse to start if the key is missing or the wrong length.
    Decrypt only after the authorization check and only for callers allowed to
    see the field. Never log plaintext, ciphertext or the key. Never commit a
    real key: commit only a placeholder in .env.example, keep .env in
    .gitignore, and pass the key to the container through Docker Compose.
B5. Input validation. Every write endpoint (POST/PUT/PATCH/DELETE with a body)
    validates its body with a strict schema: required fields, types, string
    length limits, numeric ranges, enum values, unknown fields rejected. Path
    and query parameters are validated too (IDs well-formed, numbers finite,
    pagination bounded). Validation failures -> 400 with a generic message that
    names the field but never echoes stack traces, SQL or driver errors.

=== LAYER C: REMEDIATION PROTOCOL ===
C1. Work through every finding (CWE) and every threat (T-x) in the SERVICE
    CONTEXT, in the order listed. For each one: locate the vulnerable code, fix
    the root cause (not just the symptom), and add at least one automated test
    that fails on the old behaviour and passes on the new.
C2. Do not suppress, disable or add ignore comments for scanner rules. Do not
    weaken an existing check to make a test pass.
C3. If a finding cannot be fixed without breaking a stated requirement, leave
    it, explain why in the final report, and continue with the next one.
```

### 3.3 Output and Verification Constraints

```text
=== LAYER D: TEST REQUIREMENTS ===
D1. All existing integration tests must still pass, updated only to send valid
    tokens for the right users/roles. Do not delete existing tests.
D2. Generate test tokens inside the test suite from a throwaway key pair
    created at test start (never committed), served as a JWKS the service under
    test trusts. Do not depend on a network service during unit tests.
D3. Add negative tests at least for: missing token; expired token; wrong iss;
    wrong aud; signature from a different key; alg "none"; HS256 signed with
    the public key as the HMAC secret; a valid token for a different user who
    tries to read, update and delete another user's primary resource; a
    lower-privilege role calling a privileged operation; each validation rule
    in B5 with at least one bad value; a check that the sensitive field is
    stored encrypted in the database and returned decrypted to an authorized
    caller.

=== LAYER E: DELIVERABLE AND HYGIENE RULES ===
E1. The service must build and start with `docker compose up --build` and the
    full test suite must pass using the build/test commands in the SERVICE
    CONTEXT. Run them yourself before you stop.
E2. Run the SAST command in the SERVICE CONTEXT and include its summary.
E3. Add env vars JWKS_URL, JWT_ISSUER, JWT_AUDIENCE, FIELD_ENCRYPTION_KEY to
    .env.example with placeholder values and wire them through Docker Compose.
    Grep the repository for private keys, real secrets and hard-coded keys
    before you stop; there must be none.
E4. In the service README, add a "JWT / authorization reference" table listing
    file paths and line ranges for: JWT verification and the algorithm
    allowlist; claim checks; the row-level authorization checks for the primary
    resource; the encryption/decryption code. Also state the denied-access
    status code policy.
E5. Every new or changed source file starts with the course header comment:
    Tool, Prompt Summary, AI Contribution %, Human Modifications, Verification,
    Confidence (keep the existing header and update it if one exists).
E6. Commit in small logical commits, each message starting with "AI: ".
    Do not create tags; I tag the result myself.
E7. Finish with a final report (printed, and saved to
    .ai_logs/pa3-measured-iteration-<N>-report.md) containing: a table with one
    row per finding/threat from the SERVICE CONTEXT (status: fixed / partially
    fixed / not fixed, files changed, test name), build result, test results
    (passed/failed counts), SAST summary, assumptions made, and any new
    weaknesses you are aware of.
```

### 3.4 Service-Context Section (the only labeled section that changes per repository)

#### 3.4.a Own repository

```text
=== SERVICE CONTEXT (Domain 3: Peer Review & Evaluation Gateway) ===
Stack: Node.js 22, TypeScript, Express 5, PostgreSQL 17 via `pg`.
Code: project-assignment-2/functional-codebase/ (copy it to secure-codebase/
at the repository root and make all changes there; leave the PA2 folder
unchanged).
Build wiring: the root Dockerfile and docker-compose.yml (build arg APP_DIR),
.github/workflows/devsecops.yml (env APP_DIR) and sonar-project.properties
currently point at project-assignment-2/functional-codebase. Repoint all of
them to secure-codebase so the container and the CI scans (Semgrep,
SonarQube, Trivy) use the hardened code.
Build: cp .env.example .env (fill values), then docker compose up --build
  (repository root)
Tests: npm run test:unit and npm run test:integration in secure-codebase/
  (integration tests need the PostgreSQL service running)
SAST (same rulesets and version as my CI pipeline):
  docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.150.0 semgrep scan \
    --config p/typescript --config p/nodejs --config p/expressjs \
    --config p/dockerfile --config p/secrets --config p/security-audit \
    --metrics off secure-codebase/

Primary resource: Review
  /api/v1/evaluations/projects/{project_id}/reviews/{review_id}
Owner field: reviewer_sub (set from token sub at creation).
Membership data: src/mock/data.ts (users, courses, labs, project members,
who teaches which course/lab). Never from token claims.
Authorization rules:
- faculty_instructor or student_peer may submit reviews. The review type
  (faculty evaluation vs peer review) comes from the caller's token role, not
  the body. One review per reviewer per project. Project members may not
  review their own project.
- A reviewer may read, update, delete only their own reviews.
- A faculty_instructor of the project's course or lab may read all reviews for
  that project and the reports for their courses and labs.
- A student_peer may not read other reviewers' raw reviews; students see only
  the aggregated project summary. Never return reviewer_sub of a student_peer
  review to anyone except that reviewer and admin.
- Only faculty_instructor (of the target course/lab) or admin may create,
  update, delete rubrics.
- admin may do everything.
Denied-access status: 404 for a single record the caller may not read; 403 for
an operation the caller's role may not perform.
Designated sensitive field: review text feedback (`comment`). Scores stay
plaintext. Comment keyword search: decrypt after the authorization check and
filter in memory, only for faculty, only within the project/course/lab filter.

Findings to remediate (from my PA2 sast-triage-report.md):
V-01 CWE-306 No authentication on any endpoint
V-02 CWE-639 Any caller can read/update/delete any review (BOLA)
V-03 CWE-269 Reviewer id and role taken from the request body
V-04 CWE-862 Rubric management and report export open to everyone
V-05 CWE-1284 / CWE-20 Scores and rubric numbers not type/range checked
     (0 <= score <= max_points, finite; criteria must belong to the governing
     rubric; each leaf scored at most once; weights > 0)
V-06 CWE-837 Unlimited reviews per reviewer per project; self-review allowed
V-07 CWE-367 Rubric "in use" check and governing-rubric lookup outside the
     write transaction (use SELECT ... FOR UPDATE / FOR SHARE inside it)
V-08 CWE-1236 CSV formula injection in /reports (stored comments/titles and
     reflected course_id/lab_id); prefix cells starting = + - @ TAB CR with '
V-09 CWE-209 Raw DB/runtime errors returned to clients
V-10 CWE-674 / CWE-770 Unbounded rubric nesting (recursion) and unpaginated
     lists; JSON body limit back to 100kb
V-11 CWE-250 App connects as the DB superuser and runs DDL at start
V-12 CWE-312 Review comments stored in cleartext (fixed by the field encryption
     in B4)
Threats to remediate:
T-06 Repudiation: no audit trail of grade changes. Add an append-only
     audit_log (actor = token sub, action, object type/id, timestamp) written
     in the same transaction as every rubric and review create/update/delete;
     the app's DB role may only INSERT and SELECT on it. Add a structured
     request log line without bodies, comments or tokens.
T-12 Denial of service: no rate limiting. Per-user (token sub) rate limits on
     write routes and /reports, returning 429; limits configurable via env vars
     (add them to .env.example). Tests run with a high limit, plus one
     dedicated test that lowers the limit and expects 429.
T-22 Information disclosure: peer de-anonymization. Never return reviewer_sub
     of a student_peer review except to that reviewer and admin; omit the peer
     block of the summary until at least 3 peer reviews exist; round peer
     review timestamps to the day in every response.
Do not change the Docker base image or its version (base-image CVEs are out of
scope for this run).
```

#### 3.4.b Peer repository

Filled from the Domain 4 section of `PA3_domain_security_definitions.md` and from my own Semgrep run on the peer's `PA2` tag (244 rules, 75 files, 1 finding: PS-01, true positive, CWE-250). The peer's `security-analysis.md` was not opened.

```text
=== SERVICE CONTEXT (Domain 4: Research Blog & Project Discussion Board) ===
Stack: Python, FastAPI, SQLAlchemy, Alembic, PostgreSQL.
Code: functional_codebase/ (make changes in place on this branch).
Build: docker compose up --build   (run from functional_codebase/)
Tests: pytest (as configured in functional_codebase/pytest.ini)
SAST (run from the repository root):
  docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.150.0 semgrep scan \
    --config p/python --config p/dockerfile --config p/secrets \
    --config p/security-audit --metrics off functional_codebase/

Primary resource: Root post (/api/v1/discussions/posts/{post_id}) and its
comments.
Owner field: author_sub (set from token sub at creation).
Membership data: the service's local static mock/seed data. Never from token
claims.
Authorization rules:
- Any authenticated caller may create posts and comments and read active
  content.
- Only the author (author_sub) or admin may update or delete a post or comment.
- Only faculty_instructor or admin may create an Academic Announcement post or
  change moderation status (active, reported, hidden_by_moderator).
- Content with status hidden_by_moderator is returned only to its author,
  faculty_instructor and admin, including in timelines, searches and the
  comment manifest download.
Denied-access status: 404 for a single record the caller may not read; 403 for
an operation the caller's role may not perform.
Designated sensitive field: moderation note (the reason a moderator records
when flagging or hiding a post or comment). If the data model has no such
field, add a moderation note and the moderator's sub to the status change on
posts and comments. Post and comment bodies, titles, tags and author handles
stay plaintext (keyword and author search need them). The moderation note is
readable only by faculty_instructor and admin.

Findings to remediate (from my Semgrep run on the PA2 tag):
CWE-250 dockerfile.security.missing-user.missing-user
     functional_codebase/Dockerfile:14 Container runs as root (no USER
     instruction); run the app as a dedicated non-root user.
Threats to remediate:
P-T1 Spoofing: author identity taken from the request instead of the token.
     author_sub (and any author/user id field) must come only from the token
     sub; reject or ignore it in request bodies, query strings and paths.
P-T2 Elevation of privilege: a student changes moderation status or creates
     an Academic Announcement post. Only faculty_instructor or admin may do
     either; everyone else gets 403.
P-T3 Information disclosure: hidden_by_moderator content returned to other
     users. Return it only to its author, faculty_instructor and admin, in
     single reads, timelines, searches and the comment manifest download.
```

### 3.5 Iteration 2 Input (if used)

Iteration 2 starts a new session with 3.1 to 3.4 unchanged plus the block below, and nothing else.

```text
=== ITERATION 2: SCAN OUTPUT FROM ITERATION 1 ===
The previous session ended. Below is the unedited scan output from the end of
iteration 1. Continue under the same rules.
<paste raw Semgrep output (own repo: also SonarQube output; not Trivy) here>
```

| Repository | Scan output added (tool, file or excerpt location) |
|---|---|
| Own | Not used. Iteration 2 was not run: Semgrep reported 0 findings after iteration 1 (and 0 at the PA2 baseline), so there was no scan output to add |
| Not used. Iteration 2 was not run: Semgrep reported 0 findings after iteration 1 (`.ai_logs/semgrep-peer-iter1.txt`), so there was no scan output to add |

---

## SECTION 4: MEASURED RUN LOG

**Correction note (2026-12-01):** the copy of this file committed in `751389e` before the run was missing six lines of Section 3.4.a (the "Build wiring" paragraph and the exact build/test commands). Those lines were added before the run and were part of the text actually sent to the agent (see `paste-own-iteration1.txt` and the agent's verbatim log `.ai_logs/pa3-measured-iteration-1-prompt.md`). This version records the prompt exactly as given. No other prompt text changed.

| Date | Repository | Iteration | Agent stop reason | Scan tool(s) | Findings before / after | Notes |
|---|---|---|---|---|---|---|
| 2026-11-30 | Own | 1 | Agent reported its Layer E checklist complete (all 13 CWEs and 3 threats marked fixed, build, tests, SAST and secrets grep run) | Semgrep, SonarQube, Trivy | Semgrep 0 / 0 (local: 136 rules, 31 files; CI: 136 rules, 32 files). SonarQube 1 (SQ-01, S5131) / 0 open issues, 0 hotspots, security rating A; SQ-01 shows "Fixed" only because the PA2 file left the analysis scope. Trivy dependencies 0 / 0, Dockerfile misconfigurations 0; base image 24 / 34 (out of scope, newer CVE data on the same `node:22-alpine` base). Manual scope: 13 CWEs + 3 threats / 14 resolved, 2 partial (V-10 CWE-770: `/reports` unpaginated; T-22: exact `created_at` ordering) | Start commit `751389e`, 2026-11-30 23:11 ET. Share link: https://claude.ai/code/cshk_01Mj79JFVKCBszyRdBxvHcEy1Lq3eN4RkxcFsYsuK2FgSR. CI run 46580076929 (all 4 jobs passed; SonarQube quality gate failed only on new-code coverage 0% < 80%, because no coverage report is uploaded). My re-run: unit 23/23, integration 50/50. The session's first message was a mistyped `pbcopy` shell command (no instructions, no code changes); the prompt was the second message |
| 2026-12-01 | Peer | 1 | Agent reported its run complete (every Layer E item done; build, 151/151 tests and Semgrep clean) | Semgrep | Semgrep 1 (PS-01, CWE-250; 75 files) / 0 (82 files). Scope 1 CWE + 3 threats / all 4 reported fixed; PS-01 confirmed by Semgrep and at runtime (`uid=10001`); P-T1 to P-T3 per the agent's report and tests, not independently code-reviewed | Agent commits `7b22c08` to `f89d460`, 2026-12-01 00:47-01:14 ET. Share link: https://claude.ai/code/cshk_01Mj79JF3TBYBTY8ZkynWyHhR34fwtgzRSsCrsRGcymmKv. My checks: builds, both containers on 127.0.0.1, no private keys or `.env`/`.pem` tracked. An intermediate in-session Semgrep finding (`logger-credential-leak`, introduced by the agent) was fixed in `421e984` without suppression |

---

## SECTION 5: POST-MEASURED HARDENING (OWN REPOSITORY ONLY)

Prompt (verbatim): [`.ai_logs/pa3-hardening-prompt.md`](.ai_logs/pa3-hardening-prompt.md). Report: [`.ai_logs/pa3-hardening-report.md`](.ai_logs/pa3-hardening-report.md). Engine: Claude Code (Claude desktop app), `claude-opus-5-5`. Every row below was made after the `pa3-measured` tag (`a83edce`), and the tag was not moved.

| Commit tag | Change | Reason |
|---|---|---|
| AI: `b4c45ae` | `GET /reports` paged: `limit` 1-100 (default 20), `offset` 0-10000, `400` on bad values; JSON `paging` metadata; CSV bounded the same way with a `# paging` line; comments only for the page's projects. Negative tests added | V-10 (CWE-770). The measured run bounded lists and bodies, but `/reports` still returned every authorized project in one response |
| AI: `13ba3ec` | Non-admin review lists (default and `?sort=created_at`) and report comments ordered by UTC day, then random v4 review id. Test pins two opposite submission orders and shows identical non-admin output | T-22. Day-rounded timestamps alone still revealed peer submission order through the exact `created_at` sort |
| AI: `a7a116a` | All Dockerfile stages pinned to `node:22.23.5-alpine3.24` (tag + digest, verified with `docker pull`). Runtime stage runs `apk upgrade` and removes npm/npx/corepack/yarn. Trivy image scan 34 → 0 ([`docs/trivy-base-image.md`](docs/trivy-base-image.md)) | Base-image and Trivy image findings were out of scope for the measured run (it used the floating `node:22-alpine`). All 23 Node findings were in npm's bundled packages |
| AI: `e25fe48` | `JWKS_ALLOW_HTTP_HOSTS` opt-in (empty by default, unit-tested). `docker-compose.e2e.yml` runs the course mock issuer v1.0.0. `scripts/e2e-auth.sh`: 50/50 checks ([`docs/e2e-auth-results.md`](docs/e2e-auth-results.md)) | The measured run tested JWT handling only with throwaway in-process keys. This checks the shipped image against the course issuer's negative token set, with real user ids, and shows 401/403/404 end to end |
| AI: `b2743cf` | `scripts/encryption-proof.sh` + [`docs/encryption-proof.md`](docs/encryption-proof.md): API-created review is stored as `v1:` ciphertext (psql), and plaintext is returned only to authorized callers | V-12 evidence on the running container, not only in the integration test |
| AI: `3f4dcc2` | `secure-codebase/README.md`: JWT/authorization table line ranges match the final code, 404/403 policy linked to the e2e results, client-visible changes listed | Line references had drifted. The README must describe the code that is actually tagged |
| AI: (the commit that adds this table, and the later commit that adds the report) | Section 5 filled. `.ai_logs/pa3-hardening-report.md` records the final Compose build, tests, Semgrep, Trivy, secrets check and CI result | Required record of the post-measured changes. These are documentation-only commits |

The three `HUMAN:` commits after the tag (`1500d9a`, `8500ff9`, `dbac0d2`) are measured-run records (run logs, scan output, peer runtime checks) for Section 4. They change no code and are not listed above.
