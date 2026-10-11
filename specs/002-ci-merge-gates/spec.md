# Feature Specification: CI and Merge Gates

**Feature Branch**: `002-ci-merge-gates`

**Created**: 2026-10-11

**Status**: Approved (2026-10-11)

## Clarifications

### Session 2026-10-11

- Q: How should merges be enforced on the private repository? → A: No enforcement. The repository stays private; the checks report on every pull request and the developer merges only green pull requests by discipline (FR-008, FR-009, US2).
- Q: Which Node.js version does the live Netlify build use? → A: Node 22, the same as the developer's machine (FR-006, FR-010).
- Q: What remedy is allowed if the E2E suite is timing-flaky on GitHub's runners (SC-002)? → A: Decided after the first real CI results; nothing is loosened in advance.
- Q: (First CI run, 2026-10-11) `e2e` failed 3 tests that wait for seconds of game time (the 3 s heartbeat, the 2 s Void Blink window); the game clock appears to run far slower than real time on the GPU-less runner. What now? → A: First measure the game clock speed and frame rate on CI (diagnostic), then reduce the CI load (turn off Vite's background checker during E2E, possibly try Chrome). Longer timeouts, a time fast-forward command or paid runners are not chosen for now (research R13).
- Q: (Second CI run, 2026-10-11) All checks passed, including `e2e`, and the `[game-clock]` line did not appear in the job log. What now? → A: Treat the first run's 3 failures as flaky and remove the diagnostic (`ci-game-clock.cy.ts` and the `log` task). No load reduction for now; revisit only if `e2e` fails again (research R13).

**Input**: User description: "CI and merge gates for Gem Survivor. Add a GitHub Actions workflow that runs on every pull request into `dev` and into `master`: lint, build (vue-tsc + vite build), unit tests (Vitest), the two extra type checks (`tsc -p cypress/tsconfig.json`, `tsc -p tests/tsconfig.json`) and the Cypress E2E suite headless. A pull request may only be merged when all of these pass (the required-check branch rule on `dev` and `master` is a GitHub repository setting the user applies; the feature documents exactly which checks to require). Deployment stays with Netlify's Git integration: `master` is the production branch and the only branch that goes live (https://gem-survivor.netlify.app/); `dev` is not deployed. Move the Netlify build configuration into the repo as `netlify.toml` (build command, publish directory `dist`, Node version) so it is versioned and reviewed like code, matching the settings currently in the Netlify UI. Out of scope: deploying `dev`, deploy previews, mobile builds (M17), any gameplay change."

## Context

Today nothing checks a change before it reaches players. The repository has no automated checks on pull requests, and Netlify builds and publishes every push to `master` to https://gem-survivor.netlify.app/. A broken commit on `master` therefore goes live. The project's quality gate (lint, build, unit tests, two extra type checks, the end-to-end suite) exists but runs only on the developer's machine, when they remember to run it.

The branch flow is: work happens on feature branches, which are merged into `dev` by pull request; `dev` is merged into `master` by pull request; `master` is the only branch that is deployed.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every pull request is checked automatically (Priority: P1)

As the developer, when I open or update a pull request into `dev` or `master`, the full quality gate runs on its own and the pull request shows whether each check passed, so I learn about a broken change before it is merged instead of after it is live.

**Why this priority**: Without automatic checks there is nothing for a merge rule to require. This story alone already gives visible pass/fail on every pull request.

**Independent Test**: Open a pull request into `dev` with a harmless change and see every check run and pass. Open one with a deliberate lint error, a failing unit test, or a failing end-to-end test, and see the matching check fail with a readable reason.

**Acceptance Scenarios**:

1. **Given** a pull request into `dev`, **When** it is opened, **Then** lint, build, unit tests, both extra type checks and the end-to-end suite run against the pull request's code, and each result is shown on the pull request.
2. **Given** a pull request into `master`, **When** it is opened, **Then** the same checks run and are shown.
3. **Given** an open pull request, **When** a new commit is pushed to it, **Then** the checks run again for the new commit, and any still-running checks for the older commit are cancelled.
4. **Given** a pull request whose code has a lint error, a type error, a build error, a failing unit test or a failing end-to-end test, **When** the checks finish, **Then** the matching check is reported as failed, and its log names the failing file or test.
5. **Given** an end-to-end test failed, **When** the developer opens the failed check, **Then** the failure screenshots from that run can be downloaded.
6. **Given** a pull request into any other branch (for example a feature branch into another feature branch), **When** it is opened, **Then** no checks are required by this feature (they may still run).

---

### User Story 2 - The merge gate is a documented rule, ready to enforce later (Priority: P1)

As the developer, I want a clear, documented rule that a pull request into `dev` or `master` is merged only when every check is green, and I want each pull request to show one overall result I can read at a glance. GitHub will not block the merge button on this private repository (user decision 2026-10-11: keep it private, no enforcement), so the gate is followed by discipline. If the repository later becomes public or moves to a plan that enforces rules, the documentation already says exactly what to require.

**Why this priority**: This is the gate the user asked for, within the limits of the private repository. Without one clear overall result and a written rule, a red pull request is easy to merge by mistake.

**Independent Test**: Open a pull request into `dev` that fails one check and confirm the pull request clearly shows it as failing (overall and for that check). Read the documentation and confirm it states the rule, lists the check names, and describes how to turn on enforcement later.

**Acceptance Scenarios**:

1. **Given** a pull request into `dev` or `master`, **When** any check fails, **Then** the pull request shows a failed overall status and the failed check by name, so the problem is visible before merging.
2. **Given** every check passed, **When** the developer looks at the pull request, **Then** it shows a passed overall status.
3. **Given** the repository documentation, **When** the developer reads it, **Then** it states the rule (merge into `dev` or `master` only when every check is green), lists the exact check names, and describes the settings to require them if enforcement becomes available.

---

### User Story 3 - The Netlify build configuration lives in the repository (Priority: P2)

As the developer, I want the production build settings (build command, output folder, runtime version) stored in the repository, so a change to how the game is built is reviewed and checked like any code change, and the production build uses the same runtime version as the checks.

**Why this priority**: Deployment already works. This story makes it reproducible and reviewable, but the game ships without it.

**Independent Test**: After merging into `master`, the Netlify deploy log shows it read the configuration from the repository, and https://gem-survivor.netlify.app/ loads and starts a run as before.

**Acceptance Scenarios**:

1. **Given** the configuration file is merged into `master`, **When** Netlify builds `master`, **Then** it uses the repository's build command, output folder and runtime version, and the live game works as before.
2. **Given** the configuration, **When** the runtime version is compared, **Then** the checks and the production build use the same major runtime version.
3. **Given** `dev` is pushed or merged, **When** Netlify reacts, **Then** `dev` is not published to any public address (no change from today).

---

### Edge Cases

- **Flaky end-to-end test**: the end-to-end suite is timing-sensitive (FR-020 in feature 001). A check that fails intermittently blocks merges. The gate must be reliable enough to pass repeatedly on unchanged code (SC-002), and a failed run can be re-run without a new commit.
- **Slow first start of the dev server or the browser**: the CI machine may be slower than the developer's machine. Start-up waits must tolerate it rather than fail.
- **Hang**: Vite and Vitest occasionally hang at startup on the developer's machine. A hung check must end with a failure after a time limit instead of blocking the pull request forever.
- **Pull request from `dev` into `master` with no code difference from an already-checked commit**: the checks still run and are required. No special case.
- **The required-check names change later**: renaming a check silently breaks the merge rule (the old required name never reports). Check names are part of the documented contract and change only together with the documentation.
- **No enforcement**: GitHub does not block merges on this private repository (FR-009), so a red pull request can still be merged by mistake. The gate relies on the clear overall status (US2) and the written rule.
- **Netlify settings in the web UI differ from the file**: the file overrides the UI for the settings it declares, so the file must match the current working production build, or the first deploy after merging may break.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every pull request whose target is `dev` or `master` MUST automatically run these checks against the pull request's code: lint, build (type check and production bundle), unit tests, the end-to-end test type check, the unit test type check, and the full end-to-end suite in a headless browser at the project's mobile viewport.
- **FR-002**: The checks MUST run again for every new commit pushed to an open pull request, and runs for superseded commits of the same pull request MUST be cancelled.
- **FR-003**: Each check MUST report its own pass/fail status on the pull request under a stable, documented name, so a merge rule can require it.
- **FR-004**: A failing check MUST show in its log which command failed and why. When the end-to-end suite fails, the failure screenshots MUST be kept as a downloadable result of that run for at least 7 days.
- **FR-005**: Every check MUST end within a time limit (a hung step counts as a failure). The full set of checks for one pull request MUST finish within 15 minutes.
- **FR-006**: The checks MUST use the same commands the developer runs locally (the verification command in `CLAUDE.md`, the two type checks, and the headless end-to-end command), so a local pass predicts a CI pass. The runtime version MUST be pinned in one place in the repository and used by both the checks and the production build.
- **FR-007**: The checks MUST NOT need any secret, account token or paid service. They MUST NOT deploy anything, publish anything, or change the repository.
- **FR-008**: The repository MUST contain documentation of the merge gate:
  - the rule: merge into `dev` or `master` only when every check is green;
  - the exact check names;
  - why enforcement is off (private repository, user decision 2026-10-11), and the settings to require those checks on `dev` and `master` if the repository becomes public or moves to a plan that enforces rules;
  - how to re-run a failed check, and where to download failure screenshots.
- **FR-009**: Each pull request into `dev` or `master` MUST show one overall pass/fail result that is failed whenever any FR-001 check fails, in addition to the per-check results. The merge rule is not enforced by GitHub: the repository stays private and GitHub does not enforce merge rules on it for the account's plan (user decision 2026-10-11). Making the repository public or changing the account plan is out of scope.
- **FR-010**: The production build configuration (build command, output folder `dist`, runtime version) MUST be stored in the repository and MUST match the settings that build the live site today, so the first deploy that reads it produces the same game.
- **FR-011**: Deployment MUST stay unchanged in behaviour: only `master` is published, to https://gem-survivor.netlify.app/; `dev` and pull requests are not published by anything this feature adds.
- **FR-012**: The developer's own guide (`CLAUDE.md`) MUST mention that pull requests into `dev` and `master` are gated by these checks and point to the merge-gate documentation.

### Key Entities

- **Check**: one named pass/fail status on a pull request (for example "lint"). Its name is part of the contract with the merge rule.
- **Merge rule**: "merge into `dev` or `master` only when every check is green". Followed by discipline today; it could become a GitHub setting listing the required checks if enforcement becomes available.
- **Build configuration**: the build command, output folder and runtime version Netlify uses for the production site.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of pull requests into `dev` and `master` opened after this feature show a pass/fail result for every check listed in FR-001, with no manual step.
- **SC-002**: On unchanged code, the full set of checks passes 3 of 3 consecutive runs (no flaky failures).
- **SC-003**: A deliberately broken change of each kind (lint error, type error, failing unit test, failing end-to-end test) is reported as failed by the matching check, and the pull request's overall status is failed.
- **SC-004**: The full set of checks for one pull request finishes in 15 minutes or less.
- **SC-005**: After the build configuration is merged into `master`, the next production deploy succeeds, and the live game loads and starts a run as before.
- **SC-006**: From the repository documentation alone, the developer can find the merge rule, the check names, how to re-run a failed check and where the failure screenshots are, each in under 2 minutes.

## Assumptions

- The repository is hosted on GitHub at `shahafss/game` and stays private (unauthenticated API access returns "not found"). Merge rules are not enforced on it (user decision 2026-10-11).
- The branch flow is feature branch → `dev` → `master`, all by pull request; `master` is the production branch.
- Netlify is connected to the repository through its Git integration and publishes only `master`. Its current web UI settings are the standard ones for this project (build command `npm run build`, output folder `dist`). The user confirms them against the Netlify UI before the configuration file is merged.
- The runtime version is the developer's current major Node.js version (22).
- The app has no client-side URL routing, so the production site needs no redirect rules.
- The checks run on GitHub's standard hosted runners. Their free minutes are enough for this solo project's pull request volume.
- Netlify deploy previews and branch deploys, if enabled in the Netlify UI today, are left as they are. Changing them is out of scope.
- Out of scope: enforcing the merge rule in GitHub, making the repository public, deploying `dev`, deploy previews, mobile builds (M17), gameplay changes, release automation, dependency update bots, code coverage gates.
