# game

## Continuous integration

Every pull request into `dev` or `master` runs the quality checks on GitHub Actions (`.github/workflows/ci.yml`).

**The rule: merge into `dev` or `master` only when `ci-ok` is green.** `ci-ok` is the single overall result. It fails when any other check fails, is cancelled or is skipped.

### Checks

| Check | What it runs | Run it locally |
| --- | --- | --- |
| `lint` | ESLint on `src` and `tests` | `npm run lint` |
| `build` | `vue-tsc -b` and the Vite production build | `npm run build` |
| `unit-tests` | Vitest, including the CI contract test | `npm test` |
| `typecheck-tests` | TypeScript check of `tests/` | `npm run typecheck:tests` |
| `typecheck-cypress` | TypeScript check of `cypress/` | `npm run typecheck:cypress` |
| `e2e` | Cypress end-to-end suite, headless (needs `npx cypress install` once) | `npm run test:e2e:ci` |
| `ci-ok` | Fails unless every check above succeeded | none |

Before pushing, run everything locally: `npm run lint && npm run build && npm test && npm run typecheck:tests && npm run typecheck:cypress`, then `npm run test:e2e:ci`.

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
