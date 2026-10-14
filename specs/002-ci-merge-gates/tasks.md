---
description: "Task list for 002-ci-merge-gates"
---

# Tasks: CI and Merge Gates

**Input**: Design documents from `specs/002-ci-merge-gates/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/ci-checks.md](contracts/ci-checks.md), [quickstart.md](quickstart.md)

**Tests**: Required (Constitution III). The contract test `tests/unit/ci/ciConfig.spec.ts` grows one `describe` block per user story. Each block is written and run, and seen failing for the right reason, before the files it checks are created. The workflow's live behaviour on GitHub is verified by the user through quickstart Scenarios 3–6 (plan Complexity Tracking). Agents do not push, open pull requests or change git state.

**Contract**: [contracts/ci-checks.md](contracts/ci-checks.md) is the single source for check names, commands, triggers and time limits. Tasks quote it; when in doubt, the contract wins.

**Verification command** (from `CLAUDE.md`): `npm run lint && npm run build && npm test`. Tasks that add scripts must also run those scripts.

**Hard timeouts**: wrap every long command in `perl -e 'alarm N; exec @ARGV' sh -c "..."` (macOS has no `timeout`). Vite and Vitest occasionally hang at startup on this machine; retry once on a timeout. Flakiness loops run at most 5 times, on a single spec file.

**Action versions** (verified 2026-10-11 against GitHub releases, research R5): `actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache@v6`, `actions/upload-artifact@v7`. No third-party actions.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: The user story the task belongs to (US1–US3 from spec.md)

---

## Phase 1: Setup

**Purpose**: The one dependency the contract test needs.

- [X] T001 Add `yaml` as a direct dev dependency at `^2.8.3` (the version already resolved in `package-lock.json` as an optional peer of `vite`; cosmiconfig keeps its own nested `yaml@1.x`, which must stay untouched) with `npm install -D yaml@^2.8.3`. Confirm the only lockfile changes are the root package's `devDependencies` entry and the flags on the `node_modules/yaml` entry (`optional`/`peer` dropped); its `version`, `resolved` and `integrity` are unchanged (no new download). The verification command must still pass. Files: `package.json`, `package-lock.json` (research R9, plan Complexity Tracking).

---

## Phase 2: Foundational

None. Each user story adds its own contract-test block and files.

---

## Phase 3: User Story 1 – Every pull request is checked automatically (Priority: P1) 🎯 MVP

**Goal**: A workflow that runs the six checks on every pull request into `dev` or `master`, each under its own stable name, with time limits, cancellation of superseded runs and failure screenshots.

**Independent Test**: The US1 block of `ciConfig.spec.ts` passes. Every check command passes locally (quickstart Scenario 1). On GitHub: quickstart Scenario 3.

### Tests for User Story 1

- [X] T002 [US1] Create `tests/unit/ci/ciConfig.spec.ts` with `describe("CI workflow (US1)")`.
  - **Setup**: read files relative to the repository root with `node:fs` and `node:path` (`fileURLToPath(new URL("../../..", import.meta.url))` or `process.cwd()`). Parse `.github/workflows/ci.yml` with `parse` from `yaml`. Declare a small local interface for the parts of the workflow the test reads. No `any`; narrow `unknown` with type guards where needed.
  - **Assert, quoting [contracts/ci-checks.md](contracts/ci-checks.md)**:
    - (a) `name` is `CI`. `on` has exactly `pull_request` (with `branches` equal to `["dev", "master"]` and no `types`) and `workflow_dispatch`.
    - (b) `permissions` is exactly `{ contents: "read" }`. `concurrency.group` is `ci-${{ github.event.pull_request.number || github.ref }}` and `cancel-in-progress` is `true`. The raw workflow text contains no `secrets.` (FR-007).
    - (c) Job `checks`:
      - `runs-on: ubuntu-latest`, `timeout-minutes: 10`, `name: ${{ matrix.check.name }}`;
      - `strategy.fail-fast` is `false`, and `env.CYPRESS_INSTALL_BINARY` is `0` (number or string);
      - `strategy.matrix.check` is exactly, in order: `lint` → `npm run lint`, `build` → `npm run build`, `unit-tests` → `npm test`, `typecheck-tests` → `npm run typecheck:tests`, `typecheck-cypress` → `npm run typecheck:cypress` (entries `{ name, command }`).
    - (d) Job `e2e`:
      - `runs-on: ubuntu-latest`, `timeout-minutes: 15`, and its display name is `e2e` (`name` absent or equal to `e2e`; added after the B1 review);
      - a step `uses: actions/cache@v6` whose `path` includes `~/.cache/Cypress` and whose `key` contains `runner.os` and `hashFiles('package-lock.json')`, placed after the setup-node step and before the `npm ci` step;
      - a step running `npx cypress verify`, then a step running `npm run test:e2e:ci`;
      - a step with `if: failure()` using `actions/upload-artifact@v7` with `name: cypress-screenshots`, `path: cypress/screenshots`, `retention-days: 7`, `if-no-files-found: ignore`, placed after the `npm run test:e2e:ci` step (added after the B1 review).
    - (e) Both `checks` and `e2e` contain, in this relative order (not necessarily adjacent), `actions/checkout@v7`, `actions/setup-node@v7` with `node-version-file: .nvmrc` and `cache: npm`, and a step running `npm ci`. The `checks` job's last step runs `${{ matrix.check.command }}`.
    - (f) Every command in the matrix and the e2e command, with `npm run ` / `npm ` stripped, is a key of `package.json` `scripts` (`test` for `npm test`).
    - (g) `.nvmrc` exists and its trimmed content is `22`.
  - Run it and confirm it fails because `.github/workflows/ci.yml` does not exist. Paste the error. Run `npx tsc -p tests/tsconfig.json --noEmit` on it.

### Implementation for User Story 1

- [X] T003 [P] [US1] In `package.json` `scripts`, add `"typecheck:tests": "tsc -p tests/tsconfig.json --noEmit"` and `"typecheck:cypress": "tsc -p cypress/tsconfig.json --noEmit"`, after `test:coverage`. Run both, and confirm they exit 0 (research R3). Change no other script.
- [X] T004 [P] [US1] Create `.nvmrc` containing `22` and a trailing newline (research R4).
- [X] T005 [US1] Create `.github/workflows/ci.yml` exactly per [contracts/ci-checks.md](contracts/ci-checks.md) and research R1–R3, R5–R8, R11, with only the `checks` and `e2e` jobs (`ci-ok` comes in T008). Depends on T003, T004.
  - Add short English comments: one at the top (purpose, the link to `README.md#continuous-integration`, "check names are a contract: see tests/unit/ci/ciConfig.spec.ts"), and one at the R6 WebGL note in `e2e`.
  - The `e2e` job runs `npm run test:e2e:ci` with no extra flags (the R6 `--browser chrome` fallback is applied only if the user's first GitHub run shows WebGL failing).
  - T002 must pass.
  - Then run quickstart Scenario 1 locally: the five static commands, then `npm run test:e2e:ci` once. Stop any dev server you start, and delete any `cypress/screenshots` produced.

**Checkpoint**: the verification command passes, the US1 block passes, and every check command exits 0 locally.

---

## Phase 4: User Story 2 – The merge gate is a documented rule, ready to enforce later (Priority: P1)

**Goal**: One overall result per pull request (`ci-ok`), and documentation of the rule, the check names, re-runs, screenshots, and how to enforce it later.

**Independent Test**: The US2 block passes. The README section answers each SC-006 question.

### Tests for User Story 2

- [X] T006 [US2] Add `describe("Overall result and documentation (US2)")` to `tests/unit/ci/ciConfig.spec.ts`:
  - (a) Job `ci-ok`:
    - `runs-on: ubuntu-latest`, `timeout-minutes: 5`, `needs` equal to `["checks", "e2e"]`, and `if` equal to `always()` (with or without the `${{ }}` wrapper);
    - one step whose `if` contains `contains(needs.*.result, 'failure')`, `contains(needs.*.result, 'cancelled')` and `contains(needs.*.result, 'skipped')`, and whose `run` is `exit 1`.
  - (b) The set of jobs is exactly `checks`, `e2e`, `ci-ok`.
  - (c) `README.md` contains the heading `## Continuous integration`. Inside that section, up to the next `## ` heading, it contains:
    - every check name from the contract (`lint`, `build`, `unit-tests`, `typecheck-tests`, `typecheck-cypress`, `e2e`, `ci-ok`);
    - the local command for each check except `ci-ok`;
    - the artifact name `cypress-screenshots`;
    - the phrase `Re-run`;
    - the phrase `Require status checks to pass`.
  - (d) `CLAUDE.md` contains `npm run typecheck:tests`, `npm run typecheck:cypress` and `README.md#continuous-integration`.
  - Run it and confirm (a)–(d) fail for the right reason (no `ci-ok` job; no README section; no CLAUDE.md lines).

### Implementation for User Story 2

- [X] T007 [P] [US2] In `README.md`, add a `## Continuous integration` section after the title, per research R12 and [contracts/ci-checks.md](contracts/ci-checks.md) "Merge rule". Keep it short and scannable:
  - the rule (merge into `dev` or `master` only when `ci-ok` is green);
  - a table of the seven checks with what each runs and the local command;
  - how to run everything locally before pushing;
  - how to re-run a failed job ("Re-run failed jobs" on the run page);
  - where to download `cypress-screenshots` (the run summary's Artifacts, kept 7 days);
  - why it is not enforced (private repository, user decision 2026-10-11) and the exact settings to enforce it later: a ruleset or branch protection on `dev` and `master` with "Require a pull request before merging", "Require status checks to pass" with `ci-ok` (source: GitHub Actions), and "Require branches to be up to date before merging";
  - a note that check names are a contract (changing one means updating `ci.yml`, this section and `tests/unit/ci/ciConfig.spec.ts` together);
  - deployment: only `master` is published by Netlify to https://gem-survivor.netlify.app/, the build settings are in `netlify.toml`, and the Node version is in `.nvmrc`.
- [X] T008 [US2] Add the `ci-ok` job to `.github/workflows/ci.yml` per the contract: `needs: [checks, e2e]`, `if: always()`, `timeout-minutes: 5`, a failing step as in T006(a), and a final step that echoes success. Depends on T005.
- [X] T009 [P] [US2] In `CLAUDE.md` "Commands", add `npm run typecheck:tests` and `npm run typecheck:cypress` (replacing any spelled-out `tsc -p …` forms), and add one line: "Pull requests into `dev` and `master` run CI (lint, build, unit tests, both type checks, E2E); merge only when `ci-ok` is green. See README.md#continuous-integration." (FR-012). Change nothing else.
- T006 must pass after T007–T009.

**Checkpoint**: the verification command passes and the US1 and US2 blocks pass.

---

## Phase 5: User Story 3 – The Netlify build configuration lives in the repository (Priority: P2)

**Goal**: `netlify.toml` holds the production build command and publish folder. `.nvmrc` (from T004) holds the Node version for Netlify and CI.

**Independent Test**: The US3 block passes. On Netlify: quickstart Scenario 6 (user).

### Tests for User Story 3

- [X] T010 [US3] Add `describe("Netlify build configuration (US3)")` to `tests/unit/ci/ciConfig.spec.ts`. Read `netlify.toml` as text (no TOML parser, research R9) and assert:
  - (a) it has a `[build]` table with `command = "npm run build"` and `publish = "dist"`;
  - (b) it does not contain `NODE_VERSION`, `[[redirects]]` or `[context.` (R4, R10);
  - (c) `.nvmrc` is `22` (already covered in US1 (g); reference it, do not duplicate).

  Run it and confirm (a) fails because `netlify.toml` does not exist.

### Implementation for User Story 3

- [X] T011 [US3] Create `netlify.toml` at the repository root with only a `[build]` table: `command = "npm run build"` and `publish = "dist"`. Add short comments saying:
  - the Node.js version comes from `.nvmrc`;
  - the production branch (`master`) and deploy contexts are set in the Netlify UI and are intentionally not overridden here;
  - this file overrides the UI for the keys it sets.

  T010 must pass.

**Checkpoint**: the verification command passes and all three blocks pass.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T012 Run the final local checks and report the results:
  - (1) the verification command;
  - (2) quickstart Scenario 1 in full, including `npm run test:e2e:ci` once;
  - (3) quickstart Scenario 2: copy `.github/workflows/ci.yml` and `netlify.toml` to the scratchpad first (they are untracked, so `git diff` cannot show changes). Rename the `lint` check to `eslint` and confirm the contract test fails naming it, then restore; set `publish = "build"` in `netlify.toml` and confirm it fails, then restore. Confirm with `cmp` against the copies that both files are byte-identical to their state before this step.
  - Also run `npx tsc -p tests/tsconfig.json --noEmit`.
  - Leave no background processes and no `cypress/screenshots`.
  - Report anything the user must do in quickstart Scenarios 3–6 (push the branch, open the PR into `dev`, re-runs, broken-PR checks, Netlify UI check before merging into `master`).
  - Do not change any E2E threshold, wait or test to make CI pass (Constitution III). If `e2e` fails on CI, the user collects the failing assertion and the `cypress-screenshots` artifact and reports it; the remedy is a user decision.

---

## Dependencies & Execution Order

- **Setup (T001)** → blocks everything (the contract test imports `yaml`).
- **US1 (T002 → T003, T004 → T005)**: T002 is written and seen failing first. T003 and T004 can run in parallel. T005 needs both.
- **US2 (T006 → T007, T008, T009)**: needs US1's `ci.yml` (T008 edits it). T007 and T009 are different files and can run in parallel with each other and with T008.
- **US3 (T010 → T011)**: needs only T001 and T004. It can run after US1, in parallel with US2 in principle, but T010 edits the same spec file as T006, so run it after US2 to avoid conflicts.
- **Polish (T012)**: after all stories.

## Parallel Example

```text
US1: T003 (package.json scripts) and T004 (.nvmrc) together, after T002 is seen failing.
US2: T007 (README.md) and T009 (CLAUDE.md) together, after T006 is seen failing; T008 (ci.yml) alongside.
```

## Implementation Strategy

- **MVP**: Setup + US1. Every pull request into `dev`/`master` shows the six checks. That alone catches broken changes.
- **Next**: US2 adds the single overall result `ci-ok` and the written rule. US3 versions the Netlify build.
- **User validation** (not agent tasks): quickstart Scenarios 3–6 on GitHub and Netlify after the user pushes the branch.

---

## Phase 7: CI game clock diagnostic (after the first CI run, added 2026-10-11)

**Purpose**: The first PR run failed 3 `special-cooldown.cy.ts` tests that wait for seconds of game time. Measure how fast the game clock and frame rate run on GitHub's runner before changing anything (research R13, user decision 2026-10-11). This is instrumentation only: no game code, no existing test and no threshold changes.

- [X] T013 [US1] In `cypress.config.ts`, add `setupNodeEvents(on)` under `e2e` that registers a task `log(message: string)`, which prints the message with `console.log` and returns `null`. Change nothing else in the config. `npm run typecheck:cypress` must pass.
- [X] T014 [US1] Create `cypress/e2e/ci-game-clock.cy.ts` (depends on T013), following the anti-flake rules in `cypress/support/commands.ts` (listener registered before the action, no `cy.*` inside a Promise executor or bridge callback, no numeric `cy.wait`).
  - `beforeEach`: `cy.clearLocalStorage()`, `cy.visit("/")`, wait for `[data-testid="home-root"]` to be visible (as in `special-cooldown.cy.ts`).
  - One test, "measures the game clock speed against wall time (diagnostic)":
    - `cy.startRun()`;
    - in `cy.window().then`, register a `run:combat-stats` listener via `getBridge(win)` that records `{ wallMs: Date.now(), fps }` per event and resolves a promise once 7 samples are collected (then unsubscribes);
    - `cy.wrap(promise, { timeout: 120000 })`.
  - From the samples, compute:
    - `gameMs = 6 * 500` (6 intervals of `COMBAT_STATS_EMIT_INTERVAL_MS`; name it in a constant with a comment pointing at `RunScene.ts`);
    - `wallMs = last.wallMs - first.wallMs`;
    - `speed = gameMs / wallMs`;
    - FPS min, average and max.
  - Print one line with `cy.task("log", …)` and also `cy.log`, in this format: `[game-clock] speed=0.42 (3000 ms game in 7143 ms wall) fps min=3 avg=5.1 max=9`.
  - The only assertions: 7 samples arrived, and `wallMs > 0`. No speed threshold (it is a diagnostic).
  - English comments explaining why the spec exists (research R13).
- [X] T015 Run locally:
  - (1) `npx cypress run --spec cypress/e2e/ci-game-clock.cy.ts` with a dev server running, or the full `npm run test:e2e:ci` once. Report the local `[game-clock]` line as the baseline.
  - (2) The verification command, `npm run typecheck:cypress`, and `npx vitest run tests/unit/ci`. The contract test must still pass unchanged: `test:e2e:ci` and the workflow are unchanged.
  - Leave no background processes and no `cypress/screenshots`.
  - Do not change any existing test or timeout.

**Checkpoint**: the user pushes. The `e2e` job log on GitHub shows the `[game-clock]` line, which decides Phase 8 (load reduction).

---

## Phase 8: Remove the CI game clock diagnostic (user decision, 2026-10-11)

**Purpose**: The second CI run passed every check, and the diagnostic line did not appear in the job log. The user treats the first failures as flaky and asked to remove everything Phase 7 added.

- [X] T016 Remove the Phase 7 diagnostic:
  - delete `cypress/e2e/ci-game-clock.cy.ts`;
  - restore `cypress.config.ts` to its state before T013, by removing the `setupNodeEvents` block and the `log` task (`git diff cypress.config.ts` must show no changes afterwards).
  
  Then run `npm run typecheck:cypress`, the verification command, and `npx vitest run tests/unit/ci`. No E2E run is needed, since nothing it uses changed apart from the removed spec. Change nothing else.
