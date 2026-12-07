# Gem Survivor

A mobile-first survivor-like action game. Short, fast runs against crowds of enemies, with the gear, upgrade and loot depth of an online RPG between runs.

**Play:** https://gem-survivor.netlify.app/ (production, built from `master`)

The game runs in the browser today and is built for touch first. Android and iOS are planned (see [docs/vision.md](docs/vision.md)).

## Contents

- [The game](#the-game)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Architecture](#architecture)
- [How we work](#how-we-work)
- [Testing](#testing)
- [Continuous integration](#continuous-integration)
- [Server](#server)
- [Deployment](#deployment)
- [Art and licences](#art-and-licences)

## The game

- **Three heroes:** Warrior, Archer and Mage. Each has its own special skill, levels 1 to 50 and a ranked passive skill tree.
- **50 stages** in five looks, from Sunlit Meadow to Dark Crypt. A stage is a 15-minute timed run with bosses in an arena, timed events and a crowd you can push through.
- **In-run cards:** every level-up offers skill cards and upgrades to the hero's basic attack.
- **Gear:** 7 slots, 5 rarities, weapons and armor locked to a class. The Blacksmith upgrades gear up to +15 with materials, enhancement stones and ranked scrolls.
- **Loot:** chests from mini-bosses and bosses, gold and diamonds, and healing pickups on the ground.
- **Accounts:** every device starts as a guest and can add an email and password. The server owns all progress, so it follows the account, and a run in progress can be resumed.
- **New player tutorial:** Pip, a guide creature, walks a new player through the lobby and the first battle.
- **Admin panel** for granting or removing currencies and items, with a history of every change.

The design and the decisions behind it live in [docs/vision.md](docs/vision.md).

## Tech stack

| Part     | Built with                                                                                  |
| -------- | ------------------------------------------------------------------------------------------- |
| Lobby UI | Vue 3 with TSX, Emotion CSS-in-JS (object notation)                                         |
| Gameplay | Phaser 4                                                                                    |
| Build    | Vite, TypeScript (strict), `vue-tsc`                                                        |
| Server   | NestJS 11 (Express), Drizzle ORM, Postgres, on Node 22                                      |
| Tests    | Vitest (client and server), Cypress (end to end), Testcontainers (real-Postgres lock tests) |
| Hosting  | Netlify (client), Railway (server and Postgres), Resend (email)                             |

## Getting started

### Prerequisites

- **Node.js 22** (pinned in `.nvmrc`; `nvm use` picks it up) and **npm**. CI installs with `npm ci`.
- **Postgres** for the server, for example Postgres.app or `docker run -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:17`.
- **Docker**, only for the real-Postgres lock tests (`npm --prefix server run test:pg`).

### Run it locally

The game needs its server: without one it shows a "connection required" screen instead of the lobby.

```bash
npm install
npm --prefix server install
```

```bash
cp server/.env.example server/.env
```

Edit `server/.env`: set `DATABASE_URL` to your Postgres and `JWT_ACCESS_SECRET` to at least 32 random characters (`openssl rand -base64 48`). Leave `RESEND_API_KEY` empty so emails are printed to the server console. Then start the server and the client, each in its own terminal:

```bash
npm --prefix server run start:dev
```

```bash
npm run dev
```

Open http://localhost:5173. The server listens on http://localhost:3000 and runs its migrations on startup; `GET /health` answers `{ "status": "ok" }`. The client finds the server through `VITE_API_BASE_URL` in `.env.development`.

For the DEV tools (grant currencies and items, reset an account, spawn enemies and loot), also set `DEV_TOOLS=1` in `server/.env`. More in [Server](#server).

### Play the dev build on a phone

With the phone on the same Wi-Fi, stop both dev servers and run:

```bash
npm run dev:phone
```

It looks up the Mac's current network address, starts the server and Vite with it (no env file needs editing) and prints the URL to open on the phone. Ctrl+C stops both.

## Scripts

| Command                     | What it does                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| `npm run dev`               | Vite dev server on port 5173                                                                     |
| `npm run dev:phone`         | Server and client on the LAN address, for playing on a phone                                     |
| `npm run build`             | `vue-tsc -b` and the production build into `dist/`                                               |
| `npm run preview`           | Serves the production build                                                                      |
| `npm run lint` / `lint:fix` | ESLint on `src`, `tests` and `scripts` (also enforces the Vue ↔ Phaser import boundary)          |
| `npm run format`            | Prettier                                                                                         |
| `npm test`                  | Vitest unit tests (`tests/unit/**/*.spec.ts`)                                                    |
| `npm run test:unit:watch`   | Vitest in watch mode                                                                             |
| `npm run test:coverage`     | Unit tests with coverage                                                                         |
| `npm run typecheck:tests`   | TypeScript check of `tests/`                                                                     |
| `npm run typecheck:cypress` | TypeScript check of `cypress/`                                                                   |
| `npm run test:e2e`          | Opens Cypress                                                                                    |
| `npm run test:e2e:ci`       | Starts Vite and runs Cypress headless (needs the server, see [E2E tests](#e2e-tests))            |
| `npm run verify:server`     | Server lint, typecheck, build and tests                                                          |
| `npm run *-art:build`       | Rebuild the texture atlases from source art (`hero`, `item`, `effect`, `skill`, `card`, `stage`) |

**Before a change is done:** `npm run lint && npm run build && npm test`, plus `npm run verify:server` when anything under `server/` changed.

## Project structure

```text
.
├── src/
│   ├── components/
│   │   ├── meta/        # Lobby screens (Vue TSX): Battle, Character, Blacksmith, Skills, Shop, Account, Admin, tutorial
│   │   ├── game/        # In-run UI over the canvas: HUD, joystick, level-up cards, pause, run result
│   │   └── shared/
│   ├── composables/     # Vue state and logic (useGameState, usePlayerActions, useRunSync, useAuth, ...)
│   ├── game/            # Phaser: PhaserBridge, RunScene, entities, systems, pools, input, stage art
│   ├── api/             # HTTP client for the server (auth, player actions, runs, admin)
│   ├── data/            # Game rules and tuning, shared with the server (*.config.ts, *.rules.ts)
│   ├── types/           # Shared TypeScript types (player state DTOs, bridge events, items)
│   ├── assets/          # Art (atlases and sources; each folder has a SOURCES.md)
│   └── styles/          # Design tokens
├── server/              # NestJS server, its own npm project (see Server)
├── tests/unit/          # Vitest unit tests
├── cypress/             # Cypress end-to-end tests
├── scripts/             # Art atlas builders, dev:phone
├── specs/               # Spec Kit feature specs, one folder per feature
├── docs/                # Vision, prototypes, Unity rewrite notes
└── .specify/            # Spec Kit config and the project constitution
```

## Architecture

The game is two apps in one page:

- **Vue** draws the lobby and the in-run UI. It holds a copy of the player's state, filled from server responses.
- **Phaser** runs the gameplay in `RunScene` and owns everything that lives only during a run (HP, enemies, positions).
- **`PhaserBridge`** (`src/game/PhaserBridge.ts`) is the only channel between them: Vue sends `cmd:*` commands, Phaser emits `run:*` events. Neither side imports the other; `npm run lint` enforces it.
- **The server owns the player state** (currencies, inventory, gear, levels, unlocked stages). The client sends player actions and shows the state the server returns. The server starts every rewarded run and grants its loot.

[ARCHITECTURE.md](ARCHITECTURE.md) has the details: the run lifecycle, the bridge events, pause and resume.

## How we work

- **Branches:** work branches merge into `dev`; `dev` merges into `master`, which is what goes to production.
- **Spec Kit:** features are built with [GitHub Spec Kit](https://github.com/github/spec-kit). Each feature has a spec, plan and task list in `specs/<NNN-feature>/`. The constitution in `.specify/memory/constitution.md` holds the project's binding rules.
- **Code style:** no semicolons, 2-space indentation, English comments, strict TypeScript with no `any`, Emotion object notation for styles. [CLAUDE.md](CLAUDE.md) has the full guide, including the TSX rules (no `v-if`, `v-for` or other template directives).

## Testing

### Unit tests

`npm test` runs the client's Vitest suite (happy-dom). The server has its own: `npm run verify:server` runs server lint, typecheck, build and tests on PGlite, with no Docker needed.

`npm --prefix server run test:pg` runs the row-lock tests against a real Postgres started by Testcontainers. It needs Docker. If an image cannot be pulled, set `TEST_PG_IMAGE` (default `postgres:17-alpine`) to one you already have. CI runs it as `server-test-pg`.

### E2E tests

The Cypress suite runs against a real server (the client needs `VITE_API_BASE_URL`, set in `.env.development`). Install the Cypress binary once with `npx cypress install`.

1. Build and start the server with `NODE_ENV=development DEV_TOOLS=1 RATE_LIMIT_PROFILE=test STARTER_WEAPONS=0` and a Postgres `DATABASE_URL` (for example `npm --prefix server run build`, then `node dist/main.js` from `server/`).
2. `npm run test:e2e:ci` starts the Vite dev server and runs Cypress headless. The tests only create new accounts; they never reuse one.
3. The Cypress support file seeds `gem-survivor.dev.tutorial-off` in the browser's storage so specs run without the new-player tutorial; `cy.showTutorial()` (called before the first `cy.visit`) opts a spec in, as `cypress/e2e/tutorial.cy.ts` does (the spec must not import values from `cypress/support/server`).

CI does the same in the `e2e` job with a Postgres service container. The job runs as 4 parallel shards (`e2e (1/4)` … `e2e (4/4)`), each with its own server and database; [cypress-split](https://github.com/bahmutov/cypress-split) gives each shard its share of the spec files through `SPLIT` / `SPLIT_INDEX`. Locally, without those variables, every spec runs. To run one shard locally: `SPLIT=4 SPLIT_INDEX=0 npm run test:e2e:ci`.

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
| `e2e`               | Cypress end-to-end suite, headless (needs `npx cypress install` once); 4 parallel shards in CI       | `npm run test:e2e:ci`               |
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

## Server

The accounts and player-state backend lives in `server/`. It is an independent npm project (its own `package.json`, lockfile, TypeScript, ESLint and Vitest config), not an npm workspace, so the client's install, build and tests are unaffected.

- **Stack:** NestJS 11 (Express) on Node 22, Drizzle ORM 0.45 with `pg`, built with the Nest CLI and SWC, tested with Vitest. Upgrades to NestJS 12 and Drizzle 1.0 are later, separate tickets.
- **Layout:** `server/src/` (modules: `auth`, `player`, `player-core`, `runs`, `admin`, `dev`, `config`, `db`, `email`, `health`, `common`), `server/test/` (unit and HTTP tests on PGlite), `server/test-pg/` (row-lock tests on a real Postgres), `server/drizzle/` (generated SQL migrations).
- **Shared code:** the server imports only types and game rules from `src/types` and `src/data` (see [Shared rules](#shared-rules-sync-shared)). It never imports Vue, Phaser or any client runtime code; ESLint enforces it.
- **`server/.npmrc`** sets `legacy-peer-deps=true` (a workaround for an npm crash while resolving Vitest 4's peers). Keep it committed: CI's `npm ci` needs it.

### Run the server locally

1. Start a Postgres (see [Prerequisites](#prerequisites)).
2. `cp server/.env.example server/.env`, then set `DATABASE_URL` and `JWT_ACCESS_SECRET` (see [Environment variables](#environment-variables)). Leave `RESEND_API_KEY` empty so emails are printed to the server console.
3. `npm --prefix server install`, then `npm --prefix server run start:dev`. Migrations run on startup. `GET http://localhost:3000/health` answers `{ "status": "ok" }`.
4. `npm run dev` for the client. `.env.development` points `VITE_API_BASE_URL` at `http://localhost:3000`. Without `VITE_API_BASE_URL` the client cannot reach a server and shows the "connection required" screen.

To check the production path, run `npm --prefix server run build`, then `node dist/main.js` from `server/`.

### Shared rules (`sync-shared`)

The server runs the same game rules as the client. `src/types` and `src/data` are the shared layer: `server/scripts/sync-shared.mjs` copies them into `server/src/shared/` before every server build, lint, typecheck and test (the `pre*` npm scripts run it). Edit the rules in `src/`, never in the copy. In server code, import them through the `@/` aliases.

### Environment variables

| Variable             | Required                                     | Notes                                                                                                                                                                                    |
| -------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | yes                                          | Postgres connection string                                                                                                                                                               |
| `PUBLIC_BASE_URL`    | yes                                          | Used to build email links, for example `https://<service>.up.railway.app`                                                                                                                |
| `ALLOWED_ORIGINS`    | yes                                          | Comma-separated exact origins allowed by CORS                                                                                                                                            |
| `JWT_ACCESS_SECRET`  | yes                                          | At least 32 characters of random data. Generate one with `openssl rand -base64 48`. Never commit it. Changing it signs every access token out (refresh tokens still work)                |
| `RESEND_API_KEY`     | unless `NODE_ENV` is `development` or `test` | Without it (in those two modes) emails are logged to the console                                                                                                                         |
| `EMAIL_FROM`         | same as `RESEND_API_KEY`                     | For example `Gem Survivor <noreply@yourdomain>`                                                                                                                                          |
| `TRUST_PROXY`        | no                                           | Express `trust proxy` hop count, default `1` (Railway's proxy). A wrong value makes all players share one rate-limit bucket                                                              |
| `DEV_TOOLS`          | no                                           | `1` adds the `/dev/*` routes (grant, reset, debug items) and accepts dev runs. Allowed only when `NODE_ENV` is `development` or `test`; startup fails otherwise. Never set it on Railway |
| `ADMIN_ACCOUNT_IDS`  | no                                           | Comma-separated account ids (UUIDs) that may use the admin panel; empty or missing = no admins. Read at startup. Get an id with `SELECT id FROM accounts WHERE email = '…'`              |
| `RATE_LIMIT_PROFILE` | no                                           | `test` relaxes the auth rate limits (local E2E registers many accounts). Same `NODE_ENV` restriction as `DEV_TOOLS`                                                                      |
| `STARTER_WEAPONS`    | no                                           | `0` gives new accounts (and a dev reset) no starter weapons, so the E2E suite starts from an empty inventory. Default `1`. `0` has the same `NODE_ENV` restriction as `DEV_TOOLS`        |
| `PORT`               | no                                           | Default `3000`                                                                                                                                                                           |
| `NODE_ENV`           | no                                           | `development` locally, `test` in Vitest, `production` on Railway                                                                                                                         |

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

## Deployment

| Part                | Host    | Deploys from                                            |
| ------------------- | ------- | ------------------------------------------------------- |
| Client              | Netlify | `master`, at https://gem-survivor.netlify.app/          |
| Server and Postgres | Railway | Changes to `server/**`, `src/types/**` or `src/data/**` |
| Email               | Resend  | none                                                    |

This repository adds no deployments of its own; Netlify deploy previews and branch deploys are whatever the Netlify UI sets. The client's build settings are in `netlify.toml`, and the Node.js version is in `.nvmrc` (shared with CI).

### Railway root directory and watch paths

The Railway service uses the repository root as its root directory (leave Root Directory unset, or `/`), because the server build copies `src/types` and `src/data`. With a root directory of `server`, the build cannot see `../src` and `prebuild` fails with `sync-shared: missing /src/types`. When that happens Railway keeps the previous deployment running, so check the deployment status rather than relying on `/health`. Service settings: build command `npm --prefix server ci && npm --prefix server run build` (Railway has no separate install command), start command `npm --prefix server run start:prod`, watch paths `server/**`, `src/types/**` and `src/data/**` (a change to a shared rule redeploys the server). In the service's Variables tab, set `CYPRESS_INSTALL_BINARY=0` so Railway's own root install skips the Cypress download.

### First deploy (once, by hand)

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

## Art and licences

The code is under the [MIT License](LICENSE). The art is not: most of it comes from third-party packs (mainly CraftPix) under their own licences, plus a few generated images. Each art folder records its sources and licence in a `SOURCES.md`:

- [Heroes](src/assets/heroes/SOURCES.md)
- [Items](src/assets/items/SOURCES.md)
- [Skills](src/assets/skills/SOURCES.md)
- [Effects](src/assets/effects/SOURCES.md)
- [Card icons](src/assets/cardIcons/SOURCES.md)
- [Stages](src/assets/stages/SOURCES.md)
- [Guide (Pip)](src/assets/guide/SOURCES.md)

Before adding art, check its licence and add it to the folder's `SOURCES.md`.
