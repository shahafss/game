# Contract: CI checks

This is the contract between the workflow (`.github/workflows/ci.yml`), the documentation (`README.md`, `CLAUDE.md`), any future merge rule, and the contract test (`tests/unit/ci/ciConfig.spec.ts`). Changing anything here requires changing all of them together.

## Workflow

- **Name**: `CI`
- **Triggers**: `pull_request` with `branches: [dev, master]` (default activity types), and `workflow_dispatch`. No other trigger.
- **Permissions**: `contents: read` only.
- **Concurrency**: group `ci-${{ github.event.pull_request.number || github.ref }}`, `cancel-in-progress: true`.
- **Runner**: `ubuntu-latest` for every job.
- **Node.js**: `actions/setup-node` with `node-version-file: .nvmrc` and `cache: npm`, then `npm ci`.

## Checks

| Check name (as shown on the pull request) | Job | Command | `timeout-minutes` |
| --- | --- | --- | --- |
| `lint` | `checks` (matrix) | `npm run lint` | 10 |
| `build` | `checks` (matrix) | `npm run build` | 10 |
| `unit-tests` | `checks` (matrix) | `npm test` | 10 |
| `typecheck-tests` | `checks` (matrix) | `npm run typecheck:tests` | 10 |
| `typecheck-cypress` | `checks` (matrix) | `npm run typecheck:cypress` | 10 |
| `e2e (1/4)` … `e2e (4/4)` | `e2e` (matrix of 4 shards) | `npm run test:e2e:ci` with `SPLIT` / `SPLIT_INDEX` | 15 per shard |
| `server-lint` | `server-checks` (matrix) | `npm run lint` (in `server/`) | 10 |
| `server-build` | `server-checks` (matrix) | `npm run build` (in `server/`) | 10 |
| `server-test (1/3)` … `server-test (3/3)` | `server-checks` (matrix, one entry per shard) | `npm test -- --shard=<n>/3` (in `server/`; Vitest's native sharding, by file) | 10 |
| `server-typecheck` | `server-checks` (matrix) | `npm run typecheck` (in `server/`) | 10 |
| `server-test-pg` | `server-checks` (matrix) | `npm run test:pg` (in `server/`; real-Postgres lock tests via Testcontainers, needs Docker, which `ubuntu-latest` provides) | 10 |
| `ci-ok` | `ci-ok` | none. It fails unless every job in `needs` succeeded. | 5 |

- **Matrix**: the `checks` job has `strategy.fail-fast: false`, and its display name is the matrix entry's `name`. Static-check jobs set `CYPRESS_INSTALL_BINARY: 0`.
- **`server-checks`** (added by feature 006, research R15): same shape as `checks` (matrix, `fail-fast: false`, display name from the matrix entry) with `defaults.run.working-directory: server`. Its setup-node step adds `cache-dependency-path: server/package-lock.json`. No `CYPRESS_INSTALL_BINARY`. The commands must exist as scripts in `server/package.json`.
- **`ci-ok`**: `needs: [checks, e2e, server-checks]`, `if: always()`, no `continue-on-error`. Its failing step has exactly the condition `contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') || contains(needs.*.result, 'skipped')` and runs `exit 1`; a final step echoes success.
- **`e2e` shards** (CI speed-up, 2026-10-29): `strategy.fail-fast: false`, `matrix.shard: [1, 2, 3, 4]`, display name `e2e (${{ matrix.shard }}/${{ strategy.job-total }})`. The suite step sets `SPLIT: ${{ strategy.job-total }}` and `SPLIT_INDEX: ${{ strategy.job-index }}`; `cypress-split` (registered in `cypress.config.ts`) then runs only that shard's specs. Without `SPLIT` every spec runs (local use). Each shard runs every step below with its own Postgres service and server.
- **`e2e` extra steps**:
  - cache `~/.cache/Cypress` (`actions/cache`), keyed on `runner.os` and `hashFiles('package-lock.json')`, placed after setup-node and before `npm ci`;
  - `npx cypress verify` before the suite;
  - (feature 007, research R14) the job has a `postgres:17-alpine` service (port 5432, `pg_isready` health check). After `npx cypress verify` it runs `npm --prefix server ci` and `npm --prefix server run build`, then starts `node dist/main.js` in the background from `server/` (`working-directory: server`) with `DATABASE_URL` (the service), `ALLOWED_ORIGINS` and `PUBLIC_BASE_URL` = `http://localhost:5173` (the Cypress/Vite origin), `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, `NODE_ENV=test` and `PORT=3000` (where `VITE_API_BASE_URL` in `.env.development` points). `JWT_ACCESS_SECRET` is generated in that step with `openssl rand -hex 32`; it is masked with `::add-mask::`, never committed and not in the job or workflow `env`; the start step saves the server pid to `$RUNNER_TEMP/server.pid`; `setup-node` in this job caches both `package-lock.json` and `server/package-lock.json`. Migrations run on server start. A wait step polls `http://localhost:3000/health` (`curl -fsS --max-time 2`) for up to 60 seconds, failing early with the server log when `kill -0` on the saved pid fails, and only then does `npm run test:e2e:ci` run. On failure the server log is printed;
  - on failure, upload `cypress/screenshots` as artifact `cypress-screenshots-<shard>` with `retention-days: 7` and `if-no-files-found: ignore`.

## npm scripts (package.json)

| Script | Command |
| --- | --- |
| `typecheck:tests` | `tsc -p tests/tsconfig.json --noEmit` |
| `typecheck:cypress` | `tsc -p cypress/tsconfig.json --noEmit` |
| `verify:server` (added by feature 006) | `npm --prefix server run verify` |

Existing scripts `lint`, `build`, `test` and `test:e2e:ci` are unchanged.

## Netlify

- `netlify.toml`: `[build]` with `command = "npm run build"` and `publish = "dist"`. No `NODE_VERSION`, no redirects, no deploy contexts.
- `.nvmrc`: `22`.

## Merge rule (documented in README.md)

Merge into `dev` or `master` only when `ci-ok` is green. Not enforced by GitHub (private repository, user decision 2026-10-11). To enforce it later: a ruleset or branch protection on `dev` and `master` with "Require a pull request before merging", "Require status checks to pass" with the status check `ci-ok` (source: GitHub Actions), and "Require branches to be up to date before merging".
