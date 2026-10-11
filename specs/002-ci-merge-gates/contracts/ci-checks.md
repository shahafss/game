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
| `e2e` | `e2e` | `npm run test:e2e:ci` | 15 |
| `ci-ok` | `ci-ok` | none. It fails unless every job in `needs` succeeded. | 5 |

- **Matrix**: the `checks` job has `strategy.fail-fast: false`, and its display name is the matrix entry's `name`. Static-check jobs set `CYPRESS_INSTALL_BINARY: 0`.
- **`ci-ok`**: `needs: [checks, e2e]`, `if: always()`, no `continue-on-error`. Its failing step has exactly the condition `contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') || contains(needs.*.result, 'skipped')` and runs `exit 1`; a final step echoes success.
- **`e2e` extra steps**:
  - cache `~/.cache/Cypress` (`actions/cache`), keyed on `runner.os` and `hashFiles('package-lock.json')`, placed after setup-node and before `npm ci`;
  - `npx cypress verify` before the suite;
  - on failure, upload `cypress/screenshots` as artifact `cypress-screenshots` with `retention-days: 7` and `if-no-files-found: ignore`.

## npm scripts (package.json)

| Script | Command |
| --- | --- |
| `typecheck:tests` | `tsc -p tests/tsconfig.json --noEmit` |
| `typecheck:cypress` | `tsc -p cypress/tsconfig.json --noEmit` |

Existing scripts `lint`, `build`, `test` and `test:e2e:ci` are unchanged.

## Netlify

- `netlify.toml`: `[build]` with `command = "npm run build"` and `publish = "dist"`. No `NODE_VERSION`, no redirects, no deploy contexts.
- `.nvmrc`: `22`.

## Merge rule (documented in README.md)

Merge into `dev` or `master` only when `ci-ok` is green. Not enforced by GitHub (private repository, user decision 2026-10-11). To enforce it later: a ruleset or branch protection on `dev` and `master` with "Require a pull request before merging", "Require status checks to pass" with the status check `ci-ok` (source: GitHub Actions), and "Require branches to be up to date before merging".
