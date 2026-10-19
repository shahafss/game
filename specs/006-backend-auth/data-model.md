# Data Model: Backend & Player Accounts

**Feature**: [spec.md](spec.md) | **Research**: [research.md](research.md)

There are two stores: the server database (Postgres, R4) and two new local records on the device (R11). `SaveFileV1` and `SAVE_VERSION` are **unchanged**.

## Server (Postgres, `server/src/db/schema.ts`, migrations in `server/drizzle/`)

**Timestamps**: every `timestamptz` value is written by the services from the injectable `CLOCK` (R5). No timestamp column has a database `now()` default, so a missing value fails NOT NULL instead of silently using the database's time. There is one initial migration (T011) that creates every column below, including `retired_refresh_tokens`.

### `accounts`

| Column | Type | Rules |
|---|---|---|
| `id` | `uuid` PK, default `gen_random_uuid()` | Stable identity; never changes, including on upgrade (FR-002, FR-009) |
| `kind` | `text` NOT NULL, CHECK in (`guest`, `email`) | |
| `email` | `text` NULL, UNIQUE | Stored normalized: trimmed + lower-cased (FR-012). NULL for guests. CHECK: `kind = 'guest'` ⇔ `email IS NULL` |
| `password_hash` | `text` NULL | `scrypt$N$r$p$salt$hash` (R6). NULL for guests. CHECK: `kind = 'guest'` ⇔ `password_hash IS NULL` |
| `email_verified_at` | `timestamptz` NULL | Set by verification or a successful password reset (FR-015, FR-016) |
| `created_at` | `timestamptz` NOT NULL | From `CLOCK` |
| `upgraded_at` | `timestamptz` NULL | Set when a guest becomes an email account |

### `sessions` (one row per signed-in device; the row id is the JWT `sid`)

| Column | Type | Rules |
|---|---|---|
| `id` | `uuid` PK | The `sid` claim of every access token issued for this session |
| `account_id` | `uuid` NOT NULL FK → `accounts.id` ON DELETE CASCADE | Index |
| `refresh_token_hash` | `text` NOT NULL UNIQUE | SHA-256 (hex) of the current 32-byte refresh token; the token itself is never stored (R5) |
| `previous_refresh_token_hash` | `text` NULL, index | The hash the current token replaced; always forgiven (lost response, R16) |
| `retired_refresh_tokens` | `jsonb` NOT NULL default `'[]'` | Up to 5 older `{ hash, retiredAt }` of this session (newest last); presenting one retired more than 30 s ago is theft (R16). No index: found by jsonb containment only after the two indexed columns miss; fine at hobby scale (GIN index is the scaling path) |
| `rotated_at` | `timestamptz` NULL | When the last rotation happened |
| `created_at` | `timestamptz` NOT NULL | From `CLOCK` |
| `last_used_at` | `timestamptz` NOT NULL | From `CLOCK`; updated on every refresh, and by `GET /auth/me` at most once an hour |
| `absolute_expires_at` | `timestamptz` NULL | Email accounts: sign-in, registration or upgrade time + 90 days. NULL for guest sessions (FR-018) |

**Session validity at refresh** (FR-018, R5):
- Guest: valid while the row exists.
- Email: valid while `now < last_used_at + 14 days` **and** `now < absolute_expires_at`. An expired row is deleted and the request gets `401 SESSION_EXPIRED`.

On upgrade, the session that performed it gets `absolute_expires_at = now + 90 days` (its guest-time history doesn't count against the email limits).

### `email_tokens`

| Column | Type | Rules |
|---|---|---|
| `id` | `uuid` PK | |
| `account_id` | `uuid` NOT NULL FK → `accounts.id` ON DELETE CASCADE | Index |
| `purpose` | `text` NOT NULL, CHECK in (`verify_email`, `reset_password`) | |
| `token_hash` | `text` NOT NULL UNIQUE | SHA-256 (hex) of the 32-byte random token |
| `expires_at` | `timestamptz` NOT NULL | `verify_email`: +24 h; `reset_password`: +1 h (FR-015, FR-016) |
| `used_at` | `timestamptz` NULL | Set when consumed; a used token never works again |
| `created_at` | `timestamptz` NOT NULL | From `CLOCK` |

Issuing a new token for an `(account_id, purpose)` deletes that pair's earlier unused tokens, so a resend invalidates older links (FR-015).

### In memory (server process, not persisted)

- **Revocation list** (R17): `sid → revokedAt`, pruned 11 minutes after insertion, plus the process `bootTime` from `CLOCK` in whole seconds (access tokens with `iat < bootTimeSeconds` get `TOKEN_EXPIRED`; same-second tokens are accepted).
- **Rate limiters** (R9): per IP (throttler), and per email or account (login failures, email sends, upgrades).

### Access token (JWT, not stored)

| Claim | Value |
|---|---|
| `sub` | account id |
| `sid` | session id |
| `kind` | `"guest"` or `"email"` at issue time; informational only: handlers that depend on the kind (`upgrade`, `resend`, `delete`) read it from the loaded account row |
| `iss` / `aud` | `"gem-survivor-api"` / `"gem-survivor-client"` |
| `iat` / `exp` | issue time in whole seconds from `CLOCK` / `iat` + 600 s (verified with `clockTimestamp` from `CLOCK`) |

The token is signed with HS256 using `JWT_ACCESS_SECRET`, and the verification pins the algorithm.

### Account and session state transitions

```text
account:  (none) ──guest──▶ guest ──upgrade──▶ email(unverified) ──verify/reset──▶ email(verified)
          (none) ──register──▶ email(unverified)
          any ──delete──▶ (gone: row + sessions + email tokens cascade; every sid revoked first)

session:  created (guest/register/login) ──refresh (rotate)──▶ active ──refresh──▶ …
          active ──sign-out (email only)──▶ deleted + sid revoked
          active ──previous token (lost response) / retired ≤ 30 s (race)──▶ forgiven rotation
          active ──retired token > 30 s──▶ deleted + sid revoked (theft)
          active ──password reset / account deletion──▶ every sid revoked, then all rows deleted
          active(email) ──idle 14 d or 90 d total──▶ deleted at next refresh (SESSION_EXPIRED)
```

### Server invariants

- The `accounts` CHECK constraints make a half-upgraded account impossible. The upgrade is one `UPDATE … WHERE id = $1 AND kind = 'guest'`, in the same transaction as setting the session's `absolute_expires_at`. Upgrade doesn't rotate the refresh token.
- A rotation runs in a transaction that locks the session row (`SELECT … FOR UPDATE`), so concurrent refreshes of one session are serialized and each one sees the result of the one before (R16).
- Resetting a password runs in one transaction: it locks the account row (`SELECT … FOR UPDATE`), sets the new hash, sets `email_verified_at` if NULL, marks the token used, and selects then deletes all of the account's sessions. Every selected `sid` is added to the revocation list.
- Sign-in creates its session in a transaction that locks the account row (`SELECT … FOR UPDATE`) and checks that `password_hash` still equals the hash it verified; if a reset changed it in between, sign-in fails with `INVALID_CREDENTIALS`. So no session created with an old password survives a reset.
- Deleting an account first selects its session ids, then runs one `DELETE FROM accounts WHERE id = $1` (cascade), and every selected `sid` is added to the revocation list.
- No table stores raw tokens, raw passwords or IP addresses.

## Shared contract types (`src/types/api.ts`, pure, type-only for the server)

```ts
type AccountKind = "guest" | "email"

interface AccountDto {
  id: string
  kind: AccountKind
  email: string | null          // null for guests
  emailVerified: boolean        // always false for guests
  createdAt: string             // ISO 8601
}

interface TokenPairResponse {
  accessToken: string
  accessTokenExpiresIn: number  // seconds (600); the client computes its own expiry (R10)
  refreshToken: string
  account: AccountDto
}
interface UpgradeResponse {       // upgrade keeps the refresh token; the server only has its hash
  accessToken: string
  accessTokenExpiresIn: number
  account: AccountDto
}
interface AccountResponse { account: AccountDto }
interface CredentialsRequest { email: string; password: string }   // register, login, upgrade
interface RefreshRequest { refreshToken: string }                   // refresh, logout
interface PasswordResetRequest { email: string }
interface DeleteAccountRequest { password?: string }                // required for email accounts

type ApiErrorCode =
  | "VALIDATION_FAILED" | "EMAIL_TAKEN" | "INVALID_CREDENTIALS"
  | "TOKEN_EXPIRED"      // access token expired: refresh and retry
  | "SESSION_INVALID"    // unknown, revoked or stolen session: sign out locally
  | "SESSION_EXPIRED"    // email session hit its idle/absolute limit: sign out locally, explain
  | "NOT_GUEST" | "RATE_LIMITED" | "INTERNAL"

interface ApiErrorBody { code: ApiErrorCode; message: string; fields?: Record<string, string> }
```

Validation constants: `PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_LENGTH = 128`, `EMAIL_MAX_LENGTH = 254`. On the client they live in `src/data/authValidation.ts`; the server keeps its own copies in DTO decorators (type-only sharing, R3). `contracts/auth-api.md` is the source for both.

## Client (device)

### `AuthRecordV1` (`src/types/auth.ts`, client-only): key `gem-survivor.auth.v1` (via `usePersistence`)

```ts
interface AuthRecordV1 {
  version: 1
  welcomeSeen: boolean            // FR-005a; default false
  account: AccountDto | null      // cached for offline display; default null
  endedReason: "expired" | null   // why the last session ended, shown on the account screen; default null
}
```

### `TokenSetV1` (`src/types/auth.ts`): key `gem-survivor.tokens.v1`, accessed only through `TokenStore`

```ts
interface TokenSetV1 {
  version: 1
  accessToken: string
  accessTokenExpiresAt: string    // ISO 8601, computed on the device: receive time + accessTokenExpiresIn
  refreshToken: string
  accountId: string | null        // (feature 007, FR-023) written together with the tokens, from the response's account.id; null = a legacy set saved before this field, which loads as unknown and gains the id on its next refresh
}

interface TokenStore {            // FR-032; M17 swaps the implementation for Keychain/Keystore
  load(): Promise<TokenSetV1 | null>
  save(tokens: TokenSetV1): Promise<void>
  clear(): Promise<void>
  addPendingRevocation(refreshToken: string): Promise<void>   // offline sign-out (FR-020)
  takePendingRevocations(): Promise<string[]>                 // returns and empties the list
}
```

- **Normalization** (FR-028):
  - `normalizeAuthRecord(unknown)` returns `{ version: 1, welcomeSeen: false, account: null, endedReason: null }` for missing or corrupt data, and drops an `account` without a non-empty `id` or whose `kind` isn't `"guest"` or `"email"`.
  - `normalizeTokenSet(unknown)` returns `null` unless all three strings are non-empty and the expiry parses as a date.
- The Preferences implementation stores pending revocations under `gem-survivor.pending-logout.v1` (a JSON string array; corrupt → empty).
- **Write order** (R11): the token set is saved before the auth record and cleared after it.
- **Consistency at load** (R11): a device has a session ⇔ `TokenStore.load()` returns a set.
  - An account without tokens is cleared.
  - Tokens without an account trigger `GET /auth/me`.
  - Tokens with `welcomeSeen: false` (a crash between the token write and the record write) set `welcomeSeen = true` (user decision 2026-10-13, FR-005a/FR-006): the device already has an account, so the welcome screen never returns.
- On the web, Capacitor Preferences stores both under `CapacitorStorage.<key>` in `localStorage`. Cypress helpers seed them (R14).
- `wipeSave()` never touches either key.

### `useAuth` state (read-only to components)

| Field | Type | Meaning |
|---|---|---|
| `ready` | `boolean` | Both records loaded; until then the shell, the welcome screen and the resume modal wait (R13) |
| `status` | `"none" \| "guest" \| "email" \| "unknown"` | `"none"` without a token set; otherwise from `account.kind`; `"unknown"` with tokens but no cached account yet (treated like a guest for FR-022) |
| `account` | `AccountDto \| null` | Cached; refreshed by `GET /auth/me` |
| `welcomeSeen` | `boolean` | |
| `endedReason` | `"expired" \| null` | Shown as "Your session expired. Sign in again." until the next successful sign-in |
| `busy` | `AuthAction \| null` | The user action in flight; background refreshes never set it |
| `lastError` | `AuthErrorKind \| null` | Mapped error for the last action |
| `available` | `boolean` | `false` when `VITE_API_BASE_URL` is not configured |
| `accountViewOpen` | `boolean` | Whether `AccountView` is open (App-level overlay); not persisted |

`welcomeSeen` becomes `true` (persisted) when the player chooses "Play without account" or when any action stores a token set. A failed action leaves it unchanged (FR-005a).
