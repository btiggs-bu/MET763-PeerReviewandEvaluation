<!--
Tool: Claude Code agent harness (Claude desktop app), model claude-opus-5-5
Prompt Summary: PA3 post-measured hardening task 3 "Pin all stages to a current
  patched Node 22 Alpine tag ... Remove npm/npx from the runtime stage ... run
  Trivy (aquasec/trivy:0.69.3, same as CI) on the image before and after, and
  record the counts in docs/trivy-base-image.md" (verbatim in
  /.ai_logs/pa3-hardening-prompt.md)
AI Contribution: 100% AI generated / 0% human refactored
Human Modifications: none
Verification: counts copied from Trivy 0.69.3 JSON output of both images
  (scanned 2026-12-01, vulnerability DB updated 2026-12-01 01:08 UTC)
Confidence: High
-->

# Runtime base image: Trivy before / after

## What changed (root `Dockerfile`)

| | Before (`pa3-measured`) | After |
|---|---|---|
| Base image, all 3 stages | `node:22-alpine` (floating tag) | `node:22.23.5-alpine3.24@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a` (one `ARG NODE_IMAGE`) |
| Node.js / Alpine | 22.23.5 / 3.24.4 | 22.23.5 / 3.24.4 |
| OS packages in runtime stage | as shipped in the base image | `apk upgrade --no-cache` (libssl3/libcrypto3 3.5.9-r2, zlib 1.4-r0) |
| Package managers in runtime stage | npm, npx, corepack, yarn, yarnpkg | **none**: deleted; the build fails if `npm` or `npx` is still on `PATH` |
| Start commands | `node dist/server.js`, `node dist/migrate.js` | unchanged (no npm needed) |

`node:22.23.5` is the newest Node 22 release on Docker Hub, and `alpine3.24` is the
newest Alpine variant of it (checked against the Docker Hub tag list on 2026-12-01).
The tag exists, shown by pulling it:

```text
$ docker pull node:22.23.5-alpine3.24
Digest: sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a
Status: Downloaded newer image for node:22.23.5-alpine3.24
docker.io/library/node:22.23.5-alpine3.24
```

The floating `node:22-alpine` pointed at the same digest on that day. So the gain
comes from pinning (the build can't drift), the Alpine upgrade, and removing npm.
A newer Node 22 base did not change anything here.

## How the scans were run

The same scanner and flags as `.github/workflows/devsecops.yml`, run on a `docker save` tarball:

```bash
docker save peer-review-evaluation-gateway:local -o image.tar
docker run --rm -v trivy-cache:/root/.cache -v "$PWD:/src" aquasec/trivy:0.69.3 \
  image --input /src/image.tar --exit-code 0 --format json --output /src/trivy.json
```

- **Before:** the runtime image built from the `pa3-measured` Dockerfile (image id `sha256:94e0ef32d90a…`).
- **After:** the runtime image built from this Dockerfile by `docker compose build` (image id `sha256:5a14d7e6ac52…`).

## Results

| Target | Severity | Before | After |
|---|---|---:|---:|
| OS packages (alpine 3.24.4) | CRITICAL | 0 | 0 |
| | HIGH | 0 | 0 |
| | MEDIUM | 7 | 0 |
| | LOW | 4 | 0 |
| Node packages (node-pkg) | CRITICAL | 0 | 0 |
| | HIGH | 10 | 0 |
| | MEDIUM | 12 | 0 |
| | LOW | 1 | 0 |
| **Total** | | **34** | **0** |

Where the 34 findings came from:

- **OS (11):** `libssl3` and `libcrypto3` 3.5.9-r0 (CVE-2026-107496, CVE-2026-95691,
  CVE-2026-95692, CVE-2026-88822, CVE-2026-88823, each counted once per package), and
  `zlib` 1.3.2-r1 (CVE-2026-4738). Fixed by `apk upgrade`.
- **Node (23):** every one was inside npm's own bundled dependencies under
  `/usr/local/lib/node_modules/npm/` (brace-expansion, ip-address, pacote ×2,
  picomatch, sigstore, @sigstore/core, glob, minimatch, postcss-selector-parser).
  None were in the application's `node_modules`. All were removed with npm.

`trivy config` on the Dockerfile: 0 misconfigurations, before and after.

## Runtime check after the change

```text
$ docker compose up -d --build
migrate  Exited (0)
app      Up (healthy)
$ docker run --rm --entrypoint sh peer-review-evaluation-gateway:local -c 'ls /usr/local/bin; command -v npm npx yarn corepack || echo "no package managers"'
docker-entrypoint.sh
node
no package managers
```

The build and prod-deps stages still contain npm, because `npm ci` and `tsc` run there.
Those stages are not shipped.
