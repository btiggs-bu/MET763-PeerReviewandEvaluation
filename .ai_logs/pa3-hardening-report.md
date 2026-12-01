<!--
Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
Prompt Summary: PA3 post-measured hardening of secure-codebase/ (tasks 1-8),
  verbatim in /.ai_logs/pa3-hardening-prompt.md
AI Contribution: 100% AI generated / 0% human refactored
Human Modifications: none
Verification: every number below was taken from command output in this
  session (2026-12-01); CI result read from the GitHub Actions API
Confidence: High
-->

# PA3 post-measured hardening report (own repository, Domain 3)

**Date:** 2026-12-01 · **Engine:** Claude Code (Claude desktop app), `claude-opus-5-5`
**Prompt:** [`pa3-hardening-prompt.md`](pa3-hardening-prompt.md) (verbatim)
**Range:** `pa3-measured` (`a83edce`, not moved) → `main`
**Stop point:** after task 8. Task 9 (tag `project-assignment-3`, release) waits for the student's "go".

Rules kept: the `pa3-measured` tag was not touched and no history was rewritten.
`project-assignment-2/` is unchanged (`git diff pa3-measured HEAD -- project-assignment-2` is empty).
Every commit is labeled `AI:`. No `.env`, `keys/`, `.pem` or token was committed. No scanner rule
was suppressed, and no `nosemgrep` or ignore file was added. Every changed source file's
course header was updated.

## 1. Tasks

| # | Task | Status | Commit | Tests / evidence |
|---|---|---|---|---|
| 1 | V-10: paginate `GET /reports` | **Done** | `b4c45ae` | New integration test: 12 bad `limit`/`offset` values × JSON and CSV → 400. Defaults `{limit 20, offset 0}`. `limit=100` accepted. Paging through `limit=3` returns disjoint pages that together equal the full ordered set. `offset` past the end → empty page. Comments only for the page's projects. CSV `# paging` line and exactly `limit` rows |
| 2 | T-22: hide peer creation order from non-admins | **Done** | `13ba3ec` | New integration test: 5 peer reviews, pinned to two opposite intra-day submission orders. Non-admin output (default list, `?sort=created_at` asc and desc, report comments) is identical in both and equals review-id order, while admin output follows the pinned order. **Fails on the previous code** (checked by running it against `HEAD~` service files). The peer-identity and 3-review rules are re-asserted |
| 3 | Pin Node 22 Alpine base, no npm at runtime, Trivy before/after | **Done** | `a7a116a` | `docker pull node:22.23.5-alpine3.24` succeeded (digest `sha256:1314fb30…`). Compose build: migrate exit 0, app healthy. `npm`/`npx` absent from the runtime image. Trivy image scan 34 → 0 ([`docs/trivy-base-image.md`](../docs/trivy-base-image.md)) |
| 4 | E2E with the mock issuer | **Done** | `e25fe48` | Issuer cloned at `v1.0.0` into `~/cs763-pa3/issuer` (it was not there before). New unit test for `JWKS_ALLOW_HTTP_HOSTS`. `scripts/e2e-auth.sh`: **50/50 passed** ([`docs/e2e-auth-results.md`](../docs/e2e-auth-results.md)) |
| 5 | Encryption proof | **Done** | `b2743cf` | `scripts/encryption-proof.sh`: 15/15 assertions passed ([`docs/encryption-proof.md`](../docs/encryption-proof.md)). The stored comment and feedback start with `v1:`, contain no plaintext, and are decrypted only for the author and course faculty (another student gets 404). Checked that the file contains no key or password |
| 6 | README JWT/authorization table, 404/403 policy, client-visible changes | **Done** | `3f4dcc2` | Every range re-derived from the final code with `grep -n`. Rows added for T-22, report paging and the JWKS opt-in. New section "Changes after the measured run" |
| 7 | `prompt-architecture.md` Section 5 | **Done** | `22f4db0` | One row per post-tag hardening commit. Sections 1-4 not edited (diff touches only Section 5) |
| 8 | Full verification, push, CI, this report | **Done** | pushed `22f4db0`; this report in the next commit | See sections 2-3 |

Tests after every task: unit and integration were re-run after each commit and all passed.
Final counts: **unit 24/24** (was 23, +1 JWKS opt-in), **integration 52/52** (was 50,
+1 V-10 report paging, +1 T-22 order).

## 2. Final verification (task 8)

| Check | Command | Result |
|---|---|---|
| Compose build | `docker compose build --no-cache && docker compose up -d --wait` | Built. `migrate` Exited (0), `app` healthy, `db` healthy, `/health/ready` → `{"status":"ready","database":"up"}` |
| Unit tests | `npm ci && npm run test:unit` | 24 / 24 pass |
| Integration tests | `npm run test:integration` (compose PostgreSQL) | 52 / 52 pass |
| E2E auth | `scripts/e2e-auth.sh` (prg-e2e stack, mock issuer v1.0.0) | 50 / 50 pass |
| Encryption proof | `scripts/encryption-proof.sh` | 15 / 15 pass |
| Semgrep | `semgrep/semgrep:1.150.0`, CI rulesets `p/typescript p/nodejs p/expressjs p/dockerfile p/secrets p/security-audit`, CI targets | 0 findings (136 rules, 32 files) |
| Semgrep, new files | same rulesets on `docker-compose.e2e.yml scripts/` | 0 findings (3 files) |
| Trivy fs (`secure-codebase`, vuln+secret+misconfig) | `aquasec/trivy:0.69.3 fs`, as in CI | 0 |
| Trivy config (`Dockerfile`) | `trivy config` | 0 misconfigurations |
| Trivy image | `trivy image --input image.tar` | 0 (OS 0, Node 0) |
| Secrets | Trivy secret scan of the whole repo (minus `node_modules`) + `git grep` for private-key blocks, JWTs, private JWK members, 32-byte base64 literals and password/secret/token assignments; tracked-file check for `.env`, `keys/`, `*.pem` | 0 secrets. The only base64 matches in the post-tag diff are the two AES-GCM ciphertexts shown on purpose in `docs/encryption-proof.md`. `.env` is git-ignored and untracked, and no `keys/` or `.pem` is tracked |
| CI | GitHub Actions "DevSecOps Pipeline" on `22f4db0` (run 46594590807) | **completed / success**: Build & Docker image ✔, Semgrep ✔, SonarQube Cloud ✔, Trivy dependency + image ✔ (the scan jobs are non-blocking by design, and each one also completed successfully) |

## 3. Scan results before / after

"Before" = the `pa3-measured` tree (`git archive pa3-measured`, or the image built from it).
"After" = `main`. Both were scanned on 2026-12-01 with the same tool versions and databases.

| Scanner | Before | After |
|---|---:|---:|
| Semgrep 1.150.0 (CI rulesets, CI targets) | 0 | 0 |
| Trivy fs `secure-codebase/` | 0 | 0 |
| Trivy config `Dockerfile` | 0 | 0 |
| **Trivy image** (total) | **34** | **0** |
| ↳ OS (alpine 3.24.4): MEDIUM / LOW | 7 / 4 | 0 / 0 |
| ↳ Node (node-pkg): HIGH / MEDIUM / LOW | 10 / 12 / 1 | 0 / 0 / 0 |
| Secrets (Trivy + git grep) | 0 | 0 |

Every one of the 23 Node findings was in npm's bundled dependencies, not in the app's
`node_modules`. The 11 OS findings were OpenSSL 3.5.9-r0 and zlib 1.3.2-r1; Alpine 3.24 had
already published the fixes. Details are in [`docs/trivy-base-image.md`](../docs/trivy-base-image.md).
Semgrep and Trivy fs were already at 0, so they cannot show the effect of tasks 1, 2 and 4.
The new tests and the e2e script are the controls for those.

## 4. Client-visible changes

- `GET /reports` returns at most `limit` (default **20**, max 100) projects per response,
  plus `paging {limit, offset, total, returned, has_more, next_offset}`. The CSV has a
  `# paging` header line. A client that expects every project in one response must now follow
  `next_offset`. `project_count` and `graded_count` still count every matching project.
- For non-admins, review lists and report comments are ordered by the UTC day of
  `created_at`, then by `id` (also for `?sort=created_at`). Exact ordering is admin-only.
- New optional env `JWKS_ALLOW_HTTP_HOSTS` (empty by default). Only the e2e compose file
  sets it, and API clients see no change.
- The runtime image has no npm, npx, corepack or yarn.

## 5. Assumptions and decisions

1. **`offset` upper bound.** The prompt said "offset >= 0". I kept the existing list
   endpoints' cap of 10000 for consistency, so `offset=10001` → 400.
2. **Paging unit.** `/reports` is paged by **projects** (the report rows). Comments are limited
   to the projects on the page. Aggregates are still computed over all authorized projects
   before slicing, because sorting by computed columns (e.g. `composite_score`) needs them.
   That work is limited by the mock directory's projects, not by the request.
3. **T-22 scope.** Non-admin day-rounded ordering covers every row in a list, including
   faculty reviews, so faculty rows cannot be used to locate peer rows by time.
   `?sort=created_at` is accepted, not rejected, and uses the same day-rounded ordering. Ties
   in `total_score`/`grade_points` were already broken by the random id.
4. **"Admin-only" operation.** This service has no route that only admin may call. Rubric
   management is faculty-of-scope or admin, and changing someone else's review is owner or
   admin. The e2e "admin-only" row uses a student creating a rubric for a scope they don't
   teach. Extra rows show faculty changing a student's review → 403, plus admin/faculty
   positive controls.
5. **Negative-set roles.** `mock_issuer.py negative` has no `--roles` flag, so its tokens
   carry `roles: ["user"]`. They are used where only authentication matters
   (`GET /rubrics`). Role checks use tokens minted with `issue --roles …` for the real user ids.
6. **E2E isolation.** The e2e stack runs as Compose project `prg-e2e`, with its own DB
   volume, app on `127.0.0.1:3100`, and no issuer port published. It is torn down with `-v`.
   Issuer keys exist only in that volume and were never in this repository or on the host
   filesystem.
7. **Base image.** Node 22.23.5 is the newest 22.x, and `alpine3.24` is its newest Alpine
   variant. On 2026-12-01 the floating `node:22-alpine` pointed at the same digest. The tag is
   pinned with its index digest, and `apk upgrade` was added to pick up the OpenSSL/zlib
   fixes the base image did not yet include.
8. **Docs location.** `docs/` and `scripts/` are at the repository root, next to the
   Dockerfile and compose files they drive.

## 6. Unfinished / follow-ups

- **Task 9 not started** (waiting for "go"): tag `project-assignment-3` on the final commit,
  push it, and create the GitHub release linking `docs/trivy-base-image.md`,
  `docs/e2e-auth-results.md` and `docs/encryption-proof.md`. `gh` is not installed on this
  machine, so the release will need either `gh` or the manual web steps.
- `apk upgrade` at build time means OS package versions follow the Alpine 3.24 repository
  when the image is rebuilt (always patched, but not byte-reproducible). Moving the digest to
  a newer `node:22.x-alpine3.24` when one ships would remove that step.
- CI does not run `scripts/e2e-auth.sh` (it needs the external issuer checkout), and CI's
  Semgrep target list does not include `docker-compose.e2e.yml` or `scripts/`. Both were
  scanned locally (0 findings).
- Human review of all post-measured changes is still pending (headers say so).
