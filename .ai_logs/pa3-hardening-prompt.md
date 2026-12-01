Finish post-measured hardening of secure-codebase/ (CS763 PA3, Domain 3).

Rules:
- Don't touch the pa3-measured tag, don't rewrite history, and don't change
  project-assignment-2/ (the PA2 baseline).
- Commit messages start with "AI:". Never commit .env, keys/ or secrets;
  never suppress or ignore scanner rules.
- Every new or changed source file keeps the course header comment (Tool,
  Prompt Summary, AI Contribution %, Human Modifications, Verification,
  Confidence); update it if you change the file.
- After each task, build and run all tests (unit + integration); fix failures
  before moving on.
- First, save this prompt verbatim to .ai_logs/pa3-hardening-prompt.md.

1. V-10 (CWE-770): paginate GET /reports (limit default 20, max 100; offset
   >= 0; 400 on bad values; return paging metadata in JSON and keep the CSV
   download bounded the same way). Add negative tests.

2. T-22: peer reviews shown to non-admins must not reveal creation order.
   Order them by day-rounded timestamp, then by review id (ids are random
   UUIDs, so they carry no time information; confirm this in the code). The
   existing ?sort=created_at option must not reveal peer order either:
   reject it or apply the same day-rounded ordering for non-admin callers.
   Keep the existing rules (no peer reviewer identity, peer block null until
   3 peer reviews). Add a test that creates peer reviews in a known order and
   proves a non-admin cannot recover that order.

3. Base image: the Dockerfile is at the repository root. Pin all stages to a
   current patched Node 22 Alpine tag; run `docker pull` on the exact tag to
   prove it exists before using it. Remove npm/npx from the runtime stage
   (the app and the migrate service start with `node`). Rebuild, run Trivy
   (aquasec/trivy:0.69.3, same as CI) on the image before and after, and
   record the counts in docs/trivy-base-image.md.

4. E2E with the mock issuer (schin8/cs763-mock-token-issuer v1.0.0, defaults
   ISSUER http://localhost:9000, AUDIENCE cs763-api, ALG RS256). If it is not
   already in ~/cs763-pa3/issuer, clone that tag there; never copy its keys/
   into this repo.
   - The app runs in Docker, and config.ts accepts plain-http JWKS only on
     loopback hosts. Add an explicit opt-in (e.g. env JWKS_ALLOW_HTTP_HOSTS,
     empty by default) used only by an e2e compose override or profile, so
     production config still requires https. JWT_ISSUER must equal the
     issuer's ISSUER exactly. Add a test for the opt-in.
   - Token subs must be real user ids from src/mock/data.ts (e.g. students
     20000000-0000-4000-8000-000000000001 / ...0002 with role student_peer,
     faculty 10000000-0000-4000-8000-000000000001 with faculty_instructor),
     not alice/bob.
   - Write scripts/e2e-auth.sh that asserts: every rejecting token from
     `mock_issuer.py negative` gets 401, while the tokens labeled as
     accepted (valid, valid_aud_array) work; missing and malformed
     Authorization headers get 401; student B reading, editing and deleting
     student A's review gets 404; a student calling a faculty-only or
     admin-only operation gets 403. Save the results to
     docs/e2e-auth-results.md (no full tokens in the file).

5. Encryption proof: create a review via the API, show with psql that the
   stored comment starts with "v1:" and contains no plaintext, and show the
   API returns the plaintext to an authorized caller. Save to
   docs/encryption-proof.md. Never print the encryption key or any password.

6. Fix the file/line ranges in the JWT/authorization table in
   secure-codebase/README.md (~line 76) to match the final code; confirm the
   README states the 404/403 policy and lists any client-visible changes
   from tasks 1, 2 and 4.

7. Fill Section 5 of prompt-architecture.md with one row per post-tag change
   (commit, change, reason). Do not edit Sections 1-4 (they record the
   measured run).

8. Run the Compose build, all tests, Semgrep (same rulesets as CI), Trivy
   and a secrets check; push main and confirm CI passes. Then STOP and write
   .ai_logs/pa3-hardening-report.md and report: each task (done/not,
   commits, tests), scan results before/after, assumptions, anything
   unfinished.

9. Only after I reply "go": tag project-assignment-3 on the final commit,
   push it, and create the GitHub release linking the three docs/ files. If
   you can't create the release, give me the exact steps instead.
