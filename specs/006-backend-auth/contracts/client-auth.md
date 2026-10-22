# Contract: Client Auth Layer & UI

**Feature**: [../spec.md](../spec.md) | **API**: [auth-api.md](auth-api.md) | **Data**: [../data-model.md](../data-model.md)

## Module boundaries

| Module | May import | Must not import |
|---|---|---|
| `src/types/api.ts`, `src/types/auth.ts` | `@/types/*` only (pure types) | (existing shared-module rule) |
| `src/data/authValidation.ts`, `src/data/authMessages.ts` | `@/types/*` | (existing shared-module rule: no Vue, Phaser, composables, components, game; also not `@/api`) |
| `src/api/*` | `@/types/*`, `@/data/*`, `axios` | `vue`, `@vue/*`, `phaser`, `@/composables`, `@/components`, `@/game`, `@/App` (new ESLint block + `boundaryGuard.spec.ts` cases) |
| `src/composables/useAuth.ts` | `@/api/*`, `@/composables/usePersistence`, `@/types/*`, `vue` | `@/game/*` (existing rule) |
| `src/components/meta/*` (account UI) | `@/composables/useAuth`, `@/types/*` | `@/api/*` directly. Components go through `useAuth`, so all network calls stay in one place (new ESLint pattern for `src/components/**`) |
| `server/src/**` | `import type` from `@/types/*` only | any value import from `@/…` (R3) |

There are no Phaser bridge changes: accounts never reach `src/game/`.

## `src/api/` (Axios, research R10)

- **`http.ts`**: `configureApi({ tokenStore, onSessionEnded })` is called once by `installAuth`. It creates the single Axios instance:
  - `baseURL` = `import.meta.env.VITE_API_BASE_URL` (trailing slash removed). When it's empty, the API is disabled.
  - `timeout: 10_000`, JSON headers.
  - **Request interceptor**: for calls marked `auth: true`, it loads the token set from the `TokenStore`. If the store is empty (another tab signed out, or a clear raced the call), no request is made and the call is treated as `401 SESSION_INVALID`: it returns that failure and calls `onSessionEnded("SESSION_INVALID")`, once, like any ended session. If `accessTokenExpiresAt` (computed on the device, R10) is under 30 s away, it runs `refreshTokens()` first. Then it sets `Authorization: Bearer <accessToken>`.
  - **Response interceptor**:
    - a `401 TOKEN_EXPIRED` on an `auth: true` call runs `refreshTokens()` and retries the original request **once** (a request already retried isn't retried again)
    - (feature 007) a `401 SESSION_INVALID` or `SESSION_EXPIRED` on an `auth: true` request sent with a stored access token first runs `refreshTokens()` and retries once, like `TOKEN_EXPIRED`: the access token may be unverifiable (for example after a signing-secret change) while the refresh token is fine. The retry happens only while the stored set is the one the request was sent with, or a rotation of it for the same account (the sets' `accountId`, below); a late 401 of an old account's request is never replayed under a newer account's tokens (FR-023) and does not end the newer session. The sent set's refresh token and `accountId` are recorded from the one loaded set, with no separate read. A stored set with a different refresh token counts as a rotation only when both sets carry the same non-null `accountId`; a different or unknown id on either side fails closed (the call fails, nothing is refreshed or retried, the newer session is not ended). The early-refresh path follows the same rule, and so does the retry itself: it is pinned to the account (and refreshed refresh token) of the request it repeats, so a set another tab stored in the meantime for another account fails the retry closed without ending that session. The rule below applies only when the refresh itself answers an ended-session code, or the retried request is rejected again.
    - once the refresh answers an ended-session code, or the retried request is rejected again, that `401 SESSION_INVALID` or `SESSION_EXPIRED` (on any `auth: true` call, not only on refresh) clears the `TokenStore` and calls `onSessionEnded(code)`, once per token set (R10). A request sent with a token set that finds the store already empty (its session ended meanwhile) ends nothing again. No action handles this itself.
  - **Deadline**: each `apiRequest` creates one `AbortController`, aborted by `setTimeout(…, 12_000)` and cleared when the call settles (not `AbortSignal.timeout`, so Vitest fake timers drive it). Its signal is shared by the lock wait, the early refresh, the request and the retry. Its expiry yields `timeout` (SC-006).
- **`refreshTokens()`** (exported for `useAuth`) is single-flight:
  - One in-tab promise, wrapped in `navigator.locks.request("gem-survivor-refresh", { signal }, …)` when `navigator.locks` exists. The signal is the caller's deadline, so a hung refresh in another tab can't block forever.
  - Once it holds the lock, it re-reads the `TokenStore`. If the refresh token differs from the one it started with, another tab already rotated it, so it uses the stored set and makes no request, but only if both sets carry the same non-null `accountId` (otherwise it returns a `SESSION_INVALID` failure and ends nothing).
  - If the store is empty and the caller holds a token set, that session was already ended or signed out: it returns `SESSION_INVALID` without calling `onSessionEnded` (another tab's sign-out does not notify this tab; it recovers on its next auth call). Only a call with no token set behind it reports the empty store.
  - Otherwise it calls `POST /auth/refresh` and saves the new set through the `TokenStore`, with `accessTokenExpiresAt = now + accessTokenExpiresIn` and `accountId` = the response's `account.id` (`buildTokenSet`).
  - On `SESSION_INVALID` / `SESSION_EXPIRED` it clears the `TokenStore` and calls `onSessionEnded(code)`.
  - It never throws.
- **`client.ts`**: `apiRequest<T>(method, path, { body?, auth? })` wraps the Axios call into an `ApiResult<T>`. `auth` is `true` (use the `TokenStore`, with refresh and ended-session handling) or `{ accessToken }` (an explicit token for cleaning up a session that isn't the stored one: no refresh, no retry, and no `onSessionEnded`). It never throws:

```ts
type ApiFailure =
  | { kind: "disabled" }      // VITE_API_BASE_URL not configured (no request made)
  | { kind: "offline" }       // navigator.onLine === false before the call, or a network error while it's false
  | { kind: "timeout" }       // Axios ECONNABORTED / no response within 10 000 ms
  | { kind: "unreachable" }   // network error while navigator.onLine is true (refused, DNS, CORS), or 502/503/504
  | { kind: "api"; status: number; body: ApiErrorBody }
                              // any other error status; a body that isn't an ApiErrorBody (e.g. a non-JSON 500)
                              // becomes { code: "INTERNAL", message: "Unexpected response" } → "Something went wrong. Try again." 

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure }
```

- **`auth.ts`** exports one typed function per endpoint in auth-api.md, each returning `Promise<ApiResult<…>>`:
  - `createGuest`, `register`, `login`: no auth; return `TokenPairResponse`
  - `refresh`: used by `refreshTokens`, and by `signIn`'s cleanup of the previous session (called directly with that session's refresh token; it never touches the `TokenStore`)
  - `upgrade`: auth; returns `UpgradeResponse`
  - `fetchMe`: auth
  - `logout`: takes a refresh token in the body
  - `resendVerification`: auth
  - `requestPasswordReset`
  - `deleteAccount`: auth
- Tests use `vi.stubEnv("VITE_API_BASE_URL", …)` and an in-memory `TokenStore`. There are no test-only exports.

## `useAuth()` (singleton) and `installAuth()`

- **`installAuth(): () => void`** is called once in `App` `setup()`, and the returned function runs in `onUnmounted`. It:
  - creates the `TokenStore` (`createPreferencesTokenStore()` from `usePersistence`) and calls `configureApi`
  - loads the auth record and the token set and applies the consistency rules (data-model.md), including `welcomeSeen = true` when a token set exists
  - sets `ready`
  - when online (now, and on each browser `online` event until disposed), sends `logout` for every token from `takePendingRevocations()`, putting back those that fail with a network error
  - if there's a token set and the device is online, calls `fetchMe` in the background. The interceptor refreshes first if needed. Success updates the cached account. A session that ended goes through `onSessionEnded`. Network failures keep everything.

  It doesn't retry or poll.
- **`onSessionEnded(code)`** (registered with `configureApi`): clears the token set and the cached account. `SESSION_EXPIRED` sets `endedReason = "expired"` (the account screen shows "Your session expired. Sign in again."). This covers FR-018 and FR-019 for every request, user-initiated or background.
- **Background work** (`installAuth`'s `fetchMe`, `refreshAccount()`, token refreshes) never takes `busy`. A `fetchMe` result is applied only if the session generation is unchanged since the request started (an in-memory counter bumped whenever a session is stored or cleared, including when this tab sees another tab's newer set). There is no account-id comparison: the tokens are the source of truth, so the server's account always replaces the cached one (this also repairs a record left stale by a crash between the two writes). A token refresh during the call (normal on launch) doesn't discard the result. Known edge: a result already in flight while another tab signs in to a different account can overwrite that tab's record once; the next `fetchMe` corrects it (user decisions 2026-10-13).
- **Record writes** are read-modify-write (`updateAuthRecord(change)` re-reads before writing).
- **State:** read-only refs `ready`, `status`, `account`, `welcomeSeen`, `endedReason`, `busy`, `lastError`, `available`, `accountViewOpen`.
- **Actions:** all are `async`, return `Promise<boolean>` (success), and never throw. User actions run single-flight: a second call while `busy` returns `false` with no request. Storing a token set always goes through the `TokenStore` and also sets `welcomeSeen = true` and `endedReason = null`:

| Action | Request | On success |
|---|---|---|
| `continueAsGuest()` | `createGuest`, only when no session exists (with a session it returns `false` and makes no request, FR-006) | Re-read the `TokenStore`. If a set already exists (another tab), keep the stored one and best-effort `deleteAccount` with the new pair's access token, so no orphan guest remains (R11). Otherwise store it |
| `register(email, password)` | `register`, only when no session exists (with a session it returns `false` and makes no request; the screens offer it only with no account). After success, re-read the `TokenStore`: if another tab stored a session during the request, the registered account still wins, and that other session is cleaned up exactly like `signIn`'s previous-session cleanup (guest deleted, email logged out, same fallbacks), with no warning (user decision 2026-10-13) | Store the pair and the account |
| `signIn(email, password)` | `login`. The previous token set and status are captured **before** the request. After success, best-effort cleanup of the previous session (FR-022; research R11 "Abandoned guest"): **guest or `"unknown"`**: `refresh(previousRefreshToken)` for a fresh pair, then, if its account is a guest, `deleteAccount` with `auth: { accessToken: <fresh> }`; if it's an `email` account, only `logout` (never delete without the password). **Email**: `logout(previousRefreshToken)`. Any failure of the refresh or delete falls back to `logout` with the newest refresh token known for that session; an `offline` / `timeout` / `unreachable` failure puts that refresh token in `addPendingRevocation`; a `401` means it's already gone. The cleanup never changes the stored set, never calls `onSessionEnded`, and never makes `signIn` fail | Store the pair and the account |
| `upgrade(email, password)` | `upgrade` (auth) | **Re-read** the `TokenStore` (the interceptor may have rotated the refresh token during the call), then store a token set with the new access token and that **current** refresh token, plus the account (same id). On `NOT_GUEST` (an earlier upgrade succeeded but its response was lost): call `refreshAccount()`; if the account is now `email` with the same id, report success |
| `refreshAccount()` | `fetchMe` (auth) | Update the cached account |
| `resendVerification()` | `resendVerification` (auth) | None (`RATE_LIMITED` shows the too-many-attempts text) |
| `requestPasswordReset(email)` | `requestPasswordReset` (the raw email) | None. The UI shows the neutral message whenever the request is accepted (`202`), for any email; a failure that says nothing about the email (`offline`, `timeout`, `unreachable`, `RATE_LIMITED` from the per-IP limit, `disabled`) shows its mapped error instead |
| `signOut()` | `logout` with the refresh token. Email accounts only; guests never see the action | Clear the account and the token set locally at once. If the request fails with `offline` / `timeout` / `unreachable`, the refresh token goes to `addPendingRevocation` and is sent when next online (FR-020) |
| `deleteAccount(password?)` | `deleteAccount` (auth) | Clear the token set and the account |
| `clearError()` | none | Reset `lastError` (e.g. Back on the welcome screen's sign-in form) |
| `dismissWelcome()` | none | `welcomeSeen = true` ("Play without account") |
| `openAccountView()` / `closeAccountView()` | none | Toggle `accountViewOpen` |

**Verification re-checks (FR-015a)**: `installAuth` also listens for `visibilitychange` (to visible) and window `focus`; when the cached account is `email` with `emailVerified: false`, it calls `refreshAccount()` (at most once per 3 s; the listeners are removed by the uninstall function). `AccountView` polls `refreshAccount()` every 3 s while it is mounted, the document is visible, the device is online (`online`/`offline` events), `available` is true and the email is unverified, never starting a check while one is in flight; it stops on verified, unmount, hidden, offline or 10 minutes after mount, and resumes on visible and online within those 10 minutes. "Waiting for verification…" shows only while it polls. Failures are ignored (no `lastError`, no `busy`).

- **Validation:** `validateCredentials(email, password)`, `normalizeEmail(email)` and the constants `PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_LENGTH = 128` and `EMAIL_MAX_LENGTH = 254` live in the pure shared module `src/data/authValidation.ts`. The forms import them directly to check input before sending (FR-013). `validateCredentials` returns `{ email?: "invalid", password?: "too-short" | "too-long" }`. `AuthErrorKind` (the union of `ApiFailure` kinds and `ApiErrorCode`) is defined in `src/types/auth.ts`, so `src/data/authMessages.ts` imports only types.
- **`lastError` kinds** map to player text in one place, `src/data/authMessages.ts`:
  - `offline` → "You're offline. Connect to the internet and try again."
  - `unreachable` / `timeout` → "Can't reach the server right now. Try again later." (network errors and 502/503/504 only)
  - `disabled` → "Accounts aren't available in this version."
  - `INVALID_CREDENTIALS` → "Email or password is incorrect."; on account deletion (only a password was typed) → "The password is incorrect." (user decision 2026-10-13)
  - `EMAIL_TAKEN` → "That email already has an account." (+ a sign-in action)
  - `RATE_LIMITED` → "Too many attempts. Wait a few minutes and try again."
  - `SESSION_EXPIRED` (shown through `endedReason`) → "Your session expired. Sign in again."
  - `SESSION_INVALID` → "You've been signed out. Sign in again." (shown only when it ends a user action)
  - `VALIDATION_FAILED` → per-field text
  - `INTERNAL` and anything else (including a non-JSON error body, mapped to `INTERNAL` by `client.ts`) → "Something went wrong. Try again."

  Raw server text is never displayed (FR-025).
- **No guest without consent:** none of the actions above runs automatically. `continueAsGuest` is the only path that creates a guest, and it is called only from a button (FR-005).

## UI

### Entry points

- **First paint**: `App.tsx` renders `NavigationShell` only after `ready` (one local storage read), so the lobby never flashes before the welcome screen.
- **Welcome screen (`WelcomeScreen.tsx`)**: title "Welcome to Gem Survivor"; body "Play right away, or use an account. Without an account, your progress stays only on this device."; buttons "Continue as guest" (`welcome-guest`), "Sign in" (`welcome-signin`), "Create account" (`welcome-register`), "Play without account" (`welcome-skip`). Rendered by `App.tsx` when `!inRun && ready && !welcomeSeen`, at `zIndex.welcome` (new token, above `modal`). `HomeView` renders `ResumeRunModal` only when the welcome screen isn't shown (R13). "Sign in" and "Create account" show `AccountCredentialsForm` **inside** the welcome screen (with a back control), never `AccountView`, which sits below the welcome layer. `AccountCredentialsForm` takes `mode`, `onSubmit(email, password): Promise<boolean>` and `onSwitchToSignIn` props and doesn't call `useAuth` itself.
- **Account button (`AccountButton.tsx`)**: rendered by `HomeView` as an absolutely positioned button in its top-right corner (`position: absolute; top: 0.75rem; right: 0.75rem`, inside `HomeView`'s root, which gets `position: relative`), above the hero carousel and below the `CurrencyBar` that `NavigationShell` renders. It shows the status: a cloud-off icon (no account), "Guest", or the email initial with a dot when unverified. Tapping it calls `openAccountView()` on `useAuth`.
- **Account view (`AccountView.tsx`)**: rendered by `App.tsx`, **not** inside `HomeView`/`NavigationShell` (whose viewport is its own stacking context below the currency bar and tab bar), when `!inRun && accountViewOpen`, at a new z-index token `zIndex.account` (above `modal`, below `welcome`). It's a full-screen overlay, so the tab bar can't be reached while it's open. The open state lives in `useAuth` (`accountViewOpen`, `openAccountView()`, `closeAccountView()`), and starting a run closes it (FR-026).

### Screens by state (FR-023, FR-024)

| State | Notice | Actions |
|---|---|---|
| No account | "Your progress is stored only on this device and is not saved to the cloud." (+ "Your session expired. Sign in again." when `endedReason` is `"expired"`) | Continue as guest · Sign in · Create account |
| Guest | "You're playing as a guest. This account is tied to this device. Add an email to keep it safe." | Add email (upgrade) · Sign in to another account · Delete account (**no sign-out**, FR-020) |
| Unknown (tokens, no cached account yet) | "Signed in (account details load when you're online)" | Sign in to another account (with the FR-022 warning, offering Cancel / Continue only: "Add email first" needs the account to load first, user decision 2026-10-13) · Delete account (**disabled** until the account loads, since it isn't known whether a password is needed). **No sign-out** |
| Email | Email + "Verified" / "Not verified" (+ "Resend email") | Sign out · Delete account (no sign-in: the player signs out first, user decision 2026-10-13) |

None of these texts, nor the welcome screen's, may say that progress is saved or backed up to the cloud (FR-024; feature 007 changes them). Unit tests apply the guard regex `/backed up|saved to the cloud|synced/i` to `AccountView` in every state and to `WelcomeScreen`; the only allowed match is the no-account notice's "not saved to the cloud".

### Confirmations (FR-021, FR-022)

- **Sign in to another account as a never-upgraded guest**: "This guest account can't be recovered once you leave it. Continue?" [Cancel] [Add email first] [Continue]. "Add email first" opens the upgrade form. This covers **every** path to sign-in for a guest, including "Sign in instead" after `EMAIL_TAKEN` on the upgrade form.
- **Delete account**: "Permanently delete your account? Progress on this device stays." Email accounts also enter their password. [Cancel] [Delete].

### Forms

- **Offline check on open**: opening the upgrade, sign-in or register form while `navigator.onLine` is false immediately shows the offline text above the form (spec US3 AS4); submitting is still possible and maps errors as usual.
- **No server configured** (`available === false`, FR-005b): the welcome screen still appears (user decision 2026-10-13). "Continue as guest", "Sign in" and "Create account" show "Accounts aren't available in this version." and leave the screen open; "Play without account" works. The account screen shows the no-account notice plus the same text.
- **Welcome screen while a guest is being created**: `welcome-skip` stays enabled; tapping it dismisses the welcome screen, and a guest that finishes creating afterwards is still stored (spec US2 AS8).

Sign in has a "Forgot password?" link that opens the reset-request form, which always ends with "If an account exists for that email, we've sent a reset link."

### `data-testid`s (E2E contract)

`welcome-screen`, `welcome-guest`, `welcome-signin`, `welcome-register`, `welcome-skip`, `account-button`, `account-unverified-dot`, `account-view`, `account-close`, `account-status`, `account-notice`, `account-guest`, `account-signin`, `account-register`, `account-upgrade`, `account-signout`, `account-delete`, `account-resend`, `auth-email`, `auth-password`, `auth-submit`, `auth-forgot`, `forgot-form`, `forgot-sent`, `forgot-back`, `auth-switch-signin`, `auth-cancel`, `auth-error`, `auth-field-error-email`, `auth-field-error-password`, `confirm-dialog`, `confirm-cancel`, `confirm-accept`, `confirm-upgrade-first`, `delete-password`, `account-ended-notice`.

## Persistence helpers (`usePersistence.ts`)

- `AUTH_KEY = "gem-survivor.auth.v1"`, `loadAuthRecord(): Promise<AuthRecordV1>` (normalized), `updateAuthRecord(change): Promise<AuthRecordV1>` (read-modify-write).
- `TOKENS_KEY = "gem-survivor.tokens.v1"` and `createPreferencesTokenStore(): TokenStore` (`load` normalizes with `normalizeTokenSet`). Nothing else reads or writes `TOKENS_KEY`. M17 adds a secure implementation of the same interface.
- `wipeSave()` touches neither key.

## Cypress support (R14)

- `cypress/support/storage.ts`:
  - `AUTH_STORAGE_KEY = "CapacitorStorage.gem-survivor.auth.v1"`, `TOKENS_STORAGE_KEY = "CapacitorStorage.gem-survivor.tokens.v1"`
  - `buildSeedAuthRecord(overrides)`, `buildSeedTokenSet(overrides)` (an access token expiring in 10 minutes by default; its value is opaque to the client, so any string works)
  - `seedAuth({ record?, tokens? })`: an `onBeforeLoad` helper
- `cypress/support/e2e.ts`: a global `window:before:load` hook seeds the auth record `{ version: 1, welcomeSeen: true, account: null, endedReason: null }` **only if `AUTH_STORAGE_KEY` is absent**. It never writes tokens. A spec that needs another state seeds it with `seedAuth` in `cy.visit`'s `onBeforeLoad`, which runs after the global hook and overwrites it. Reloads keep whatever the app stored. The account E2E spec asserts this by checking that the welcome screen appears when it seeds `welcomeSeen: false`, and that a dismissed welcome screen stays dismissed after `cy.reload()`.
- `.env.development`: `VITE_API_BASE_URL=http://localhost:3000`. Account specs stub `http://localhost:3000/auth/*` with `cy.intercept`.
