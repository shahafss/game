# Research: CI and Merge Gates

All items below were open in the Technical Context and are now resolved. Facts about the repository were checked on 2026-10-11 on branch `002-ci-merge-gates`, which includes the merged feature 001.

## R1. Triggers

- **Decision**: `on: pull_request` with `branches: [dev, master]` (the base branch of the pull request), default activity types (opened, synchronize, reopened), plus `workflow_dispatch` for a manual run.
- **Rationale**: FR-001 asks for pull requests into `dev` and `master`. Default types cover "opened" and "new commit pushed" (FR-002). `workflow_dispatch` lets the developer run the checks on any branch without opening a pull request, but only once `ci.yml` exists on the default branch (`master`): GitHub offers "Run workflow" only for workflows on the default branch. Until then, SC-002 uses "Re-run all jobs" on the pull request's run.
- **Alternatives considered**:
  - Also `on: push` to `dev`/`master`: rejected. With no enforcement, pushes after a merge would only re-run checks the pull request already passed, doubling minutes on a private repository.
  - `pull_request_target`: rejected. It runs with write tokens and secrets, which FR-007 forbids and the feature does not need.

## R2. Job layout and check names

- **Decision**: three jobs in one workflow named `CI`:
  1. `checks`: a matrix over five entries, each with a `name` and an npm script. The job's display name is `${{ matrix.check.name }}`, so GitHub shows five checks named exactly `lint`, `build`, `unit-tests`, `typecheck-tests`, `typecheck-cypress`. `fail-fast: false`, so one failure does not cancel the others.
  2. `e2e`: the Cypress suite.
  3. `ci-ok`: `needs: [checks, e2e]`, `if: always()`. It fails unless every needed job's result is `success` (a failed, cancelled or skipped dependency fails it).
- **Rationale**: FR-003 needs one stable name per check. FR-009 needs one overall result, and `ci-ok` is it. `ci-ok` is also the single check to require if enforcement is turned on later. Requiring only `ci-ok` is robust to adding checks, because new checks join its `needs`.
- **Alternatives considered**:
  - One job with many steps: rejected. Steps do not report as separate checks (FR-003).
  - Relying only on GitHub's built-in combined status: rejected as the sole signal. It is not a named check that a rule could require.

## R3. Commands (local parity)

- **Decision**: each check runs one npm script:

| Check | Command |
| --- | --- |
| `lint` | `npm run lint` |
| `build` | `npm run build` (`vue-tsc -b && vite build`) |
| `unit-tests` | `npm test` |
| `typecheck-tests` | `npm run typecheck:tests` → `tsc -p tests/tsconfig.json --noEmit` (new script) |
| `typecheck-cypress` | `npm run typecheck:cypress` → `tsc -p cypress/tsconfig.json --noEmit` (new script) |
| `e2e` | `npm run test:e2e:ci` (`start-server-and-test dev http://localhost:5173 'cypress run'`) |

- **Rationale**: FR-006 says a local pass should predict a CI pass. The two `tsc` checks had no script, so the commands lived only in docs. Scripts make them one name in both places.
- **Alternatives considered**: inline commands in the YAML (rejected: they can drift from the docs and from `CLAUDE.md`).

## R4. Node.js version (single source)

- **Decision**: a new `.nvmrc` containing `22`. `actions/setup-node` reads it with `node-version-file: .nvmrc`. Netlify reads `.nvmrc` on its own. `netlify.toml` does **not** set `NODE_VERSION`.
- **Rationale**:
  - FR-006 wants the version in one place.
  - Netlify's docs say a `NODE_VERSION` environment variable, `.node-version` or `.nvmrc` overrides the UI version setting. They do not say how `NODE_VERSION` and `.nvmrc` rank against each other. So any `NODE_VERSION` environment variable left in the Netlify UI could silently win over `.nvmrc`. The quickstart asks the user to remove such a variable, if one exists, and to confirm "Now using node v22" in the next deploy log.
  - 22 is the developer's local major (v22.23.2), and it satisfies Vite 8's engine range. The user confirmed on 2026-10-11 that the live Netlify build already uses Node 22, so `.nvmrc` matches today's production build (FR-010); it is not an upgrade.
  - **E2E flakiness on CI**: decided by the user after the first real GitHub results (2026-10-11). Until then, nothing is loosened.
- **Alternatives considered**:
  - `NODE_VERSION` in `netlify.toml` plus `node-version: 22` in the workflow: rejected, two places that can drift.
  - The `engines` field in `package.json`: rejected, neither tool pins from it.

## R5. Dependency install and caching

- **Decision**: `actions/setup-node@v7` with `cache: npm`, then `npm ci`. In the `e2e` job, add `actions/cache@v6` for the Cypress binary (`~/.cache/Cypress`), keyed on the OS and the hash of `package-lock.json`. The static-check jobs set `CYPRESS_INSTALL_BINARY: 0`, so `npm ci` skips the binary download they do not need.
- **Rationale**: `npm ci` is reproducible from the lockfile. Skipping the Cypress binary saves time and minutes on five jobs. Caching it saves about 1 minute on `e2e`.
- **Alternatives considered**: `cypress-io/github-action` (rejected: it is a third-party action that hides the command, and FR-006 wants the local command).

## R6. E2E in a headless Linux runner

- **Decision**: run `npm run test:e2e:ci` on `ubuntu-latest` with Cypress's default headless Electron browser. Before it runs, `npx cypress verify` fails fast if the binary is broken.
- **Rationale**:
  - `cypress.config.ts` already sets the mobile viewport, `video: false` and `screenshotOnRunFailure: true`.
  - The game forces `Phaser.WEBGL` (`src/game/PhaserBridge.ts:89`). Headless Electron on GitHub's Linux runners provides WebGL through software rendering (SwiftShader), and Cypress's own CI runs WebGL apps this way.
  - **Risk (WebGL)**: if WebGL fails to start in CI, the first E2E run shows it at once (the lobby or the run never boots). The fallback is Chrome (preinstalled on `ubuntu-latest`). To keep FR-006's local parity, it would be applied as an npm script (for example `test:e2e:ci` gaining `--browser chrome` for everyone, or a new `test:e2e:ci:chrome` used by CI and documented for local runs), never as a CI-only inline flag. Applying it is a follow-up fix task after the user's first GitHub run.
  - **Risk (timing)**: the suite has frame- and time-based bounds (`MAX_PAUSED_DRIFT_MS = 34`, `MIN_TARGETING_ELAPSED_MS = 1900`, `cy.wait(PAUSED_REAL_TIME_MS)` in `special-cooldown.cy.ts`) that hold locally but may not on a 4-vCPU runner with software WebGL. Loosening them would weaken tests (Constitution III), so no tolerance or retry is added preemptively. If `e2e` is flaky on CI, the failing assertion and screenshots are collected and the remedy is decided by the user.
- **Alternatives considered**: running E2E against `vite preview` of the production build (rejected: the suite depends on the dev-only debug commands gated on `import.meta.env.DEV` from feature 001).

## R7. Time limits

- **Decision**: `timeout-minutes: 10` for each static check job, `15` for `e2e`, and `5` for `ci-ok`.
- **Rationale**: the edge case "hang" (Vite/Vitest occasionally hang at startup locally) must end as a failure instead of waiting for GitHub's 6-hour default. The longest path is `e2e` at about 3 to 5 minutes; 15 is the SC-004 ceiling. A timed-out job counts as failed, so `ci-ok` fails too.
- **Alternatives considered**: per-step `timeout-minutes` (rejected: the job-level limit covers every step and is simpler).

## R8. Concurrency and permissions

- **Decision**:
  - `concurrency: { group: ci-${{ github.event.pull_request.number || github.ref }}, cancel-in-progress: true }`.
  - `permissions: { contents: read }` at the workflow level.
- **Rationale**: FR-002 (a new push cancels the older run) and FR-007 (read-only; no deploy, no publish, no repository change).

## R9. Contract test

- **Decision**: `tests/unit/ci/ciConfig.spec.ts`, run by `npm test`. It parses `.github/workflows/ci.yml` with the `yaml` package and asserts the contract in [contracts/ci-checks.md](contracts/ci-checks.md):
  - triggers;
  - the exact check names and their commands;
  - `fail-fast: false`;
  - a `timeout-minutes` on every job;
  - `ci-ok` needs all other jobs and runs `if: always()`;
  - read-only permissions;
  - concurrency with cancel;
  - setup-node uses `.nvmrc`;
  - screenshot upload on failure with 7-day retention.

  It also reads `.nvmrc` (major `22`) and `netlify.toml` as text, asserting the build command `npm run build`, publish `dist`, and no `NODE_VERSION`. Finally, it asserts that every check command in the workflow is an existing script in `package.json`.
- **Rationale**: the spec's edge case says a renamed check silently breaks a required rule, and a drifting command breaks local parity. These are the parts that can regress without anyone noticing. The test is written first and fails because the files do not exist (Constitution III).
- **Alternatives considered**:
  - `actionlint` (rejected: a Go binary or Docker image, a new tool for a solo project; GitHub reports workflow syntax errors on the first run anyway).
  - A TOML parser for `netlify.toml` (rejected: two simple key/value lines are checked reliably as text).

## R10. Netlify build configuration

- **Decision**: `netlify.toml` at the repository root with only `[build] command = "npm run build"` and `publish = "dist"`. No redirects (the app has no client-side routing: no `vue-router` and no History API calls). No deploy contexts are changed.
- **Rationale**: FR-010 and FR-011. File settings override the UI for the keys they set, so the file declares only what is known to match today's production build. The user confirms the UI values before merging into `master` (quickstart Scenario 6).
- **Alternatives considered**: setting `[context.deploy-preview]` or branch-deploy rules to turn previews off (rejected: out of scope; previews are left as configured in the UI).

## R11. Failure screenshots

- **Decision**: in `e2e`, a step `if: failure()` uploads `cypress/screenshots` with `actions/upload-artifact@v7`, `retention-days: 7` and `if-no-files-found: ignore`, under the name `cypress-screenshots`.
- **Rationale**: FR-004. Uploading only on failure keeps successful runs clean.

## R12. Documentation

- **Decision**: add a "Continuous integration" section to `README.md` (currently only a title) covering:
  - the rule: merge into `dev`/`master` only when `ci-ok` is green;
  - the six check names plus `ci-ok`, and the local command for each;
  - how to re-run a failed job;
  - where the screenshot artifact is;
  - why enforcement is off, and the settings to enable it later: a ruleset or branch protection on `dev` and `master` requiring a pull request and the status check `ci-ok` (from GitHub Actions), with the branch up to date.

  `CLAUDE.md` gets the two new scripts in "Commands" and one line pointing to the README section.
- **Rationale**: FR-008, FR-012, SC-006. The README is where a contributor looks first. A separate `docs/` folder would be a new layer for one page.

## R13. Game clock speed on CI runners (after the first CI run, 2026-10-11)

- **Finding**: on the first pull request run, every check passed except `e2e`, which failed 3 tests in `special-cooldown.cy.ts`. All three wait for a span of game time against a wall-clock timeout: the 3 s heartbeat timer (`cy.waitForHeartbeat`, 10 s) and the 2 s Void Blink window (15 s). The other 13 tests wait only for instant events or short spans of game time. The likely cause is a very low frame rate on GitHub's GPU-less runner (software WebGL, plus the dev server and `vite-plugin-checker`), with Phaser capping the game time a single frame can advance, so game time falls far behind wall time (estimated under about 13% of real speed). This is inferred, not yet measured.
- **Decision (user, 2026-10-11)**: measure first, then reduce load.
  1. **Diagnostic**: a new E2E spec `cypress/e2e/ci-game-clock.cy.ts` starts a run, waits for 7 `run:combat-stats` events (emitted every 500 ms of game time, `RunScene.ts:692-696`, carrying `game.loop.actualFps`) and prints one line to the terminal log: the game-time/wall-time ratio over 3 s of game time and the min/avg/max FPS. Printing uses a `log` task in `cypress.config.ts` (`setupNodeEvents`), so the line appears in the GitHub job log. It waits only on bridge events (no `cy.wait`), runs locally too (for a baseline), and stays as a permanent CI health signal.
  2. **Load reduction**: after the measurement, turn off `vite-plugin-checker` for the E2E dev server (lint and type errors are already separate CI checks), keeping local and CI identical through the npm script, and possibly try Chrome. Defined as tasks once the numbers are in.
- **Rejected for now**: longer wall-clock timeouts (slower CI, breaks again on slower runners), a dev-only game-time fast-forward command (E2E would no longer test real timing), paid larger runners (still no GPU).
- **Outcome (user, 2026-10-11)**: the second CI run passed every check, including `e2e`, and the `[game-clock]` line did not show in the job log. The user decided to treat the first failures as flaky and remove the diagnostic (Phase 8). The load-reduction step is not taken. If `e2e` fails again on CI, revisit this item.
