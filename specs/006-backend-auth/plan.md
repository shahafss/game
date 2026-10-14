# Implementation Plan: Backend & Player Accounts

**Branch**: `006-backend-auth` | **Date**: 2026-10-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/006-backend-auth/spec.md`

## Summary

Add an online game server in `server/` (NestJS 11, SWC build, Vitest; Postgres via Drizzle; deployed on Railway) and an optional account layer in the client. The server issues **guest** and **email/password** accounts and scrypt-hashed passwords (R6). Sessions use 10-minute JWT access tokens and rotating opaque refresh tokens, of which only the hash is stored. Reuse detection with a 30 s race grace period catches stolen tokens (R16). An in-memory revocation list ends sessions instantly (R17). Email sessions expire after 14 days idle or 90 days total; guest sessions never expire on a schedule (R5). It sends verification and password-reset emails through Resend (R7) and serves the link pages itself as plain HTML (R8). It rate-limits sign-in, account creation, upgrade and email endpoints (R9) and supports permanent account deletion.

The client gains:
- `src/types/api.ts`: the shared contract types; the server imports them type-only (R3, FR-030)
- `src/api/`: an Axios instance with a single-flight, cross-tab refresh-and-retry interceptor, wrapped so it never throws, plus mapping of offline, timeout and unreachable errors (R10)
- `useAuth`: a singleton composable. It keeps a non-secret `AuthRecordV1` and keeps the tokens behind a `TokenStore` interface, both through `usePersistence` (R11). M17 swaps in Keychain/Keystore. `SaveFileV1` is unchanged.
- account UI: a one-time `WelcomeScreen` before the lobby (it holds back the resume offer until it closes, R13), an `AccountButton` in `HomeView`, and a full-screen `AccountView` with the forms and confirmations

Nothing runs automatically except a background `GET /auth/me` when a session already exists. A guest is created only from a button (FR-005). Every network failure leaves the game fully playable (FR-027). No save data is uploaded (FR-029). CI gains a `server-checks` job (R15). Existing E2E specs are kept stable by seeding `welcomeSeen` (R14).

## Technical Context

**Language/Version**:
- Client: TypeScript ~6.0 (strict), TSX via `@vitejs/plugin-vue-jsx`.
- Server: TypeScript `~5.9` (the latest 5.x line, which NestJS 11 supports; pinned separately from the client's `~6.0`), strict, Node 22 (`.nvmrc`), CommonJS.

**Primary Dependencies**:
- Client: Vue 3.5, Phaser 4 (untouched), `@emotion/css`, `@capacitor/preferences`, and **new**: `axios` (R10; the stated need is the refresh-and-retry interceptor).
- Server (new, in `server/package.json` only):
  - runtime: `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/throttler`, `@nestjs/jwt`, `class-validator`, `class-transformer`, `reflect-metadata`, `rxjs`, `drizzle-orm`, `pg`
  - dev: `@nestjs/cli`, `@swc/core`, `@swc/cli`, `drizzle-kit`, `@electric-sql/pglite`, `vitest`, `unplugin-swc`, `supertest`, `typescript`, `typescript-eslint`, `eslint`, `@types/*`

**Storage**:
- Server: Postgres with the tables `accounts`, `sessions`, `email_tokens` ([data-model.md](data-model.md)).
- Server memory: the revocation list and the rate limiters (single instance, R17).
- Client: new keys `gem-survivor.auth.v1` (non-secret) and `gem-survivor.tokens.v1` (only through `TokenStore`), both through `usePersistence` (Capacitor Preferences → `localStorage`). The save key, its shape and `SAVE_VERSION` are unchanged.

**Testing**:
- Client: Vitest + happy-dom (`tests/unit/**`): `api/http` and `api/client` (Axios with a stubbed adapter), `data/authValidation`, the `usePersistence` auth record and token store, `useAuth`, components, and boundary-guard cases.
- Client: Cypress (`cypress/e2e/accounts.cy.ts`) with `cy.intercept` stubs.
- Server: Vitest (`server/test/**`): unit tests for the password, token and rate-limit helpers, and HTTP integration tests through `supertest` against a Nest app on PGlite with an in-memory email sender. There's also a server boundary-guard test.
- Server: a small concurrency suite (`server/test-pg/**`, `npm run test:pg`) against a real Postgres started by Testcontainers, proving the row locks PGlite can't (R4, R16; T065). It needs Docker; it runs in CI as the `server-test-pg` check.

**Target Platform**: Mobile-first web (Netlify) and later Capacitor iOS/Android; the server runs on Railway (Linux, Node 22).

**Project Type**: Game client (Vue + Phaser SPA) + web service (REST/JSON) in one repo.

**Performance Goals**:
- Client: no change to any Phaser hot path. Startup adds one small storage read before `ready`, with no network wait (SC-001: under 1 s added).
- Server: hobby scale. Sign-in deliberately costs one scrypt hash (~50–100 ms).

**Constraints**:
- The game must be fully playable offline, without an account or a server (FR-027).
- Client requests time out after 10 s, with a 12 s overall deadline per call (SC-006).
- Logs never contain secrets or emails.
- Every server timestamp (JWT `iat`/`exp` checks, `bootTime`, every timestamp column) comes from the injectable `CLOCK`, never from `Date.now()` in services or a database `now()` default.
- The single server instance makes the in-memory rate limits and the migrations at startup correct (R12).

**Scale/Scope**:
- Server: one service, about 12 endpoints, 3 tables.
- Client: about 6 new components, 1 composable, 3 `src/api` files, 1 type file, 1 messages file.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design. Result: PASS against constitution v1.2.1. Axios and JWT follow `plan.md` §16 and the user's 2026-10-13 decisions.*

| Principle | Check | Status |
|---|---|---|
| I. Bridge-Only Boundary | No `src/game/` or bridge changes; accounts live only on the Vue side. New pure modules: `src/types/api.ts` (shared-module rule applies), `src/api/` (new ESLint block: no Vue, Phaser, components, composables or game; `boundaryGuard.spec.ts` cases added). Components must not import `@/api/*` directly. The server may only `import type` from `@/types/*`, enforced by `server/eslint.config.mjs` and a server boundary test. `src/api` receives the `TokenStore` through `configureApi`, so it never imports a composable. | PASS |
| II. State Ownership & Save Integrity | `SaveFileV1` and `SAVE_VERSION` unchanged. The new auth record and token set are written only through `usePersistence` (`updateAuthRecord`, `createPreferencesTokenStore`), normalized with defaults, and never touched by `wipeSave`. No network dependency in any game path (FR-027); round-trip tests for the auth record. Old saves load unchanged (SC-007: the existing schema tests plus a new "save untouched by auth actions" test). | PASS |
| III. Test-First | Every task pairs a failing test first: server tests per endpoint and invariant, client unit tests per module, and a Cypress spec for the welcome and account flows. Existing E2E specs aren't weakened: the global seed only sets `welcomeSeen` (R14). The verification gate is extended with `npm run verify:server` for server tasks. | PASS |
| IV. Strict TypeScript & House Style | No `any` (server ESLint applies the same rule); `import type`; no semicolons, 2 spaces (Prettier on both); TSX `defineComponent` with named exports; emotion object styles at the bottom of the file; `rem` units. Server code follows Nest conventions (classes and decorators), which the constitution doesn't forbid. | PASS |
| V. Mobile-First Performance | Touch-sized buttons; full-screen overlays with `translateZ(0)`; `useAuth` sets up no subscriptions that need cleanup in Phaser; `installAuth` returns a dispose function called in `App`'s `onUnmounted`. | PASS |
| VI. Simplicity & Small Systems | One client dependency (`axios`), with a stated need: the refresh-and-retry interceptor (R10). Each server dependency has a stated need (R2, R4, R5, R9). The JWT + refresh + revocation design is the user's explicit choice for scaling readiness (R5, R16, R17). No Redis or queue (single instance). Dev-only email logging is gated by `NODE_ENV` being `development` or `test`. | PASS |
| Tech & Platform Constraints / VII. Server & Account Security | Constitution amended to **v1.2.0**, clarified as **v1.2.1** (2026-10-13, before implementation, user decisions): the server stack, the `src/api` and server import rules, `verify:server` in the gate, and the security baseline (no secrets in the repo, scrypt, hashed tokens, no secrets or emails in logs, no account enumeration on sign-in or reset; registration and upgrade may report a taken email and are rate-limited). The plan follows all of them (R5–R9, R16, R17). | PASS |
| Workflow | The Spec Kit gates are followed; agents don't change git state or create external accounts. | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/006-backend-auth/
├── plan.md              # This file
├── research.md          # R1–R17 decisions
├── data-model.md        # DB tables, shared contract types, AuthRecordV1, useAuth state
├── quickstart.md        # Automated + manual validation, local run, deploy steps
├── contracts/
│   ├── auth-api.md      # HTTP endpoints, errors, validation, rate limits, emails, env
│   └── client-auth.md   # src/api, useAuth, UI states/texts/testids, persistence, Cypress support
└── tasks.md             # /speckit-tasks output
```

### Source Code (repository root)

```text
server/                               # NEW — independent npm project (R1)
├── package.json  package-lock.json   # "type": "commonjs"; scripts: start:dev, build, start:prod, lint, typecheck, test, verify, db:generate
├── nest-cli.json  .swcrc             # SWC builder, typeCheck false (R2)
├── tsconfig.json                     # strict; paths "@/*" → "../src/*" for type-only sharing (R3); no baseUrl unless the SWC build check in T017 needs it
├── eslint.config.mjs                 # ESM file name: the package is CommonJS (typescript-eslint, no-explicit-any, type-only rule for "@/*", R3)
├── vitest.config.mts                 # unplugin-swc
├── drizzle.config.ts
├── .env.example
├── drizzle/                          # generated SQL migrations
├── src/
│   ├── main.ts                       # bootstrap: trust proxy, CORS, ValidationPipe, error filter, migrate, listen
│   ├── app.module.ts
│   ├── config/config.ts              # env parsing + validation (contract table)
│   ├── db/schema.ts  db.module.ts  migrate.ts
│   ├── common/api-error.filter.ts    # maps everything to ApiErrorBody
│   ├── health/health.controller.ts
│   ├── auth/
│   │   ├── auth.module.ts  auth.controller.ts  auth.service.ts
│   │   ├── sessions.service.ts  access-tokens.service.ts  revocation-list.ts
│   │   ├── access-token.guard.ts  current-session.decorator.ts
│   │   ├── email-tokens.service.ts  password.ts  tokens.ts  window-limiter.ts  login-limiter.ts
│   │   ├── pages.controller.ts  pages.ts       # verify / reset HTML (R8)
│   │   └── dto/*.ts                           # class-validator DTOs implementing src/types/api.ts
│   └── email/email.module.ts  email-sender.ts (interface + Resend/Console/InMemory)  templates.ts
└── test/                             # Vitest: unit + supertest integration on PGlite, boundary guard

src/
├── types/api.ts                      # NEW shared contract types (server imports these, type-only)
├── types/auth.ts                     # NEW client-only AuthRecordV1
├── vite-env.d.ts                     # NEW (if needed) VITE_API_BASE_URL typing
├── api/http.ts  client.ts  auth.ts   # NEW: Axios instance + refresh interceptor, ApiResult wrapper, endpoint functions (no Vue)
├── data/authValidation.ts            # NEW validation rules + constants (forms import these)
├── data/authMessages.ts              # NEW player-facing texts
├── composables/useAuth.ts            # NEW
├── composables/usePersistence.ts     # + loadAuthRecord / updateAuthRecord / AUTH_KEY / TOKENS_KEY / createPreferencesTokenStore
├── components/meta/WelcomeScreen.tsx  AccountButton.tsx  AccountView.tsx
│                    AccountCredentialsForm.tsx  ForgotPasswordForm.tsx  ConfirmDialog.tsx   # NEW
├── components/meta/HomeView.tsx      # + AccountButton; ResumeRunModal gated on welcome (AccountView itself renders in App)
├── App.tsx                           # + installAuth(); shell after ready; + AccountView; + WelcomeScreen
└── styles/tokens.ts                  # + zIndex.account, zIndex.welcome

tests/unit/api/*.spec.ts  tests/unit/composables/useAuth.spec.ts  tests/unit/persistence/authStorage.spec.ts
tests/unit/components/{WelcomeScreen,AccountView,AccountCredentialsForm}.spec.ts
tests/unit/ci/boundaryGuard.spec.ts  ciConfig.spec.ts          # updated
cypress/e2e/accounts.cy.ts  cypress/support/{e2e,storage}.ts    # new spec + global seed (R14)
eslint.config.js                      # + src/api block; components may not import @/api
.github/workflows/ci.yml              # + server-checks job; ci-ok needs it (R15)
specs/002-ci-merge-gates/contracts/ci-checks.md                 # updated with ci.yml
.env.development                      # NEW: VITE_API_BASE_URL=http://localhost:3000
package.json                          # + "verify:server" script
CLAUDE.md  README.md                  # server commands, env, deploy notes
```

**Structure Decision**: the client stays at the repository root, exactly as it is today. The server is a sibling project in `server/` with its own toolchain (R1), and it shares only types, through a type-only path alias (R3). The ESLint configs and boundary tests enforce this in both directions.

## Implementation order (for tasks)

1. **Shared contract and CI skeleton**: `src/types/api.ts`, `server/` scaffold (package, tsconfig, SWC, ESLint, Vitest, boundary test, health endpoint), the `server-checks` CI job, `ciConfig.spec.ts` + `ci-checks.md`, the `verify:server` script.
2. **Server foundation**: config validation, the Drizzle schema and first migration, the PGlite test harness, the error filter, the password and token helpers, email plumbing (tests first).
3. **Server session core**: access tokens (JWT), the revocation list, `AccessTokenGuard`, sessions with rotation, reuse detection and expiry, and `POST /auth/refresh`. Integration tests first, using a guest-creation helper.
4. **Client foundation**: `src/types/auth.ts`, `src/data/authValidation.ts` + `authMessages.ts`, the `TokenStore` + auth record in `usePersistence`, the `src/api` Axios layer with the refresh interceptor, the `useAuth` core, the ESLint `src/api` block + boundary cases, `.env.development`, the Cypress global seed.
5. **Story phases in priority order**: US1 → US2 → US3 → US4 → US5 → US7 → US6 → US8 → US9. In each, server tests and implementation come first, then client tests (unit + Cypress) and implementation.
6. **Polish**: the real-Postgres concurrency suite (T065), the regression E2E, README/CLAUDE.md server sections, full verification.

Every step ends with `npm run lint && npm run build && npm test` (Constitution III). Server steps also run `npm run verify:server`.

## Complexity Tracking

| Deviation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| JWT access + rotating refresh tokens + in-memory revocation list (R5, R16, R17) instead of plain stored sessions | User decision: stateless checks for the frequent 007 requests, theft detection, instant revocation | Plain stored sessions are simpler and equally secure today, but need a database lookup on every request. The user chose scaling readiness |
| In-memory revocation list requires a single server instance | Instant revocation without a per-request database check | Redis now would add infrastructure with no current need; the scaling path is documented in R17 |
| A second npm project (`server/`) with its own toolchain (R1) | The server is a different runtime (Node, CommonJS, Nest TypeScript line) | npm workspaces would move or hoist the client's toolchain and touch Netlify, CI and Cypress for no 006 benefit |
