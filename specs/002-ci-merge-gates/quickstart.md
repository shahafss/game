# Quickstart: validating CI and Merge Gates

Scenarios 1–2 can be run by the implementer locally. Scenarios 3–6 need pushes, pull requests and the Netlify UI, so the user runs them (agents do not change git state).

## Prerequisites

- Node.js 22 (`node -v`), dependencies installed (`npm ci`), Cypress binary installed (`npx cypress verify`).
- The branch `002-ci-merge-gates` pushed to GitHub (`shahafss/game`).

## Scenario 1: every check command passes locally (FR-006)

Run each command from [contracts/ci-checks.md](contracts/ci-checks.md) with a hard timeout:

```bash
npm run lint && npm run build && npm test && npm run typecheck:tests && npm run typecheck:cypress
```

```bash
npm run test:e2e:ci
```

Expected: all exit 0. `npm test` includes `tests/unit/ci/ciConfig.spec.ts`.

## Scenario 2: the contract test guards the contract (R9)

Temporarily rename the `lint` check in `.github/workflows/ci.yml` (for example to `eslint`) and run `npx vitest run tests/unit/ci/ciConfig.spec.ts`. Expected: it fails, naming the missing check. Restore the file. Repeat with `netlify.toml` `publish = "build"`, then restore.

## Scenario 3: a pull request runs every check (US1, SC-001, SC-004)

1. Open a pull request from `002-ci-merge-gates` into `dev`.
2. On the pull request's "Checks", see `lint`, `build`, `unit-tests`, `typecheck-tests`, `typecheck-cypress`, `e2e` and `ci-ok`. All should be green.
3. Note the total duration from the workflow run's summary. Expected: 15 minutes or less.
4. Push one more commit (for example a README typo fix) while the checks run. Expected: the older run is cancelled and a new one starts (FR-002).

If `e2e` fails because the game never boots (WebGL), report it: the R6 Chrome fallback becomes a follow-up fix task (as an npm script, so local and CI stay the same). If `e2e` fails intermittently, download `cypress-screenshots`, note the failing assertion and stop. Do not loosen thresholds (Constitution III); the remedy is your decision.

## Scenario 4: green three times in a row (SC-002)

On the pull request's workflow run, use "Re-run all jobs" on the same commit until it has 3 consecutive green runs. ("Run workflow" / `workflow_dispatch` appears only after `ci.yml` reaches `master`, the default branch.) Expected: 3 of 3 green. On an intermittent failure, follow the note in Scenario 3.

## Scenario 5: each kind of breakage is caught (US1-4, US2, SC-003)

On a throwaway branch off `002-ci-merge-gates`, open a pull request into `dev` for each of these, one at a time:

| Break | Failing checks must include |
| --- | --- |
| Add an unused variable in `src/` | `lint` (and `build`, since `noUnusedLocals` applies) |
| Assign a string to a `number` in `src/` | `build` |
| Change an expected value in a unit test | `unit-tests` |
| Add a type error in `tests/` | `typecheck-tests` |
| Add a type error in `cypress/` | `typecheck-cypress` |
| Change an E2E assertion so it fails | `e2e`, with the `cypress-screenshots` artifact downloadable from the run summary |

Each time, `ci-ok` is red and the pull request shows "Some checks were not successful". Close the pull requests and delete the branch afterwards.

## Scenario 6: Netlify reads the configuration from the repository (US3, SC-005)

1. Before merging into `master`, open Netlify → Project configuration → Build & deploy.
   - Confirm the UI build command is `npm run build` and the publish directory is `dist`. If not, report it before merging.
   - The live build already uses Node 22 (user, 2026-10-11), so `.nvmrc` changes nothing there.
   - Under Environment variables, check for `NODE_VERSION`. If it exists, remove it in the same sitting as the `dev` → `master` merge (`.nvmrc` is the single source), so no `master` deploy runs in between without a pinned version.
2. After `dev` is merged into `master`, open the production deploy log. Expected:
   - it mentions `netlify.toml`;
   - it reports Node.js v22 ("Now using node v22…");
   - the build succeeds.
3. Open https://gem-survivor.netlify.app/ on a phone or at a 390×844 viewport, pick a hero and start a run. Expected: the game works as before. Note that this first deploy also ships everything on `dev` that is not yet on `master` (feature 001 and earlier work), so a failure here is not necessarily caused by `netlify.toml`.
4. Confirm that merging into `dev` triggered no production deploy (FR-011).
