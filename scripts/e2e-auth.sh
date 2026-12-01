#!/usr/bin/env bash
# =============================================================================
# Language/Stack: Bash 3.2+ | curl | jq | Docker Compose v2
# Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
# Prompt Summary: PA3 post-measured hardening task 4 "Write scripts/e2e-auth.sh
#   that asserts: every rejecting token from `mock_issuer.py negative` gets
#   401, while the tokens labeled as accepted (valid, valid_aud_array) work;
#   missing and malformed Authorization headers get 401; student B reading,
#   editing and deleting student A's review gets 404; a student calling a
#   faculty-only or admin-only operation gets 403. Save the results to
#   docs/e2e-auth-results.md (no full tokens in the file)"
#   (verbatim in /.ai_logs/pa3-hardening-prompt.md)
# AI Contribution: 100% AI generated / 0% human refactored
# Human Modifications: none
# Verification: run against the prg-e2e stack on 2026-12-01; every check
#   passed (docs/e2e-auth-results.md)
# Confidence: High
# File purpose: end-to-end authentication/authorization check of the real
#   container image against the course mock token issuer (v1.0.0, RS256,
#   ISSUER http://localhost:9000, AUDIENCE cs763-api). Starts an isolated
#   Compose project (prg-e2e: own DB volume, app on 127.0.0.1:3100), mints
#   tokens INSIDE the issuer container (its keys never leave it), runs the
#   checks, writes docs/e2e-auth-results.md and removes the stack.
#   Tokens are kept in a private temp dir (mode 700), passed to curl via a
#   header file (never on the command line), and never printed or saved.
#
# Usage:  scripts/e2e-auth.sh            (needs a filled .env, see .env.example)
#   ISSUER_DIR=/path/to/issuer   mock issuer checkout (default ../issuer)
#   E2E_APP_PORT=3100            loopback port for the e2e app
#   E2E_KEEP=1                   leave the stack running (scripts/encryption-proof.sh uses it)
# Exit status: 0 if every check passed, 1 otherwise.
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export ISSUER_DIR="${ISSUER_DIR:-$ROOT/../issuer}"
export E2E_APP_PORT="${E2E_APP_PORT:-3100}"
OUT="${E2E_RESULTS:-$ROOT/docs/e2e-auth-results.md}"
API="http://127.0.0.1:${E2E_APP_PORT}/api/v1/evaluations"
DC=(docker compose -p prg-e2e -f docker-compose.yml -f docker-compose.e2e.yml)

# Real user ids from secure-codebase/src/mock/data.ts
STUDENT_A=20000000-0000-4000-8000-000000000001   # Ava Thompson, student_peer
STUDENT_B=20000000-0000-4000-8000-000000000002   # Ben Okafor,   student_peer
FACULTY=10000000-0000-4000-8000-000000000001     # Dr. Elena Ruiz, faculty_instructor (CS763, lab_cybersec)
ADMIN=40000000-0000-4000-8000-000000000001       # admin (identity exists only in the token)
PROJECT=30000000-0000-4000-8000-000000000002     # Threat Model Visualizer, CS763 (A and B are not members)

die() { echo "e2e-auth: $*" >&2; exit 2; }
command -v jq >/dev/null || die "jq is required"
command -v curl >/dev/null || die "curl is required"
[ -f "$ROOT/.env" ] || die "missing .env (copy .env.example and fill it)"
[ -f "$ISSUER_DIR/mock_issuer.py" ] || die "mock issuer not found at $ISSUER_DIR (git clone --branch v1.0.0 https://github.com/schin8/cs763-mock-token-issuer.git)"
ISSUER_TAG="$(git -C "$ISSUER_DIR" describe --tags --exact-match 2>/dev/null || echo unknown)"
[ "$ISSUER_TAG" = "v1.0.0" ] || die "mock issuer checkout is '$ISSUER_TAG', expected tag v1.0.0"
ISSUER_COMMIT="$(git -C "$ISSUER_DIR" rev-parse --short HEAD)"

TMP="$(mktemp -d)"
chmod 700 "$TMP"
cleanup() {
  rm -rf "$TMP"
  if [ "${E2E_KEEP:-0}" != "1" ]; then "${DC[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

echo "e2e-auth: starting the prg-e2e stack (build + wait for healthy)..."
"${DC[@]}" up -d --build --wait >"$TMP/up.log" 2>&1 || { cat "$TMP/up.log" >&2; die "compose up failed"; }

# ---- tokens (minted inside the issuer container) ------------------------------
issue() { "${DC[@]}" exec -T token-issuer python mock_issuer.py issue --sub "$1" --roles "$2"; }
issue "$STUDENT_A" student_peer >"$TMP/tok.A"
issue "$STUDENT_B" student_peer >"$TMP/tok.B"
issue "$FACULTY" faculty_instructor >"$TMP/tok.F"
issue "$ADMIN" admin >"$TMP/tok.ADMIN"
"${DC[@]}" exec -T token-issuer python mock_issuer.py negative --sub "$STUDENT_A" --other-sub "$STUDENT_B" >"$TMP/negative.json"
jq -e 'type == "object" and length > 0' "$TMP/negative.json" >/dev/null || die "negative token set is empty"

# ---- helpers --------------------------------------------------------------------
ROWS=()
PASS=0
FAIL=0
# hdr <name> <header line|"none">  -> header file for curl -H @file
hdr() { if [ "$2" = "none" ]; then : >"$TMP/h.$1"; else printf '%s\n' "$2" >"$TMP/h.$1"; fi; }
bearer() { hdr "$1" "Authorization: Bearer $(cat "$TMP/tok.$1")"; }
# call <hdr-name> <METHOD> <path> [json-body]  -> prints status, body in $TMP/body
call() {
  local args=(-s -o "$TMP/body" -w '%{http_code}' -X "$2" -H "@$TMP/h.$1")
  if [ $# -ge 4 ]; then args+=(-H "Content-Type: application/json" --data-binary "$4"); fi
  curl "${args[@]}" "$API$3"
}
# check <section> <description> <expected> <actual>
check() {
  local result=PASS
  if [ "$3" = "$4" ]; then PASS=$((PASS + 1)); else result=FAIL; FAIL=$((FAIL + 1)); fi
  ROWS+=("| $1 | $2 | $3 | $4 | $result |")
  printf '%-4s %s: %s (expected %s, got %s)\n' "$result" "$1" "$2" "$3" "$4"
}

for t in A B F ADMIN; do bearer "$t"; done

# ---- 1. mock issuer negative set -------------------------------------------------
# GET /rubrics needs only a valid token (any role), so the status isolates authentication.
for name in $(jq -r 'keys[]' "$TMP/negative.json"); do
  expect="$(jq -r --arg k "$name" '.[$k].expect' "$TMP/negative.json")"
  hdr "neg" "Authorization: Bearer $(jq -r --arg k "$name" '.[$k].token' "$TMP/negative.json")"
  want=401
  [ "$expect" = "accept" ] && want=200
  check "1 issuer token" "\`$name\` (issuer label: $expect) -> GET /rubrics" "$want" "$(call neg GET /rubrics)"
done

# ---- 2. missing / malformed Authorization headers ---------------------------------
VALID_A="$(cat "$TMP/tok.A")"
hdr m0 none;                                       check "2 header" "no Authorization header" 401 "$(call m0 GET /rubrics)"
hdr m1 "Authorization;";                           check "2 header" "empty Authorization header" 401 "$(call m1 GET /rubrics)"
hdr m2 "Authorization: Bearer";                    check "2 header" "\`Bearer\` with no token" 401 "$(call m2 GET /rubrics)"
hdr m3 "Authorization: Basic dXNlcjpwYXNz";        check "2 header" "\`Basic\` credentials" 401 "$(call m3 GET /rubrics)"
hdr m4 "Authorization: Token $VALID_A";            check "2 header" "valid token, wrong scheme \`Token\`" 401 "$(call m4 GET /rubrics)"
hdr m5 "Authorization: $VALID_A";                  check "2 header" "valid token, no scheme" 401 "$(call m5 GET /rubrics)"
hdr m6 "Authorization: Bearer $VALID_A extra";     check "2 header" "valid token + trailing garbage" 401 "$(call m6 GET /rubrics)"
hdr m7 "Authorization: Bearer abc.def";            check "2 header" "two-part token" 401 "$(call m7 GET /rubrics)"
hdr m8 "Authorization: Bearer ${VALID_A%?}";       check "2 header" "valid token, last signature char removed" 401 "$(call m8 GET /rubrics)"
check "2 header" "no Authorization header -> POST /projects/{id}/reviews" 401 "$(call m0 POST "/projects/$PROJECT/reviews" '{"scores":[]}')"
check "2 header" "no Authorization header -> GET /reports" 401 "$(call m0 GET /reports)"
check "2 header" "control: valid student A token -> GET /rubrics" 200 "$(call A GET /rubrics)"

# ---- 3. row-level authorization (BOLA) ---------------------------------------------
RUBRIC_BODY='{"title":"E2E rubric","scope_type":"course","scope_id":"CS763","criteria":[{"title":"Overall","max_points":10}]}'
check "3 setup" "faculty creates CS763 rubric" 201 "$(call F POST /rubrics "$RUBRIC_BODY")"
RUBRIC_ID="$(jq -r .id "$TMP/body")"
CRIT_ID="$(jq -r '.criteria[0].id' "$TMP/body")"
REVIEW_BODY="$(jq -cn --arg c "$CRIT_ID" '{comment:"e2e peer comment from student A", scores:[{criterion_id:$c, score:8}]}')"
check "3 setup" "student A creates a review of project P2" 201 "$(call A POST "/projects/$PROJECT/reviews" "$REVIEW_BODY")"
REVIEW_ID="$(jq -r .id "$TMP/body")"
R="/projects/$PROJECT/reviews/$REVIEW_ID"
check "3 BOLA" "student B GET A's review" 404 "$(call B GET "$R")"
check "3 BOLA" "student B PUT A's review" 404 "$(call B PUT "$R" '{"comment":"overwritten by B"}')"
check "3 BOLA" "student B DELETE A's review" 404 "$(call B DELETE "$R")"
hdr other "Authorization: Bearer $(jq -r '.valid_other_user.token' "$TMP/negative.json")"
check "3 BOLA" "issuer \`valid_other_user\` (sub = B) GET A's review" 404 "$(call other GET "$R")"
check "3 BOLA" "student B list of P2 reviews contains A's review" "false" "$(call B GET "/projects/$PROJECT/reviews" >/dev/null; jq --arg id "$REVIEW_ID" '[.data[].id] | index($id) != null' "$TMP/body")"
check "3 BOLA" "control: student A GET own review" 200 "$(call A GET "$R")"
check "3 BOLA" "control: A's comment unchanged after B's attempts" "e2e peer comment from student A" "$(jq -r .comment "$TMP/body")"

# ---- 4. role checks (403) -------------------------------------------------------------
check "4 faculty-only" "student A GET /reports (faculty/admin only)" 403 "$(call A GET /reports)"
check "4 faculty-only" "student A GET /reports?course_id=CS763" 403 "$(call A GET '/reports?course_id=CS763&format=json')"
check "4 faculty-only" "student A POST /rubrics (faculty of scope or admin)" 403 "$(call A POST /rubrics "$RUBRIC_BODY")"
check "4 faculty-only" "student A PUT /rubrics/{id}" 403 "$(call A PUT "/rubrics/$RUBRIC_ID" '{"title":"renamed by student"}')"
check "4 faculty-only" "student A DELETE /rubrics/{id}" 403 "$(call A DELETE "/rubrics/$RUBRIC_ID")"
check "4 admin-only" "student B POST /rubrics for a scope nobody gave them (CS501)" 403 "$(call B POST /rubrics '{"title":"x","scope_type":"course","scope_id":"CS501","criteria":[{"title":"y","max_points":1}]}')"
check "4 owner-or-admin" "faculty PUT student A's review (readable, not theirs)" 403 "$(call F PUT "$R" '{"comment":"edited by faculty"}')"
check "4 owner-or-admin" "faculty DELETE student A's review" 403 "$(call F DELETE "$R")"
check "4 controls" "faculty GET /reports?course_id=CS763" 200 "$(call F GET '/reports?course_id=CS763&format=json')"
check "4 controls" "admin GET /reports" 200 "$(call ADMIN GET '/reports?format=json')"
check "4 controls" "admin GET student A's review (peer identity visible to admin only)" "$STUDENT_A" "$(call ADMIN GET "$R" >/dev/null; jq -r .reviewer_id "$TMP/body")"
check "4 controls" "faculty GET student A's review: reviewer_id hidden" "null" "$(call F GET "$R" >/dev/null; jq -r .reviewer_id "$TMP/body")"

# ---- results file (no tokens) ------------------------------------------------------------
APP_IMAGE="$(docker image inspect peer-review-evaluation-gateway:local --format '{{.Id}}' | cut -c1-19)"
{
  cat <<EOF
<!--
Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
Prompt Summary: PA3 post-measured hardening task 4 (verbatim in /.ai_logs/pa3-hardening-prompt.md)
AI Contribution: 100% AI generated (written by scripts/e2e-auth.sh) / 0% human refactored
Human Modifications: none
Verification: produced by running scripts/e2e-auth.sh; regenerate by running it again
Confidence: High
-->

# End-to-end authentication / authorization results

Generated by \`scripts/e2e-auth.sh\` on $(date -u '+%Y-%m-%d %H:%M UTC').
**$PASS passed, $FAIL failed.**

| Setting | Value |
|---|---|
| Mock issuer | schin8/cs763-mock-token-issuer \`$ISSUER_TAG\` (commit \`$ISSUER_COMMIT\`), Compose service \`token-issuer\`, keys only in the prg-e2e volume |
| Issuer / audience / alg | \`http://localhost:9000\` / \`cs763-api\` / RS256 (app \`JWT_ISSUER\` and \`JWT_AUDIENCE\` are the same strings) |
| App | \`peer-review-evaluation-gateway:local\` (\`$APP_IMAGE…\`), Compose project \`prg-e2e\`, \`127.0.0.1:${E2E_APP_PORT}\` |
| JWKS | \`http://token-issuer:9000/.well-known/jwks.json\`, allowed by \`JWKS_ALLOW_HTTP_HOSTS=token-issuer\` (set only in docker-compose.e2e.yml) |
| Users (src/mock/data.ts) | A = \`$STUDENT_A\` (student_peer), B = \`$STUDENT_B\` (student_peer), faculty = \`$FACULTY\` (faculty_instructor), admin = \`$ADMIN\` (admin) |
| Negative set | \`mock_issuer.py negative --sub A --other-sub B\` (its tokens carry \`roles: ["user"]\`, so they authenticate but grant no app role) |

No token is stored in this file or in the repository. Tokens were minted inside the
issuer container and removed with the stack.

| Section | Check | Expected | Actual | Result |
|---|---|---|---|---|
EOF
  printf '%s\n' "${ROWS[@]}"
  cat <<'EOF'

Notes

- Section 1 calls `GET /api/v1/evaluations/rubrics`. Any valid token may read it, so the
  status shows only whether the token was authenticated. `valid_other_user` is labeled
  `accept` by the issuer: it authenticates (200), and section 3 shows it still cannot
  read A's review (404).
- Policy: 404 when the caller may not read the record (it does not reveal that the record
  exists). 403 when the caller can see the resource but their role may not perform the
  operation.
- This service has no operation that only admin may call. The "admin-only" row uses
  rubric management for a scope the caller does not teach, which only faculty of that
  scope or admin may do. The "owner-or-admin" rows show that changing someone else's
  review is limited to admin.
EOF
} >"$OUT"

echo "e2e-auth: $PASS passed, $FAIL failed -> ${OUT#"$ROOT"/}"
[ "$FAIL" -eq 0 ]
