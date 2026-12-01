# PA3 CROSS-SERVICE REMEDIATION ANALYSIS (cross_service_remediation_analysis.md)

**Student Name:** Saniya Bhambhvani
**Assigned Domain Module:** Domain 3: Peer Review & Evaluation Gateway
**Core Technology Stack:** Node.js 22 / TypeScript 5.9 / Express 5 / PostgreSQL 17 (`pg`)

---

## AI DELIVERABLE METADATA BLOCK

**Conceptual AI Contribution to this document:** ~60%
**Summary of design-aid prompts:** Claude drafted this brief from my run logs (`phase3_trackA.md`, `phase3_trackB.md`), both agents' iteration reports, my Semgrep/CI results and its own row-by-row check of my repository. I made the verdicts (V-10 and T-22 as partial at `pa3-measured`), ran the verification commands, and edited the analysis.
**Chat share link(s) or appendix path in ./.ai_logs/:** design/analysis session: https://claude.ai/code/session_01Mj79JHhfec4iD2vf2QU8jp · own measured run: https://claude.ai/code/cshk_01Mj79JFVKCBszyRdBxvHcEy1Lq3eN4RkxcFsYsuK2FgSR · peer measured run: https://claude.ai/code/cshk_01Mj79JF3TBYBTY8ZkynWyHhR34fwtgzRSsCrsRGcymmKv · post-measured hardening: https://claude.ai/code/cshk_01Mj79JFa6fiKwgMyQmtb6faGdDkQZTVqFbQ29DXotcSGt

---

## SECTION 1: REPOSITORIES

| Field | Own repository | Peer repository |
|---|---|---|
| Repository URL (peer: your fork or copy) | https://github.com/saniyaab/MET763-PeerReviewandEvaluation | https://github.com/saniyaab/CS763-Project-F26 (branch `pa3-peer`) |
| Peer name (owner of original repo) | n/a | btiggs-bu (https://github.com/btiggs-bu/CS763-Project-F26) |
| Domain module | Domain 3: Peer Review & Evaluation Gateway | Domain 4: Research Blog & Project Discussion Board |
| Stack | Node.js 22 / TypeScript / Express 5 / PostgreSQL 17 | Python / FastAPI / SQLAlchemy / Alembic / PostgreSQL 16 |
| Starting tag | `project-assignment-2` (`997c521`; run started at `751389e`, which only adds `prompt-architecture.md`) | `PA2` (`5714bbb`) |
| pa3-measured tag | `pa3-measured` → `a83edce` | `pa3-measured` → `f89d460` |
| Iterations used (max 2) | 1 | 1 |
| Builds in Docker at pa3-measured | Yes | Yes |
| Scan tool(s) used | Semgrep, SonarQube Cloud, Trivy | Semgrep |

---

## SECTION 2: RESULTS TABLE, OWN REPOSITORY

All CWEs from my `sast-triage-report.md` (V-10 split into its two CWEs) and my 3 STRIDE threats. Evidence: my re-run of the agent's tests at `pa3-measured` (unit 23/23, integration 50/50), a check of each fix against the code, Semgrep (0 → 0), SonarQube (1 → 0 open issues) and CI run 46580076929. The final release (`project-assignment-3`) passes unit 24/24, integration 52/52, an end-to-end auth script against the course mock issuer (50/50) and an encryption proof (15/15).

| CWE or threat | Resolved in | New issues introduced | Fix tag |
|---|---|---|---|
| V-01 CWE-306: Missing authentication | Iteration 1 | None | pa3-measured |
| V-02 CWE-639: BOLA on reviews | Iteration 1 | None | pa3-measured |
| V-03 CWE-269: Identity and role from the request body | Iteration 1 | Stricter than asked: admin can no longer submit reviews; tokens with both reviewer roles get 403 | pa3-measured |
| V-04 CWE-862: Missing function-level authorization | Iteration 1 | Agent added teaching assignments (`TEACHING`) to the mock data, which were not in PA2 | pa3-measured |
| V-05 CWE-1284: Score and rubric numbers unvalidated | Iteration 1 | None | pa3-measured |
| V-06 CWE-837: Unlimited reviews, self-review | Iteration 1 | None | pa3-measured |
| V-07 CWE-367: TOCTOU on the rubric lock | Iteration 1 | None | pa3-measured |
| V-08 CWE-1236: CSV formula injection | Iteration 1 | None | pa3-measured |
| V-09 CWE-209: Error details leaked to clients | Iteration 1 | None | pa3-measured |
| V-10 CWE-674: Uncontrolled recursion | Iteration 1 | None | pa3-measured |
| V-10 CWE-770: Unbounded results | Not resolved at pa3-measured (partial: `/reports` unpaginated); fixed after the measured run | Clients of `/reports` must now follow `next_offset` (default 20 projects per page) | project-assignment-3 (`b4c45ae`) |
| V-11 CWE-250: DB superuser and DDL at start | Iteration 1 | DB owner password stays in `.env` and the one-shot `migrate` container | pa3-measured |
| V-12 CWE-312: Cleartext review comments | Iteration 1 | Agent also encrypts per-criterion `feedback` (stricter); no key-rotation procedure yet | pa3-measured |
| T1 (T-06) Repudiation: no audit trail | Iteration 1 | DB owner can drop the append-only trigger | pa3-measured |
| T2 (T-12) Denial of service: no rate limiting | Iteration 1 | In-memory limiter resets on restart and is per instance | pa3-measured |
| T3 (T-22) Information disclosure: peer de-anonymization | Not resolved at pa3-measured (partial: exact `created_at` ordering still revealed peer order); fixed after the measured run | Non-admin lists are now ordered by day, then by random review id, including `?sort=created_at` | project-assignment-3 (`13ba3ec`) |

Out of scope for the measured run but fixed afterwards: Trivy base-image findings 34 → 0 (`a7a116a`, pinned `node:22.23.5-alpine3.24`, npm/npx removed from the runtime image).

---

## SECTION 3: RESULTS TABLE, PEER REPOSITORY

CWEs from my own Semgrep run on the peer's `PA2` tag (1 finding in 244 rules / 75 files, triaged as a true positive) and the 3 threats I targeted through the service-context section, taken from the Domain 4 rules in `PA3_domain_security_definitions.md`. I did not use the peer's `security-analysis.md`.

| CWE or threat | Resolved in | New issues introduced | Fix tag |
|---|---|---|---|
| PS-01 CWE-250: Container runs as root (`Dockerfile:14`, Semgrep `missing-user`) | Iteration 1 (confirmed: Semgrep 0 findings; `docker compose exec app id` → `uid=10001(rbpdb)`) | None found by Semgrep. Agent also added `no-new-privileges`, `read_only` and bound ports to 127.0.0.1 | pa3-measured |
| P-T1 Spoofing: author identity taken from the request | Iteration 1 (per the agent's report and its tests; not code-reviewed by me) | `user_id` removed from create bodies (400 if sent); new `users.sub` column; posting requires an active local account | pa3-measured |
| P-T2 Elevation of privilege: a student moderates or posts an Academic Announcement | Iteration 1 (per the agent's report and its tests; not code-reviewed by me) | User management made admin-only; thread edit/delete limited to the creator or admin | pa3-measured |
| P-T3 Information disclosure: `hidden_by_moderator` content returned to others | Iteration 1 (per the agent's report and its tests; not code-reviewed by me) | Hidden content now returns 404 to others; schema validation errors changed from 422 to 400 | pa3-measured |

The agent reported 151 passed / 0 failed (24 PA2 tests updated for auth plus new security tests). Inside the session, its own intermediate Semgrep run flagged `logger-credential-leak` in code it had just written; it fixed the logging instead of suppressing the rule (`421e984`).

---

## SECTION 4: COMPARATIVE ANALYSIS

### 4.1 Effectiveness: Own vs. Peer

On my own repository, iteration 1 fully resolved 14 of 16 items (13 CWE rows + 3 threats) and partly resolved 2: CWE-770 (V-10), because `/reports` stayed unpaginated, and T-22, because exact `created_at` ordering still showed which peer reviewed first. On the peer repository, the agent reported all 4 items resolved in iteration 1. The PS-01 root-container finding is independently confirmed by Semgrep and at runtime; the three threats rest on the agent's report and tests.

The rates look similar (88% vs. 100%), but they measure different things. My own scope was 16 detailed, code-located findings from a manual triage, including logic and concurrency flaws (BOLA, TOCTOU, client-supplied identity). The peer scope was 1 infrastructure finding plus 3 threats I described only from the domain rules. A shorter, coarser scope is easier to "resolve", and I could only check it from the outside. The two partial results on my side are the kind of gap that I found only because I knew my own service well enough to look for it. The agent itself had listed both as known weaknesses (W-4, W-5) while still marking the rows "Fixed".

Scanners added almost nothing in either repository. Semgrep reported 0 findings before and after on my code, so it cannot show any of the 16 fixes; my evidence is the tests, the end-to-end script and reading the fixes. SonarQube closed its one PA2 finding (SQ-01) as "Fixed", but only because the pipeline stopped scanning the PA2 folder, not because it re-checked the CSV fix. On the peer side, Semgrep's 1 → 0 is real but covers only the Dockerfile.

### 4.2 Agent Behavior

In both repositories the agent followed the hard constraints: an RS256/ES256 allowlist, required `exp`/`iss`/`aud`, keys only from the configured JWKS, AES-256-GCM with a random nonce, the key from an environment variable, no suppressed rules, `AI:` commits, no tags, and a final report. Both builds worked at `pa3-measured`, and in neither did it break the build. I saw no hallucinated framework APIs: it used `jose` in Node and PyJWT with `PyJWKClient` in Python, both appropriate.

The behavior that matters is what it decided on its own:
- **It invented data.** In my repository it added teaching assignments (which faculty teaches which course/lab) to the mock data, because the authorization rules needed them and PA2 had none. That is a reasonable fill, but it is a new business fact, like the 70/30 composite grade it invented in PA2.
- **It changed the API beyond the security rules.** In my repository the summary now returns `peer_reviews: null` below 3 peer reviews and the composite uses faculty scores only. In the peer repository, validation errors moved from 422 to 400, posting now requires an existing local account, and user management became admin-only. Each change is defensible, but the peer's own clients and tests were never consulted.
- **It went stricter than asked.** Admins can't submit reviews, peer reviewers don't see their own `reviewer_sub`, and per-criterion feedback is encrypted too.
- **It graded itself generously.** Every row was "Fixed" in both reports, even where its own weaknesses list described the remaining gap.
- **It introduced and removed a weakness within one session** in the peer repository (a logger call flagged as a credential leak), which is good behavior but shows the code it writes is not clean on the first try.
- **It needed more setup in the unfamiliar stack:** it added a `users.sub` column and a migration to link tokens to the peer's integer user ids, instead of reusing an existing identity field.

### 4.3 Prompt Architecture Lessons

For the peer repository, the service-context section had to carry everything the generic layers could not know: the domain's primary resource and owner field, the role rules, the designated sensitive field (and the instruction to add it, since the peer model had no moderation note), the build and test commands for a different stack, and my findings list. Because I could not study the peer's service, the threats had to be phrased from the domain rules, not from the code, so they were broad.

What I would change so the prompt transfers better:
1. **Make "resolved" stricter in the report rule (E7):** require the agent to mark a row "partial" whenever its own weaknesses list mentions that finding, instead of only "fixed / not fixed".
2. **Require an identity-mapping note in the service context:** how token `sub` values map to the service's user records (UUIDs in mine, integer ids in the peer's). The agent had to invent this in both repositories.
3. **Ask for a list of every client-visible change with a reason,** separate from assumptions, so a peer owner can review breaking changes quickly.
4. **Name the build wiring explicitly** (Dockerfile, compose, CI and scanner paths). I had to add this to my own service context before the run, after noticing the CI was pointed at the PA2 folder; a generic rule ("make every build and scan target point at the changed code") would have covered both repositories.
5. **Don't rely on SAST deltas as the success signal.** The prompt already required negative tests per finding; those, not Semgrep, were the only evidence for most fixes.

---

## SECTION 5: LIMITATIONS NOTE ON PEER TRIAGE QUALITY

- **Semgrep-only triage.** My peer scope came from one Semgrep run with four rulesets (244 rules, 75 files). It found one infrastructure issue. Semgrep skipped 14 files by default (mostly tests) and does not detect authorization or business-logic flaws, so the peer findings list is certainly incomplete.
- **No code review.** Following the course rule, I did not study the peer's service or open their `security-analysis.md`. The status of P-T1 to P-T3 rests on the agent's report and its tests, which I did not re-run (the agent reported 151/151). Only PS-01 is independently confirmed (Semgrep and `uid=10001` at runtime).
- **Unfamiliar domain and stack.** My threats were phrased from the Domain 4 definitions, not from how the peer built the service, so they may miss the peer's actual weak points or overlap with things already handled.
- **Self-reported tests.** The agent wrote the tests that prove its own fixes. It reported that they fail on the PA2 code, which is a good sign, but I did not reproduce that.
- **Changed behavior not validated with the owner.** The agent changed response codes and request shapes; I could not judge whether those break the peer's intended API.
- **Time spent.** ~ 4 hours for the peer track: fork and build check, baseline Semgrep and triage, the measured run (agent commits 00:47-01:14), runtime checks and tagging.
