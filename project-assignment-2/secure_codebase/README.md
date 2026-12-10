# Secure Peer Review & Evaluation Service

This is the security-focused reconstruction of `functional-codebase`. It keeps
the evaluation/rubric API while making JWT identity, row-level authorization,
request validation, and review-comment encryption explicit.

## Run locally with Docker Compose

From this directory, copy `.env.example` to `.env`. Set a strong PostgreSQL
password and generate a fresh 32-byte encryption key:

```powershell
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Put the generated base64 value in `FIELD_ENCRYPTION_KEY` in `.env`, then run:

```powershell
docker compose up --build -d
docker compose --profile test up --build --abort-on-container-exit tests
```

The API is at `http://127.0.0.1:3000`; the mock token provider is internal to
the Compose network at `http://mock-token-provider:4000`. The mock provider
generates ephemeral RSA-2048 and P-256 keys at startup and exposes a JWKS,
`POST /token`, and labeled bad tokens at `POST /bad-tokens`. It is only a local
test fixture; do not expose it or use it as an identity provider in production.
For a clean integration run, remove the Compose database volume after stopping
the stack with `docker compose down -v`.

The signing issuer and API audience are `peer-review-mock` and
`peer-review-api`. The API accepts only RS256 and ES256; it requires `iss`,
`sub`, `aud`, `iat`, `nbf`, `exp`, `jti`, and a non-empty `roles` array. The
token role `student` maps to the service's `student_peer` role.

## Authorization and privacy

- Authentication is required for every `/api/v1/evaluations` route. `/health`,
  `/health/ready`, and `/api/v1` are probes/descriptors.
- The JWT `sub` is the caller identity. Review owners are written server-side
  to `reviews.reviewer_sub`; request body owner/role fields are rejected.
- Student and instructor project/course/lab membership is based on the local
  static records in `src/mock/data.ts` and `src/authorization.ts`, never JWT
  claims. Faculty course/lab teaching assignments are explicitly mapped there.
- Reviewers can read, update, and delete their own records. A student can list
  only their own raw reviews and can read only their own individual review.
  Faculty assigned to a project's course or lab and admins can read all
  project reviews. Reviewers and admins may see peer reviewer identity; faculty
  see peer reviews anonymously. Students get only aggregate project summaries.
- For a missing record and a record the caller is not allowed to access, the
  API consistently returns **404**. Authentication failures are 401 and
  role-level prohibitions (such as student rubric writes) are 403.
- Only faculty assigned to the selected scope or admins can read course/lab
  reports. `include_comments=true` and `comment_search` are faculty/admin-only.
  Comment keyword filtering decrypts in memory, after the report has been
  restricted to the authorized course, lab, or project. It is not a database
  search and comments are never sorted in SQL.
- Rubric create/update/delete is limited to faculty and admins; faculty are
  further limited to scopes they teach.

## Sensitive-field encryption

Review comments and per-criterion written feedback are encrypted in the service
before database writes using AES-256-GCM. Each value receives its own random
96-bit nonce; ciphertext is stored as a versioned nonce/tag/ciphertext value.
The key is loaded from `FIELD_ENCRYPTION_KEY` as base64-encoded 32-byte secret
material. It is not committed; `.env` is ignored. Back up the key securely and
plan explicit re-encryption when rotating it. Numeric scores remain plaintext
for aggregation and minimum-score filtering.

## API routes

Routes remain under `/api/v1/evaluations`: rubric CRUD, project summary, review
create/list/read/update/delete, and scoped course/lab reports. The request
payload for a review is `{ "comment": "...", "scores": [...] }`; identity and
review type are derived from the verified caller's JWT roles. A faculty
reviewer creates a `faculty_instructor` review; a `student` creates a
`student_peer` review.
