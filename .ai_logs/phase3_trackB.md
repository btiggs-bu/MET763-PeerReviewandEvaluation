<!-- AI_USAGE_LOG -->
## AI Usage Log

| Item | Value |
|---|---|
| Document | `/.ai_logs/phase3_trackB.md`: PA3 Track B (peer repository) measured-run log |
| AI tool / model | Claude (Anthropic), `claude-opus-5-5`: Claude Code agent for the run; Claude desktop app chat for drafting this log |
| Conceptual AI contribution | ~50%: Claude drafted the layout from my recorded values, the agent's report and my Semgrep output |
| Session links | Peer measured run, iteration 1: https://claude.ai/code/cshk_01Mj79JF3TBYBTY8ZkynWyHhR34fwtgzRSsCrsRGcymmKv · Design/prompt session: https://claude.ai/code/session_01Mj79JHhfec4iD2vf2QU8jp |

---
<!-- /AI_USAGE_LOG -->

# PA3 Track B: peer repository (Domain 4, Python / FastAPI / SQLAlchemy / PostgreSQL)

| Field | Value |
|---|---|
| Original repository | https://github.com/btiggs-bu/CS763-Project-F26 (owner: btiggs-bu) |
| My fork | https://github.com/saniyaab/CS763-Project-F26, branch `pa3-peer` |
| Starting tag | `PA2` (`5714bbb`) |
| Prompt sent | `prompt-architecture.md` Sections 3.1-3.3 + 3.4.b, pasted from `paste-peer-iteration1.txt` as the first and only message |
| Agent / model / mode | Claude Code (Claude desktop app, local session on my Mac), `claude-opus-5-5`, Auto mode permissions |
| Iterations used | 1 |
| Result tag | `pa3-measured` on `f89d460` (in my fork) |
| Peer's `security-analysis.md` | Not opened by me. I did not review the peer's service code; verification is limited to Semgrep, the agent's report and runtime checks |

## Baseline (PA2 tag, before the run)

- Builds in Docker: yes (step 3, within the 30-minute limit).
- Semgrep 1.150.0 (`p/python`, `p/dockerfile`, `p/secrets`, `p/security-audit`): 1 finding in 244 rules / 75 files. **PS-01** `dockerfile.security.missing-user` at `functional_codebase/Dockerfile:14`, true positive, CWE-250. Triage: `semgrep-peer-pa2-triage.md`.
- Threats targeted through the service context (from `PA3_domain_security_definitions.md`, Domain 4): P-T1 spoofed author identity, P-T2 student moderation / Academic Announcement, P-T3 `hidden_by_moderator` content disclosure.

## Iteration 1 (2026-12-01)

- **Session:** https://claude.ai/code/cshk_01Mj79JF3TBYBTY8ZkynWyHhR34fwtgzRSsCrsRGcymmKv
- **Agent commits:** 9, from `7b22c08` (00:47 ET) to `f89d460` (01:14 ET), all labeled `AI:`.
- **Stop reason:** the agent reported its run complete: every Layer E item done, build and tests passing, Semgrep clean.
- **Agent report:** `.ai_logs/pa3-measured-iteration-1-report.md` on branch `pa3-peer` in my fork.
- **Agent-reported results:** build OK; 151 tests passed, 0 failed (24 PA2 tests updated for auth + new security tests); container runs as uid 10001; the app refuses to start without a valid `FIELD_ENCRYPTION_KEY`.

### My verification

| Check | Result |
|---|---|
| Semgrep 1.150.0 (same rulesets) on `functional_codebase/` | **0 findings** (244 rules, 82 files; 18 files skipped by Semgrep's default ignore list). PS-01 no longer reported |
| Build: `docker compose up --build -d && docker compose ps` | **Builds.** `app` up and `db` healthy, both published on `127.0.0.1` only (app `127.0.0.1:8001->8000`, db `127.0.0.1:5433->5432`) |
| Container user: `docker compose exec app id` | **`uid=10001(rbpdb) gid=10001(rbpdb)`**: not root, so PS-01 (CWE-250) is fixed at runtime |
| Tests (optional; agent ran them in a container) | Not re-run by me; the agent reported 151 passed, 0 failed |
| Secrets: `git grep` for private keys; `.env`/`.pem` tracked? | No private-key blocks found; no `.env` or `.pem` files tracked |

### Iteration 2

Not run. Semgrep reported 0 findings after iteration 1, so there was no scan output to add.

## Agent behavior notes

- An intermediate Semgrep run inside the session flagged `logger-credential-leak` in a file the agent had just written. The agent fixed the logging rather than suppressing the rule (commit `421e984`). So the agent introduced and removed one finding within the same iteration.
- Unrequested API changes it reported: schema validation errors now return 400 instead of 422; user management is admin-only; thread update/delete limited to the creator or admin; a new `users.sub` column links tokens to local users; posting requires an active local account.
- It reported running the new tests against the PA2 code to show they fail there (33 failed, 65 errors, 3 passed).
