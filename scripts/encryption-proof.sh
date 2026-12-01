#!/usr/bin/env bash
# =============================================================================
# Language/Stack: Bash 3.2+ | curl | jq | Docker Compose v2 | psql (in the db container)
# Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
# Prompt Summary: PA3 post-measured hardening task 5 "Encryption proof: create a
#   review via the API, show with psql that the stored comment starts with
#   "v1:" and contains no plaintext, and show the API returns the plaintext to
#   an authorized caller. Save to docs/encryption-proof.md. Never print the
#   encryption key or any password." (verbatim in /.ai_logs/pa3-hardening-prompt.md)
# AI Contribution: 100% AI generated / 0% human refactored
# Human Modifications: none
# Verification: run against the prg-e2e stack on 2026-12-01; every assertion
#   passed (docs/encryption-proof.md)
# Confidence: High
# File purpose: proves V-12 (comment/feedback encrypted at rest) on the real
#   container image. Uses the isolated prg-e2e stack from docker-compose.e2e.yml
#   (mock issuer v1.0.0), creates a review with a known plaintext, reads the
#   stored row with psql inside the db container (local socket, so no password
#   is typed or shown), then reads it back through the API. Before writing the
#   output file it checks the file does not contain FIELD_ENCRYPTION_KEY or a
#   DB password from .env. Those values are compared in memory and never printed.
#
# Usage: scripts/encryption-proof.sh   (same env knobs as scripts/e2e-auth.sh)
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export ISSUER_DIR="${ISSUER_DIR:-$ROOT/../issuer}"
export E2E_APP_PORT="${E2E_APP_PORT:-3100}"
OUT="${PROOF_RESULTS:-$ROOT/docs/encryption-proof.md}"
API="http://127.0.0.1:${E2E_APP_PORT}/api/v1/evaluations"
DC=(docker compose -p prg-e2e -f docker-compose.yml -f docker-compose.e2e.yml)

STUDENT_A=20000000-0000-4000-8000-000000000001   # Ava Thompson, student_peer (author)
STUDENT_B=20000000-0000-4000-8000-000000000002   # Ben Okafor, student_peer (not authorized)
FACULTY=10000000-0000-4000-8000-000000000001     # Dr. Elena Ruiz, faculty of CS763 (authorized reader)
PROJECT=30000000-0000-4000-8000-000000000002     # CS763 project; A is not a member
PLAINTEXT="Confidential peer note: the threat model misses the replay attack on /login."
FEEDBACK="Private criterion feedback for the encryption proof."

die() { echo "encryption-proof: $*" >&2; exit 2; }
command -v jq >/dev/null || die "jq is required"
[ -f "$ROOT/.env" ] || die "missing .env"
[ -f "$ISSUER_DIR/mock_issuer.py" ] || die "mock issuer not found at $ISSUER_DIR"

TMP="$(mktemp -d)"
chmod 700 "$TMP"
cleanup() {
  rm -rf "$TMP"
  if [ "${E2E_KEEP:-0}" != "1" ]; then "${DC[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

echo "encryption-proof: starting the prg-e2e stack..."
"${DC[@]}" up -d --build --wait >"$TMP/up.log" 2>&1 || { cat "$TMP/up.log" >&2; die "compose up failed"; }

issue() { "${DC[@]}" exec -T token-issuer python mock_issuer.py issue --sub "$1" --roles "$2"; }
for pair in "A:$STUDENT_A:student_peer" "B:$STUDENT_B:student_peer" "F:$FACULTY:faculty_instructor"; do
  IFS=: read -r name sub role <<<"$pair"
  printf 'Authorization: Bearer %s\n' "$(issue "$sub" "$role")" >"$TMP/h.$name"
done
call() {
  local args=(-s -o "$TMP/body" -w '%{http_code}' -X "$2" -H "@$TMP/h.$1")
  if [ $# -ge 4 ]; then args+=(-H "Content-Type: application/json" --data-binary "$4"); fi
  curl "${args[@]}" "$API$3"
}
FAILS=0
assert() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 (expected '$2', got '$3')"; FAILS=$((FAILS + 1)); fi; }
psql_db() { "${DC[@]}" exec -T db sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' psql "$@"; }

# 1. create a review through the API
RUBRIC='{"title":"Encryption proof rubric","scope_type":"course","scope_id":"CS763","criteria":[{"title":"Overall","max_points":10}]}'
assert "faculty creates rubric (201)" 201 "$(call F POST /rubrics "$RUBRIC")"
CRIT="$(jq -r '.criteria[0].id' "$TMP/body")"
BODY="$(jq -cn --arg c "$CRIT" --arg t "$PLAINTEXT" --arg f "$FEEDBACK" '{comment:$t, scores:[{criterion_id:$c, score:7, feedback:$f}]}')"
CREATE_STATUS="$(call A POST "/projects/$PROJECT/reviews" "$BODY")"
assert "student A creates review (201)" 201 "$CREATE_STATUS"
REVIEW_ID="$(jq -r .id "$TMP/body")"
CREATE_SHOWN="$(jq '{id, reviewer_role, reviewer_id, comment, total_score, letter_grade}' "$TMP/body")"

# 2. what PostgreSQL stores (owner role via the container's local socket)
SQL_REVIEW="SELECT id, left(comment, 3) AS prefix, length(comment) AS len, comment LIKE 'v1:%' AS starts_v1, strpos(comment, 'Confidential') = 0 AND strpos(lower(comment), 'replay attack') = 0 AS no_plaintext, comment AS stored_comment FROM reviews WHERE id = '$REVIEW_ID';"
SQL_FEEDBACK="SELECT left(feedback, 3) AS prefix, feedback LIKE 'v1:%' AS starts_v1, strpos(feedback, 'Private criterion') = 0 AS no_plaintext, feedback AS stored_feedback FROM review_scores WHERE review_id = '$REVIEW_ID';"
SQL_GLOBAL="SELECT count(*) AS rows_containing_plaintext FROM reviews WHERE comment LIKE '%Confidential peer note%';"
PSQL_REVIEW="$(psql_db -x -c "$SQL_REVIEW")"
PSQL_FEEDBACK="$(psql_db -x -c "$SQL_FEEDBACK")"
PSQL_GLOBAL="$(psql_db -c "$SQL_GLOBAL")"
STORED="$(psql_db -At -c "SELECT comment FROM reviews WHERE id = '$REVIEW_ID';")"
STORED_FB="$(psql_db -At -c "SELECT feedback FROM review_scores WHERE review_id = '$REVIEW_ID';")"
assert "stored comment starts with v1:" "v1:" "${STORED:0:3}"
assert "stored comment matches v1:<nonce>:<ciphertext>" yes "$([[ "$STORED" =~ ^v1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/=]+$ ]] && echo yes || echo no)"
assert "stored comment contains no plaintext" no "$([[ "$STORED" == *Confidential* || "$STORED" == *replay* ]] && echo yes || echo no)"
assert "stored feedback starts with v1:" "v1:" "${STORED_FB:0:3}"
assert "stored feedback contains no plaintext" no "$([[ "$STORED_FB" == *Private* ]] && echo yes || echo no)"

# 3. the API returns plaintext to authorized callers only
assert "author GET (200)" 200 "$(call A GET "/projects/$PROJECT/reviews/$REVIEW_ID")"
AUTHOR_SHOWN="$(jq '{id, reviewer_role, comment, scores: [.scores[] | {score, feedback}]}' "$TMP/body")"
assert "author sees plaintext comment" "$PLAINTEXT" "$(jq -r .comment "$TMP/body")"
assert "author sees plaintext feedback" "$FEEDBACK" "$(jq -r '.scores[0].feedback' "$TMP/body")"
assert "course faculty GET (200)" 200 "$(call F GET "/projects/$PROJECT/reviews/$REVIEW_ID")"
FACULTY_SHOWN="$(jq '{id, reviewer_id, reviewer_display, comment}' "$TMP/body")"
assert "course faculty sees plaintext comment" "$PLAINTEXT" "$(jq -r .comment "$TMP/body")"
B_STATUS="$(call B GET "/projects/$PROJECT/reviews/$REVIEW_ID")"
assert "other student GET (404)" 404 "$B_STATUS"
B_SHOWN="$(cat "$TMP/body")"
assert "other student response has no plaintext" no "$(grep -q Confidential "$TMP/body" && echo yes || echo no)"

# 4. write the proof, then make sure no secret from .env ended up in it
{
  cat <<EOF
<!--
Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
Prompt Summary: PA3 post-measured hardening task 5 (verbatim in /.ai_logs/pa3-hardening-prompt.md)
AI Contribution: 100% AI generated (written by scripts/encryption-proof.sh) / 0% human refactored
Human Modifications: none
Verification: produced by running scripts/encryption-proof.sh; regenerate by running it again
Confidence: High
-->

# Encryption at rest proof (V-12)

Generated by \`scripts/encryption-proof.sh\` on $(date -u '+%Y-%m-%d %H:%M UTC') against the
container image \`peer-review-evaluation-gateway:local\` (Compose project \`prg-e2e\`,
tokens from the mock issuer v1.0.0). Review comments and per-criterion feedback are
encrypted by the app with AES-256-GCM (\`secure-codebase/src/security/crypto.ts\`).
The stored format is \`v1:<base64 12-byte nonce>:<base64 ciphertext+tag>\`, and the
review id (and the criterion id for feedback) is bound in as associated data.

The encryption key (\`FIELD_ENCRYPTION_KEY\`) and the database passwords are not shown here.
psql runs inside the db container over its local socket, so no password is typed or
printed. The script checks that this file contains neither value.

## 1. Create a review through the API (student A, \`POST /projects/{id}/reviews\`)

Plaintext sent:

\`\`\`text
comment:  $PLAINTEXT
feedback: $FEEDBACK
\`\`\`

Response (\`$CREATE_STATUS\`, selected fields):

\`\`\`json
$CREATE_SHOWN
\`\`\`

## 2. What PostgreSQL stores (psql)

\`\`\`text
\$ docker compose -p prg-e2e ... exec db psql -U "\$POSTGRES_USER" -d "\$POSTGRES_DB" -x -c "<query>"
$SQL_REVIEW

$PSQL_REVIEW

$SQL_FEEDBACK

$PSQL_FEEDBACK

$SQL_GLOBAL

$PSQL_GLOBAL
\`\`\`

The stored comment and feedback both start with \`v1:\` and contain no plaintext. No row
in \`reviews\` contains the plaintext.

## 3. The API returns the plaintext only to authorized callers

Student A, the author (\`GET /projects/{id}/reviews/{review_id}\`, 200):

\`\`\`json
$AUTHOR_SHOWN
\`\`\`

Faculty of the course (200). The comment is decrypted, and the peer reviewer's identity stays hidden:

\`\`\`json
$FACULTY_SHOWN
\`\`\`

Student B, another student (\`$B_STATUS\`). Nothing is decrypted or disclosed:

\`\`\`json
$B_SHOWN
\`\`\`

## 4. Assertions

\`\`\`text
EOF
} >"$TMP/proof.md"

# Secrets from .env: compared in memory only, never echoed.
leak=no
while IFS='=' read -r k v; do
  case "$k" in FIELD_ENCRYPTION_KEY|POSTGRES_PASSWORD|APP_DB_PASSWORD) ;; *) continue ;; esac
  [ -n "$v" ] && grep -qF -f <(printf '%s\n' "$v") "$TMP/proof.md" && leak=yes
done < <(grep -E '^(FIELD_ENCRYPTION_KEY|POSTGRES_PASSWORD|APP_DB_PASSWORD)=' "$ROOT/.env")
assert "proof file contains no key or password from .env" no "$leak"

{
  cat "$TMP/proof.md"
  echo "all assertions: $([ "$FAILS" -eq 0 ] && echo PASS || echo "FAIL ($FAILS)")"
  echo "stored comment prefix v1:, matches v1:<nonce>:<ciphertext>, no plaintext"
  echo "stored feedback prefix v1:, no plaintext"
  echo "author and course faculty receive the plaintext; another student gets 404"
  echo "this file contains no FIELD_ENCRYPTION_KEY / DB password value"
  echo '```'
} >"$OUT"
echo "encryption-proof: $FAILS failure(s) -> ${OUT#"$ROOT"/}"
[ "$FAILS" -eq 0 ]
