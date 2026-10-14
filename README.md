# game

## Continuous integration

Every pull request into `dev` or `master` runs the quality checks on GitHub Actions (`.github/workflows/ci.yml`).

**The rule: merge into `dev` or `master` only when `ci-ok` is green.** `ci-ok` is the single overall result. It fails when any other check fails, is cancelled or is skipped.

### Checks

| Check               | What it runs                                                                                         | Run it locally                      |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `lint`              | ESLint on `src` and `tests`                                                                          | `npm run lint`                      |
| `build`             | `vue-tsc -b` and the Vite production build                                                           | `npm run build`                     |
| `unit-tests`        | Vitest, including the CI contract test                                                               | `npm test`                          |
| `typecheck-tests`   | TypeScript check of `tests/`                                                                         | `npm run typecheck:tests`           |
| `typecheck-cypress` | TypeScript check of `cypress/`                                                                       | `npm run typecheck:cypress`         |
| `e2e`               | Cypress end-to-end suite, headless (needs `npx cypress install` once)                                | `npm run test:e2e:ci`               |
| `server-lint`       | ESLint on `server/src`, `server/test` and `server/test-pg` (job `server-checks`)                     | `npm --prefix server run lint`      |
| `server-build`      | Nest build with SWC in `server/` (job `server-checks`)                                               | `npm --prefix server run build`     |
| `server-test`       | Vitest in `server/` (job `server-checks`)                                                            | `npm --prefix server test`          |
| `server-typecheck`  | `tsc --noEmit` in `server/` (job `server-checks`)                                                    | `npm --prefix server run typecheck` |
| `server-test-pg`    | Row-lock tests against a real Postgres started by Testcontainers (job `server-checks`; needs Docker) | `npm --prefix server run test:pg`   |
| `ci-ok`             | Fails unless every check above succeeded                                                             | none                                |

`ci-ok` needs the `checks`, `e2e` and `server-checks` jobs, so a failing server check blocks the merge too.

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

To check the production path, run `npm --prefix server run build`, then `node dist/main.js` from `server/`.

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

### Database and migrations

The schema is in `server/src/db/schema.ts`. After changing it, run `npm --prefix server run db:generate` and commit the new SQL in `server/drizzle/`. The server applies pending migrations on startup.

### Tests

- `npm run verify:server` runs server lint, typecheck, build and tests (PGlite, no Docker needed).
- `npm --prefix server run test:pg` runs the row-lock tests against a real Postgres started by Testcontainers. It needs Docker. If an image cannot be pulled, set `TEST_PG_IMAGE` (default `postgres:17-alpine`) to one you already have. CI runs it as `server-test-pg`. See [Continuous integration](#continuous-integration).

### Deploy (once, by hand)

1. **Railway:**
   - A new service from this repository with root directory `server` and watch paths `server/**`.
   - Add the Postgres plugin and set the server's `DATABASE_URL` to `${{Postgres.DATABASE_URL}}` (the private URL, not `DATABASE_PUBLIC_URL`). Railway does not inject it into other services by itself.
   - Build command `npm ci && npm run build`, start command `npm run start:prod` (there is no `start` script). Check that the build log shows Node 22.
   - Generate a public domain for the service and use it as `PUBLIC_BASE_URL`.
   - Set `PUBLIC_BASE_URL`, `ALLOWED_ORIGINS=https://gem-survivor.netlify.app,http://localhost:5173`, `JWT_ACCESS_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` and `NODE_ENV=production`. `ALLOWED_ORIGINS` entries must be exact origins (scheme, host, port, no trailing slash), so Netlify deploy previews will not match.
   - Health check path: `/health`.
2. **Resend:** create an API key. `EMAIL_FROM` must be an address on the verified domain (or Resend's test sender). Sending to any address needs a verified domain; without one only the account owner's own address receives mail.
3. **Netlify:** set `VITE_API_BASE_URL` to the Railway public URL for the production context, then trigger a new deploy (Vite inlines it at build time).
4. **Proxy check:** after the first deploy, open `<server URL>/health/ip` from Wi-Fi and from mobile data. The two `ip` values must differ and match your real public addresses; if both show the same internal address, adjust `TRUST_PROXY`.
