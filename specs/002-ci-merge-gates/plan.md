# Implementation Plan: CI and Merge Gates

**Branch**: `002-ci-merge-gates` | **Date**: 2026-10-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-ci-merge-gates/spec.md`

## Summary

Add one GitHub Actions workflow, `.github/workflows/ci.yml`, that runs on every pull request into `dev` or `master`. It runs five static checks as separate jobs from one matrix (`lint`, `build`, `unit-tests`, `typecheck-tests`, `typecheck-cypress`), one `e2e` job (the headless Cypress suite, with failure screenshots kept for 7 days), and one `ci-ok` job that fails whenever any other check failed. That gives every pull request one overall result plus a named result per check (FR-001 to FR-005, FR-009). Every job has a time limit, and a new push cancels the previous run of the same pull request.

The checks call the same npm scripts the developer runs locally. Two scripts are added for the extra type checks (FR-006). The Node.js major version is pinned once in `.nvmrc`, which both `actions/setup-node` and Netlify read. `netlify.toml` stores the production build command and output folder (FR-010). A Vitest contract test reads the workflow and Netlify files and fails if a check name, trigger, time limit or build setting drifts from [contracts/ci-checks.md](contracts/ci-checks.md). The merge rule is documented in `README.md`, with a pointer in `CLAUDE.md` (FR-008, FR-012). Nothing is enforced in GitHub, as the user decided (FR-009).

## Technical Context

**Language/Version**: YAML (GitHub Actions workflow), TOML (`netlify.toml`), TypeScript 6 for the contract test. Node.js 22 (pinned in `.nvmrc`, matching the developer's machine, v22.23.2).

**Primary Dependencies**: GitHub-hosted `ubuntu-latest` runners. Official actions at their current majors (verified 2026-10-11 against GitHub releases): `actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache@v6`, `actions/upload-artifact@v7`. Existing project tooling: ESLint, `vue-tsc`, Vite 8, Vitest 4, Cypress 15, `start-server-and-test`. One new dev dependency: `yaml` (^2.8.3, already resolved in the lockfile as an optional peer of `vite`) for the contract test (research R9).

**Storage**: N/A. The only stored output is the failure screenshot artifact (7 days).

**Testing**: Vitest contract test `tests/unit/ci/ciConfig.spec.ts` (test-first). Every check command is run locally before hand-off. The live behaviour (checks on a real pull request, a deliberately failing pull request, 3 consecutive green runs, the Netlify deploy) is verified by the user through [quickstart.md](quickstart.md), because agents do not push or open pull requests.

**Target Platform**: GitHub Actions (Linux runners) and Netlify's build image.

**Project Type**: Web game (single project). This feature only adds repository configuration and documentation.

**Performance Goals**: The full set of checks finishes in 15 minutes or less (SC-004). Expected about 4 to 6 minutes: the static checks run in parallel at about 1 to 2 minutes each, and E2E takes about 1 minute locally plus installs.

**Constraints**:
- No secrets, tokens or paid services (FR-007).
- Workflow permissions are read-only.
- The repository is private, so jobs use GitHub Free's 2,000 included minutes per month. One pull request costs about 10 to 15 billed minutes (7 jobs), which is ample for a solo project.
- No gameplay or `src/` change.

**Scale/Scope**: 1 workflow file, 7 jobs, 2 new npm scripts, 3 new config or doc files, 1 contract test.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Notes |
| --- | --- | --- |
| I. Bridge-Only Boundary | ✅ N/A | No `src/` change. |
| II. State Ownership & Save Integrity | ✅ N/A | No save or state change. The game stays fully offline-playable. |
| III. Test-First & Regression Safety | ✅ with note | The contract test is written first and must fail because the files are missing. The workflow's live behaviour cannot be exercised by a local test, so it is verified by the user's quickstart scenarios (see Complexity Tracking). No test is weakened or skipped. The verification gate stays `npm run lint && npm run build && npm test`, and CI runs exactly that plus the type checks and E2E. |
| IV. Strict TypeScript & House Style | ✅ | The contract test: no `any`, `import type`, no semicolons, English comments. |
| V. Mobile-First Performance | ✅ N/A | No runtime code. E2E keeps the 390×844 viewport from `cypress.config.ts`. |
| VI. Simplicity & Small Systems | ✅ with note | One workflow file. A matrix avoids repeating the setup steps five times. No composite actions, no third-party actions, no CI framework. New dependency `yaml` justified in Complexity Tracking. |
| Workflow & Quality Gates | ✅ | Agents do not change git state: the implementer writes files only. The user pushes, opens the pull requests and applies nothing in GitHub settings (no enforcement). |

**Post-design re-check (after Phase 1)**: unchanged, all gates pass.

## Project Structure

### Documentation (this feature)

```text
specs/002-ci-merge-gates/
├── plan.md              # This file
├── research.md          # Phase 0 decisions R1–R12
├── data-model.md        # The check catalogue and the build configuration
├── quickstart.md        # Validation scenarios for the user (live pull requests, Netlify deploy)
├── contracts/
│   └── ci-checks.md     # Check names, triggers, commands, time limits: the contract the docs and test enforce
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit-tasks)
```

### Source Code (repository root)

```text
.github/
└── workflows/
    └── ci.yml               # NEW: the CI workflow (matrix of static checks, e2e, ci-ok)
.nvmrc                       # NEW: Node.js major version (22), read by setup-node and Netlify
netlify.toml                 # NEW: build command + publish folder for the production site
package.json                 # EDIT: scripts typecheck:tests, typecheck:cypress; devDependency yaml
package-lock.json            # EDIT: yaml becomes a direct dev dependency
tests/unit/ci/
└── ciConfig.spec.ts         # NEW: contract test for ci.yml, .nvmrc and netlify.toml
README.md                    # EDIT: "Continuous integration" section (merge rule, check names, re-run, screenshots, enabling enforcement later)
CLAUDE.md                    # EDIT: commands list + pointer to the merge gate
```

**Structure Decision**: Single project. CI lives where GitHub requires it (`.github/workflows/`). The Netlify file lives at the repository root, where Netlify reads it. The contract test sits under `tests/unit/` so `npm test` and therefore CI run it.

## Complexity Tracking

| Item | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| Constitution III: the workflow's live behaviour has no automated test that fails first | GitHub Actions only runs on GitHub, after a push, and agents do not push. | Running the workflow locally (`act`, Docker) adds a heavy tool and does not reproduce GitHub's runners faithfully. Instead: (1) a contract test written first pins the parts that can drift silently (check names, triggers, time limits, commands, Node pin, Netlify settings); (2) the user runs [quickstart.md](quickstart.md), including a deliberately failing pull request per check kind (SC-003). |
| New dev dependency `yaml` | The contract test must read `ci.yml` structurally, to assert job names, matrix entries, triggers, `timeout-minutes` and `if: always()`. | Regex over the raw text is brittle and gives false passes. `yaml` 2.8.3 is already resolved in the lockfile (an optional peer of `vite`), so declaring it adds no new download; npm only drops the entry's `optional`/`peer` flags. |
| Static checks as one matrix job instead of five hand-written jobs | FR-003 needs one named status per check. The matrix produces five statuses from one definition. | Five copies of checkout, setup-node and `npm ci` invite drift. A composite action is an extra abstraction layer (Constitution VI). |
