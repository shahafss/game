# Contract: CI checks

This is the contract between the workflow (`.github/workflows/ci.yml`), the documentation (`README.md`, `CLAUDE.md`), any future merge rule, and the contract test (`tests/unit/ci/ciConfig.spec.ts`). Changing anything here requires changing all of them together.

## Workflow

- **Name**: `CI`
- **Triggers**: `pull_request` with `branches: [master]` (default activity types) and `paths-ignore: ["docs/**", "specs/**", ".specify/**", "**/*.md"]`, and `workflow_dispatch`. No other trigger. (Revised 2026-11-15 to save Actions minutes on the private repository: pull requests into `dev` no longer run CI; work is checked locally before it reaches `dev`.)
- **Permissions**: `contents: read` only.
- **Concurrency**: group `ci-${{ github.event.pull_request.number || github.ref }}`, `cancel-in-progress: true`.
- **Runner**: `ubuntu-latest` for every job.
- **Node.js**: `actions/setup-node` with `node-version-file: .nvmrc` and `cache: npm`, then `npm ci`.

## Checks

Revised 2026-11-15 (Actions minutes): three jobs, each installing once and running its checks as named steps one
after another, instead of 16 parallel matrix jobs. Every check step after `npm ci` has `if: ${{ !cancelled() }}`, so
a failing check doesn't hide the later ones; the job fails if any of its steps failed.

| Check name (step name) | Job | Command | Job `timeout-minutes` |
| --- | --- | --- | --- |
| `lint` | `checks` | `npm run lint` | 20 |
| `build` | `checks` | `npm run build` | 20 |
| `unit-tests` | `checks` | `npm test` | 20 |
| `typecheck-tests` | `checks` | `npm run typecheck:tests` | 20 |
| `typecheck-cypress` | `checks` | `npm run typecheck:cypress` | 20 |
| `e2e` | `e2e` | `npm run test:e2e:ci` (the whole suite, no shards) | 45 |
| `server-lint` | `server-checks` | `npm run lint` (in `server/`) | 30 |
| `server-typecheck` | `server-checks` | `npm run typecheck` (in `server/`) | 30 |
| `server-build` | `server-checks` | `npm run build` (in `server/`) | 30 |
| `server-test` | `server-checks` | `npm test` (in `server/`) | 30 |
| `server-test-pg` | `server-checks` | `npm run test:pg` (in `server/`; real-Postgres lock tests via Testcontainers, needs Docker, which `ubuntu-latest` provides) | 30 |
| `ci-ok` | `ci-ok` | none. It fails unless every job in `needs` succeeded. | 5 |

- **`checks`**: display name `checks`; sets `CYPRESS_INSTALL_BINARY: 0`.
- **`server-checks`** (added by feature 006, research R15): display name `server-checks`, `defaults.run.working-directory: server`. Its setup-node step adds `cache-dependency-path: server/package-lock.json`. No `CYPRESS_INSTALL_BINARY`. The commands must exist as scripts in `server/package.json`.
- **`ci-ok`**: `needs: [checks, e2e, server-checks]`, `if: always()`, no `continue-on-error`. Its failing step has exactly the condition `contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') || contains(needs.*.result, 'skipped')` and runs `exit 1`; a final step echoes success.
- **`e2e`**: display name `e2e`, no matrix. `cypress-split` stays registered in `cypress.config.ts` for optional local sharding (`SPLIT` / `SPLIT_INDEX`); CI sets neither, so every spec runs.
- **`e2e` extra steps**:
  - cache `~/.cache/Cypress` (`actions/cache`), keyed on `runner.os` and `hashFiles('package-lock.json')`, placed after setup-node and before `npm ci`;
  - `npx cypress verify` before the suite;
  - (feature 007, research R14) the job has a `postgres:17-alpine` service (port 5432, `pg_isready` health check). After `npx cypress verify` it runs `npm --prefix server ci` and `npm --prefix server run build`, then starts `node dist/main.js` in the background from `server/` (`working-directory: server`) with `DATABASE_URL` (the service), `ALLOWED_ORIGINS` and `PUBLIC_BASE_URL` = `http://localhost:5173` (the Cypress/Vite origin), `DEV_TOOLS=1`, `RATE_LIMIT_PROFILE=test`, `NODE_ENV=test` and `PORT=3000` (where `VITE_API_BASE_URL` in `.env.development` points). `JWT_ACCESS_SECRET` is generated in that step with `openssl rand -hex 32`; it is masked with `::add-mask::`, never committed and not in the job or workflow `env`; the start step saves the server pid to `$RUNNER_TEMP/server.pid`; `setup-node` in this job caches both `package-lock.json` and `server/package-lock.json`. Migrations run on server start. A wait step polls `http://localhost:3000/health` (`curl -fsS --max-time 2`) for up to 60 seconds, failing early with the server log when `kill -0` on the saved pid fails, and only then does `npm run test:e2e:ci` run. On failure the server log is printed;
  - on failure, upload `cypress/screenshots` as artifact `cypress-screenshots` with `retention-days: 7` and `if-no-files-found: ignore`.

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

Merge into `master` only when `ci-ok` is green; before merging into `dev`, run the checks locally (CI doesn't run on pull requests into `dev` since 2026-11-15). Not enforced by GitHub (private repository, user decision 2026-10-11). To enforce it later: a ruleset or branch protection on `dev` and `master` with "Require a pull request before merging", "Require status checks to pass" with the status check `ci-ok` (source: GitHub Actions), and "Require branches to be up to date before merging".
