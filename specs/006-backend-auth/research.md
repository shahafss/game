# Research: Backend & Player Accounts

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-10-13

Each entry: Decision / Rationale / Alternatives considered.

## R1. Repository layout: `server/` as an independent npm project (not a workspace)

**Decision**: `server/` is a self-contained npm project with its own `package.json`, `package-lock.json`, `tsconfig.json`, ESLint config and test config. The root `package.json` is unchanged except for one convenience script (`verify:server`); it does not declare npm workspaces. `server/package.json` sets `"type": "commonjs"`, so the root's `"type": "module"` does not leak into it.

**Rationale**: The client's install, build (Netlify), lint, unit tests and E2E stay exactly as they are. NestJS and the client pin different TypeScript lines (root `~6.0`; the server uses the TypeScript version Nest 11 supports), and workspaces would hoist both into one `node_modules`. Railway can deploy `server/` as an "isolated monorepo" service (root directory `server`).

**Alternatives considered**: npm workspaces (`packages/client`, `packages/server`, `packages/shared`): the cleanest long-term layout, but it moves every client file and touches Netlify, CI and Cypress config. That migration is easy to do later, when there's real runtime code to share (see R3). A separate repo: rejected by the user (monorepo).

## R2. Server framework, build and tests: NestJS 11 + SWC + Vitest

**Decision**: NestJS 11 on Node 22 (`.nvmrc`) with the Express platform. The build uses the Nest CLI with the SWC builder (`nest-cli.json`: `"builder": "swc"`, `"typeCheck": false`). Type checking is a separate script (`tsc --noEmit`). Tests use Vitest with `unplugin-swc` (so decorator metadata works) and `supertest` for HTTP-level tests.

**Rationale**: Nest needs `emitDecoratorMetadata`, which SWC supports. Separating type checking from transpiling means the deploy build only needs files inside `server/`. The shared types from `../src/types` are only needed by `tsc --noEmit`, which runs in CI (R3). Vitest matches the client's test runner, so there's one way to write tests across the repo.

**Versions and install notes (Phase C, 2026-10-13)**: NestJS stays on **11.x** (user decision: Nest 12, released 2026-08, is ESM-only and bundles TypeScript ~6.0, which conflicts with this CommonJS / TS ~5.9 plan; upgrading is a later, separate ticket). `@types/node` is `^22` and Vitest uses the client's major (`^4`). `server/.npmrc` sets `legacy-peer-deps=true` because npm 10.9.8 crashes (`edgesOut`) resolving Vitest 4's peers; it must be committed so CI's `npm ci` works. It hides two optional peer mismatches (`@swc/cli` → `chokidar ^5`, `ajv-keywords@3` → `ajv ^6`, the latter only used by the webpack builder). Retry without it after the next npm or Vitest upgrade. The SWC builder needs `baseUrl: "."` next to `paths` (deprecated in TS 6; revisit on that upgrade).

**Alternatives considered**: `tsc` build: it emits files from `../src` into a nested `dist/` layout and makes Railway's build need the whole repo. Jest: Nest's default, but a second test framework in the repo. Plain Express/Fastify without Nest: smaller, but the user chose NestJS, and its modules, guards and pipes fit auth well.

## R3. Sharing definitions between client and server (FR-030)

**Decision**: The server's `tsconfig.json` maps `@/*` → `../src/*` and includes the shared files for type checking only. Server code may import from the client tree only with `import type` and only from `@/types/*`. This is enforced by `@typescript-eslint/no-restricted-imports` with `allowTypeImports: true` in `server/eslint.config.mjs`, and the server's boundary test checks it. SWC erases type-only imports, so nothing from `../src` is needed at run time. The auth API contract types live in a new pure file, `src/types/api.ts`. The client imports it normally, the server DTO classes `implements` its request interfaces, and the server's controllers return its response types, so the two sides cannot drift without a type error. `SaveFileV1` is shareable the same way: a server compile-time test imports it as a type.

**Rationale**: FR-030 needs one definition usable by both sides. Type-only sharing gives that with no build or packaging changes, and 006 needs no shared run-time code.

**Feature 007 note**: server-side save validation (anti-cheat) will want run-time code from `src/types/save.ts` (`normalizeSave`, `isSaveFileV1`) and `src/data/`. 007's plan must choose between configuring SWC path resolution, a workspace `shared` package (R1 alternative), or a Docker build with the repo root as context. This is recorded here so 007 starts from it; it is not decided now.

**Alternatives considered**: duplicating the types on the server (drifts; violates FR-030). Moving `src/types` + `src/data` into a shared package now (large client move for no 006 benefit).

## R4. Database access: Postgres + Drizzle ORM; PGlite in tests

**Decision**: Postgres on Railway in production. Access goes through Drizzle ORM (`drizzle-orm` + `pg` driver), with `drizzle-kit` generating SQL migrations into `server/drizzle/`. The server runs pending migrations at startup with Drizzle's migrator (single instance, R12). Tests use PGlite (`@electric-sql/pglite`, Postgres compiled to WASM, in-process) through `drizzle-orm/pglite`, with the same schema and migrations.

**Rationale**: Drizzle is TypeScript-first with no code-generation step and works under CommonJS. PGlite runs real Postgres SQL in-process, so server tests need no Docker, no CI service container and no local Postgres install.

**Re-evaluated in Phase C (2026-10-13, user decision: keep Drizzle)**: the user weighed TypeORM (familiar) and Prisma against Drizzle after T010–T017 were built.
- 006's data layer is SQL-heavy: row locks (`SELECT … FOR UPDATE`), CHECK constraints, a jsonb list and conditional updates. Drizzle expresses all of them in its API and schema. Prisma would need raw SQL for the locks and hand-edited migrations for the CHECKs; TypeORM has weaker result typing (raw queries return `any`).
- NestJS integration is a small provider module (`DbModule`), which is all either alternative would give in practice (Prisma's official recipe is a `PrismaService`).
- Railway: plain `pg` over the private network, no native binaries or generate step; migrations ship in `server/drizzle/` and run at startup (single instance, R12).
- **Version policy**: `drizzle-orm` stays on `^0.45.x` (a caret on 0.x blocks 0.46 and 1.0). Drizzle 1.0 (at RC when this was written) is a later, separate upgrade ticket, like NestJS 12.
- **Real-Postgres gap**: PGlite can't prove row locks (R16 "Testing limit"), so T065 adds a small concurrency suite against a real Postgres started by Testcontainers (locally and in CI). The rest of the server suite stays on PGlite.

**Alternatives considered**: Prisma (a generate step and a heavier toolchain; no `FOR UPDATE` or CHECK support in its query API and schema language). TypeORM (Nest's classic, but decorator-heavy entities and weaker type inference). Running the whole suite on a Postgres container (works, but every developer would need Docker for every server test; only the concurrency suite needs it).

## R5. Session model: short-lived JWT access tokens + rotating opaque refresh tokens

**Decision** (user decision 2026-10-13, replaces the earlier opaque-only design):
- **Access token**: a JWT signed with HS256 (`@nestjs/jwt`) using the secret `JWT_ACCESS_SECRET` (at least 32 bytes). It lives **10 minutes**.
  - Claims: `sub` (account id), `sid` (session id), `kind`, `iat`, `exp`, `iss: "gem-survivor-api"`, `aud: "gem-survivor-client"`.
  - Verification pins the algorithm to HS256 and checks `iss`, `aud` and `exp`, with 30 s of clock tolerance.
  - **Time source**: the server never reads `Date.now()` for tokens. Signing puts `iat` (whole seconds, floored) from the injectable `CLOCK` into the payload, so `exp = iat + 600`; verification passes `clockTimestamp` from the same `CLOCK`. The same rule covers every timestamp column: services write them from `CLOCK`, and the schema has no `now()` defaults for them, so tests that move the clock see consistent data.
  - It's sent as `Authorization: Bearer <jwt>`. `AccessTokenGuard` is **stateless**: it checks only the signature, the claims and the in-memory revocation list (R17), then attaches `{ accountId, sessionId, kind }`. Only handlers that need the account row (`me`, `upgrade`, `resend`, `delete`) load it; a missing row → `401 SESSION_INVALID`.
  - Responses carry `accessTokenExpiresIn` (seconds), not an absolute time, so a wrong device clock can't trigger constant refreshes. The client computes its local expiry as receive time + lifetime.
- **Refresh token**: 32 random bytes (base64url). Only its SHA-256 hash is stored, in the `sessions` row; the row's id is the `sid`. The token is used only at `POST /auth/refresh` and `POST /auth/logout`. Every successful refresh **rotates** it (R16). Upgrade doesn't rotate it: upgrade returns only a new access token (the server has just the refresh token's hash) and the client keeps its stored refresh token, so a lost upgrade response can't strand the device.
- **Expiry** (FR-018; checked at refresh, so it applies at most 10 minutes later to a token already issued):
  - Email accounts end at `last_used_at + 14 days` or at `absolute_expires_at` (sign-in or upgrade + 90 days), whichever comes first.
  - Guest sessions have neither limit.
  - Every refresh and every `GET /auth/me` updates `last_used_at` (the latter at most once an hour).
- **Revocation** (sign-out, password reset, deletion, theft): deleting the session row(s) stops the refresh tokens at once, and the revocation list (R17) stops the access tokens already issued at once.
- **Key rotation**: a single secret for now. Scaling path: when a second service has to verify tokens, move to asymmetric keys (EdDSA/RS256) with a `kid` header and a JWKS endpoint. Nothing in the client depends on the algorithm.

**Rationale**: This is the established best practice for first-party apps (the OAuth 2.0 Security BCP and the OWASP session guidance):
- Short-lived stateless access tokens keep the frequent requests that feature 007 sync will add away from the database.
- The long-lived credential stays in a revocable, server-side row.
- Rotation with reuse detection exposes a stolen refresh token.
- Hashing at rest means a database leak gives an attacker no usable tokens.

**Alternatives considered**:
- Opaque stored sessions only (the earlier plan): simpler and equally secure, with a database lookup on every request. The user prefers JWT to be ready for scaling.
- A long-lived JWT with no refresh token: can't be revoked; an anti-pattern.
- Refresh tokens in an `httpOnly` cookie: the web build (Netlify) and the API (Railway) are on different sites, so it would need third-party cookies or a shared custom domain. It's a possible later hardening for the web build.

## R6. Password hashing: Node's built-in `crypto.scrypt`

**Decision**: `scrypt` with a 16-byte random salt per password and parameters N=2^15, r=8, p=1, a 64-byte key and `maxmem` 64 MiB. The stored format is self-describing: `scrypt$N$r$p$saltB64$hashB64`, so the parameters can be raised later. Comparison uses `crypto.timingSafeEqual`. For unknown emails, sign-in still runs one scrypt against a fixed dummy hash, so its timing is the same as for a wrong password (supports FR-014/SC-008).

**Rationale**: scrypt is memory-hard, it's in the OWASP-recommended set, and it ships with Node, so there's no native dependency to build on Railway (constitution VI).

**Alternatives considered**: argon2id (`argon2` package: native bindings, an extra dependency). bcrypt (native or slow pure-JS, and a 72-byte input limit).

## R7. Email: Resend over HTTPS, behind an `EmailSender` interface

**Decision**: An `EmailSender` interface with three implementations:
- `ResendEmailSender`: `POST https://api.resend.com/emails` with `Authorization: Bearer RESEND_API_KEY` using Node's global `fetch`.
- `ConsoleEmailSender`: used when `RESEND_API_KEY` is unset outside production. It logs the link, so local development works without Resend.
- `InMemoryEmailSender`: for tests; it records the messages so tests can extract links.

In production a missing key is a startup error. A send failure is logged without the email address or token, and it never fails the registration or upgrade (spec edge case).

**Rationale**: The Resend API is a single HTTP call, so the official SDK would add a dependency without a real benefit. The interface keeps tests offline.

**Alternatives considered**: the `resend` npm SDK (works, but an extra dependency for one call). SMTP via nodemailer (more configuration).

**User setup** (quickstart): a Resend account and API key. To send to any address, a verified sending domain is needed. Without one, Resend's test sender only delivers to the account owner's own address, which is enough for the user's own testing.

## R8. Verification and reset links: small server-rendered pages

**Decision**: Links point to the server's public URL (`PUBLIC_BASE_URL`):
- `GET /auth/verify-email?token=…` verifies and renders a short HTML result page.
- `GET /auth/password-reset?token=…` renders an HTML form with a new-password field. It doesn't consume the token.
- `POST /auth/password-reset` (form-encoded) sets the password, consumes the token and renders the result.

The pages are plain HTML strings with inline CSS and no client JS. They carry `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and a restrictive CSP.

**Rationale**: FR-017 requires the links to work on any device with a browser, without the game. Keeping the pages on the server avoids adding routes to the game client, which has no router. A GET that only renders the reset form protects the token from email link scanners that prefetch URLs. Verification on GET is acceptable: a prefetch only verifies an address the owner received mail at.

**Alternatives considered**: pages in the Vue client (it would need a router and URL handling on Netlify and Capacitor). Deep links into the native app (M17 concern).

## R9. Request validation and rate limiting

**Decision**:
- **Validation:** Nest's `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) with `class-validator` / `class-transformer` DTO classes. Emails are trimmed and lower-cased before validation and storage. Passwords need 8–128 characters. Validation errors map to the contract's `VALIDATION_FAILED` error shape.
- **Rate limiting:** `@nestjs/throttler` (in-memory) with per-route limits by client IP. `POST /auth/upgrade` also has a per-account limiter (5 / hour, on top of 10 / hour per IP; user decision 2026-10-13, Constitution VII: endpoints that may answer `EMAIL_TAKEN` must be rate-limited). Railway's proxy is trusted for `X-Forwarded-For` (`app.set("trust proxy", TRUST_PROXY)`, configurable, default `1`; quickstart has a deploy check that two networks show different client IPs). On top of that, an in-memory per-email limiter for failed sign-ins and for reset/verification emails. The limits are in the API contract.

**Which requests count** (Phase C note): per-account and per-email limiters run inside the handler, after `ValidationPipe`, so a request rejected with `400 VALIDATION_FAILED` doesn't count toward them (it does no database work, and the per-IP throttler still counts it). Every request that reaches the handler counts, including ones that end in `EMAIL_TAKEN`. Later limiters (T038, T047, T051) follow the same rule.

**Rationale**: Nest's validation and rate limiting are the standard, well-tested parts for this. In-memory counters (and the revocation list, R17) are correct for a single instance (R12) and reset on deploy, which is acceptable for slowing down guessing.

**Alternatives considered**: zod (a second validation style next to Nest's decorators). Redis-backed limiting (needed only with more than one instance).

## R10. Client HTTP layer: Axios with a refresh interceptor

**Decision** (user decision 2026-10-13): `axios` is a new client dependency. `src/api/http.ts` creates a single Axios instance with:
- `baseURL` = `import.meta.env.VITE_API_BASE_URL`, read when the client is configured
- a 10 s `timeout` (SC-006)
- `Content-Type: application/json`

The interceptors:
- **Request**: adds `Authorization: Bearer <accessToken>` for authenticated calls. If the stored access token expires in under 30 s, it first runs the shared refresh (proactive refresh).
- **Response**: a `401` with code `TOKEN_EXPIRED` runs the shared refresh **once** and retries the original request once. If the refresh fails with `SESSION_INVALID` or `SESSION_EXPIRED`, it calls the `onSessionEnded(code)` callback that `useAuth` registered.

The **single-flight refresh** is one in-tab promise, wrapped in `navigator.locks.request("gem-survivor-refresh", …)` when the Web Locks API exists. Once it holds the lock, it re-reads the stored refresh token: if another tab already rotated it, it uses that token and doesn't call the server (R16).

`src/api/client.ts` wraps every call into the `ApiResult<T>` / `ApiFailure` shape (it never throws), with the same failure kinds as before:
- `disabled`, `offline`, `timeout`, `unreachable` and `api`
- Axios's `ECONNABORTED` maps to `timeout`
- a network error maps to `offline` when `navigator.onLine` is false and to `unreachable` otherwise
- `502` / `503` / `504` map to `unreachable` (the proxy answered, the server didn't)
- any other error response whose body isn't an `ApiErrorBody` (for example a non-JSON `500`) maps to `{ kind: "api", status, body: { code: "INTERNAL", message: "Unexpected response" } }`, which the UI shows as "Something went wrong. Try again." (spec edge case "unexpected error or response")
- an `auth: true` call when the `TokenStore` is empty (another tab signed out, or a clear raced the call) makes no request and is treated as `401 SESSION_INVALID`: it returns that failure and goes through the same ended-session path as below

**Overall deadline (SC-006)**: every `apiRequest` call gets **one** 12-second `AbortSignal`, from an `AbortController` aborted by `setTimeout(…, 12_000)` (the timer is cleared when the call settles). `AbortSignal.timeout` isn't used, because Vitest's fake timers don't drive it and the deadline tests need them. It's shared by everything the call may do: waiting for the Web Lock (`navigator.locks.request(name, { signal }, …)`), the early refresh, the request itself and the one retry. Each Axios request gets that signal plus a per-request `timeout` of 10 s. When the deadline passes, the result is `timeout`, so a failure is reported in under 15 s even when the server hangs.

**Ended sessions, centrally (FR-019)**: the response interceptor treats a `401` with `SESSION_INVALID` or `SESSION_EXPIRED` on **any** `auth: true` request (not just on refresh) the same way. It clears the `TokenStore` and calls `onSessionEnded(code)`, once per token set: a second failure for the same, already cleared, set doesn't call it again. Individual actions never handle this themselves.

**Device clock**: the local expiry is `receivedAt + accessTokenExpiresIn * 1000` (R5), so the early-refresh check never depends on the device clock agreeing with the server's.

**Rationale**: The user's choice. Axios interceptors are a clean fit for "refresh once, then retry", which the JWT design needs. Constitution VI: the stated need is the refresh-and-retry interceptor.

**Alternatives considered**: a `fetch` wrapper (no dependency; the same logic written by hand).

## R11. Client state and storage: `useAuth`, the auth record and a `TokenStore`

**Decision**:
- **Two local records**, both read and written only through `usePersistence.ts` (Constitution II):
  - `AuthRecordV1 { version: 1, welcomeSeen, account: AccountDto | null, endedReason: "expired" | null }` under `gem-survivor.auth.v1`. This is not secret: it drives the welcome screen and the account screen offline.
  - `TokenSetV1 { version: 1, accessToken, accessTokenExpiresAt, refreshToken }` under `gem-survivor.tokens.v1`, accessed **only** through the `TokenStore` interface (`load()`, `save(tokens)`, `clear()`; type in `src/types/auth.ts`). `usePersistence` provides `createPreferencesTokenStore()` (Capacitor Preferences → `localStorage`). M17 replaces it with a Keychain/Keystore implementation without touching anything else (FR-032).
- **Consistency at load**:
  - Tokens without an account → keep the tokens and call `GET /auth/me`.
  - An account without tokens → clear the account (no session).
  - The device has a session ⇔ a token set exists.
- **Wiring**: `useAuth` is a module-level singleton composable, installed once in `App` (`installAuth()` returns a dispose function). It calls `configureApi({ tokenStore, onSessionEnded })`, so `src/api` never imports a composable (the API layer stays pure, research R3).
- **Writes**: they are read-modify-write (`updateAuthRecord(change)`), so a stale tab can't erase another tab's state. **Order**: the token set is always saved **before** the auth record, and cleared **after** it. A crash between the two writes can then only leave "tokens without an account", which recovers through `GET /auth/me`, and never "an account without tokens", which would be cleared and lose a new guest.
- **Crash between the two writes** (user decision 2026-10-13): if a token set exists at load but the record says `welcomeSeen: false`, `installAuth` sets `welcomeSeen = true`, and `continueAsGuest` refuses (returns `false`, no request) whenever a session exists, so the guest choice is never offered or acted on with a session (FR-006).
- **Late background results** (user decision 2026-10-13): `useAuth` keeps an in-memory session generation, bumped only when a session is stored or cleared. A `fetchMe` result is applied only if the generation is unchanged (no account-id check: the tokens are the source of truth, so the server's account always wins; a second user decision after review showed an id check could lock in a stale account after a crash). A token refresh during the call doesn't change the generation, so the result is kept (comparing refresh tokens would drop nearly every launch's result, because the 10-minute access token makes the call refresh first).
- **Status while the account is unknown**: with tokens present but no cached account (crash recovery while offline), `status` is `"unknown"`. The account screen shows "Signed in (account details load when you're online)". For FR-022, `"unknown"` is treated like a guest, so the warning is shown.
- **Abandoned guest on sign-in** (user decision 2026-10-13, FR-022): after a successful `login`, the previous session (captured before the request) is cleaned up best-effort, in the background:
  - Previous **guest** or **`"unknown"`** session: explicit-token mode never refreshes, so first call `refresh(previousRefreshToken)` directly. Its response carries a fresh access token and the account. If the account is a guest, call `deleteAccount` with `auth: { accessToken: <fresh> }`. If it turns out to be an `email` account, only `logout` it (never delete an email account without its password).
  - Previous **email** session: `logout(previousRefreshToken)`.
  - On any failure of the refresh or the delete, fall back to `logout` (with the newest refresh token known for that session). When a request fails with `offline` / `timeout` / `unreachable`, the refresh token goes to `addPendingRevocation` and is sent when next online. A `401` means the session is already gone: nothing more to do.
  - None of this touches the `TokenStore`'s current set or calls `onSessionEnded`: the player is already signed in to the new account.
- **Pending sign-outs** (user decision 2026-10-13): when `signOut()` can't reach the server, the refresh token is added to a pending list kept by the `TokenStore` (`addPendingRevocation` / `takePendingRevocations`, stored under its own key because it holds secrets). The device signs out locally at once. `installAuth` (and the browser's `online` event) sends `POST /auth/logout` for each pending token when online, dropping it on `204` or `401`. A `takePendingRevocations` that finds nothing is a no-op. Duplicate guests are prevented the same way as before (single-flight in the tab, plus a storage re-check after creation).
- **On launch**: with a token set and the device online, `installAuth()` calls `GET /auth/me` in the background. The interceptor refreshes if needed. `SESSION_INVALID` / `SESSION_EXPIRED` → `onSessionEnded` clears the tokens and the account and sets `endedReason` ("expired" shows "Your session expired. Sign in again."). Network failures keep everything.

**Rationale**: Constitution II routes all persistence through `usePersistence`. The tokens stay out of `SaveFileV1`, so the save format and `SAVE_VERSION` don't change. A dedicated `TokenStore` is what FR-032 asks for, and it keeps secrets separate from non-secret UI state.

**Alternatives considered**: one record for everything (M17 would have to split it later). Tokens kept only in memory (a reload would sign the player out).

## R12. Hosting and deployment: Railway, single instance

**Decision**:
- **Service:** one Railway service with root directory `server/`, watch paths `server/**`, and a Railway Postgres plugin (`DATABASE_URL`).
- **Build and start:** build `npm ci && npm run build`. Start `npm run start:prod`, which runs migrations and then starts the server. Health check `GET /health`.
- **Server environment:** `DATABASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `PUBLIC_BASE_URL`, `JWT_ACCESS_SECRET` (at least 32 random bytes, R5), `TRUST_PROXY`, `ALLOWED_ORIGINS` (comma-separated: the Netlify URL, `http://localhost:5173`, and later the Capacitor origins), `PORT`, `NODE_ENV`. A config module validates them at startup.
- **Client:** `VITE_API_BASE_URL` is set in Netlify's environment for production. `.env.development` (committed) points to `http://localhost:3000`. A build without it disables account features gracefully (`disabled`).

**Rationale**: The hosting the user chose. A single instance makes the in-memory rate limits and startup migrations correct and keeps cost within the basic plan.

**Alternatives considered**: a Railway pre-deploy migration command (equivalent; startup migration keeps everything in one script that also runs locally). Docker (more control, not needed while the build only needs `server/`).

## R13. Welcome screen placement and the resume offer

**Decision**: `App.tsx` renders `<WelcomeScreen />` when `!inRun && auth.ready && !auth.welcomeSeen`, at a new z-index token `zIndex.welcome` above `modal`. `HomeView` renders `ResumeRunModal` only when the welcome screen isn't showing, so the resume offer appears right after the welcome screen closes (FR-026). Nothing is discarded, because `activeRun` stays in the save. Until the auth record has loaded, `auth.ready` is false and neither screen flashes.

**Rationale**: The welcome screen must come before the lobby on first launch, never during a run, and must not drop the resume offer.

## R14. Keeping existing E2E tests stable

**Decision**: `cypress/support/e2e.ts` registers a global `window:before:load` hook that writes an auth record with `welcomeSeen: true` and no session **only when the auth key is absent**. Cypress clears `localStorage` between tests, so every test still starts seeded. A spec's own `onBeforeLoad` seed runs after the global hook and wins. A `cy.reload()` keeps whatever the app stored. That way existing specs never see the welcome screen and make no network calls. New account specs opt out with a helper (`seedAuthRecord(...)`) and stub every API call with `cy.intercept` against the dev base URL. The client E2E suite never needs a running server.

**Rationale**: About ten existing specs start from a blank storage and would otherwise be blocked by the welcome screen. Stubbing keeps CI's e2e job independent of the backend.

## R15. CI for the server

**Decision**: a new `server-checks` job in `.github/workflows/ci.yml` with `defaults.run.working-directory: server` and a matrix of `server-lint`, `server-build`, `server-test` and `server-typecheck`. The matrix runs `npm ci` in `server/`. The server typecheck needs `../src/types`, which the checkout already has. `ci-ok.needs` becomes `[checks, e2e, server-checks]`. `tests/unit/ci/ciConfig.spec.ts` and `specs/002-ci-merge-gates/contracts/ci-checks.md` are updated together, as their header requires.

**Rationale**: The server needs the same merge gate as the client. Keeping it in a separate job leaves the existing check names (a tested contract) unchanged.

## R16. Refresh rotation, reuse detection and lost responses

**Decision** (user decision 2026-10-13: forgive rotations that never reached the device). Each `sessions` row keeps three kinds of refresh-token hash:
- `refresh_token_hash`: the current token.
- `previous_refresh_token_hash`: the token the current one replaced. It's always forgiven.
- `retired_refresh_tokens`: up to 5 older hashes of this session, each with the time it was retired. Presenting one of these means reuse.

`POST /auth/refresh { refreshToken }` runs in a transaction that locks the session row (`SELECT … FOR UPDATE`):
1. **Current token**: apply the expiry rules (R5). If the session is still valid, do a **normal rotation**:
   - push `previous` into `retired` (keep the newest 5)
   - set `previous = current`, `current = hash(new)`, `rotated_at` and `last_used_at` = now
   - return a new pair
2. **Previous token**: the device never received the last rotation (lost response), or another tab rotated first. Do a **forgiven rotation**:
   - push the undelivered `current` into `retired`
   - set `current = hash(new)` and leave `previous` unchanged
   - apply expiry and return a new pair
3. **Retired token retired at most 30 s ago**: a race between two tabs without Web Locks. Do a forgiven rotation, as in case 2.
4. **Retired token retired more than 30 s ago**: **reuse**, meaning theft. Delete the session, add its `sid` to the revocation list, and respond `401 SESSION_INVALID`. This applies to guests too.
5. **No match**: `401 SESSION_INVALID`.

**Why this catches theft but forgives lost responses**:
- A lost response leaves the device holding `previous`, which is forgiven.
- An attacker who copies the current token and refreshes with it pushes the player's token to `previous`. The player's next refresh is forgiven and retires the attacker's token, so the attacker's next refresh hits case 4 and the session ends for both.
- If the player refreshes first, the attacker's copy becomes `previous`. It's forgiven once and retires the player's token, and the player's next refresh then ends the session.
- Either way, detection comes at most one rotation late, and it is never skipped. The user accepted this trade-off for the guests' sake.

The client side of the race is handled by the Web Locks single-flight in R10. Case 3 covers browsers without Web Locks.

**Lookup cost**: the current and previous hashes are indexed; a retired hash is found with a jsonb containment query on `retired_refresh_tokens` without an index (a sequential scan, only reached for tokens that match neither indexed column). That's fine at hobby scale; a GIN index is the scaling path.

**Testing limit**: PGlite runs every query on one connection and serializes transactions, so the concurrency test in T016 shows that parallel rotations both succeed, but it can't prove that `SELECT … FOR UPDATE` locks the row. The lock is a code-review item here and is proven against a real Postgres by T065 (Testcontainers).

**Rationale**: FR-031 (as amended): reuse is detected, but a response lost on a bad network or a same-device race never ends a session. That matters most for guests, who can't sign back in.

## R17. Revocation list (instant revocation for access tokens)

**Decision**: an in-memory `RevocationList` service with a single map `sid → revokedAt`. Entries live for the access-token lifetime + 60 s (11 minutes), then they're pruned. Everything goes through session ids:
- Sign-out and theft add one `sid`.
- Password reset and account deletion first **select all of the account's session ids**, add each one, then delete the rows.
- **Reset vs a concurrent sign-in**: the reset transaction locks the account row (`SELECT … FOR UPDATE`) before it changes the password and selects the sessions. Sign-in creates its session in a transaction that locks the same row and checks that `password_hash` still equals the hash it just verified (otherwise `401 INVALID_CREDENTIALS`). So a sign-in with the old password either finishes before the reset (and its session is revoked by it) or fails.

There's no comparison against `iat` (it has whole-second resolution and would reject tokens issued in the same second as a reset).

**Restarts**: the service records its `bootTime` from `CLOCK`, in whole seconds (floored, the same unit as `iat`). `AccessTokenGuard` answers any access token with `iat < bootTimeSeconds` with `401 TOKEN_EXPIRED`; a token issued in the same second as boot is accepted. The client then refreshes once, and the refresh checks the database, so a revocation made just before a restart can't be bypassed (SC-011). Every deploy makes active devices refresh once.

**Scope and scaling**: correct for the single instance this feature runs (R12). Scaling path: the same interface backed by Redis (or Postgres `LISTEN/NOTIFY`), with the boot-time rule replaced by the shared store.

**Rationale**: The user wants revocation to take effect instantly (FR-016, FR-020, FR-021, SC-011) without giving up stateless checks. Because entries only have to outlive a 10-minute token, the list stays tiny.

**Alternatives considered**: no list, accepting up to 10 minutes of delay (rejected by the user). A per-request database check (gives up the stateless benefit of JWT).
