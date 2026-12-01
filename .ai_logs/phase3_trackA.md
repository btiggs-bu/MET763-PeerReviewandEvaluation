<!-- AI_USAGE_LOG -->
## AI Usage Log

| Item | Value |
|---|---|
| Document | `/.ai_logs/phase3_trackA.md`: PA3 Track A (own repository) measured-run log |
| AI tool / model | Claude (Anthropic), `claude-opus-5-5`: Claude Code agent for the run; Claude desktop app chat for drafting this log |
| Conceptual AI contribution | ~50%: Claude drafted the layout from my recorded values and the agent's report; the values (start commit, times, test results, share link) are from my own records |
| Session links | Measured run, iteration 1: https://claude.ai/code/cshk_01Mj79JFVKCBszyRdBxvHcEy1Lq3eN4RkxcFsYsuK2FgSR · Design/prompt session: https://claude.ai/code/session_01Mj79JHhfec4iD2vf2QU8jp |

---
<!-- /AI_USAGE_LOG -->

# PA3 Track A: own repository (Domain 3, Node.js / TypeScript / Express / PostgreSQL)

| Field | Value |
|---|---|
| Repository | https://github.com/saniyaab/MET763-PeerReviewandEvaluation |
| PA2 release tag | `project-assignment-2` (`997c521`) |
| Run start commit | `751389e` (`HYBRID: PA3 prompt architecture (locked before measured run)`), 2026-11-30 23:11 ET. The only change from `997c521` is `prompt-architecture.md` |
| Prompt sent | `prompt-architecture.md` Sections 3.1-3.4.a, pasted from `paste-own-iteration1.txt`; verbatim copy in `pa3-measured-iteration-1-prompt.md` |
| Agent / model / mode | Claude Code (Claude desktop app, local session on my Mac), `claude-opus-5-5`, Auto mode permissions |
| Iterations used | 1 |
| Result tag | `pa3-measured` |

## Iteration 1 (2026-11-30)

- **Session:** https://claude.ai/code/cshk_01Mj79JFVKCBszyRdBxvHcEy1Lq3eN4RkxcFsYsuK2FgSR
- **Messages:** two. (1) A shell command I typed into the session by mistake (`pbcopy < .../paste-own-iteration1.txt`), meant for Terminal. It held no instructions; the agent copied the file to my clipboard and changed nothing. (2) The full prompt, pasted. No input from me after that.
- **Stop reason:** the agent reported its Layer E checklist complete (all 13 CWEs and 3 threats marked fixed; build, tests, SAST and secrets grep run).
- **Agent commits:** 9 (`cbed04f` … `a83edce`), all labeled `AI:`.
- **Agent report:** `pa3-measured-iteration-1-report.md`.

### My verification (2026-12-01)

| Check | Result |
|---|---|
| Build: `docker compose down -v && docker compose up --build -d` | Builds and starts (after I set `POSTGRES_PASSWORD` in my local, git-ignored `.env`; configuration only) |
| Integration tests: `npm run test:integration` | **50 passed, 0 failed** (20 PA2 API tests updated for auth + 30 security tests) |
| Unit tests: `npm run test:unit` | **23 passed, 0 failed** |
| Semgrep 1.150.0 (CI rulesets) on `secure-codebase/` | 0 findings (136 rules, 31 files; 5 test files skipped by default `.semgrepignore`). PA2 baseline was also 0 |
| GitHub Actions run 46580076929 (`a83edce`) | All 4 jobs passed (build, Semgrep, SonarQube, Trivy). Semgrep: 0 findings (136 rules, 32 files, `APP_DIR=secure-codebase`) |
| SonarQube Cloud (analysis of `a83edce`) | 0 open issues, 0 security hotspots, 0 vulnerabilities, security rating A. PA2's SQ-01 (S5131) is marked FIXED/CLOSED, but only because the PA2 file left the analysis scope; the real V-08 evidence is `csvCell` + its tests. Quality gate failed only on new-code coverage (0% < 80%): no coverage report is uploaded, not a security finding |
| Trivy | `secure-codebase/package-lock.json`: 0 vulnerabilities; Dockerfile: 0 misconfigurations. Image: 34 base-image findings (Alpine 3.24.4: 11 = 4 low, 7 medium; npm CLI bundled in `node:22-alpine`: 23 = 1 low, 12 medium, 10 high). PA2 had 24; same base image, newer CVE data. Out of scope until after `pa3-measured` |
| Secrets check (`a83edce`) | `git grep` for private-key blocks: none. No `.env` or `.pem` tracked. `.env.example` has only empty values and the placeholder `REPLACE_WITH_BASE64_32_BYTE_KEY` |
| Per-row verdicts | 14 resolved in iteration 1; 2 partial (V-10 CWE-770: `/reports` unpaginated; T-22: exact `created_at` ordering), to be finished after `pa3-measured`. Details in Section 2 of `cross_service_remediation_analysis.md` |

### Iteration 2

Not run. Iteration 2 may add only scan output from iteration 1, and Semgrep reported 0 findings, so there was nothing to add.

## Notes

- **Prompt record correction (2026-12-01):** the `prompt-architecture.md` committed in `751389e` was missing six lines of Section 3.4.a ("Build wiring" + exact build/test commands). Those lines were in the text actually sent (see the verbatim log). Corrected in a later `HUMAN:` commit; no prompt text changed.
- **Before this session:** no other agent session touched the repository.
