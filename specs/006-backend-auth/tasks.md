---
description: "Task list for 006-backend-auth"
---

# Tasks: Backend & Player Accounts

**Input**: Design documents from `specs/006-backend-auth/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/auth-api.md](contracts/auth-api.md), [contracts/client-auth.md](contracts/client-auth.md), [quickstart.md](quickstart.md)

**Tests**: Required. Constitution Principle III (test-first, NON-NEGOTIABLE): every behaviour change starts with a test that fails for the right reason. Each test task MUST be run and seen failing before its implementation task starts. A test that locks existing behaviour and passes immediately is marked "(lock)".

**Verification commands**:
- Client tasks: `npm run lint && npm run build && npm test`. Tasks that touch `tests/` also run `npm run typecheck:tests`; tasks that touch `cypress/` also run `npm run typecheck:cypress`.
- Server tasks: **also** `npm run verify:server`, which runs `npm --prefix server run verify` = lint + typecheck + build + test. Until T006 adds that script, run `npm --prefix server run verify` directly. Constitution III requires the client gate (`npm run lint && npm run build && npm test`) on **every** task, server-only tasks included. Wherever a task below says "Run `npm run verify:server`", it means "run the client gate and `npm run verify:server`".
- Test-first exception: a task that only writes failing tests may reference exports that don't exist yet. It only has to fail at run time for the right reason. Never weaken a test or add casts to get a type check green; both type checks are required at the implementation task that makes the tests pass.
- Lint MUST be green at the end of every implementation task.

**Server test harness** (built in T013, reused by every later server task):
- `createTestApp()` from `server/test/helpers/testApp.ts` boots the real `AppModule` against a fresh in-process PGlite database with all migrations applied, swaps in `InMemoryEmailSender`, applies `configureApp()` (the same function `main.ts` uses), and returns `{ app, http: supertest agent, db, outbox, close }`.
- Each spec creates its own app in `beforeEach` and closes it in `afterEach`, so the in-memory rate limiters and the database never leak between tests.
- `createSession(kind)` (added in T017) inserts an account and a session through the services and returns `{ accountId, sessionId, accessToken, refreshToken }`. Story specs use it when they need a signed-in caller.
- Tests that need time travel inject a clock: services read time from a `CLOCK` provider (`() => Date`). Tests override it instead of using fake timers with PGlite.

**E2E conventions** (features 001–005):
- Seed saves only through `cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave({ … })) })`, and import only types from `src/`.
- Account specs seed auth state with `seedAuth({ record: buildSeedAuthRecord({ … }), tokens: buildSeedTokenSet({ … }) })` in the same `onBeforeLoad` (contracts/client-auth.md, "Cypress support"). Stubbed responses use a fixture `TokenPairResponse`; the client never decodes the access token, so any string works.
- Stub every API call with `cy.intercept` against `http://localhost:3000/auth/*`. Specs that must make **no** network calls register `cy.intercept({ url: "http://localhost:3000/**" }, () => { throw new Error("unexpected API call") })`.
- Repeat runs for flakiness: at most 5 runs of a single spec file, each with a hard timeout (`perl -e 'alarm 120; exec @ARGV' npx cypress run --spec …`).
- If `npx cypress verify` fails, don't install anything: report it and continue.

**Secrets**: no task creates external accounts or uses real API keys. Server tests use `InMemoryEmailSender` and a fake `fetch` for the Resend sender.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: The user story the task belongs to (US1–US9 from spec.md)

---

## Phase 1: Setup

**Purpose**: A green baseline, the `server/` project skeleton, and CI for it.

- [X] T001 Run `npm run lint && npm run build && npm test`, `npm run typecheck:tests`, `npm run typecheck:cypress`, and `npm run test:e2e:ci` on the unchanged branch. Record the unit test count and the pass/fail result of each E2E spec. Change no files. If anything fails, stop and report it; don't fix unrelated failures.
- [X] T002 Create the `server/` toolchain (research R1, R2, R3; plan "Source Code"). No application code yet.
  - `server/package.json`: `"name": "gem-survivor-server"`, `"private": true`, `"type": "commonjs"`, `"engines": { "node": ">=22" }`. Scripts:
    - `start:dev` = `nest start --watch`
    - `build` = `nest build`
    - `start:prod` = `node dist/main.js`
    - `lint` = `eslint src test`
    - `typecheck` = `tsc --noEmit -p tsconfig.json`
    - `test` = `vitest run`
    - `verify` = `npm run lint && npm run typecheck && npm run build && npm test`
    - `db:generate` = `drizzle-kit generate`
  - Install the latest stable versions: runtime `@nestjs/common @nestjs/core @nestjs/platform-express @nestjs/throttler @nestjs/jwt class-validator class-transformer reflect-metadata rxjs drizzle-orm pg`; dev `@nestjs/cli @nestjs/testing @swc/core @swc/cli typescript@~5.9 @types/node @types/express @types/pg @types/supertest supertest vitest unplugin-swc @electric-sql/pglite drizzle-kit eslint @eslint/js typescript-eslint prettier eslint-config-prettier`. Keep `typescript` pinned to `~5.9` (plan Technical Context); everything else at its latest stable version. The generated `server/package-lock.json` stays in the working tree (agents don't commit; the user does).
  - `server/nest-cli.json`: `{ "sourceRoot": "src", "compilerOptions": { "builder": "swc", "typeCheck": false, "deleteOutDir": true } }`.
  - `server/.swcrc`: decorators and decorator metadata enabled, `module.type: "commonjs"`, `target: "es2023"`.
  - `server/tsconfig.json`: `strict: true`, `experimentalDecorators: true`, `emitDecoratorMetadata: true`, `module: "commonjs"`, `moduleResolution: "node10"`, `target: "es2023"`, `noEmit: true`, `skipLibCheck: true`, no `baseUrl` (T017's build check confirms the SWC builder is happy without it; if not, it adds `baseUrl: "."`, which TS 5.9 accepts), `paths: { "@/*": ["../src/*"] }` (resolved relative to the tsconfig), `include: ["src", "test", "vitest.config.mts", "drizzle.config.ts"]`. Confirm `npx tsc -v` inside `server/` prints 5.9.x. If including the shared `../src/types` files under this tsconfig fails because of browser or Vite types, add `"types": ["node"]` and `"lib": ["ES2023", "DOM"]` and report it. Don't change any file under `src/`.
  - `server/vitest.config.mts` (`.mts` because the package is CommonJS): the `unplugin-swc` plugin, `test.include: ["test/**/*.spec.ts"]`, `environment: "node"`.
  - `server/eslint.config.mjs` (`.mjs` because the package is CommonJS and the config uses `import`/`export`): `@eslint/js` recommended + `typescript-eslint` recommended + `eslint-config-prettier`.
    - Rules: `@typescript-eslint/no-explicit-any: error`, `consistent-type-imports` (separate type imports), `no-unused-vars` as in the root config.
    - `@typescript-eslint/no-restricted-imports` with three patterns (research R3, Constitution I):
      - `{ group: ["@/*", "!@/types/*"], message: "Server code may only import TYPES from @/types (research R3)." }` (no `allowTypeImports`, so even type imports from other folders are refused)
      - `{ group: ["@/types/*"], allowTypeImports: true, message: "Use import type for @/types (no value imports, research R3)." }`
      - `{ regex: "^(\\.\\./)+src/", message: "Import shared types through @/types, never by relative path into src/." }`

      Also add `paths: ["vue", "phaser"]`.
  - `server/.prettierrc` copying the root Prettier settings (no semicolons, 2 spaces).
  - `server/.env.example` listing every variable from contracts/auth-api.md "Server configuration" with comments.
  - `server/.gitignore`: `dist`, `node_modules`, `.env`.
  - Run `npm --prefix server install` and confirm `npm --prefix server run lint` and `typecheck` run (no sources yet is fine).
- [X] T003 Write failing server specs for the skeleton.
  - `server/test/health.spec.ts`: `createTestApp()` → `GET /health` returns `200 { "status": "ok" }`.
    - This task also creates a **minimal** `server/test/helpers/testApp.ts` that builds the app with `NestFactory`/`Test.createTestingModule` from `AppModule`. The PGlite wiring arrives in T013; until then it builds the app without a database.
  - `server/test/boundary.spec.ts`: lints virtual snippets with the ESLint API (`new ESLint({ cwd: <server dir> })`, which picks up `server/eslint.config.mjs`, `lintText(code, { filePath: "src/auth/foo.ts" })`), the same way as `tests/unit/ci/boundaryGuard.spec.ts`:
    - **Forbidden**: `import { createEmptySave } from "@/types/save"` (value import), `import type { X } from "@/composables/useGameState"`, `import type { X } from "@/game/PhaserBridge"`, `import type { X } from "@/styles/tokens"`, `import type { X } from "@/data/heroes.config"`, `import { x } from "../../src/data/heroes.config"`, `import type { X } from "../../src/types/save"`, `import "vue"`, `import "phaser"`.
    - **Allowed**: `import type { SaveFileV1 } from "@/types/save"` and `import type { AccountDto } from "@/types/api"`.
  - `server/test/sharedTypes.spec.ts`: a compile-time check with `expectTypeOf` from vitest. A `const save: SaveFileV1 = …` literal typed through `import type { SaveFileV1 } from "@/types/save"` type-checks under `npm run typecheck` (FR-030).
    - Until T007 creates `src/types/api.ts`, only `SaveFileV1` is used.

  Run them and see them fail: no `AppModule` and no health route.
- [X] T004 Make T003 pass.
  - `server/src/app.module.ts`, `server/src/health/health.controller.ts` (`GET /health` → `{ status: "ok" }`).
  - `server/src/main.ts`: `reflect-metadata` import, `NestFactory.create(AppModule)`, listen on `PORT ?? 3000`. Configuration, migration and CORS come in T013.
  - `server/src/configure-app.ts` exporting `configureApp(app)`, empty for now and filled in T013. `main.ts` and the test harness both call it.

  Run `npm --prefix server run verify`.
- [X] T005 Write the failing CI contract change (research R15).
  - `tests/unit/ci/ciConfig.spec.ts`: the existing `checks` matrix expectation is unchanged (lock). Add a `server-checks` job with:
    - `name: "${{ matrix.check.name }}"`, `runs-on: ubuntu-latest`, `timeout-minutes: 10`, `strategy.fail-fast: false`
    - `defaults.run.working-directory: "server"`
    - matrix `[{ name: "server-lint", command: "npm run lint" }, { name: "server-build", command: "npm run build" }, { name: "server-test", command: "npm test" }, { name: "server-typecheck", command: "npm run typecheck" }]`
    - steps: checkout, setup-node with `node-version-file: .nvmrc` and `cache: npm` and `cache-dependency-path: server/package-lock.json`, `npm ci`, `${{ matrix.check.command }}`

    `ci-ok.needs` must equal `["checks", "e2e", "server-checks"]`: update the existing test "Overall result and documentation (US2) › (a) defines the ci-ok job…", which today expects `needs` to equal `["checks", "e2e"]`. Update the existing test "(b) defines exactly the jobs checks, e2e and ci-ok" to expect `["checks", "ci-ok", "e2e", "server-checks"]` (reason: research R15). Extend test "(e)" (checkout, setup-node, install) to also cover `server-checks`, with `cache-dependency-path: server/package-lock.json`.

    Add the matching row(s) to `specs/002-ci-merge-gates/contracts/ci-checks.md` (the spec header says to change both together). If the existing README test "(US2) (c) documents the merge gate in the README" checks the list of jobs or checks, extend it to expect the `server-checks` job too.
  - `package.json` (root): the spec also asserts that a `verify:server` script exists with the value `npm --prefix server run verify`.
  - Every `server-checks` matrix command maps to a script that exists in `server/package.json` (`lint`, `build`, `test`, `typecheck`), the same way the existing test checks the client commands against the root `package.json`.

  Run it and see it fail.
- [X] T006 Make T005 pass: add the `server-checks` job to `.github/workflows/ci.yml` exactly as specified, update `ci-ok.needs`, and add `"verify:server": "npm --prefix server run verify"` to the root `package.json`. Update `README.md`'s CI section in the same task (`ci-checks.md` says the workflow, the contract and the README change together): list the new `server-checks` job and its four checks and say that `ci-ok` now needs it. Run the client verification command, `npm run typecheck:tests` and `npm run verify:server`.

**Checkpoint**: `server/` builds, lints, type-checks and tests on its own. CI runs it. The client is unchanged.

---

## Phase 2: Foundational (blocking for every story)

**Purpose**: Shared contract types; the server's configuration, database, errors, sessions and email plumbing; the client's API layer, auth record, the `useAuth` core, and the Cypress global seed. No player-visible change yet.

### Shared contract

- [X] T007 Create `src/types/api.ts` with exactly the types in data-model.md "Shared contract types": `AccountKind`, `AccountDto`, `TokenPairResponse`, `UpgradeResponse`, `AccountResponse`, `CredentialsRequest`, `RefreshRequest`, `PasswordResetRequest`, `DeleteAccountRequest`, `ApiErrorCode` (`"VALIDATION_FAILED" | "EMAIL_TAKEN" | "INVALID_CREDENTIALS" | "TOKEN_EXPIRED" | "SESSION_INVALID" | "SESSION_EXPIRED" | "NOT_GUEST" | "RATE_LIMITED" | "INTERNAL"`), `ApiErrorBody`.
  - It contains only `export type` / `export interface`, no runtime code, and has a header comment: "Shared with server/ (type-only, research R3)".
  - Add `import type { AccountDto } from "@/types/api"` to `server/test/sharedTypes.spec.ts`, with a literal typed as `AccountDto`.

  Run the client verification command and `npm run verify:server`.

### Server foundation

- [X] T008 [P] Write failing server unit specs.
  - `server/test/config.spec.ts` for `loadConfig(env: Record<string, string | undefined>)` from `server/src/config/config.ts`:
    - valid production env → typed config with `allowedOrigins` split on commas and trimmed, and `port` defaulting to 3000
    - each of `DATABASE_URL`, `PUBLIC_BASE_URL`, `ALLOWED_ORIGINS` missing → throws an `Error` whose message names the variable
    - `NODE_ENV` unset or `production` without `RESEND_API_KEY` or `EMAIL_FROM` → throws, naming it
    - `NODE_ENV` `development` or `test` without `RESEND_API_KEY` → `email.mode === "console"`; with it → `"resend"`
    - `TRUST_PROXY` defaults to `1`, accepts a non-negative integer, and throws for anything else
    - `PUBLIC_BASE_URL` with a trailing slash is stored without it
  - `server/test/password.spec.ts` for `hashPassword(plain)` / `verifyPassword(plain, stored)` / `DUMMY_PASSWORD_HASH` from `server/src/auth/password.ts` (research R6):
    - the stored format matches `^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$`
    - two hashes of the same password differ (salt)
    - verify true for the right password, false for a wrong one
    - verify false (no throw) for a malformed stored string
    - `verifyPassword(x, DUMMY_PASSWORD_HASH)` is false for any input
  - `server/test/tokens.spec.ts` for `generateToken()` / `hashToken(token)` from `server/src/auth/tokens.ts`:
    - the token is base64url of 32 random bytes (43 chars, `^[A-Za-z0-9_-]{43}$`)
    - two tokens differ
    - `hashToken` is the 64-char lowercase hex SHA-256 and is deterministic
- [X] T009 Make T008 pass: create `server/src/config/config.ts` (`loadConfig`, `AppConfig` type, a `CONFIG` provider token), `server/src/auth/password.ts` (`crypto.scrypt` with N=32768, r=8, p=1, keylen 64, `maxmem` 64 MiB, 16-byte salt, `timingSafeEqual`) and `server/src/auth/tokens.ts`. Run `npm run verify:server`.
- [X] T010 [P] Write failing schema specs in `server/test/schema.spec.ts`, using a helper `createTestDb()` in `server/test/helpers/testDb.ts` (fresh PGlite + Drizzle + migrations; the helper is written in this task and fails until T011). Using raw SQL or Drizzle inserts, check data-model.md's invariants:
  - inserting `kind = 'guest'` with an email fails the CHECK; `kind = 'email'` without `password_hash` fails
  - two accounts with email `a@b.co` fail UNIQUE
  - deleting an account cascades to its `sessions` and `email_tokens` rows
  - `email_tokens.purpose = 'other'` fails the CHECK
  - `sessions.refresh_token_hash` is UNIQUE, and `sessions.absolute_expires_at` accepts NULL
  - inserting an account without `created_at` fails NOT NULL (no database `now()` default: services write every timestamp from `CLOCK`, data-model.md "Timestamps")
- [X] T011 Make T010 pass.
  - `server/src/db/schema.ts`: Drizzle `pgTable` definitions exactly as in data-model.md "Server" (every column, `retired_refresh_tokens` included, and no `now()` defaults on timestamp columns), including the CHECKs `kind IN ('guest','email')`, `(kind = 'guest') = (email IS NULL)`, `(kind = 'guest') = (password_hash IS NULL)`, `purpose IN ('verify_email','reset_password')`, the indexes on `account_id`, and `ON DELETE CASCADE`.
  - `server/drizzle.config.ts`. Generate the first (and only) migration with `npm --prefix server run db:generate` into `server/drizzle/`. The SQL files stay in the working tree for the user to commit.
  - `server/src/db/db.module.ts`: a global module that provides a `DB` token built from `DATABASE_URL` with `drizzle-orm/node-postgres`, plus an exported `Database` type compatible with the PGlite driver (use `PgDatabase<…, typeof schema>`).
  - `server/src/db/migrate.ts`: `runMigrations(db)` using Drizzle's migrator for the active driver; migrations folder resolved from `__dirname` so it works from `dist/`.
  - `server/test/helpers/testDb.ts`: PGlite + `drizzle-orm/pglite` + migrate.

  Run `npm run verify:server`.
- [X] T012 [P] Write failing specs for HTTP plumbing in `server/test/errors.spec.ts` (through `createTestApp()`):
  - a test-only controller registered in the spec module (`GET /__test/throw` throws `new Error("boom")`) → `500 { code: "INTERNAL", message: <generic> }`, and the body contains neither "boom" nor a stack
  - `POST /__test/validate` with a DTO `{ email: string }` decorated `@IsEmail()`, sent `{ email: "x", extra: 1 }` → `400` with `code: "VALIDATION_FAILED"` and `fields.email` set (and the unknown field rejected)
  - a CORS preflight from an origin in `ALLOWED_ORIGINS` → `access-control-allow-origin` echoes it, and `Authorization` is allowed; from another origin → no allow-origin header
  - the `X-Powered-By` header is absent
  - a test-only route that throws a Postgres-like error `{ name: "DatabaseError", code: "23505", constraint: "accounts_email_unique", detail: "Key (email)=(x@y.z) already exists." }` → `500 INTERNAL`, and the captured logger output contains `23505` and the constraint name but **not** `x@y.z` (Constitution VII)
  - `GET /health/ip` → `200 { ip }`; with `TRUST_PROXY=1` and `X-Forwarded-For: 203.0.113.7` it returns `203.0.113.7`
  - `createTestApp()` now provides PGlite (T011). `InMemoryEmailSender` is added to the harness in T015.
- [X] T013 Make T012 pass.
  - `server/src/common/api-error.filter.ts`: a global exception filter that maps every error to `ApiErrorBody`. It keeps `HttpException`s that already carry an `ApiErrorBody`, maps the throttler exception to `429 RATE_LIMITED` with `Retry-After`, and turns everything else into `500 INTERNAL` with a fixed message. It logs only the error's `name`, `code` and `constraint` (never `message`, `detail` or request bodies).
  - `GET /health/ip` in `health.controller.ts` → `{ ip: req.ip }`.
  - `server/src/common/api-error.ts`: an `apiError(status, code, message, fields?)` helper that throws an `HttpException` with the body.
  - In `configureApp(app)`: `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, exceptionFactory })` mapping to `VALIDATION_FAILED` with `fields` (first message per property), the filter, `enableCors({ origin: <exact list from config>, allowedHeaders: ["Authorization", "Content-Type"], credentials: false })`, `app.set("trust proxy", config.trustProxy)`, `app.disable("x-powered-by")`.
  - `ConfigModule`-style provider for `CONFIG` built from `loadConfig(process.env)`; tests override it with a fixed test config.
  - Finish `server/test/helpers/testApp.ts` per the "Server test harness" note, including the `CLOCK` provider (`server/src/common/clock.ts`, default `() => new Date()`).
  - In `main.ts`: if `server/.env` exists, `process.loadEnvFile(<path>)` (Node 22 built-in; no dotenv) → `loadConfig` → `runMigrations` → `configureApp` → listen. The test harness never reads `.env`.

  Run `npm run verify:server`.
- [X] T014 [P] Write failing specs.
  - `server/test/email.spec.ts`:
    - `ResendEmailSender.send({ to, subject, text, html })` calls an injected `fetch` once with `POST https://api.resend.com/emails`, `Authorization: Bearer <key>`, a JSON body with `from` = `EMAIL_FROM`, `to: [to]`, `subject`, `text`, `html`
    - a non-2xx response or a thrown fetch → `send` resolves `false` and the logger output (spy) contains neither the address nor the subject's link
    - `ConsoleEmailSender` logs the text body (so the link is visible in dev) and resolves `true`
    - `InMemoryEmailSender` records messages in `outbox`
    - the module picks Resend when `email.mode === "resend"` and Console otherwise
    - `buildVerifyEmail(link)` / `buildResetEmail(link)` from `server/src/email/templates.ts` use the subjects in contracts/auth-api.md "Email messages" and contain the link, "24 hours" / "1 hour", and the ignore sentence
  - `server/test/emailTokens.spec.ts` for `EmailTokensService` (through `createTestDb()` + a fixed clock):
    - `issue(accountId, "verify_email")` returns a raw token, stores only its hash, `expires_at` = now + 24 h (`reset_password`: + 1 h), and deletes earlier **unused** tokens of the same account and purpose
    - `consume(rawToken, purpose)` returns the account id once, then `null`
    - `null` for an expired token (clock advanced past `expires_at`), for the wrong purpose, and for an unknown token
    - `peek(rawToken, purpose)` returns the account id without consuming
- [X] T015 Make T014 pass: create `server/src/email/email-sender.ts` (`EmailSender` interface + three classes; `EMAIL_SENDER` token), `server/src/email/templates.ts`, `server/src/email/email.module.ts`, and `server/src/auth/email-tokens.service.ts`. Wire `InMemoryEmailSender` into `createTestApp()` and expose it as `outbox`. Run `npm run verify:server`.
- [X] T016 [P] Write failing specs for the session core (research R5, R16, R17; data-model.md "sessions", "Access token", "In memory"). All of them use `createTestDb()` or `createTestApp()` with the overridable `CLOCK`.
  - `server/test/accessTokens.spec.ts` for `AccessTokensService` (`issue({ accountId, sessionId, kind })` → `{ token, expiresIn: 600 }`; `verify(token)` → claims, or throws an `apiError` with code `TOKEN_EXPIRED` or `SESSION_INVALID`):
    - the claims are exactly `sub`, `sid`, `kind`, `iss: "gem-survivor-api"`, `aud: "gem-survivor-client"`, `iat`, `exp = iat + 600`
    - a token past `exp` + 30 s tolerance → `TOKEN_EXPIRED` (the test moves only the injected `CLOCK`, never the system time: signing takes `iat` from `CLOCK`, verification uses `clockTimestamp` from `CLOCK`)
    - with the `CLOCK` set to a fixed date years in the past, a freshly issued token has `iat` = that date in whole seconds and verifies
    - a token signed with another secret, one with `alg: "none"`, one with `alg: "HS512"`, a wrong `iss`, a wrong `aud`, and garbage → `SESSION_INVALID`
  - `server/test/revocationList.spec.ts` for `RevocationList`:
    - `revokeSessions([sid1, sid2])` → `isRevoked(sid1)` and `isRevoked(sid2)` are true; another sid is false
    - entries are pruned 11 minutes after insertion (clock), so the size goes back to 0
    - `bootTimeSeconds` equals the clock at construction in whole seconds (floored)
  - `server/test/sessions.spec.ts` for `SessionsService`:
    - `create(accountId, kind)` returns `{ sessionId, refreshToken }`. The row stores only `hashToken(refreshToken)`, `retired_refresh_tokens = []`, and `absolute_expires_at` is `null` for `"guest"` and now + 90 days for `"email"`.
    - `rotate(refreshToken)`, all R16 cases:
      - **current** → a new token; `previous` = the old current hash; the old previous is pushed to `retired` (max 5, oldest dropped; push 7 rotations and assert length 5)
      - **previous** (lost response) → a new valid token; the undelivered current hash goes to `retired`; `previous` is unchanged; the session survives
      - **retired ≤ 30 s ago** → forgiven, a new valid token
      - **retired > 30 s ago** → throws `SESSION_INVALID`, the row is deleted, and `RevocationList.isRevoked(sid)` is true
      - **unknown** → `SESSION_INVALID`
      - **theft scenario** (FR-031): holders A and B share token P. A rotates (gets A1). B presents P (forgiven, gets B1). After 31 s, A presents A1 (now retired) → `SESSION_INVALID`, and B1 is then rejected too.
      - **lost response**: rotate P → N1, but N1 is "lost"; 10 minutes later P → OK; then the new token keeps working
      - **concurrency**: two `rotate(P)` calls in parallel (`Promise.all`) → both succeed (row lock + previous/retired forgiveness), and the session still exists. PGlite serializes transactions on its single connection, so this test can't prove the `SELECT … FOR UPDATE` lock (research R16 "Testing limit"); the lock is a review item
    - Expiry (FR-018, SC-012):
      - email session with the clock at `last_used_at` + 14 days + 1 s → `SESSION_EXPIRED` and the row is deleted
      - at + 13 days → OK
      - email session refreshed daily until 90 days + 1 s after creation → `SESSION_EXPIRED`
      - guest session after 400 days unused → OK
    - `setEmailLimits(sessionId)` sets `absolute_expires_at` = now + 90 days.
    - `revoke(refreshToken)` (current or previous) deletes only that session and revokes its `sid`.
    - `revokeAllForAccount(accountId)` selects all of the account's session ids, revokes each `sid`, then deletes the rows. A token issued for a **new** session created in the same second afterwards is still accepted (no `iat` comparison).
    - `touch(sessionId)` updates `last_used_at` only when it's older than 1 hour.
  - `server/test/refresh.spec.ts` through `createTestApp()`. The harness helper `createSession(kind)` inserts an account + session through the services and returns `{ accountId, sessionId, accessToken, refreshToken }`.
    - `POST /auth/refresh { refreshToken }` → `200 TokenPairResponse` with `accessTokenExpiresIn: 600`, a different refresh token and a new access token
    - theft as in the scenario above, over HTTP → `401 SESSION_INVALID`, and an access token issued earlier for that session is then refused on a guarded route **immediately**
    - unknown token → 401
    - missing body field → `400 VALIDATION_FAILED`
    - the 31st refresh from one IP within a minute → `429`
  - `server/test/accessGuard.spec.ts` with a test-only `GET /__test/me` route behind `AccessTokenGuard` returning the attached `{ accountId, sessionId, kind }`:
    - no header → `401 SESSION_INVALID`
    - `Bearer garbage` → `401 SESSION_INVALID`
    - a valid token → 200 with the claims
    - an expired token → `401 TOKEN_EXPIRED`
    - a token whose `sid` was revoked → `401 SESSION_INVALID` **immediately**, with no clock advance (SC-011)
    - a token with `iat` before the `RevocationList.bootTimeSeconds` (construct the list with a clock at least 1 s later) → `401 TOKEN_EXPIRED`
    - a token issued in the **same second** as boot (boot at `…:00.900`, token at `…:00.950`, both through `CLOCK`) → accepted (`iat < bootTimeSeconds` is false)
    - **stateless**: the guard makes no database query. Use a DB wrapper that counts queries, or a guard unit test with no DB provider.
- [X] T017 Make T016 pass.
  - Add `JWT_ACCESS_SECRET` to `loadConfig`: required, at least 32 characters, otherwise it throws and names the variable. Extend `server/test/config.spec.ts` with these two cases (test-first inside this task: run them red before the change), and give the test config a fixed 48-character secret.
  - `server/src/auth/access-tokens.service.ts`: `@nestjs/jwt` `JwtService` configured with `secret`, `signOptions: { algorithm: "HS256", expiresIn: 600, issuer, audience }`, and verification with `algorithms: ["HS256"]`, `issuer`, `audience`, `clockTolerance: 30`. Signing puts `iat: Math.floor(clock().getTime() / 1000)` in the payload (so `exp` is computed from it); verification passes `clockTimestamp` from the same `CLOCK`. No `Date.now()` anywhere in the auth code.
  - `server/src/auth/revocation-list.ts`: an injectable singleton (sid map + `bootTimeSeconds` = `Math.floor(clock().getTime() / 1000)` at construction), with prune-on-write and prune-on-read. The guard compares `iat < bootTimeSeconds`.
  - Every timestamp column the services write (`created_at`, `last_used_at`, `rotated_at`, `absolute_expires_at`, `retiredAt`, and later `upgraded_at`, `used_at`, `expires_at`, `email_verified_at`) is set explicitly from `CLOCK`, never from a database default.
  - `server/src/auth/sessions.service.ts`: implements R16 exactly. Every rotation runs in a transaction with `SELECT … FOR UPDATE` on the session row, `retired_refresh_tokens` is a jsonb array of `{ hash, retiredAt }` (max 5), and the service also covers expiry, `create`, `rotate`, `revoke`, `revokeAllForAccount`, `setEmailLimits` and `touch`.
  - `server/src/auth/access-token.guard.ts`: **stateless**. It reads `Authorization: Bearer`, verifies, checks `iat < bootTimeSeconds` and the revocation list, and attaches `{ accountId, sessionId, kind }` to the request. Also `current-session.decorator.ts`. Handlers that need the account row load it themselves; a missing row → `SESSION_INVALID`.
  - `server/src/auth/auth.controller.ts` with `POST /auth/refresh` (`RefreshDto implements RefreshRequest`, `@IsString() @Length(43, 43)`; `@Throttle({ default: { limit: 30, ttl: 60_000 } })`).
  - `server/src/auth/auth.service.ts` with `toAccountDto(row)`, the only row → `AccountDto` mapper (exactly the five fields), and `issueTokenPair(account, sessionId, refreshToken)` → `TokenPairResponse` (`accessTokenExpiresIn: 600`).
  - `server/src/auth/auth.module.ts` registering all of them (`JwtModule.registerAsync` from `CONFIG`).
  - `@nestjs/throttler` in `AppModule`: `ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }])` with `ThrottlerGuard` as a global guard (the tracker uses `req.ip`, `trust proxy` from config).
  - `createSession(kind)` helper in `server/test/helpers/testApp.ts`.

  Run `npm run verify:server`. Then check the production build path (this is the first task whose server code imports `@/types/*`):
  - `npm --prefix server run build`, then `grep -rn --include='*.js' "\.\./src\|@/types" server/dist` must find nothing (only `.js` files: the `.map` source maps embed the original source and are expected to match): the type-only imports must be erased, so `dist/` never needs `../src` at run time.
  - This also confirms the SWC builder works with `paths` and no `baseUrl`. If the build fails or leaves an `@/` import behind, add `"baseUrl": "."` to `server/tsconfig.json` (TS 5.9 accepts it), rerun the check and report the change.

### Client foundation

- [X] T018 [P] Write failing client unit specs for the pure modules and storage.
  - `tests/unit/data/authValidation.spec.ts` for `validateCredentials(email, password)` and `normalizeEmail(email)` from `@/data/authValidation`:
    - `" Player@Mail.com "` normalizes to `"player@mail.com"`
    - `"x"` → `{ email: "invalid" }`
    - a 7-char password → `{ password: "too-short" }`
    - 129 chars → `"too-long"`
    - valid input → `{}`

    The constants `PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_LENGTH = 128` and `EMAIL_MAX_LENGTH = 254` are exported from the same module.
  - `tests/unit/data/authMessages.spec.ts`: `messageFor(kind)` returns the exact texts in contracts/client-auth.md for `offline`, `timeout`, `unreachable`, `disabled`, `INVALID_CREDENTIALS`, `EMAIL_TAKEN`, `RATE_LIMITED`, `SESSION_EXPIRED` and `SESSION_INVALID`, plus the generic fallback for `INTERNAL`.
  - `tests/unit/persistence/authStorage.spec.ts` for `@/composables/usePersistence`:
    - `loadAuthRecord()` of an empty store → `{ version: 1, welcomeSeen: false, account: null, endedReason: null }`
    - corrupt JSON → the defaults
    - an `account` with an empty `id` → `account: null`, and the other fields are kept
    - stored under `"gem-survivor.auth.v1"`
    - `updateAuthRecord({ welcomeSeen: true })` re-reads first: storage holds `{ welcomeSeen: false, account: A }` written by "another tab" → afterwards `{ welcomeSeen: true, account: A }`
    - `createPreferencesTokenStore()`:
      - `save` then `load` round-trips a `TokenSetV1` under `"gem-survivor.tokens.v1"`
      - `load` → `null` when any field is empty or the expiry doesn't parse
      - `clear()` removes the key
      - `addPendingRevocation("r1")` and `addPendingRevocation("r2")`, then `takePendingRevocations()` → `["r1", "r2"]`; a second `take` → `[]` (key `"gem-survivor.pending-logout.v1"`, corrupt → `[]`)
    - `wipeSave()` leaves all three keys in place
    - (lock) `loadSave()` of an existing V1 save is unchanged when the auth keys exist (SC-007)
  - `tests/unit/ci/boundaryGuard.spec.ts`:
    - add forbidden cases for `src/api/foo.ts` importing `vue`, `@vue/reactivity`, `phaser`, `@/composables/useGameState`, `@/components/meta/HomeView`, `@/game/PhaserBridge`, `../composables/useGameState`, `../components/meta/HomeView` and `../game/PhaserBridge`
    - add forbidden cases for `src/components/meta/Foo.tsx` and `src/data/foo.ts` importing `@/api/client`, and for `src/components/meta/Foo.tsx` importing `../../api/client`
    - add allowed cases `src/api/foo.ts` → `@/types/api`, `src/api/foo.ts` → `axios`, `src/composables/useFoo.ts` → `@/api/auth`, and `src/components/meta/Foo.tsx` → `@/data/authValidation`
- [X] T019 Make T018 pass.
  - `src/types/auth.ts` (client-only, pure): `AuthRecordV1`, `TokenSetV1` and `TokenStore` (including the pending-revocation methods) exactly as in data-model.md, plus `AuthErrorKind` (`"disabled" | "offline" | "timeout" | "unreachable"` plus `ApiErrorCode`). It imports types only from `@/types/api`.
  - `src/data/authValidation.ts` and `src/data/authMessages.ts` (pure; types only).
  - In `src/composables/usePersistence.ts`:
    - generalize `readRaw` / `writeRaw` / `clearRaw` to take the key, keeping the save functions' behaviour identical
    - add `AUTH_KEY`, `TOKENS_KEY`, `PENDING_LOGOUT_KEY`, `normalizeAuthRecord`, `normalizeTokenSet`, `loadAuthRecord`, `updateAuthRecord` and `createPreferencesTokenStore`
  - `eslint.config.js`:
    - a new block for `src/api/**/*.ts`: no `vue`, `@vue/*`, `phaser`, composables, components, game or App, including depth-anchored relative regexes, with a message citing Constitution I
    - add `@/api` / `@/api/*` (plus the relative regexes) to both component blocks and to the shared-modules block (`src/data`, `src/types`)

  Run the client verification command and `npm run typecheck:tests`.
- [X] T020 [P] Write failing specs for the Axios layer (research R10; contracts/client-auth.md "`src/api/`"):
  - Use `vi.stubEnv("VITE_API_BASE_URL", "http://api.test")` and an in-memory `TokenStore` fake.
  - Stub HTTP with a custom Axios `adapter` passed through an optional `configureApi({ …, adapter })` parameter. It's documented as an injection point and is part of the API, so it doesn't count as a test-only export.
  - `tests/unit/api/client.spec.ts` for `apiRequest<T>(method, path, { body?, auth? })`:
    - empty base URL → `disabled` with no adapter call
    - `navigator.onLine === false` → `offline` with no call
    - a network error while online → `unreachable`; while offline → `offline`
    - `ECONNABORTED` → `timeout`
    - 502 / 503 / 504 → `unreachable`
    - a non-JSON 500 (and any other error status whose body isn't an `ApiErrorBody`) → `{ kind: "api", status, body: { code: "INTERNAL", message: "Unexpected response" } }`, which `messageFor` maps to "Something went wrong. Try again." 
    - a 409 `ApiErrorBody` → `{ kind: "api", status: 409, body }`
    - 204 → `{ ok: true, data: undefined }`
    - 200 JSON → `ok`
    - JSON `Content-Type`
    - never throws
    - **deadline (SC-006)**: the deadline is an `AbortController` + `setTimeout(…, 12_000)` (not `AbortSignal.timeout`, which fake timers don't drive). With fake timers and an adapter that never answers, for both a plain call and an `auth: true` call whose token needs an early refresh (the refresh also hangs), the result is `timeout` and resolves at 12 000 ms (under 15 s)
    - `auth: { accessToken: "X" }` sends `Bearer X`, never refreshes or retries, and never calls `onSessionEnded`
    - `auth: true` with an **empty** `TokenStore` → no adapter call, the result is `{ kind: "api", status: 401, body.code: "SESSION_INVALID" }`, and `onSessionEnded("SESSION_INVALID")` is called once
  - `tests/unit/api/http.spec.ts`:
    - `auth: true` adds `Authorization: Bearer <accessToken>` from the store; no `auth` sends no header
    - an access token expiring in under 30 s triggers a `POST /auth/refresh` **before** the request. The new set is saved with `accessTokenExpiresAt` = fake "now" + `accessTokenExpiresIn` seconds, and the request uses the new token.
    - a `401 TOKEN_EXPIRED` response → exactly one refresh, then one retry with the new token; a second `TOKEN_EXPIRED` on the retry returns the failure (no loop)
    - two concurrent requests that both get `TOKEN_EXPIRED` → **one** refresh call
    - **cross-tab**: with `navigator.locks` stubbed, if the store's refresh token is changed by "another tab" before the lock is granted → no refresh call, and the stored set is used. The lock request receives the call's `signal`.
    - without `navigator.locks` it still works (in-tab single-flight)
    - **ended sessions (FR-019)**: a refresh returning `SESSION_INVALID` / `SESSION_EXPIRED`, **and** a plain `auth: true` request (no refresh involved) returning `401 SESSION_INVALID`, both clear the store and call `onSessionEnded` once with that code. Two parallel requests both getting `SESSION_INVALID` → `onSessionEnded` is called once.
- [X] T021 Make T020 pass:
  - `npm install axios` (latest stable) in the root
  - `src/api/http.ts` (`configureApi`, the Axios instance, the interceptors, `refreshTokens`, the deadline signal)
  - `src/api/client.ts` (`apiRequest`, including explicit-token mode)
  - `src/api/auth.ts` (one function per endpoint in contracts/auth-api.md, typed with `src/types/api.ts`; `deleteAccount` and `logout` accept an explicit-token option for cleanup)
  - `src/vite-env.d.ts` if needed (`interface ImportMetaEnv { readonly VITE_API_BASE_URL?: string }`)
  - `.env.development` with `VITE_API_BASE_URL=http://localhost:3000`
  - `vitest.config.ts`: add `"src/api/**"` to `coverage.include`, so the new layer counts toward the coverage thresholds

  Run the client verification command and `npm run typecheck:tests`.
- [X] T022 Write failing specs in `tests/unit/composables/useAuth.spec.ts` for the **core** of `useAuth` / `installAuth` from `@/composables/useAuth`:
  - `@/api/auth` and `@/api/http` are mocked with `vi.mock`.
  - Reset the singleton with `vi.resetModules()` and a dynamic import in `beforeEach` (no test-only exports, Constitution VI).
  - Cases:
    - Before loading, `ready` is false. After `installAuth()` and a flush, `ready` is true and `status` is `"none"` with empty storage.
    - `installAuth()` calls `configureApi` once with a `TokenStore` and an `onSessionEnded` callback.
    - Consistency (data-model.md):
      - stored account + no tokens → the account is cleared and `status` is `"none"`
      - tokens + no account, online → `fetchMe` is called and fills in the account
      - tokens + no account, offline → `status` `"unknown"`
      - tokens + a guest account → `status` `"guest"`, and `fetchMe` runs once in the background when online and not at all when offline
    - `fetchMe` success updates the cached account; `offline` / `timeout` / `unreachable` keep everything.
    - **hanging server (FR-027)**: tokens + a cached guest account stored, online, and `fetchMe` returns a promise that never resolves → after `installAuth()` and a flush, `ready` is true and `status` is `"guest"` (from the cache); nothing waits on the request.
    - **background `fetchMe` returning `SESSION_INVALID`** (through the http layer's ended-session path: the mocked `configureApi` captures `onSessionEnded` and the test invokes it, as the layer would) → `status` `"none"`, the account is cleared, and the token store is empty
    - `onSessionEnded("SESSION_EXPIRED")` → `endedReason` `"expired"`; `onSessionEnded("SESSION_INVALID")` → `endedReason` `null`.
    - **Pending sign-outs**: with the store holding pending revocations `["r1"]` and the device online, `installAuth()` calls `logout` with `r1` once and the list ends up empty. A network failure puts `r1` back. Firing a `window` `online` event later retries it. After dispose, the `online` listener is removed.
    - Stale result: `refreshAccount()` is pending while the stored token set is replaced (another sign-in). When it resolves, the account isn't overwritten. Background work never sets `busy`.
    - `dismissWelcome()` persists `welcomeSeen`.
    - `openAccountView()` / `closeAccountView()` toggle `accountViewOpen` (not persisted).
    - `available` is false when `VITE_API_BASE_URL` is empty.
    - The dispose function returned by `installAuth()` makes late results no-ops.
    - FR-005: `createGuest` is never called by install.
- [X] T023 Make T022 pass: create `src/composables/useAuth.ts` with:
  - the singleton state and `installAuth`
  - `onSessionEnded`, `dismissWelcome`, `refreshAccount`, `openAccountView` / `closeAccountView`
  - the pending-revocation flush (on install and on `online`, with the listener removed on dispose)
  - the check for late results
  - the `onSessionEnded` path: the API layer has already cleared the token store, so it only updates the record and the in-memory state and never clears the store (a session stored meanwhile must survive)
  - (the single-flight helper for user actions, the `lastError` mapping, `storeSession(pair)` and the token-set builder arrive in T032 with their first caller; `noUnusedLocals` and Constitution VI rule out adding them unused)

  Install it in `src/App.tsx` (`const disposeAuth = installAuth(); onUnmounted(disposeAuth)`), with no UI yet. Run the client verification command and `npm run typecheck:tests`.
- [X] T024 Cypress support (research R14; contracts/client-auth.md "Cypress support").
  - `cypress/support/storage.ts`: `AUTH_STORAGE_KEY`, `TOKENS_STORAGE_KEY`, `buildSeedAuthRecord(overrides)`, `buildSeedTokenSet(overrides)` and `seedAuth({ record?, tokens? })`. Use type-only imports of `AuthRecordV1` / `TokenSetV1`.
  - `cypress/support/e2e.ts`: a global `Cypress.on("window:before:load", win => …)` that writes `{ version: 1, welcomeSeen: true, account: null, endedReason: null }` under `AUTH_STORAGE_KEY` **only if `win.localStorage.getItem(AUTH_STORAGE_KEY) === null`**. It never writes tokens.

  Run `npm run typecheck:cypress`, then `npm run test:e2e:ci`. Every spec that passed in T001 must still pass (lock).

**Checkpoint**: server auth plumbing and the client auth core exist, both fully tested. The player sees nothing new.

---

## Phase 3: User Story 1 - Works fully with no connection and no account (P1) 🎯 MVP

**Goal**: The first launch shows the welcome screen. "Play without account" leads to a normal, fully offline game. The account screen explains that progress is only on this device. The resume offer still works.

**Independent Test**: quickstart scenarios 1, 2 (the "Play without account" part), 4, 15, 16.

- [X] T025 [P] [US1] Write failing component specs.
  - `tests/unit/components/WelcomeScreen.spec.ts`:
    - renders `welcome-screen` with a `welcome-skip` button labelled "Play without account"
    - clicking it calls `dismissWelcome` and the screen unmounts
    - the title is "Welcome to Gem Survivor" and the body is the exact text in contracts/client-auth.md "Entry points"
    - FR-024 guard: no rendered text matches `/backed up|saved to the cloud|synced/i`
  - `tests/unit/components/AccountView.spec.ts` (`status` `"none"`; also `"unknown"`: shows "Signed in (account details load when you're online)"; its actions arrive with US4, US8 and US9, contracts/client-auth.md "Screens by state"):
    - with `available` false, the no-account notice is followed by "Accounts aren't available in this version."
    - `account-notice` text equals "Your progress is stored only on this device and is not saved to the cloud."
    - `account-close` calls `closeAccountView()`
    - with `endedReason: "expired"`, `account-ended-notice` shows "Your session expired. Sign in again." in the no-account state; with `null` it isn't rendered
    - no rendered text in any state matches `/backed up|saved to the cloud|synced/i` except the no-account notice's "not saved to the cloud" (FR-024 guard)
  - `tests/unit/components/HomeView.spec.ts` (extend): with an `activeRun` in the save and `welcomeSeen: false`, `ResumeRunModal` isn't rendered; after `dismissWelcome()` it is. `account-button` is rendered and calls `openAccountView()`.
  - `tests/unit/components/AppAuthLayers.spec.ts` (new, mounts `App` with the Battlefield stubbed): `NavigationShell` isn't rendered before `ready`; `account-view` renders at the App level (not inside `NavigationShell`) when `accountViewOpen` is true; neither the welcome screen nor `account-view` render while `useRunSession().inRun` is true, and starting a run closes the account view (FR-026).
- [X] T026 [US1] Write failing `cypress/e2e/accounts.cy.ts` with `describe("Accounts — no account (US1)")`. Every test in this block registers the "unexpected API call" intercept.
  - **(a)** `seedAuth({ record: buildSeedAuthRecord({ welcomeSeen: false }) })`, visit → `welcome-screen` visible (this also proves the seed ordering) → `welcome-skip` → `home-root` visible → `cy.reload()` → no `welcome-screen`, and the stored auth record has `welcomeSeen: true` (proves the app persisted it, since the global seed no longer overwrites on reload).
  - **(b)** With the welcome dismissed, open `account-button` → `account-view`'s bounding box equals the viewport (it covers the currency bar and the tab bar) and `account-notice` has the exact no-account text; `account-close` returns to `home-root`.
  - **(c)** Seed a save with `activeRun: buildSeedRunSnapshot()` and `welcomeSeen: false` → the welcome screen first, no resume modal → skip → the resume modal appears.
  - **(d)** Hanging server (FR-027). This test replaces the "unexpected API call" intercept with its own: seed a token set and a cached guest account, and intercept `GET http://localhost:3000/auth/me` with a reply delayed past the test's end (e.g. `req.reply({ delay: 60_000, statusCode: 200, body: … })`) → `home-root` is visible, and `start-battle` starts a run (`cy.startRun()` sees `run:started`) while `/auth/me` is still pending.

  Run it and see it fail (no welcome screen exists). Run `npm run typecheck:cypress`.
- [X] T027 [US1] Make T025 and T026 pass.
  - `src/styles/tokens.ts`: `zIndex.account: 42`, `zIndex.welcome: 45` (both above `modal: 40`, below `toast: 50`).
  - `src/components/meta/WelcomeScreen.tsx`: full-screen, portrait, touch-sized buttons, `translateZ(0)`. In this story only "Play without account" is shown; US2/US4/US5 add their buttons.
  - `src/App.tsx`: render `NavigationShell` only once `ready` (no lobby flash before the welcome screen); render `<AccountView />` when `!inRun && accountViewOpen`, and `<WelcomeScreen />` when `!inRun && ready && !welcomeSeen`. Starting a run calls `closeAccountView()` (watch `inRun`).
  - `src/components/meta/HomeView.tsx`: gate `ResumeRunModal` on `ready && welcomeSeen`, and add `<AccountButton />` to the top area.
  - `src/components/meta/AccountButton.tsx`: status icon per contracts/client-auth.md; it calls `openAccountView()`.
  - `src/components/meta/AccountView.tsx`: a full-screen `position: fixed` overlay at `zIndex.account` with `account-status`, `account-notice` and `account-close`, laid out per the "Screens by state" table. Only the no-account notice exists in this story; action buttons arrive with their stories.

  Use emotion object styles at the bottom of each file and `rem` units. Run the client verification command, both type checks, `npx cypress run --spec cypress/e2e/accounts.cy.ts`, and then the **full** `npm run test:e2e:ci`. Compare it with the T001 baseline: the boot gate (`ready`) and the welcome-gated `ResumeRunModal` affect `boss-resume.cy.ts` and `run-loot.cy.ts` in particular, and every spec that passed in T001 must still pass.

**Checkpoint**: MVP. The game behaves as before plus a one-time welcome screen and an account screen; nothing needs the network.

---

## Phase 4: User Story 2 - Continue as guest (P1)

**Goal**: "Continue as guest" (welcome or account screen) creates exactly one remembered guest. Relaunches reuse it and never offer the guest choice again.

**Independent Test**: quickstart scenarios 2 (guest offline message) and 3.

- [X] T028 [P] [US2] Write failing server specs in `server/test/guest.spec.ts`:
  - `POST /auth/guest` → `201 TokenPairResponse`: `refreshToken` matches `^[A-Za-z0-9_-]{43}$`, `accessToken` is a JWT whose `kind` claim is `"guest"`, `accessTokenExpiresIn` is `600`, and `account` = `{ id: <uuid>, kind: "guest", email: null, emailVerified: false, createdAt: <ISO> }`
  - the session row has `absolute_expires_at = NULL`
  - `GET /auth/me` with that access token → `200 { account }` with the same `id`
  - two calls create two different ids
  - the 11th `POST /auth/guest` from one IP within an hour → `429 { code: "RATE_LIMITED" }` with a `Retry-After` header (contracts/auth-api.md "Rate limits")
  - `GET /auth/me` without a token → `401 SESSION_INVALID`
  - (FR-003) `Object.keys(body.account).sort()` equals `["createdAt", "email", "emailVerified", "id", "kind"]` for both responses, and no response body contains `"password"` or `"scrypt$"`
- [X] T029 [US2] Make T028 pass.
  - `POST /auth/guest` in `auth.controller.ts` with `@Throttle({ default: { limit: 10, ttl: 3_600_000 } })`, and `GET /auth/me` behind `AccessTokenGuard`: it loads the account row (missing → `401 SESSION_INVALID`) and calls `SessionsService.touch`.
  - `AuthService.createGuest()` inserts the account and creates the session in one transaction, then returns `issueTokenPair(…)`.
  - Controllers declare return types from `src/types/api.ts` (`import type`).

  Run `npm run verify:server`.
- [X] T030 [P] [US2] Write failing client specs.
  - `useAuth.spec.ts` (extend) for `continueAsGuest()`:
    - success → the token set is saved through the `TokenStore`, the account is stored, `status` is `"guest"`, `welcomeSeen` is true, `endedReason` is `null`, and it returns `true`
    - write order (moved here from T022: this is the first action that stores a session): the token set is saved **before** the auth record (assert the call order on the fakes)
    - two calls without awaiting → `createGuest` is called once, and the second call returns `false`
    - `offline` → returns `false`, `lastError` maps to the offline text, `welcomeSeen` stays false, and the `TokenStore` stays empty
    - two-tab race: the fake `TokenStore` gets another set before `createGuest` resolves → the stored set wins, `deleteAccount` is called with `auth: { accessToken: <the new pair's access token> }` (no orphan guest), and `status` reflects the stored session
  - `WelcomeScreen.spec.ts`: `welcome-guest` calls `continueAsGuest`. While `busy` is `"guest"` the button is disabled and shows progress, and `welcome-skip` stays **enabled** (spec US2 AS8). On failure `auth-error` shows the mapped text and the screen stays open (FR-005a). With `available` false (no `VITE_API_BASE_URL`), the welcome screen still renders; `welcome-guest` shows "Accounts aren't available in this version." without calling the API, and `welcome-skip` works (user decision, quickstart 16).
  - `useAuth.spec.ts`: a guest creation that finishes after `dismissWelcome()` still stores the session.
  - `AccountView.spec.ts`: in the no-account state `account-guest` calls `continueAsGuest`. In the guest state `account-notice` equals "You're playing as a guest. This account is tied to this device. Add an email to keep it safe." and `account-guest` isn't rendered (FR-006).
- [X] T031 [US2] Write failing `accounts.cy.ts` block `describe("Accounts — guest (US2)")`. Intercept `POST /auth/guest` → 201 fixture and `GET /auth/me` → 200 with the same account.
  - **(a)** Welcome → `welcome-guest` → the welcome screen closes, `home-root` is visible, the stored auth record has the guest account, and `TOKENS_STORAGE_KEY` holds a token set. Reload → no welcome screen, and `GET /auth/me` was called exactly once with `Authorization: Bearer <the fixture accessToken>`.
  - **(c)** Expired access token: seed a token set whose `accessTokenExpiresAt` is in the past plus a guest account; intercept `POST /auth/refresh` → 200 with a new pair → after load, refresh was called once before `GET /auth/me`, and the stored refresh token is the new one.
  - **(d)** Ended session: seed an **email** account (guests never expire) with an expired access token; intercept refresh → `401 SESSION_EXPIRED` → open the account screen → no-account state with "Your session expired. Sign in again.", and both storage keys have no session.
  - **(b)** Offline: `cy.intercept("POST", "**/auth/guest", { forceNetworkError: true })` → `auth-error` shows the offline or unreachable text, the welcome screen stays, and `welcome-skip` still works.

  Run it and see it fail.
- [X] T032 [US2] Make T030 and T031 pass: `continueAsGuest` in `src/composables/useAuth.ts` (contracts/client-auth.md table), together with the shared building blocks it is the first to use: the single-flight helper for user actions, the `lastError` mapping, `storeSession(pair)` (token set first, then the record) and the token-set builder (reuse the expiry logic of `buildTokenSet` in `src/api/http.ts` or a shared pure helper, no second copy). None of them is exported beyond what `useAuth()` returns; the `welcome-guest` button in `WelcomeScreen.tsx`, the `account-guest` button and guest-state notice in `AccountView.tsx`, and an `auth-error` display shared by both. Run the client verification command, both type checks, and the accounts spec.

- [X] T066 [US2] Crash between the token and record writes (user decision 2026-10-13; data-model.md "Consistency at load"; research R11). Test-first in `useAuth.spec.ts`:
  - a stored token set with a record saying `welcomeSeen: false` → after `installAuth()` and a flush, `welcomeSeen` is true and is persisted (so `App` doesn't show the welcome screen)
  - `continueAsGuest()` while a session exists (`status` `"guest"`, `"email"` or `"unknown"`) → returns `false`, no `createGuest` request, nothing stored
  - (lock) no token set + `welcomeSeen: false` → `welcomeSeen` stays false

  Then implement in `useAuth.ts`. Run the client gate and `npm run typecheck:tests`.
- [X] T067 [US2] Late `fetchMe` results (user decision 2026-10-13; contracts/client-auth.md "Background work"; research R11). Test-first in `useAuth.spec.ts`, with the `@/api/auth` mock simulating what the http layer does:
  - **refresh during the call**: `fetchMe` is pending; the stored token set is replaced by a rotated one for the **same** session (new refresh token, as the interceptor's refresh does); it resolves with `emailVerified: true` → the cached account is updated (this is the case that used to be dropped)
  - **session replaced**: a new session is stored (generation bumped) while `fetchMe` is pending → the result is ignored
  - **session cleared**: `onSessionEnded` while pending → the result is ignored and `status` stays `"none"`
  - **different account** (user decision after review: no id check): a cached account `A` and a result for account `B` with an unchanged generation → applied, the cache becomes `B` (this is how a record left stale by a crash between the two writes is repaired)
  - **tokens without an account** (R11 recovery): the result is applied and `status` becomes the result's kind, even when the call refreshed first

  Then implement in `useAuth.ts`: an in-memory session generation bumped by `storeSession` and by the session-ended/cleared paths (including when another tab's newer set is found), captured before the store is loaded when `refreshAccount`/the install `fetchMe` starts; drop the refresh-token comparison; no account-id check. Run the client gate and `npm run typecheck:tests`.

**Checkpoint**: US1 + US2 make the P1 scope.

---

## Phase 5: User Story 3 - Guest upgrades to email/password (P2)

**Goal**: A guest adds an email and password and keeps the same identity; a verification email is sent.

**Independent Test**: quickstart scenario 5.

- [X] T033 [P] [US3] Write failing server specs in `server/test/upgrade.spec.ts`:
  - a guest access token + `{ email: " New@Mail.com ", password: "password1" }` → `200 UpgradeResponse` with the **same id**, `kind: "email"`, `email: "new@mail.com"`, `emailVerified: false`; the new access token's `kind` claim is `"email"` and its `sid` is unchanged
  - the response is an `UpgradeResponse` with **no** `refreshToken` field; the guest's existing refresh token still works on `/auth/refresh` (upgrade doesn't rotate); the session's `absolute_expires_at` is now + 90 days (clock)
  - a repeated upgrade call (lost response simulation) → `409 NOT_GUEST`
  - `outbox` has one message to `new@mail.com` with subject "Confirm your Gem Survivor email" containing `${PUBLIC_BASE_URL}/auth/verify-email?token=`
  - an email already used (another account, different case) → `409 EMAIL_TAKEN`, and the guest is unchanged (`/auth/me` still says `guest`)
  - called by an email account → `409 NOT_GUEST`
  - `password: "short"` → `400 VALIDATION_FAILED` with `fields.password`
  - a bad email → `fields.email`
  - an unknown field → 400
  - the email sender resolving `false` → still `200`
  - no access token → `401 SESSION_INVALID`
  - rate limits (contracts/auth-api.md "Rate limits", Constitution VII): the 11th upgrade attempt from one IP within an hour (different guests) → `429 RATE_LIMITED` with `Retry-After`; the 6th attempt for **one** guest within an hour (e.g. repeated `EMAIL_TAKEN`, different IPs via `X-Forwarded-For`) → `429`; after advancing the clock 1 hour the guest can try again
  - `{ email: 123, password: "password1" }` → `400 VALIDATION_FAILED` with `fields.email` (not `500`); `a@b` (no dot after `@`) → `fields.email`; a 255-character address → `fields.email`
- [X] T034 [US3] Make T033 pass.
  - `server/src/auth/dto/credentials.dto.ts`: `CredentialsDto implements CredentialsRequest`. On `email`: a `@Transform` that trims and lower-cases **only when `typeof value === "string"`** (otherwise it returns the value unchanged, so `@IsString()` rejects it with a 400), then `@IsString()`, `@MinLength(3)`, `@MaxLength(254)` and `@Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)` (the contract regex; no `@IsEmail()`). On `password`: `@IsString() @MinLength(8) @MaxLength(128)`.
  - Rate limits on `POST /auth/upgrade`: `@Throttle({ default: { limit: 10, ttl: 3_600_000 } })` per IP, plus a per-account in-memory limiter (5 / hour, keyed on the account id) checked before any work. Create it here as a generic keyed fixed-window counter in `server/src/auth/window-limiter.ts` (using `CLOCK`); T038, T047 and T051 reuse the class with their own settings. over the limit → `429 RATE_LIMITED` with `Retry-After`.
  - `POST /auth/upgrade` in the controller (behind `AccessTokenGuard`): it loads the account row and decides `NOT_GUEST` from the row's `kind`, never the token's `kind` claim; in one transaction, a conditional `UPDATE … WHERE id = $1 AND kind = 'guest'` setting `kind`, `email`, `password_hash`, `upgraded_at`, plus `SessionsService.setEmailLimits(sessionId)` (data-model.md "Server invariants"). It returns an `UpgradeResponse` (a new access token with `kind: "email"`, `accessTokenExpiresIn`, and the account) and **no** refresh token: the server only has its hash, and the client keeps the one it stored. A unique-violation maps to `EMAIL_TAKEN`. The verification token is issued and sent after commit; a send failure is logged without details.

  Run `npm run verify:server`.
- [X] T035 [P] [US3] Write failing client specs.
  - `useAuth.spec.ts`: `upgrade(email, password)` → success saves a token set with the **new access token and the refresh token currently in the `TokenStore`** (the test rotates the stored refresh token while `upgrade` is pending, as the interceptor would, and asserts the rotated one is kept, not the one present at the start), and replaces the cached account (same id, `status` `"email"`). `NOT_GUEST` (an earlier upgrade whose response was lost) → `refreshAccount()` runs; when it returns the same id with `kind: "email"`, `upgrade` returns `true`. `EMAIL_TAKEN` → `lastError` maps to the taken text, and the session and account are unchanged.
  - `tests/unit/components/AccountCredentialsForm.spec.ts` for `<AccountCredentialsForm mode="upgrade" | "signin" | "register" />`:
    - invalid input shows `auth-field-error-email` / `auth-field-error-password` and **doesn't** call the action (FR-013)
    - valid input calls the mode's action with the raw values
    - while busy, `auth-submit` is disabled
    - on `EMAIL_TAKEN` a "Sign in instead" control calls `onSwitchToSignIn`
    - opening the form while `navigator.onLine` is false shows the offline text immediately (spec US3 AS4)
  - `AccountView.spec.ts`: in the guest state `account-upgrade` opens the form in upgrade mode.
- [X] T036 [US3] Make T035 pass: `upgrade` in `useAuth.ts`, `src/components/meta/AccountCredentialsForm.tsx`, and the `account-upgrade` entry in `AccountView.tsx`. The form doesn't call `useAuth` itself. It takes `mode` and an `onSubmit(email, password): Promise<boolean>` prop from its parent, plus `onSwitchToSignIn` (used for `EMAIL_TAKEN`), so it is complete for all three modes now. In this story only `AccountView` uses it, in upgrade mode; US4/US5 add the other callers. Run the client verification command and `npm run typecheck:tests`.

**Checkpoint**: a guest can become an email account with the same identity.

---

## Phase 6: User Story 4 - Sign in to an existing account (P2)

**Goal**: Sign in with email and password on any device. Failures are generic and rate-limited. Signing in from a guest warns first.

**Independent Test**: quickstart scenarios 7, 8, 9, 12 (the sign-in half).

- [X] T037 [P] [US4] Write failing server specs in `server/test/login.spec.ts` (create an email account by upgrading a guest through the API, since register arrives in US5):
  - the correct credentials (with different email case and spaces) → `200 TokenPairResponse` with a **new** session (a different `sid` from the upgrading session), `absolute_expires_at` = now + 90 days
  - both sessions' access tokens work
  - a wrong password and an unknown email → **identical** status and JSON body (`401 INVALID_CREDENTIALS`) (SC-008)
  - the password hasher's `verify` is called once in both cases. Inject it as a `PASSWORD_HASHER` provider (`{ hash, verify }` from `password.ts`) and override it in the test with a counting wrapper; don't spy on module exports. The unknown email is verified against `DUMMY_PASSWORD_HASH`.
  - for an **unknown** email, the 6th attempt within 15 minutes also returns `429` (otherwise the limiter would reveal which emails exist, SC-008)
  - 5 failed attempts for one email, then a 6th with the **correct** password within 15 minutes → `429 RATE_LIMITED`. After advancing the clock 15 minutes it succeeds. A success before the limit resets the failure count.
  - 21 requests from one IP within 15 minutes → the 21st is `429`
  - **reset race**: a `PASSWORD_HASHER` override whose `verify` changes the account's `password_hash` in the database (as a concurrent reset would) before resolving `true` → `401 INVALID_CREDENTIALS` and no session row is created
- [X] T038 [US4] Make T037 pass.
  - `server/src/auth/login-limiter.ts`: an in-memory per-email failure window (5 / 15 min) built on the `window-limiter.ts` class from T034, using `CLOCK`.
  - `PASSWORD_HASHER` provider in `auth.module.ts` wrapping `password.ts`; every service uses it instead of importing the functions.
  - `POST /auth/login` with `@Throttle({ default: { limit: 20, ttl: 900_000 } })`: look up by normalized email (the limiter keys on the normalized email whether or not it exists); always run the hasher's `verify` (against the dummy hash when there's no email account); check the limiter before verifying; then, in one transaction, lock the account row (`SELECT … FOR UPDATE`), check that `password_hash` still equals the hash just verified (otherwise `401 INVALID_CREDENTIALS`), and create the session with `SessionsService.create(accountId, "email")` inside that transaction; return `issueTokenPair` (data-model.md "Server invariants").

  Run `npm run verify:server`.
- [X] T039 [P] [US4] Write failing client specs.
  - `useAuth.spec.ts` for `signIn`:
    - success saves the new token set, sets `welcomeSeen` and clears `endedReason`. Then the best-effort cleanup of the **previous** session (contracts/client-auth.md `signIn`; research R11 "Abandoned guest"):
      - previous **guest**: `refresh` is called with the previous refresh token, then `deleteAccount` with `auth: { accessToken: <the refreshed access token> }` (not the old, possibly expired one); `logout` isn't called
      - previous **`"unknown"`** whose refresh returns a **guest** account → deleted as above; whose refresh returns an **email** account → only `logout` (with the refreshed refresh token), never `deleteAccount`
      - previous **email** session → `logout(previousRefreshToken)` only, no refresh
      - the refresh or the delete fails with an `api` error → falls back to `logout`; with `offline` / `timeout` / `unreachable` → the refresh token goes to `addPendingRevocation`
      - the refresh returns `401` → nothing else is called
      - in every case the new session stays stored, `signIn` returns `true`, and `onSessionEnded` isn't called
    - with `available` false, `signIn` returns `false` without a request and `lastError` is `disabled`
    - `INVALID_CREDENTIALS` → the exact text "Email or password is incorrect."
    - `RATE_LIMITED` → the too-many-attempts text
    - the save (`useGameState().snapshot()`) is identical before and after sign-in (spec US4 AS4)
  - `tests/unit/components/ConfirmDialog.spec.ts`: `confirm-dialog` renders the message, `confirm-cancel` emits `cancel`, `confirm-accept` emits `accept`, and an optional extra action (`confirm-upgrade-first`) renders only when passed and emits `extra`.
  - `AccountView.spec.ts`:
    - in the no-account state, `account-signin` opens the form in signin mode
    - in the guest state, `account-signin` first shows `confirm-dialog` with "This guest account can't be recovered once you leave it. Continue?" and three buttons: Cancel keeps the guest; `confirm-upgrade-first` opens the upgrade form; Continue opens the sign-in form (FR-022)
    - for an upgraded (email) account no warning is shown
    - in the `"unknown"` state `account-signin` shows the same warning
    - guest → `account-upgrade` → `EMAIL_TAKEN` → "Sign in instead" → submitting the sign-in form first shows the same guest warning, and Cancel keeps the guest (FR-022)
  - `WelcomeScreen.spec.ts`: `welcome-signin` shows `AccountCredentialsForm` in signin mode **inside** the welcome screen (it isn't `AccountView`, which sits below the welcome layer); a back control returns to the four choices; on success the welcome screen closes. While a guest session exists the welcome screen isn't shown at all, so no guest warning is needed here.
- [X] T040 [US4] Write a failing `accounts.cy.ts` block `describe("Accounts — sign in (US4)")`:
  - intercept `POST /auth/login` → 401 `INVALID_CREDENTIALS` → `auth-error` has "Email or password is incorrect."
  - then intercept → 200 → the account screen shows the email

  Run it and see it fail.
- [X] T041 [US4] Make T039 and T040 pass: `signIn` in `useAuth.ts`, `src/components/meta/ConfirmDialog.tsx`, the sign-in wiring in `AccountView.tsx` and `WelcomeScreen.tsx`. Run the client verification command, both type checks, and the accounts spec.

- [X] T068 [US4] Keyboard capture only during a run (user decision 2026-10-13; found in T041: Phaser's key captures blocked typing in the account forms). Phaser's keyboard captures are global and survive the end of a run, so outside a run the account forms couldn't receive w/a/s/d, space or the arrow keys.
  - Keep the WASD change already made in `src/game/input/InputAdapter.ts` (`addKeys(…, false)`).
  - Test-first (unit, with the existing Phaser stub): when a run ends (scene shutdown / run end), the keyboard's global captures are released (`clearCaptures()` / `disableGlobalCapture()` or equivalent); when a run starts (scene create), capture is enabled again for the cursor keys and space. Gameplay input during a run is unchanged.
  - Cypress (in `accounts.cy.ts`): after a run has started and ended (or simply in the lobby after boot), typing `"a b"` with arrow-key edits into `auth-password` keeps the space and the edits.
  - Stay within `src/game/` for the game change; no new bridge events unless strictly needed (Constitution I).

  Run the client gate, both type checks, the accounts spec and the full `npm run test:e2e:ci` (compare with the latest baseline).
- [X] T069 [US4] Faster, stable server test setup (user decision 2026-10-13; found in T041: `verify:server` failed about 2 of 5 runs with "Hook timed out in 10000ms" in PGlite `beforeEach`).
  - `server/test/login.spec.ts` (and any other spec that counts hasher calls): wrap a cheap fake hasher (e.g. a reversible `fake$<plain>` format) in the counting `verify` wrapper instead of real scrypt; real scrypt stays covered by `password.spec.ts`. Also assert that the unknown-email `verify` call receives `DUMMY_PASSWORD_HASH`, and check `Retry-After` on the unknown-email 429.
  - `server/test/helpers/testDb.ts` / `testApp.ts`: run the migrations once per worker into a template PGlite database and give each test a clone (`PGlite.clone()` or `dumpDataDir` / `loadDataDir`), keeping per-test isolation (fresh data, fresh in-memory limiters and revocation list).
  - `server/test/upgrade.spec.ts` (and any other spec doing many real hashes) uses `fakeHasher` too, keeping the real hasher only for the test that asserts the stored `scrypt$` format (added in the polish review: under machine load these specs timed out).
  - Report the suite's wall time before and after. Then run `npm run verify:server` 5 times in a row (each with a hard timeout); all must pass. If any still fails, report it rather than raising timeouts.

**Checkpoint**: email accounts can sign in on any device; failures are generic and rate-limited.

---

## Phase 7: User Story 5 - Create an email account directly (P2)

**Goal**: A player with no account registers a new email account; a verification email is sent.

**Independent Test**: quickstart scenario 6's preconditions (register, then verify).

- [X] T042 [P] [US5] Write failing server specs in `server/test/register.spec.ts`:
  - `{ email: " Player@Mail.com ", password: "password1" }` → `201 TokenPairResponse` with `kind: "email"`, `email: "player@mail.com"`, `emailVerified: false`; the session's `absolute_expires_at` is now + 90 days
  - `outbox` has one verification message
  - registering `PLAYER@mail.com` again → `409 EMAIL_TAKEN`
  - a sender failure still returns `201`
  - the 11th registration from one IP within an hour → `429`
  - validation as in T033
  - (FR-003) the response's `account` keys are exactly the five `AccountDto` keys, and the body contains neither `"password"` nor `"scrypt$"`
- [X] T043 [US5] Make T042 pass: `POST /auth/register` (`@Throttle` 10/hour), creating the account and session in one transaction, then issuing and sending the verification email. Run `npm run verify:server`.
- [X] T044 [P] [US5] Write failing client specs.
  - `useAuth.spec.ts`: `register` → saves the token set and the account, `welcomeSeen` true; `EMAIL_TAKEN` → the taken text.
  - `AccountView.spec.ts` / `WelcomeScreen.spec.ts`: `account-register` opens the form in register mode in `AccountView`, and `welcome-register` opens it **inside** the welcome screen (as in T039); on success the welcome screen closes. With `available` false, `welcome-register` and `welcome-signin` show "Accounts aren't available in this version." without opening a form or making a request.
- [X] T045 [US5] Make T044 pass: `register` in `useAuth.ts`, the register buttons in `AccountView.tsx` and `WelcomeScreen.tsx`. Run the client verification command and `npm run typecheck:tests`.

- [X] T070 [US5] Register vs another tab (user decision 2026-10-13; contracts/client-auth.md `register` row). Test-first in `useAuth.spec.ts`: while `register` is pending, the fake `TokenStore` gets another tab's set (a guest; then a case with an email session) → after success the registered pair is stored and the account is the registered one; the other session is cleaned up through the same code as `signIn`'s previous-session cleanup (guest: refresh then `deleteAccount` with the fresh token; email: `logout`; failure fallbacks and pending revocation as in T039); `register` returns `true`; no warning dialog. Reuse the existing cleanup helper, no second copy. Run the client gate and `npm run typecheck:tests`.

**Checkpoint**: every way to get an email account works.

---

## Phase 8: User Story 7 - Reset a forgotten password (P2)

**Goal**: "Forgot password" emails a 1-hour link to a server page where the player sets a new password. The request never reveals whether the email exists; the reset signs out every session and verifies the email.

**Independent Test**: quickstart scenario 10.

- [X] T046 [P] [US7] Write failing server specs in `server/test/passwordReset.spec.ts`:
  - `POST /auth/password-reset/request` for a registered email and for an unknown email → both `202 {}` with identical bodies. With an `InMemoryEmailSender` whose `send` is held pending (a deferred promise), both responses still arrive before the send completes, so the reply never waits on lookup-dependent work. Only the registered one adds an `outbox` message (subject "Reset your Gem Survivor password", link `${PUBLIC_BASE_URL}/auth/password-reset?token=`).
  - A second request invalidates the first link.
  - The 4th request within an hour for the same email → still `202`, no new message, and the **previous** link still works (no token was issued or invalidated).
  - The 11th request from one IP → `429`.
  - Malformed email → `400`.
  - `GET /auth/password-reset?token=<valid>`:
    - `200` HTML with a `<form method="post" action="/auth/password-reset">`, a hidden token and a password input with `minlength="8"`
    - headers `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and a `Content-Security-Policy` that includes `default-src 'none'`
    - the token is **not** consumed: the GET twice, then the POST, succeeds
  - `POST /auth/password-reset` (form-encoded) with a valid token and `password1234`:
    - renders the "Password changed" page
    - login with the old password → 401, with the new one → 200
    - **every** session created before the reset is gone: its access token gets `401 SESSION_INVALID` on `/auth/me` **immediately** (no clock advance, revocation list, SC-011) and its refresh token gets `401 SESSION_INVALID` on `/auth/refresh`
    - a sign-in right after the reset, in the same second (fixed clock), gets a session whose access token works (no `iat`-based revocation)
    - the account's `emailVerified` is true
    - reusing the link → the "no longer valid" page
  - An expired token (clock + 61 min) and an unknown token → the "no longer valid" page.
  - A too-short password → the form is rendered again with an error, and the token still works afterwards.
  - Any token value echoed in the HTML is HTML-escaped (send `"><script>` as the token → no raw `<script>` in the output).
  - Page routes return HTML (never JSON) in every case, including a missing token, a missing password field and an unknown extra form field. The `Content-Security-Policy` equals the one in contracts/auth-api.md "Page routes".
- [X] T047 [US7] Make T046 pass.
  - `server/src/auth/pages.ts`: pure functions returning HTML strings; escape every interpolated value; inline CSS; no JS.
  - `server/src/auth/pages.controller.ts`: `GET` / `POST /auth/password-reset`, setting the headers from contracts/auth-api.md "Page routes". `@SkipThrottle()` on the controller. Read the form body as a plain object and validate it by hand (the global `ValidationPipe` isn't applied to these handlers: no DTO class parameter). Never throw `HttpException`; always render HTML.
  - `POST /auth/password-reset/request` in `auth.controller.ts`, with a `PasswordResetRequestDto implements PasswordResetRequest`, `@Throttle` 10/hour per IP, and a per-email send cap of 3/hour in an in-memory limiter (reuse the `window-limiter.ts` class from T034 with different settings). The cap is checked **before** issuing a token, so a capped request changes nothing.
  - The reset transaction exactly as in data-model.md "Server invariants": it first locks the account row (`SELECT … FOR UPDATE`), then sets the hash, verifies the email, consumes the token, and calls `SessionsService.deleteAllForAccount(accountId, tx)` inside the same transaction; after the commit it passes the returned sids to `revokeSessionIds` (never revoke before commit). Nest's default body parser already handles the urlencoded form POST.
  - The reset **request** handler replies `202` first and then runs the lookup, the token issue and the send in the background (errors logged as name/code only), so the timing doesn't depend on whether the account exists (Constitution VII).

  Run `npm run verify:server`.
- [X] T048 [P] [US7] Write failing client specs.
  - `useAuth.spec.ts`: `requestPasswordReset(email)` calls the API with the raw email and returns `true` on `202`.
  - `tests/unit/components/ForgotPasswordForm.spec.ts`:
    - an invalid email shows a field error with no request
    - after a successful submit the text is exactly "If an account exists for that email, we've sent a reset link."
    - an offline error shows the offline text instead
  - `AccountCredentialsForm.spec.ts`: in signin mode `auth-forgot` opens `ForgotPasswordForm` pre-filled with the typed email.
- [X] T049 [US7] Make T048 pass: `requestPasswordReset` in `useAuth.ts`, `src/components/meta/ForgotPasswordForm.tsx`, and the `auth-forgot` link in `AccountCredentialsForm.tsx`. Run the client verification command and `npm run typecheck:tests`.

**Checkpoint**: P2 scope complete (US3, US4, US5, US7).

---

## Phase 9: User Story 6 - Verify the email (P3)

**Goal**: The verification link marks the account verified. The account screen shows the status and can resend.

**Independent Test**: quickstart scenario 6.

- [X] T050 [P] [US6] Write failing server specs in `server/test/verifyEmail.spec.ts`:
  - `GET /auth/verify-email?token=<from outbox>` → `200` HTML containing "Email verified", with the same security headers as T046; `/auth/me` then has `emailVerified: true`
  - opening it again → the "no longer valid" page
  - an expired token (clock + 25 h) and an unknown token → the "no longer valid" page
  - `POST /auth/verification/resend` (email account, unverified) → `204`, a new `outbox` message, and the **previous** link no longer works
  - already verified → `204` and no message
  - a guest → `409 NOT_GUEST`
  - the 4th resend within an hour → `429 RATE_LIMITED` with `Retry-After`, no new message, and the previous link still works (user decision: tell the player)
  - no access token → `401`
- [X] T051 [US6] Make T050 pass: `GET /auth/verify-email` in `pages.controller.ts` (the global error filter already treats it as a page route: make it render the **verify** invalid-link text for that path, not the reset text, and add a T050 case for a 4xx on that route), and `POST /auth/verification/resend` in `auth.controller.ts` (behind `AccessTokenGuard`; it loads the account row and decides `NOT_GUEST` from the row's `kind`, never the JWT `kind` claim; `@Throttle` 10/hour per IP, per-account send cap 3/hour that answers `429 RATE_LIMITED` with `Retry-After` when exceeded). Run `npm run verify:server`.
- [X] T052 [P] [US6] Write failing client specs.
  - `useAuth.spec.ts`: `resendVerification()` returns `true` on `204`; on `RATE_LIMITED` it returns `false` and `lastError` maps to "Too many attempts. Wait a few minutes and try again."
  - `AccountView.spec.ts` (email state):
    - `account-status` shows the email and `account-notice` shows "Not verified" plus an `account-resend` button when `emailVerified` is false, and "Verified" with no resend button when it's true
    - opening the view calls `refreshAccount()` once
    - a successful resend shows "Verification email sent."; a rate-limited one shows the too-many-attempts text instead
  - `tests/unit/components/AccountButton.spec.ts` (new): an email account with `emailVerified: false` shows the email initial with the unverified dot; with `true` there's no dot; a guest shows "Guest"; no account shows the cloud-off icon
- [X] T053 [US6] Make T052 pass in `useAuth.ts` and `AccountView.tsx` (`AccountButton` shows the unverified dot). Run the client verification command and `npm run typecheck:tests`.
- [X] T071 [P] [US6] Write failing client specs for FR-015a (Phase D finding 2026-10-14: verification only showed after a reload). Use fake timers and a fake `document.visibilityState`.
  - `AccountView.spec.ts` (email, `emailVerified: false`): after mount, `refreshAccount()` is called again every 3 s; "Waiting for verification…" shows next to "Not verified" while polling; once the account becomes verified, polling stops, the text is gone and "Verified" shows; no call starts while the previous one is pending; hidden document → no calls, visible again → polling resumes; 10 minutes after mount → no more polling calls and no waiting text; unmount → no more calls; a verified account, a guest and no account → no polling; a failed `refreshAccount()` shows no error and polling continues.
  - `useAuth.spec.ts`: after `installAuth`, `visibilitychange` to visible and window `focus` call `fetchMe` once when the cached account is email + unverified; never for verified, guest or no account, or while the document is hidden; two events within 3 s → one call; after the uninstall function runs, events trigger nothing.
- [X] T072 [US6] Make T071 pass: the listeners in `installAuth` (`src/composables/useAuth.ts`, cleaned up by its uninstall function) and the polling in `AccountView.tsx` (timers and listeners cleared in `onUnmounted`), as in contracts/client-auth.md "Verification re-checks". Reuse `refreshAccount()`; no server changes. Run the client verification command and `npm run typecheck:tests`.
- [X] T073 [US6] AccountView polling pauses offline and without a server (reviewer warning 1 on T072, user decision 2026-10-14). Test-first in `AccountView.spec.ts`: offline at mount → no polling calls and no "Waiting for verification…"; going offline stops both; going online again within the 10 minutes resumes them; `available` false → neither. Then in `AccountView.tsx` add `isOnline()` and `available` (through `useAuth()`) to the polling condition, with `online`/`offline` listeners removed in `onUnmounted`. Run the client gate and `npm run typecheck:tests`.
- [X] T074 [US6] Tests for the `installAuth` re-check guards (reviewer warning 2 on T072). In `useAuth.spec.ts`: a `visibilitychange`/`focus` event before initialization finishes (`ready` false) → no `fetchMe`; with no server configured (`VITE_API_BASE_URL` empty) → no `fetchMe`. Tests only, unless one fails. Run the client gate and `npm run typecheck:tests`.

**Checkpoint**: email verification works end to end.

---

## Phase 10: User Story 8 - Sign out (P3)

**Goal**: An email account signs out: the device returns to no account (no guest is created), the save stays, and this device's server session ends immediately (the account's other devices stay signed in; SC-011). Guests have no sign-out.

**Independent Test**: quickstart scenarios 11 and 12.

- [X] T054 [P] [US8] Write failing server specs in `server/test/logout.spec.ts`:
  - `POST /auth/logout { refreshToken }` → `204`. **Immediately** (no clock advance), that session's access token gets `401 SESSION_INVALID` on `/auth/me`, and its refresh token gets `401` on `/auth/refresh` (SC-011)
  - a second session of the same account still works
  - logout works with an **expired** access token (it needs only the refresh token)
  - logout of a guest session → `204` (used when a guest switches accounts; the client offers no guest sign-out)
  - logout with an unknown refresh token → `401 SESSION_INVALID`
  - missing body → `400`
- [X] T055 [US8] Make T054 pass: `POST /auth/logout` with a `RefreshDto` body (no access-token guard) → `SessionsService.revoke(refreshToken)`, which deletes the row and revokes the `sid`. Run `npm run verify:server`.
- [X] T056 [P] [US8] Write failing client specs.
  - `useAuth.spec.ts`:
    - `signOut()` (email account) → `logout` is called with the stored refresh token, the `TokenStore` is cleared, the account is cleared, and `status` is `"none"`
    - `createGuest` isn't called
    - when `logout` fails with `offline` / `timeout` / `unreachable`, the session is still cleared locally at once, and the refresh token is passed to `TokenStore.addPendingRevocation` (FR-020); on success nothing is added
    - the save (`useGameState().snapshot()`) is identical before and after (FR-020)
    - `welcomeSeen` stays `true` after sign-out, so the welcome screen doesn't come back (spec US2 AS7)
  - `AccountView.spec.ts`:
    - email state: `account-signout` signs out directly
    - guest state: **no** `account-signout` is rendered; the guest's actions are exactly `account-upgrade`, `account-signin` and `account-delete` (FR-020)
    - `"unknown"` state: **no** `account-signout` is rendered
- [X] T057 [US8] Make T056 pass in `useAuth.ts` and `AccountView.tsx`. Add `clearSession()` here with its first caller (no parameter until a reason changes behaviour) (record first, then the token set, R11; add a call-order test to T056's spec), and reuse it in T061. Run the client verification command and `npm run typecheck:tests`.

**Checkpoint**: sign-out works and never creates a guest.

---

## Phase 11: User Story 9 - Delete the account (P3)

**Goal**: Permanent deletion after confirmation (with the password for email accounts). The server keeps nothing, the email is free again, and the local save is untouched.

**Independent Test**: quickstart scenario 13.

- [X] T058 [P] [US9] Write failing server specs in `server/test/deleteAccount.spec.ts`:
  - email account + the wrong password → `401 INVALID_CREDENTIALS`, and the account still exists
  - missing password → `401`
  - the correct password → `204`
  - afterwards:
    - `accounts`, `sessions` and `email_tokens` have **no** rows for that id (SC-009)
    - the old access token → `401 SESSION_INVALID` on `/auth/me` **immediately** (no clock advance, SC-011), and the old refresh token → `401` on `/auth/refresh`
    - a second session of the same account is also refused immediately
    - login with the old credentials → `401 INVALID_CREDENTIALS`
    - registering the same email again → `201` with a **different** id
  - a guest + `{}` → `204` and the row is gone
  - (two-tab orphan cleanup, client-auth.md `continueAsGuest`, review note on T032) a freshly created guest deleted with its **own new** access token and `{}` → `204`; until this endpoint exists the client's orphan cleanup fails silently, so this case is what makes it work
  - **kind from the row**: a guest upgrades (`POST /auth/upgrade`), then calls delete with its **pre-upgrade** access token (whose `kind` claim still says `guest`) and `{}` → `401 INVALID_CREDENTIALS`, and the account still exists
  - an unknown field → `400`
- [X] T059 [US9] Make T058 pass: `DeleteAccountDto implements DeleteAccountRequest` (`@IsOptional() @IsString() @MaxLength(128) password`), and `POST /auth/account/delete` behind `AccessTokenGuard` → load the account row (missing → `401 SESSION_INVALID`) and take the kind from it, never from the JWT `kind` claim → for email accounts, check the per-email login limiter (the same 5 failures / 15 minutes as sign-in) and verify the password through `PASSWORD_HASHER` → in one transaction: `SessionsService.deleteAllForAccount(accountId, tx)` (returns the sids) and `DELETE FROM accounts WHERE id = $1` (cascade) → after the commit, `revokeSessionIds(sids)`. Run `npm run verify:server`.
- [X] T060 [P] [US9] Write failing client specs.
  - `useAuth.spec.ts`:
    - `deleteAccount(password?)` → `204` clears the `TokenStore` and the account, `status` `"none"`
    - `INVALID_CREDENTIALS` → the session is kept and `lastError` is set
    - `SESSION_INVALID` (session already ended elsewhere) → `onSessionEnded` handling clears the session (FR-019)
    - the save is unchanged
    - `welcomeSeen` stays `true` (spec US2 AS7)
  - `tests/unit/components/AccountView.spec.ts`:
    - `account-delete` opens `confirm-dialog` with "Permanently delete your account? Progress on this device stays."
    - for an email account a `delete-password` field is shown and required; for a guest it isn't
    - in the `"unknown"` state `account-delete` is rendered **disabled**, and it becomes enabled once `refreshAccount()` fills in the account
    - tighten the T056 guest-state test: the guest's actions are now **exactly** `account-upgrade`, `account-signin` and `account-delete`
    - Cancel changes nothing
    - after success the view shows the no-account state
- [X] T061 [US9] Make T060 pass: `deleteAccount` in `useAuth.ts`, and the delete flow in `AccountView.tsx` (reuse `ConfirmDialog` with an optional password slot). Run the client verification command and `npm run typecheck:tests`.

**Checkpoint**: all nine stories are implemented and unit-tested.

---

## Phase 12: Polish & Cross-Cutting

- [X] T062 (lock) Regression E2E. Extend `cypress/e2e/accounts.cy.ts` with `describe("Accounts — upgrade, register, sign out, delete (US3/US5/US8/US9)")`, using stubbed endpoints:
  - guest → `account-upgrade` → valid form → the email shown as "Not verified"
  - signed out → `account-register` → the email shown
  - email account → `account-signout` → the no-account notice, and no `POST /auth/guest` was made (`cy.get("@guest.all").should("have.length", 0)`)
  - email account → `account-delete` → enter the password → the no-account notice
  - guest → the account screen has no `account-signout` (FR-020)

  This is a regression lock written after implementation, so it is expected to pass on the first run. Each assertion maps to a behaviour already implemented and covered test-first by unit tests. If any fails, report it as a defect rather than weakening it. Run `npm run typecheck:cypress`.
- [X] T065 Real-Postgres concurrency suite (research R4, R16; user decision 2026-10-13). PGlite serializes transactions, so the row locks are only proven here. Test-first: write the specs, see them fail for the right reason where behaviour is missing (they may pass at once where the lock is already correct; mark those "(lock)").
  - Add `testcontainers` and `@testcontainers/postgresql` (latest stable compatible with Node 22 / CommonJS) as server dev dependencies; stated need: real Postgres for lock tests only.
  - `server/vitest.pg.config.mts` (`test.include: ["test-pg/**/*.spec.ts"]`, generous `testTimeout`/`hookTimeout`), and the script `test:pg` = `vitest run -c vitest.pg.config.mts` in `server/package.json`. `npm test` stays PGlite-only and Docker-free. Add `test-pg` to `lint`, the tsconfig `include` and the ESLint depth blocks (+ `boundary.spec.ts` cases) as needed.
  - `server/test-pg/helpers/pgApp.ts`: start one `PostgreSqlContainer` per file, run the migrations with `drizzle-orm/node-postgres/migrator`, and build the services/app against a `pg` Pool with at least 2 connections.
  - `server/test-pg/concurrency.spec.ts`:
    - **rotation lock**: transaction A locks a session row (`SELECT … FOR UPDATE`), changes it as a concurrent rotation would (e.g. current = hash(X), previous = hash(P)) and holds it; `SessionsService.rotate(P)` on another connection is still pending after 200 ms, completes only after A commits, and works from the fresh row (X ends up in `retired_refresh_tokens`, previous is still hash(P)). Without the code's `FOR UPDATE` it would overwrite A's change, so the test must fail then (review finding).
    - **parallel rotations**: hold the row lock in a separate transaction first, start two `rotate(P)` calls on separate connections, wait 200 ms, then commit → both succeed, one via the current path and one via the previous path; the row ends with exactly one new current hash, the loser's token is retired, and the session exists (holding the lock first removes the timing dependence).
    - **reset vs sign-in (recheck)**: a `PASSWORD_HASHER` override pauses sign-in after `verify` succeeds; a password reset commits meanwhile; sign-in then resumes → `401 INVALID_CREDENTIALS`, and no session for the old password exists.
    - **reset vs sign-in (lock)**: with sign-in paused after `verify`, a transaction changes the account's `password_hash` and stays open; sign-in is released and is still pending after 200 ms; after the commit it answers `401 INVALID_CREDENTIALS` with no session. Without sign-in's `FOR UPDATE` it would answer `200` early, so the test must fail then.
    - Release any paused request in a `finally`, so a failing test can't hang `afterAll`.
  - CI: add `{ name: "server-test-pg", command: "npm run test:pg" }` to the `server-checks` matrix (GitHub's `ubuntu-latest` runners have Docker). Test-first: update `tests/unit/ci/ciConfig.spec.ts`, `specs/002-ci-merge-gates/contracts/ci-checks.md` and the README CI section together.
  - If Docker isn't available on the machine running this task, don't install anything: report it, and leave the local run to the user (CI still runs it).

  Run `npm run verify:server`, `npm --prefix server run test:pg`, the client gate and `npm run typecheck:tests`.
- [X] T063 [P] Docs.
  - `README.md`: a "Server" section covering the layout (research R1), local run (quickstart "Run locally"), the env variables table (including how to generate `JWT_ACCESS_SECRET`), the auth design summary (10-minute JWT access tokens, rotating refresh tokens, revocation list; single instance until the list moves to Redis, research R17), migrations (`db:generate`, run at startup), the Railway / Resend / Netlify deploy steps (quickstart "Deploy"), and a link to the CI section (T006 already updated that section for `server-checks`).
  - `CLAUDE.md` "Commands": add `npm run verify:server` and state that server tasks must pass it too; add a "Server" bullet under "Project Structure & Architecture" (`server/` NestJS; type-only sharing from `src/types`; no value imports from the game).
  - `.gitignore` (root): nothing new is needed unless `server/.env` isn't already covered (it is, by `server/.gitignore`). Leave it unchanged otherwise.
- [X] T064 Full verification.
  - Run `npm run lint && npm run build && npm test`, `npm run typecheck:tests`, `npm run typecheck:cypress`, `npm run verify:server`, `npm --prefix server run test:pg` (needs Docker; otherwise say so) and `npm run test:e2e:ci`.
  - Compare against T001: the unit test count only grew, and every previously passing E2E spec still passes.
  - Run `npm --prefix server run build` and repeat T017's `dist/` check (no `../src` or `@/types` references).
  - The boot check of the built server against a real Postgres is a **user gate item**: the user runs quickstart "Run locally" (including its production-path check). Run it here only if a local Postgres is already available; otherwise say it was left to the user.

  Report the results. Change no source files in this task.

---

## Dependencies & Execution Order

- **Setup (T001–T006)** → **Foundational (T007–T024)** → story phases.
- **Within Foundational**:
  - T007 comes first (both sides use it).
  - Server chain: T008→T009, T010→T011, T012→T013 (needs T011), T014→T015 (needs T011, T013), T016→T017 (needs T013).
  - Client chain: T018→T019, T020→T021, T022→T023 (needs T019, T021), then T024.
  - The server and client chains are independent of each other.
- **Stories**:
  - US1 (T025–T027) needs only the client foundation.
  - US2 needs US1's screens (`WelcomeScreen`, `AccountView`).
  - US3 needs US2 (a guest to upgrade) and T015 (email).
  - US4 needs US3 (`AccountCredentialsForm`; email accounts exist via upgrade in its server tests).
  - US5 needs US4's form wiring.
  - US7 needs US4 (the sign-in form hosts "Forgot password").
  - US6 needs US3 or US5 (email accounts).
  - US8 and US9 need US2 (sessions) and US4 (`ConfirmDialog`).
- **Polish (T062, T065, T063, T064)**: after all stories. T065 needs T038 (login lock) and T047 (reset lock); T064 runs last.
- **Within each story**: the server test → server implementation and the client test → client implementation pairs are independent of each other ([P] on the test tasks). The Cypress task comes before the client implementation that it verifies.

### Parallel opportunities

- T008, T010, T012, T014, T016 (server test writing) alongside T018, T020 (client test writing). The implementation tasks are serialized per chain.
- In every story phase, the server test task and the client test task are both [P].

## Implementation Strategy

1. **MVP = Setup + Foundational + US1**: the server exists and is deployable, and the client shows the welcome screen and the account screen and stays fully offline-safe.
2. **P1 complete = + US2**: guests.
3. **P2 = US3, US4, US5, US7**: email accounts and recovery.
4. **P3 = US6, US8, US9**: verification UI, sign-out, deletion.
5. **Polish**: the full E2E, docs, final verification.

Suggested implementer batches (one at a time, per the coordinator workflow):
1. T001–T006
2. T007–T017 (server foundation)
3. T018–T024 (client foundation)
4. T025–T027 (US1)
5. T028–T032, T066, T067 (US2)
6. T033–T036 (US3)
7. T037–T041, T068, T069 (US4)
8. T042–T045, T070 (US5)
9. T046–T049 (US7)
10. T050–T053 (US6)
11. T054–T057 (US8)
12. T058–T061 (US9)
13. T062, T065
14. T063–T064
15. T071–T072 (Phase D fix, FR-015a)
16. T073–T074 (reviewer warnings on T072)
