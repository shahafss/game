# Contract: Auth HTTP API

**Feature**: [../spec.md](../spec.md) | **Types**: `src/types/api.ts` ([../data-model.md](../data-model.md))

The base URL is the server's public URL (`VITE_API_BASE_URL` on the client, `PUBLIC_BASE_URL` on the server). All JSON endpoints accept and return `application/json`. Authenticated endpoints need `Authorization: Bearer <accessToken>`, where the access token is a 10-minute JWT (research R5). Refresh tokens are only ever sent in JSON bodies, to `POST /auth/refresh` and `POST /auth/logout`. CORS allows only the origins listed in `ALLOWED_ORIGINS`, the `Authorization` and `Content-Type` headers, and no credentials (cookies).

## Error shape

Every non-2xx JSON response has an `ApiErrorBody` body: `{ code, message, fields? }`. `message` is English text for logs and is never shown raw to the player; the client maps `code` to its own text. `fields` is present only for `VALIDATION_FAILED`: one message per offending property (usually `email` / `password`; an unknown property is reported under its own name). Unknown errors return `500 INTERNAL` with no stack trace or details.

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | Body fails validation (unknown fields are rejected), or the body isn't valid JSON |
| 413 | `VALIDATION_FAILED` | Body too large (body-parser limit) |
| 404 | `INTERNAL` | Unknown route (framework response; the client never calls one) |
| 401 | `INVALID_CREDENTIALS` | Sign-in failed (unknown email **or** wrong password: same body, R6 timing), or a wrong or missing password on deleting an email account (the account kind is read from the account row, never from the token's `kind` claim) |
| 401 | `TOKEN_EXPIRED` | The access token's `exp` has passed, or it was issued before the server's last restart (`iat < bootTimeSeconds`, whole seconds, R17); its signature is otherwise valid. The client refreshes and retries once |
| 401 | `SESSION_INVALID` | Missing or malformed access token, bad signature, wrong `iss`/`aud`/`alg`, a revoked `sid` (R17), an account that no longer exists (handlers that load it), an unknown refresh token, or reuse of a retired refresh token (R16) |
| 401 | `SESSION_EXPIRED` | Refresh of an email session past 14 days idle or 90 days total (FR-018); the session row is deleted |
| 409 | `EMAIL_TAKEN` | Register or upgrade with an email that already has an account |
| 409 | `NOT_GUEST` | Upgrade called by an email account, or verification resend called by a guest (both read the kind from the account row) |
| 429 | `RATE_LIMITED` | A limit below was hit; `Retry-After` header in seconds, equal to the real remaining wait of the throttler or limiter that refused the request |
| 500 | `INTERNAL` | Anything else |

## Validation rules

- `email`: string (a non-string value is a `400 VALIDATION_FAILED`, never a `500`), trimmed and lower-cased **before** validation and storage, 3–254 characters, matches `^[^\s@]+@[^\s@]+\.[^\s@]+$`. The server uses exactly this regex and these lengths (not a library email validator), so the client and the server accept the same addresses.
- `password`: string, 8–128 characters. No other composition rules. It's never trimmed, logged or returned.

## Endpoints

### `GET /health`
`200 { "status": "ok" }`. No auth. Used by Railway.

### `GET /health/ip`
`200 { "ip": "<caller IP as the server sees it>" }`. No auth. Used once after a deploy to check `TRUST_PROXY` (quickstart Deploy step 4); it only echoes the caller's own address.

### `POST /auth/guest`: create a guest (FR-005)
No body, no auth. → `201 TokenPairResponse` with `account.kind = "guest"`, `email = null`, `emailVerified = false`. Creates a session with `absolute_expires_at = NULL`.

### `POST /auth/register`: create an email account (FR-010)
Body `CredentialsRequest`, no auth. → `201 TokenPairResponse` (`kind = "email"`, `emailVerified = false`; session `absolute_expires_at = now + 90 d`) and a verification email is sent (FR-015). `409 EMAIL_TAKEN`; `400`.
If sending the email fails, the response is still `201` (spec edge case).

### `POST /auth/login`: sign in (FR-011)
Body `CredentialsRequest`, no auth. → `200 TokenPairResponse` with a **new** session (`absolute_expires_at = now + 90 d`). The session is created in a transaction that locks the account row and checks that `password_hash` is still the one just verified (a concurrent password reset makes it `401 INVALID_CREDENTIALS`). `401 INVALID_CREDENTIALS` with an identical body for an unknown email and for a wrong password (FR-014, SC-008); `429`.
Guest accounts can't sign in (they have no credentials).

### `POST /auth/upgrade`: guest → email account (FR-009)
Auth: guest access token. Body `CredentialsRequest`. → `200 UpgradeResponse` (`{ accessToken, accessTokenExpiresIn, account }`: same `id`, `kind = "email"`, `emailVerified = false`). The session is kept (same `sid`) and its refresh token isn't rotated (the response carries none; the client keeps its stored one, so a lost response is harmless); its `absolute_expires_at` becomes now + 90 d, and a new access token carries `kind = "email"`. `409 EMAIL_TAKEN` is allowed by Constitution VII (v1.2.1) for registration and upgrade. A verification email is sent. The account kind is read from the account row, never from the token's `kind` claim. `409 EMAIL_TAKEN` (the guest is unchanged); `409 NOT_GUEST`; `401 SESSION_INVALID`; `400`; `429 RATE_LIMITED` (10 / hour per IP and 5 / hour per account, see Rate limits).

### `POST /auth/refresh`: rotate the refresh token (FR-018, FR-031)
Body `RefreshRequest`, no access token needed. → `200 TokenPairResponse` with a new access token **and** a new refresh token (research R16 cases 1–3: current, previous and recently retired tokens). `401 SESSION_INVALID` for an unknown token, or for a token retired more than 30 s ago (theft: the session is deleted and its `sid` revoked). `401 SESSION_EXPIRED` when an email session is past its limits. `429`.

### `GET /auth/me`: current account (FR-019, FR-023)
Auth. → `200 AccountResponse`. `401 TOKEN_EXPIRED` / `SESSION_INVALID`. Updates the session's `last_used_at` at most once an hour.

### `POST /auth/logout`: sign out (FR-020)
Body `RefreshRequest`, no access token needed, so it also works with an expired access token. Deletes the session whose current (or previous) refresh token matches, and adds its `sid` to the revocation list. → `204`. Works for guest sessions too, but only as a fallback: the client never offers guests a sign-out button (FR-020). When a guest signs in to another account after the FR-022 warning, the client **deletes** the abandoned guest (`POST /auth/refresh` with the guest's refresh token for a fresh access token, then `POST /auth/account/delete`); it calls `logout` for the guest's session only when that refresh or delete fails, or when the previous session turns out to be an email account (contracts/client-auth.md, `signIn`). An unknown token gets `401 SESSION_INVALID`; the client treats it as signed out.

### `POST /auth/verification/resend` (FR-015)
Auth: email account (kind read from the account row). Deletes earlier unused `verify_email` tokens and sends a new link. → `204`. Already verified → `204` with no email sent. Called by a guest → `409 NOT_GUEST`. (Both within the per-account cap; see Rate limits.) Over the per-account cap (3 / hour) → `429 RATE_LIMITED` with `Retry-After`, no email sent, and earlier links stay valid (user decision 2026-10-13: tell the player).

### `GET /auth/verify-email?token=…` (FR-015, FR-017)
No auth. **HTML** response with the page headers below. A valid token sets `email_verified_at`, marks the token used, and renders "Email verified, you can return to the game". An expired, used or unknown token renders "This link is no longer valid. Open the game's account screen to send a new one." Always `200` (it's a page, not an API).

### Page routes (`/auth/verify-email`, `GET`/`POST /auth/password-reset`)

- They always respond with HTML, never JSON. They validate input by hand (no global `ValidationPipe` errors, no thrown `HttpException`), and are excluded from the throttler (`@SkipThrottle()`): the 32-byte token makes guessing infeasible.
- Headers on every page: `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`.
- Every interpolated value is HTML-escaped.
- Errors outside the handlers (unparseable or oversized bodies, unexpected exceptions) are rendered by the global error filter as HTML with the same headers: client errors render that route's invalid-link page with `200`; unexpected server errors render a generic "Something went wrong" page with `500` (logged as name/code only). Page paths are matched case-insensitively.

### `POST /auth/password-reset/request` (FR-016)
Body `PasswordResetRequest`, no auth. → always `202 {}` for any syntactically valid email, whether or not an account exists (SC-008). The response is sent **before** any lookup-dependent work: the account lookup, token issue and email send run afterwards in the background (errors logged without details), so the response time doesn't depend on whether the account exists (Constitution VII). If an email account exists: deletes earlier unused `reset_password` tokens and sends a reset link. `400` only for a malformed email; `429`.

### `GET /auth/password-reset?token=…` (FR-016, FR-017)
No auth. HTML page with a new-password form (a hidden token field, one password field with `minlength=8`, and submit). Does **not** consume the token. An invalid, used or expired token renders the "no longer valid, request a new reset from the game's sign-in screen" page.

### `POST /auth/password-reset` (FR-016)
Form-encoded `token`, `password`. HTML response. On success, in one transaction: locks the account row (`SELECT … FOR UPDATE`), sets the new password hash, sets `email_verified_at` if null, marks the token used, selects the ids of **all** the account's sessions and deletes them. After the commit, every selected session id (`sid`) is revoked, so every access token of those sessions is refused at once (SC-011). Renders "Password changed, sign in with your new password". An invalid token renders the "no longer valid" page. A password that breaks the rules renders the form again with the error, and the token isn't consumed.

### `POST /auth/account/delete` (FR-021)
Auth. Body `DeleteAccountRequest`. The account kind is read from the loaded account row, never from the token's `kind` claim (an access token issued before an upgrade still says `guest`). Email accounts must send the correct `password` (wrong or missing → `401 INVALID_CREDENTIALS`, nothing deleted; failures count toward the per-email sign-in limiter). Guests send `{}`. → `204`; the ids of all the account's sessions are selected, the account, its sessions and its email tokens are deleted (cascade), and every selected session id (`sid`) is revoked.

## Rate limits (R9; in-memory, single instance)

| Scope | Limit | Applies to |
|---|---|---|
| Per IP | 10 / hour | `POST /auth/guest` |
| Per IP | 10 / hour | `POST /auth/register` |
| Per IP | 10 / hour | `POST /auth/upgrade` |
| Per account | 5 / hour | `POST /auth/upgrade` (every attempt counts, including `EMAIL_TAKEN`; beyond this → `429 RATE_LIMITED` with `Retry-After`) |
| Per IP | 20 / 15 min | `POST /auth/login` |
| Per email | 5 failed / 15 min, then refused until the window ends | `POST /auth/login` (counts failures only; a success clears the count) |
| Per IP | 10 / hour | `POST /auth/password-reset/request`, `POST /auth/verification/resend` |
| Per email | 3 / hour | reset requests per email, counted whether or not the account exists (so the cap reveals nothing); emails actually sent stay within it (beyond this `POST /auth/password-reset/request` still answers `202` but sends nothing and issues no token, so it reveals nothing) |
| Per account | 3 / hour | verification resends (beyond this `POST /auth/verification/resend` answers `429 RATE_LIMITED`); every request that reaches the handler counts, including a guest's (`NOT_GUEST`) and an already-verified account's, so after the cap those also get `429` |
| Per IP | 30 / min | `POST /auth/refresh` |
| Per IP | 120 / min | everything else (default) |

## Email messages (R7)

| Purpose | Subject | Body (plain text + simple HTML) | Link |
|---|---|---|---|
| Verify | "Confirm your Gem Survivor email" | One sentence + the link + "expires in 24 hours" + "ignore if this wasn't you" | `${PUBLIC_BASE_URL}/auth/verify-email?token=…` |
| Reset | "Reset your Gem Survivor password" | One sentence + the link + "expires in 1 hour" + "ignore if you didn't ask" | `${PUBLIC_BASE_URL}/auth/password-reset?token=…` |

Logs never contain email addresses, passwords, access or refresh tokens, or token hashes. Unexpected errors are logged as name, code and (for database errors) constraint name only, never `detail` or `message` from the database driver, because those can include key values such as an email. The one exception is `ConsoleEmailSender`, which exists only in `development`/`test` and prints the message (including the link) so local testing works without Resend.

## Server configuration (environment)

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (Railway plugin) |
| `PUBLIC_BASE_URL` | yes | Used to build email links, e.g. `https://<service>.up.railway.app` |
| `ALLOWED_ORIGINS` | yes | Comma-separated exact origins |
| `JWT_ACCESS_SECRET` | yes | At least 32 characters of random data (e.g. `openssl rand -base64 48`); signs access tokens (HS256). Changing it signs everyone's access tokens out (refresh tokens still work) |
| `RESEND_API_KEY` | unless `NODE_ENV` is `development` or `test` | In `development`/`test` without it, emails are logged (`ConsoleEmailSender`). In any other case (including an unset `NODE_ENV`), a missing key stops startup |
| `EMAIL_FROM` | same as `RESEND_API_KEY` | e.g. `Gem Survivor <noreply@yourdomain>` |
| `TRUST_PROXY` | no | Express `trust proxy` hop count, default `1` (Railway's proxy). Wrong values make all players share one rate-limit bucket; see the quickstart deploy check |
| `PORT` | no | Default 3000 |
| `NODE_ENV` | no | `development` locally (set in `server/.env`), `test` in Vitest, `production` on Railway. In local runs, `main.ts` loads `server/.env` with `process.loadEnvFile()` when the file exists |

Missing required variables stop startup with a clear message naming the variable.
