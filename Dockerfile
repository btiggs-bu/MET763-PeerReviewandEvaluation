# Language/Stack: Docker multi-stage build for Node.js 22 + TypeScript (Express 5, pg)
# Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
# Prompt Summary: PA1 "multi-stage Dockerfile" prompt; repointed by the PA2 prompt
#   "Point the Dockerfile, compose file, Sonar config and devsecops.yml at
#   functional-codebase/"; PA3 measured run iteration 1 "harden the service
#   (Layers A-E + SERVICE CONTEXT)": repointed to secure-codebase (base image
#   unchanged, out of scope); PA3 post-measured hardening task 3 "Pin all
#   stages to a current patched Node 22 Alpine tag ... Remove npm/npx from the
#   runtime stage": node:22.23.5-alpine3.24 pinned by tag + index digest in
#   every stage, runtime stage upgrades Alpine packages and deletes npm, npx,
#   corepack and yarn (full verbatim prompts in /.ai_logs/)
# AI Contribution: 100% AI generated / 0% human refactored
# Human Modifications: none
# Verification: CI docker build + compose smoke/integration tests; PA3: docker compose up --build
#   (migrate + app healthy); task 3: docker pull of the exact tag, Trivy
#   0.69.3 image scan before/after (docs/trivy-base-image.md), `npm`/`npx`
#   absent in the runtime image; human review: PA2 version signed off by the student
#   (Saniya Bhambhvani), 2026-11-17; PA3 change reviewed by the student (Saniya Bhambhvani), 2026-12-01
# Confidence: High
# Builds secure-codebase (PA3 hardened Domain 3 service). The same image runs
# the app (dist/server.js) and the one-shot migration (dist/migrate.js).
# Build context is the repository root.

ARG APP_DIR=secure-codebase
# Node 22.23.5 (latest 22.x) on Alpine 3.24, pinned by tag AND multi-arch index
# digest (verified with `docker pull node:22.23.5-alpine3.24`). Used by every stage.
ARG NODE_IMAGE=node:22.23.5-alpine3.24@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a

# ---- Stage 1: build (full deps + TypeScript compile) ----
FROM ${NODE_IMAGE} AS build
ARG APP_DIR
WORKDIR /app
COPY ${APP_DIR}/package.json ${APP_DIR}/package-lock.json ./
RUN npm ci --ignore-scripts
COPY ${APP_DIR}/tsconfig.json ./
COPY ${APP_DIR}/src ./src
RUN npm run build

# ---- Stage 2: production dependencies only ----
FROM ${NODE_IMAGE} AS prod-deps
ARG APP_DIR
WORKDIR /app
COPY ${APP_DIR}/package.json ${APP_DIR}/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# ---- Stage 3: minimal runtime ----
# No package managers at runtime: the app and the migrate service start with
# `node` directly, so npm/npx (and their bundled dependencies), corepack and
# yarn are deleted. Alpine packages are upgraded to the patched releases
# (OpenSSL, zlib) published after the base image was built.
FROM ${NODE_IMAGE} AS runtime
ARG APP_DIR
ENV NODE_ENV=production \
    PORT=3000
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* \
 && ! command -v npm && ! command -v npx
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node ${APP_DIR}/package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
