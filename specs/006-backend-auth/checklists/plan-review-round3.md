# Plan Review Round 3: Open Fixes (006-backend-auth)

**Status**: decisions made by the user on 2026-10-13; **all fixes applied 2026-10-13** (see the Phase B gate report). Apply everything below to the planning artifacts (spec, plan, research, data-model, contracts, quickstart, tasks), then go to the Phase B gate. **No further plan-review round** (user decision).

## User decisions (apply exactly)

1. **Sign-out scope (round 3 C2)**: signing out ends **this device's session only**. Reword SC-011 to cover the signed-out device's credentials, plus *every* device for password reset and account deletion. Quickstart 20 and T054 already match this.
2. **Abandoned guest (round 3 W2)**: when a guest signs in to another account after the FR-022 warning, the client **deletes** the guest account on the server.
   - Explicit-token mode never refreshes, so: refresh the old guest's tokens first (explicit refresh with its refresh token), then call `deleteAccount` with the fresh access token.
   - On any failure, fall back to `logout(previousRefreshToken)`. On a network failure, put the refresh token in the pending-revocation list.
   - For a previous session with status `"unknown"`: refresh first; if the account turns out to be `email`, only `logout` (never delete without its password).
   - Fix `contracts/auth-api.md` › logout, which currently says the abandoned guest's session is ended with logout, so it matches.
3. **Upgrade rate limit (round 3 C1)**: `POST /auth/upgrade` gets 10/hour per IP **and** 5/hour per account.
   - Add the rows to the auth-api.md Rate limits table.
   - Add `@Throttle` plus a per-account limiter in T034.
   - Add a T033 test: the 11th upgrade from one IP → `429 RATE_LIMITED`, and the 6th for one guest → `429`.
   - This satisfies Constitution v1.2.1 VII ("those endpoints MUST be rate-limited").

## Warnings to fix

- **W1 (time sources and units)**:
  - T017: sign JWTs with `iat` taken from `CLOCK` and verify with `clockTimestamp` from `CLOCK`.
  - Store `bootTime` in whole seconds (floored) and compare `iat < bootTimeSeconds`.
  - Write every timestamp column from `CLOCK`, never from a DB `now()` default.
  - Add a T016 test: a token issued in the same second as boot is accepted.
- **W2 (revocation wording)**: auth-api.md (password reset, account delete) still says "the account goes on the revocation list". Change it to "every selected session id (sid) is revoked" (R17 and data-model use sid-only).
- **W3**: T017 says "add the `retired_refresh_tokens` column … generate a new migration". Delete that sentence; T011 already creates it from data-model.md, so there's one initial migration.
- **W4 (FR-027 with a hanging server)**:
  - T022: with tokens stored and `fetchMe` never resolving → `ready` is still true and `status` comes from the cache.
  - T026: a Cypress case seeding tokens and delaying `/auth/me` indefinitely → `home-root` is visible and `start-battle` starts a run.
- **W5**: T027 must run the full `npm run test:e2e:ci` and compare with the T001 baseline (the boot gate and the resume-modal gating affect `boss-resume.cy.ts` and `run-loot.cy.ts`).
- **W6**: add an `"unknown"` row to client-auth.md › Screens by state: notice "Signed in (account details load when you're online)"; actions: Sign in to another account (with the FR-022 warning) and Delete account (disabled until the account loads). No sign-out.
- **W7**: T051 and T059 read the account kind from the **loaded account row**, never from the JWT `kind` claim. Add a T058 test: upgrade, then call delete with the pre-upgrade access token and `{}` → `401 INVALID_CREDENTIALS`.
- **W8 (production path)**:
  - After T017: `npm --prefix server run build`, then check that `dist/` contains no reference to `../src` (type-only imports must be erased).
  - Make the T064 boot check against a real Postgres a user gate item (the user runs quickstart "Run locally").
  - Confirm that the SWC builder works with `paths` and no `baseUrl`. If not, add `baseUrl: "."` (TS 5.9 accepts it).
- **W9**: add `eslint-config-prettier` to T002's dev install list.
- **W10**: R10 and T020: use an `AbortController` + `setTimeout` (not `AbortSignal.timeout`), so Vitest fake timers drive the 12 s deadline.

## Suggestions (apply; they're cheap)

- **spec.md**: add an FR + acceptance scenario for "no server configured" (the welcome screen still appears; account choices say "Accounts aren't available in this version."). Today it exists only in Input/contracts.
- **R16**: note that PGlite serializes transactions on one connection, so T016's concurrency test can't prove the `SELECT … FOR UPDATE` row lock.
- **T034 DTO**:
  - use the contract regex (`@Matches`) + `@MinLength(3)` + `@MaxLength(254)` instead of `@IsEmail()`
  - in the email `@Transform`, check `typeof value === "string"` first (non-string → 400, not 500)
- **`retired_refresh_tokens` lookup**: note "no index; fine at hobby scale" (or add a GIN index).
- **`upgrade()` client**: re-read the refresh token from the `TokenStore` before storing (the interceptor may have rotated it during the call).
- **Empty `TokenStore` on an `auth: true` request**: treat it as `SESSION_INVALID` (state it in client-auth.md and test it in T020).
- **FR-024 guard regex test**: apply it to `WelcomeScreen` too, and specify the welcome screen's title and body text in client-auth.md.
- **Non-JSON 5xx**: decide on the message ("Something went wrong. Try again." per the spec edge case, vs "Can't reach the server"); align `client.ts` mapping and authMessages.
- **Naming drift**:
  - plan `current-account.decorator.ts` → `current-session.decorator.ts`
  - plan `authRecord.spec.ts` → `authStorage.spec.ts`
  - plan `persistAuthRecord` → `updateAuthRecord`
  - plan › Documentation "R1–R15" → "R1–R17"
- **CI tasks**:
  - T005 must also update the existing ciConfig test US2 (a) (`needs` equals `["checks","e2e"]`).
  - The README CI-section update moves into T006 (`ci-checks.md` says they change together).
- **Coverage and tests**:
  - add `src/api/**` to `vitest.config.ts` `coverage.include` (a task in Phase 2)
  - add a test for the `AccountButton` unverified dot (T052)
- **Reset vs concurrent sign-in race**: lock the account row (`SELECT … FOR UPDATE`) in the reset transaction and in login's session creation.
