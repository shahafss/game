# Data Model: CI and Merge Gates

This feature has no runtime data. Its "entities" are configuration records. Their exact values are fixed in [contracts/ci-checks.md](contracts/ci-checks.md).

## Check

One named pass/fail status on a pull request.

| Field | Meaning | Rules |
| --- | --- | --- |
| `name` | The status name GitHub shows on the pull request | Stable. Lowercase kebab-case. One of the names in the contract. Renaming one requires changing the contract, the README and the contract test together. |
| `command` | The npm script the check runs | Must exist in `package.json` `scripts` (FR-006). |
| `timeoutMinutes` | Job time limit | Required on every job (FR-005). |
| `kind` | `static` (matrix job), `e2e`, or `aggregate` | Exactly one `aggregate` check, `ci-ok`. |

**State per run**: `queued → in_progress → success | failure | cancelled` (timed out counts as `failure`). `ci-ok` is `success` only when every other check is `success`.

## Build configuration (Netlify)

| Field | Value | Source of truth |
| --- | --- | --- |
| Build command | `npm run build` | `netlify.toml` `[build] command` |
| Publish folder | `dist` | `netlify.toml` `[build] publish` |
| Node.js major | `22` | `.nvmrc` (shared with CI) |
| Production branch | `master` | Netlify UI (unchanged; not in the file) |

## Merge rule (documented, not enforced)

"Merge into `dev` or `master` only when `ci-ok` is green." It is stored in `README.md`. If it is enforced later, the required status check is `ci-ok`.
