# Semgrep triage: peer repository at tag PA2

- Repository: fork of btiggs-bu/CS763-Project-F26 (Domain 4), branch `pa3-peer` at `5714bbb` (tag `PA2`)
- Tool: Semgrep OSS 1.150.0 (Docker `semgrep/semgrep:1.150.0`), `--metrics off`
- Rulesets: p/python, p/dockerfile, p/secrets, p/security-audit
- Coverage: 244 rules, 75 files (55 Python, 1 Dockerfile, 1 YAML); 14 files skipped by Semgrep's default `.semgrepignore` (e.g. test folders); scan limited to git-tracked files
- Raw output: `semgrep-peer-pa2.txt`, `semgrep-peer-pa2.json`
- First attempt failed ("Invalid scanning root: functional_codebase", 0 files scanned) because it was run from inside `functional_codebase/`; re-run from the repo root succeeded. Only the successful run counts.

| ID | Rule | Location | Severity | Verdict | CWE | Rationale |
|---|---|---|---|---|---|---|
| PS-01 | `dockerfile.security.missing-user.missing-user` | `functional_codebase/Dockerfile:14` | ERROR | **True positive** | CWE-250 Execution with Unnecessary Privileges | The Dockerfile has no `USER` instruction, the `python:3.12-slim` base image defaults to root, and `docker-compose.yml` sets no `user:` override, so uvicorn runs as root (uid 0) in the container. Any code-execution bug in the app would run with root privileges inside the container. |

Totals: 1 finding, 1 true positive, 0 false positives.

Limitations: Semgrep is pattern-based and found no application-layer issues (authentication, authorization, input validation). As in my own PA2 run, that says little about the absence of logic flaws; those are covered through the Domain 4 threats in the service-context section, derived from PA3_domain_security_definitions.md and not from the peer's security-analysis.md. Test folders were skipped by default.
