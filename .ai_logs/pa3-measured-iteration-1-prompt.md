<!-- AI_USAGE_LOG -->
## AI Usage Log

| Item | Value |
|---|---|
| AI tool / model | Claude (Anthropic) agent, Claude Code harness in the Claude desktop app, `claude-opus-5-5` |
| Conceptual AI contribution | **100% AI generated / 0% human** (this log file; the prompt itself was written by the student) |
| Session | PA3 measured run, own repository, iteration 1, 2026-11-30 (fresh session) |
| Student prompts | Copied verbatim below, unedited |

---
<!-- /AI_USAGE_LOG -->
# PA3 measured run, iteration 1: student prompts (verbatim)

The session had exactly two student messages and no human input after the second one.

**Prompt 1** (2026-11-30, shell command typed by the student; the agent ran it)

~~~~text
pbcopy < "$HOME/Desktop/bu/fall 2026/met-cs 763/Claude outputs/pa3/paste-own-iteration1.txt"
~~~~

**Prompt 2** (2026-11-30, the clipboard content pasted as the whole message; it is `prompt-architecture.md` Sections 3.1 to 3.4 for the own repository)

~~~~text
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
~~~~
