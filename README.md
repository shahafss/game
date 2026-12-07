# game

## Continuous integration

Every pull request into `master` runs the quality checks on GitHub Actions (`.github/workflows/ci.yml`). Pull requests into `dev` don't, and neither do changes that touch only `docs/`, `specs/`, `.specify/` or Markdown files: the repository is private and has a monthly Actions minutes budget (decision of 2026-11-15). The checks run as steps of three jobs (`checks`, `e2e`, `server-checks`), each installing once, because GitHub bills every job rounded up to a whole minute. A run can also be started by hand ("Run workflow" on the Actions tab).

**The rule: merge into `master` only when `ci-ok` is green. Before merging into `dev`, run the checks locally (below).** `ci-ok` is the single overall result. It fails when any other check fails, is cancelled or is skipped.

### Checks

| Check (step)        | What it runs                                                                                         | Run it locally                      |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `lint`              | ESLint on `src` and `tests` (job `checks`, like the next four)                                       | `npm run lint`                      |
| `build`             | `vue-tsc -b` and the Vite production build                                                           | `npm run build`                     |
| `unit-tests`        | Vitest, including the CI contract test                                                               | `npm test`                          |
| `typecheck-tests`   | TypeScript check of `tests/`                                                                         | `npm run typecheck:tests`           |
| `typecheck-cypress` | TypeScript check of `cypress/`                                                                       | `npm run typecheck:cypress`         |
| `e2e`               | Cypress end-to-end suite, headless (needs `npx cypress install` once); the whole suite in one job in CI | `npm run test:e2e:ci`               |
| `server-lint`       | ESLint on `server/src`, `server/test` and `server/test-pg` (job `server-checks`)                     | `npm --prefix server run lint`      |
| `server-build`      | Nest build with SWC in `server/` (job `server-checks`)                                               | `npm --prefix server run build`     |
| `server-test`       | Vitest in `server/` (job `server-checks`)                                                            | `npm --prefix server test`          |
| `server-typecheck`  | `tsc --noEmit` in `server/` (job `server-checks`)                                                    | `npm --prefix server run typecheck` |
| `server-test-pg`    | Row-lock tests against a real Postgres started by Testcontainers (job `server-checks`; needs Docker) | `npm --prefix server run test:pg`   |
| `ci-ok`             | Fails unless every check above succeeded                                                             | none                                |

`ci-ok` needs the `checks`, `e2e` and `server-checks` jobs, so a failing server check blocks the merge too. Inside a job every check step runs even when an earlier one failed, so one run shows all failures; open the job and look for the red step.

Before pushing, run everything locally: `npm run lint && npm run build && npm test && npm run typecheck:tests && npm run typecheck:cypress`, then `npm run test:e2e:ci`. When you changed anything under `server/`, also run `npm run verify:server` (server lint, typecheck, build and tests). `npm --prefix server run test:pg` needs Docker, so it is not part of `verify:server`; CI runs it as `server-test-pg`.

The check names are a contract. Changing one means updating `.github/workflows/ci.yml`, this section and `tests/unit/ci/ciConfig.spec.ts` together.

### A check failed

- Open the failed check on the pull request and read its log. The failing command is shown in the failed step.
- Re-run: on the workflow run page, use "Re-run failed jobs" (or "Re-run all jobs").
- When `e2e` fails, download the screenshots: open the workflow run summary and look under "Artifacts" for `cypress-screenshots`. It is kept for 7 days.

### Why merging is not enforced

The repository is private, and GitHub does not enforce merge rules on it for this account's plan (decision of 2026-10-11). The checks report on every pull request and the merge rule is kept by discipline.

To enforce it later (for example if the repository becomes public), add a ruleset or branch protection on `dev` and `master` with:

- "Require a pull request before merging";
- "Require status checks to pass", with the status check `ci-ok` (source: GitHub Actions);
  - "Require branches to be up to date before merging".

### Deployment

Only `master` is published to production by Netlify, at https://gem-survivor.netlify.app/. This repository adds no deployments; deploy previews and branch deploys are whatever the Netlify UI sets. The build settings are in `netlify.toml` and the Node.js version is in `.nvmrc` (shared with CI).

## Server

The accounts backend lives in `server/`. It is an independent npm project (its own `package.json`, lockfile, TypeScript, ESLint and Vitest config), not an npm workspace, so the client's install, build and tests are unaffected.

- **Stack:** NestJS 11 (Express) on Node 22, Drizzle ORM 0.45 with `pg`, built with the Nest CLI and SWC, tested with Vitest. Upgrades to NestJS 12 and Drizzle 1.0 are later, separate tickets.
- **Layout:** `server/src/` (modules: `auth`, `config`, `db`, `email`, `health`, `common`), `server/test/` (unit and HTTP tests on PGlite), `server/test-pg/` (row-lock tests on a real Postgres), `server/drizzle/` (generated SQL migrations).
- **Shared types:** the server imports only types from `src/types` (through the `@/types` alias; ESLint enforces it). It never imports Vue, Phaser or any client runtime code.
- **`server/.npmrc`** sets `legacy-peer-deps=true` (a workaround for an npm crash while resolving Vitest 4's peers). Keep it committed: CI's `npm ci` needs it.

### Run locally

1. Start a Postgres, for example `docker run -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:17`.
2. `cp server/.env.example server/.env`, then set `DATABASE_URL` and `JWT_ACCESS_SECRET` (see the table below). Leave `RESEND_API_KEY` empty so emails are printed to the server console.
3. `npm --prefix server install`, then `npm --prefix server run start:dev`. Migrations run on startup. `GET http://localhost:3000/health` answers `{ "status": "ok" }`.
4. `npm run dev` for the client. `.env.development` points `VITE_API_BASE_URL` at `http://localhost:3000`. Without `VITE_API_BASE_URL` the client works offline: the welcome screen says accounts are not available and the game stays fully playable.

To play the dev build on a phone on the same Wi-Fi, stop both dev servers and run `npm run dev:phone` instead of steps 3 and 4. It looks up the Mac's current network address, starts the server and Vite with that address (the environment wins over the env files, so none needs editing) and prints the URL to open on the phone. Ctrl+C stops both.

To check the production path, run `npm --prefix server run build`, then `node dist/main.js` from `server/`.

### Shared rules (`sync-shared`)

The server runs the same game rules as the client. `src/types` and `src/data` are the shared layer: `server/scripts/sync-shared.mjs` copies them into `server/src/shared/` before every server build, lint, typecheck and test (the `pre*` npm scripts run it). Edit the rules in `src/`, never in the copy. In server code, import them through the `@/` aliases.

### Railway root directory and watch paths

The Railway service uses the repository root as its root directory (leave Root Directory unset, or `/`), because the server build copies `src/types` and `src/data`. With a root directory of `server`, the build cannot see `../src` and `prebuild` fails with `sync-shared: missing /src/types`. When that happens Railway keeps the previous deployment running, so check the deployment status rather than relying on `/health`. Service settings: build command `npm --prefix server ci && npm --prefix server run build` (Railway has no separate install command), start command `npm --prefix server run start:prod`, watch paths `server/**`, `src/types/**` and `src/data/**` (a change to a shared rule redeploys the server). In the service's Variables tab, set `CYPRESS_INSTALL_BINARY=0` so Railway's own root install skips the Cypress download.

### Environment variables

| Variable            | Required                                     | Notes                                                                                                                                                                     |
| ------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | yes                                          | Postgres connection string                                                                                                                                                |
| `PUBLIC_BASE_URL`   | yes                                          | Used to build email links, for example `https://<service>.up.railway.app`                                                                                                 |
| `ALLOWED_ORIGINS`   | yes                                          | Comma-separated exact origins allowed by CORS                                                                                                                             |
| `JWT_ACCESS_SECRET` | yes                                          | At least 32 characters of random data. Generate one with `openssl rand -base64 48`. Never commit it. Changing it signs every access token out (refresh tokens still work) |
| `RESEND_API_KEY`    | unless `NODE_ENV` is `development` or `test` | Without it (in those two modes) emails are logged to the console                                                                                                          |
| `EMAIL_FROM`        | same as `RESEND_API_KEY`                     | For example `Gem Survivor <noreply@yourdomain>`                                                                                                                           |
| `TRUST_PROXY`       | no                                           | Express `trust proxy` hop count, default `1` (Railway's proxy). A wrong value makes all players share one rate-limit bucket                                               |
| `DEV_TOOLS`         | no                                           | `1` adds the `/dev/*` routes (grant, reset, debug items) and accepts dev runs. Allowed only when `NODE_ENV` is `development` or `test`; startup fails otherwise. Never set it on Railway |
| `ADMIN_ACCOUNT_IDS` | no                                           | Comma-separated account ids (UUIDs) that may use the admin panel; empty or missing = no admins. Read at startup. Get an id with `SELECT id FROM accounts WHERE email = '…'` |
| `RATE_LIMIT_PROFILE`| no                                           | `test` relaxes the auth rate limits (local E2E registers many accounts). Same `NODE_ENV` restriction as `DEV_TOOLS`                                                    |
| `STARTER_WEAPONS`   | no                                           | `0` gives new accounts (and a dev reset) no starter weapons, so the E2E suite starts from an empty inventory. Default `1`. `0` has the same `NODE_ENV` restriction as `DEV_TOOLS` |
| `PORT`              | no                                           | Default `3000`                                                                                                                                                            |
| `NODE_ENV`          | no                                           | `development` locally, `test` in Vitest, `production` on Railway                                                                                                          |

Missing required variables stop startup with a message naming the variable. The client has one variable, `VITE_API_BASE_URL`.

### How authentication works

- **Access tokens** are 10-minute JWTs (HS256). The client sends them as `Authorization: Bearer`.
- **Refresh tokens** are random, stored only as hashes, and rotate on every refresh. The previous token is always forgiven (a lost response or two tabs refreshing together); an older, retired token is forgiven for only 30 seconds, and reusing it later ends the session.
- **Revocation list:** signing out, deleting an account or resetting a password revokes session ids at once, so access tokens stop working before they expire. The list is held in memory, so the server must run as a **single instance**. To scale out, move the list to Redis (research R17).
- **Sessions:** guest sessions never expire. Email sessions end after 14 idle days or 90 days in total.
- **Client storage keys:** `gem-survivor.auth.v1` (account record), `gem-survivor.tokens.v1` (tokens) and `gem-survivor.pending-logout.v1` (a sign-out waiting for the network).

The full contract is in `specs/006-backend-auth/contracts/auth-api.md`.

### Admin panel

An admin can look up a player by account id or email, grant or remove gold, diamonds and materials, grant or remove items, and read a per-player history of these changes. The admins are the accounts whose ids are listed in `ADMIN_ACCOUNT_IDS`; the list is read at startup, so changing it needs a restart or redeploy. Without it the entry is never shown and every `/admin/players/*` route answers 403 to a signed-in account (`GET /admin/status` answers `200 { isAdmin: false }`, and a signed-out caller gets 401). Every change is one atomic, idempotent step recorded in the ledger with reason `admin`, the admin's id, the request id and the written reason; the history is read from those rows. The panel is the "Admin panel" button on the Account screen, shown only to admins. See `specs/024-admin-panel/` for the contracts.

### Database and migrations

The schema is in `server/src/db/schema.ts`. After changing it, run `npm --prefix server run db:generate` and commit the new SQL in `server/drizzle/`. The server applies pending migrations on startup.

### Tests

- `npm run verify:server` runs server lint, typecheck, build and tests (PGlite, no Docker needed).
- `npm --prefix server run test:pg` runs the row-lock tests against a real Postgres started by Testcontainers. It needs Docker. If an image cannot be pulled, set `TEST_PG_IMAGE` (default `postgres:17-alpine`) to one you already have. CI runs it as `server-test-pg`. See [Continuous integration](#continuous-integration).

### E2E tests

The Cypress suite runs against a real server (the client needs `VITE_API_BASE_URL`, set in `.env.development`):

1. Build and start the server with `NODE_ENV=development DEV_TOOLS=1 RATE_LIMIT_PROFILE=test STARTER_WEAPONS=0` and a Postgres `DATABASE_URL` (for example `npm --prefix server run build`, then `node dist/main.js` from `server/`).
2. `npm run test:e2e:ci` starts the Vite dev server and runs Cypress headless. The tests only create new accounts; they never reuse one.
3. The Cypress support file seeds `gem-survivor.dev.tutorial-off` in the browser's storage so specs run without the new-player tutorial; `cy.showTutorial()` (called before the first `cy.visit`) opts a spec in, as `cypress/e2e/tutorial.cy.ts` does (the spec must not import values from `cypress/support/server`).

CI does the same in the `e2e` job with a Postgres service container. The job runs as 4 parallel shards (`e2e (1/4)` … `e2e (4/4)`), each with its own server and database; [cypress-split](https://github.com/bahmutov/cypress-split) gives each shard its share of the spec files through `SPLIT` / `SPLIT_INDEX`. Locally, without those variables, every spec runs. To run one shard locally: `SPLIT=4 SPLIT_INDEX=0 npm run test:e2e:ci`.

### Deploy (once, by hand)

1. **Railway:**
   - A new service from this repository with no root directory (the repository root), the variable `CYPRESS_INSTALL_BINARY=0`, and watch paths `server/**`, `src/types/**`, `src/data/**`.
   - Add a Postgres database and set the server's `DATABASE_URL` to `${{Postgres.DATABASE_URL}}` (the private URL, not `DATABASE_PUBLIC_URL`). Railway does not inject it into other services by itself. The reference uses the database service's name: if Railway names it differently (for example `Postgres-AbCd` while a deleted one is still staged), reference that name. The server creates the tables on startup.
   - Build command `npm --prefix server ci && npm --prefix server run build`, start command `npm --prefix server run start:prod` (there is no `start` script). Check that the build log shows Node 22.
   - Generate a public domain for the service and use it as `PUBLIC_BASE_URL`.
   - Set `PUBLIC_BASE_URL`, `ALLOWED_ORIGINS=https://gem-survivor.netlify.app,http://localhost:5173`, `JWT_ACCESS_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` and `NODE_ENV=production`. `ALLOWED_ORIGINS` entries must be exact origins (scheme, host, port, no trailing slash), so Netlify deploy previews will not match.
   - Health check path: `/health`.
2. **Resend:** create an API key. `EMAIL_FROM` must be an address on the verified domain (or Resend's test sender). Sending to any address needs a verified domain; without one only the account owner's own address receives mail.
3. **Netlify:** set `VITE_API_BASE_URL` to the Railway public URL for the production context, then trigger a new deploy (Vite inlines it at build time).
4. **Proxy check:** after the first deploy, open `<server URL>/health/ip` from Wi-Fi and from mobile data. The two `ip` values must differ and match your real public addresses; if both show the same internal address, adjust `TRUST_PROXY`.
