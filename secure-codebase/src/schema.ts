// =============================================================================
// Language/Stack: TypeScript 5.9 | Node.js 22 | Express 5 | PostgreSQL 17 (pg)
// Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
// Prompt Summary: "build every Domain 3 requirement and endpoint from
//   ProjectPortalDomainServices.pdf in functional-codebase/" (PA2 happy-path
//   prompt); PA3 measured run iteration 1 "harden the service (Layers A-E +
//   SERVICE CONTEXT)": reviewer_sub owner column, one review per reviewer per
//   project, CHECK constraints, append-only audit_log, least-privilege runtime
//   role (V-06, V-11, V-12, T-06). Full verbatim prompts in /.ai_logs/
// AI Contribution: 100% AI generated / 0% human refactored
// Human Modifications: none
// Verification:
//   - tests/security.test.ts (runtime role cannot UPDATE/DELETE audit_log or
//     run DDL; comment stored as ciphertext)
//   - Human review: PA2 version signed off by the student (Saniya Bhambhvani),
//     2026-11-17; PA3 changes reviewed by the student (Saniya Bhambhvani), 2026-12-01
// Confidence: Medium
// File purpose: database schema, mock-data seeding and runtime-role grants.
//   Run ONLY by the one-shot migration (src/migrate.ts) as the database owner;
//   the application itself never runs DDL.
// =============================================================================

import type { PoolClient } from "pg";
import { COURSES, LABS, PROJECTS, USERS } from "./mock/data";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id          uuid PRIMARY KEY,
  name        text NOT NULL,
  email       text NOT NULL UNIQUE,
  role        text NOT NULL CHECK (role IN ('faculty_instructor', 'student_peer'))
);

CREATE TABLE IF NOT EXISTS courses (
  id          text PRIMARY KEY,
  title       text NOT NULL,
  term        text NOT NULL
);

CREATE TABLE IF NOT EXISTS labs (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  department  text NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id          uuid PRIMARY KEY,
  title       text NOT NULL,
  course_id   text NOT NULL REFERENCES courses(id),
  lab_id      text REFERENCES labs(id)
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id  uuid NOT NULL REFERENCES projects(id),
  user_id     uuid NOT NULL REFERENCES users(id),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS rubrics (
  id          uuid PRIMARY KEY,
  title       text NOT NULL,
  description text,
  scope_type  text NOT NULL CHECK (scope_type IN ('project', 'course', 'lab')),
  scope_id    text NOT NULL,
  created_by  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rubrics_scope_idx ON rubrics (scope_type, scope_id);

CREATE TABLE IF NOT EXISTS rubric_criteria (
  id          uuid PRIMARY KEY,
  rubric_id   uuid NOT NULL REFERENCES rubrics(id) ON DELETE CASCADE,
  parent_id   uuid REFERENCES rubric_criteria(id) ON DELETE CASCADE,
  title       text NOT NULL,
  description text,
  weight      numeric NOT NULL DEFAULT 1 CHECK (weight > 0),
  max_points  numeric CHECK (max_points IS NULL OR max_points > 0),
  position    integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS rubric_criteria_rubric_idx ON rubric_criteria (rubric_id);

-- Each project is bound to exactly one governing rubric (PK on project_id);
-- one rubric may govern many projects.
CREATE TABLE IF NOT EXISTS project_rubric_bindings (
  project_id  uuid PRIMARY KEY REFERENCES projects(id),
  rubric_id   uuid NOT NULL REFERENCES rubrics(id),
  bound_at    timestamptz NOT NULL DEFAULT now()
);

-- comment holds AES-256-GCM ciphertext ("v1:<nonce>:<ct+tag>"), never plaintext.
CREATE TABLE IF NOT EXISTS reviews (
  id            uuid PRIMARY KEY,
  project_id    uuid NOT NULL REFERENCES projects(id),
  rubric_id     uuid NOT NULL REFERENCES rubrics(id),
  reviewer_sub  uuid NOT NULL REFERENCES users(id),
  reviewer_role text NOT NULL CHECK (reviewer_role IN ('faculty_instructor', 'student_peer')),
  comment       text CHECK (comment IS NULL OR comment LIKE 'v1:%'),
  total_score   numeric NOT NULL CHECK (total_score >= 0 AND total_score <= 100),
  grade_points  numeric NOT NULL,
  letter_grade  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reviews_one_per_reviewer UNIQUE (project_id, reviewer_sub)
);
CREATE INDEX IF NOT EXISTS reviews_project_idx ON reviews (project_id);
CREATE INDEX IF NOT EXISTS reviews_rubric_idx ON reviews (rubric_id);

CREATE TABLE IF NOT EXISTS review_scores (
  review_id     uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  criterion_id  uuid NOT NULL REFERENCES rubric_criteria(id),
  score         numeric NOT NULL CHECK (score >= 0),
  feedback      text CHECK (feedback IS NULL OR feedback LIKE 'v1:%'),
  PRIMARY KEY (review_id, criterion_id)
);

-- Append-only audit trail (T-06). The runtime role gets INSERT and SELECT only;
-- the trigger also blocks UPDATE/DELETE for any other non-owner path.
CREATE TABLE IF NOT EXISTS audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_sub    text NOT NULL,
  action       text NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  object_type  text NOT NULL CHECK (object_type IN ('rubric', 'review')),
  object_id    uuid NOT NULL,
  occurred_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_object_idx ON audit_log (object_type, object_id);

CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$fn$;
DROP TRIGGER IF EXISTS audit_log_no_update_delete ON audit_log;
CREATE TRIGGER audit_log_no_update_delete BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
`;

/**
 * Creates or updates the least-privilege runtime role and its grants (V-11).
 * Role name and password are passed as bind parameters (set_config) and quoted
 * by PostgreSQL's format(%I, %L); no value is concatenated into SQL here.
 */
export const RUNTIME_ROLE_SQL = `
DO $do$
DECLARE
  r text := current_setting('prg.app_user');
  pw text := current_setting('prg.app_password');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
    EXECUTE format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L', r, pw);
  ELSE
    EXECUTE format('ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L', r, pw);
  END IF;
  EXECUTE 'REVOKE CREATE ON SCHEMA public FROM PUBLIC';
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), r);
  EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', r);
  EXECUTE format('GRANT SELECT ON users, courses, labs, projects, project_members TO %I', r);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON rubrics, rubric_criteria, project_rubric_bindings, reviews, review_scores TO %I', r);
  EXECUTE format('GRANT SELECT, INSERT ON audit_log TO %I', r);
END
$do$;
`;

const ROLE_NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;
const ROLE_PASSWORD_RE = /^[A-Za-z0-9]{16,128}$/;

export interface RuntimeRole {
  user: string;
  password: string;
}

export function validateRuntimeRole(role: RuntimeRole): void {
  if (!ROLE_NAME_RE.test(role.user)) throw new Error("APP_DB_USER must match ^[a-z_][a-z0-9_]{0,62}$");
  if (!ROLE_PASSWORD_RE.test(role.password)) throw new Error("APP_DB_PASSWORD must be 16-128 letters/digits");
}

export async function migrateSchemaAndSeed(client: PoolClient, role: RuntimeRole): Promise<void> {
  validateRuntimeRole(role);
  await client.query("BEGIN");
  try {
    // Serialise concurrent migrations.
    await client.query("SELECT pg_advisory_xact_lock(763001)");
    await client.query(SCHEMA_SQL);
    for (const u of USERS) {
      await client.query("INSERT INTO users (id, name, email, role) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING", [u.id, u.name, u.email, u.role]);
    }
    for (const c of COURSES) {
      await client.query("INSERT INTO courses (id, title, term) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING", [c.id, c.title, c.term]);
    }
    for (const l of LABS) {
      await client.query("INSERT INTO labs (id, name, department) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING", [l.id, l.name, l.department]);
    }
    for (const p of PROJECTS) {
      await client.query("INSERT INTO projects (id, title, course_id, lab_id) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING", [p.id, p.title, p.courseId, p.labId]);
      for (const m of p.memberIds) {
        await client.query("INSERT INTO project_members (project_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [p.id, m]);
      }
    }
    await client.query("SELECT set_config('prg.app_user', $1, true), set_config('prg.app_password', $2, true)", [role.user, role.password]);
    await client.query(RUNTIME_ROLE_SQL);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
