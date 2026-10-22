# Quickstart & Validation: Backend & Player Accounts

**Feature**: [spec.md](spec.md) | **Contracts**: [contracts/auth-api.md](contracts/auth-api.md), [contracts/client-auth.md](contracts/client-auth.md)

## Prerequisites

- Node 22 (`.nvmrc`).
- Nothing else for automated tests: server tests use in-process PGlite, and client E2E tests stub the API.
- For manual end-to-end testing against a real database, use one of these:
  - a local Postgres (e.g. `docker run -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:17`)
  - a Railway database's public URL

## Automated verification

```bash
npm run lint && npm run build && npm test
```

```bash
npm run typecheck:tests && npm run typecheck:cypress
```

```bash
npm run verify:server
```

`verify:server` runs `npm --prefix server run verify`, which is lint, typecheck (including the shared `src/types`), build and Vitest.

```bash
npm run test:e2e:ci
```

Expected: everything passes. The existing E2E specs don't show the welcome screen (R14).

## Run locally

1. `cp server/.env.example server/.env`, then set `DATABASE_URL` and a local `JWT_ACCESS_SECRET` (any 32+ character string). Leave `RESEND_API_KEY` empty so emails are printed to the server console.
2. Start the server:
   ```bash
   npm --prefix server run start:dev
   ```
   Migrations run on startup. `GET http://localhost:3000/health` returns `{ "status": "ok" }`.

   **Production-path check (user gate item)**: also run the built server once against this real Postgres: `npm --prefix server run build`, then `node server/dist/main.js` from `server/` (with `server/.env`). It must start, run the migrations and answer `/health`. Agents can't do this without a local Postgres, so T064 reports it as yours to run.
3. Start the client (`.env.development` already points to `http://localhost:3000`):
   ```bash
   npm run dev
   ```

## Manual validation scenarios

Clear the site data before each "fresh install" scenario (DevTools → Application → Clear storage).

| # | Scenario | Steps | Expected | Covers |
|---|---|---|---|---|
| 1 | Welcome, play without account | Fresh install → welcome screen → "Play without account" | Lobby opens; account screen shows the "not saved to the cloud" notice; reload → no welcome screen. Startup timing: with an existing save and the welcome dismissed, record the DevTools Performance time to the home screen over 3 reloads on this branch and on `dev`; the averages differ by under 1 s | FR-005a, FR-024, Story 1, SC-001 |
| 2 | Offline first launch | DevTools → Network: Offline → fresh install → "Continue as guest" | "You're offline…" message; welcome stays; "Play without account" works; full run → reload → resume works | Story 1, FR-008, SC-001 |
| 3 | Guest | Online fresh install → "Continue as guest" | Within 5 s the account screen shows Guest; 5 reloads keep the same guest (`GET /auth/me` returns the same `id`); `accounts` has one new row | Story 2, SC-002 |
| 4 | Resume after welcome | Seed a save with `activeRun` (or quit mid-run) → clear only the auth key `CapacitorStorage.gem-survivor.auth.v1` → reload | Welcome first; after a choice, the resume offer appears | FR-026, R13 |
| 5 | Upgrade | As a guest → Add email → valid new email + 8-char password | Same `id`, the email is shown as "Not verified"; the server console prints a verification link | Story 3, SC-003 |
| 6 | Verify | Open the printed verify link in any browser | "Email verified" page; the account screen shows Verified within a few seconds without a reload, whether it stayed open or the player returns to the game (FR-015a); opening the link again shows "no longer valid" | Story 6, FR-015 |
| 7 | Sign in elsewhere | Second browser profile → Sign in with the same credentials | Same account `id` | Story 4, SC-003 |
| 8 | Wrong credentials | Sign in with a wrong password, then with an unknown email | Identical error text; the network tab shows identical bodies | FR-014, SC-008 |
| 9 | Lockout | 6 wrong passwords for one email | The 6th returns "Too many attempts…" | FR-004 |
| 10 | Forgot password | Sign-in → Forgot password → registered email; repeat with an unknown email | The same neutral message both times; only the first prints a link; set a new password via the link → old sessions are signed out (other profile's next `me` returns `SESSION_INVALID` → no-account state); sign in with the new password | Story 7, FR-016 |
| 11 | Sign out | Email account → Sign out | No-account state, no guest created, save unchanged | Story 8, FR-020 |
| 12 | Guest protections | As a guest (note its `id`), open the account screen; then try Sign in to another account; finally Continue and sign in to an existing email account | No Sign out button for guests; signing in shows the warning with Cancel / Add email first / Continue; Cancel keeps the guest; Add email first opens the upgrade form; after Continue + sign-in, the network tab shows `POST /auth/refresh` then `POST /auth/account/delete` for the old guest, and its `accounts` row is gone | FR-020, FR-022 |
| 13 | Delete | Email account → Delete → wrong password, then the correct one | The wrong one: error, nothing deleted; the correct one: no-account state, save intact, old credentials fail, the same email can register again | Story 9, FR-021, SC-009 |
| 14 | Server down | Stop the server while signed in → try Sign out / Resend / Sign in | A clear "can't reach the server" message within 15 s; gameplay unaffected | FR-025, SC-006 |
| 15 | Old saves | Load a save from `dev` before this feature | Loads unchanged | FR-028, SC-007 |
| 16 | No API configured (FR-005b) | Build with `VITE_API_BASE_URL` unset → `npm run preview` | The welcome screen appears; Continue as guest / Sign in / Create account say "Accounts aren't available in this version."; "Play without account" works and the game is fully playable | R12, user decision |
| 17 | Token refresh and rotation | Signed in → DevTools: set `accessTokenExpiresAt` in `CapacitorStorage.gem-survivor.tokens.v1` to a past time → reopen the account screen | One `POST /auth/refresh`, then `GET /auth/me` succeeds; the stored refresh token changed | FR-031, R10 |
| 18 | Theft detection | Copy `CapacitorStorage.gem-survivor.tokens.v1` from profile A to profile B (now both hold the same tokens) → expire the access token in both (as in 17) → reopen the account screen in A (A refreshes) → then in B (B's old token is forgiven once, research R16) → wait more than 30 s → reopen it in A again | A's refresh token was retired by B's refresh, so A's refresh counts as reuse: the session ends, and A and then B (on its next request) show the no-account state | FR-031, R16 |
| 19b | Two tabs, guest at once | Fresh install, open the game in two tabs → tap "Continue as guest" in both quickly | One guest remembered in both tabs; `accounts` gains a second row only briefly: the losing tab's guest is deleted (`POST /auth/account/delete`), so one row remains | FR-007, R11 |
| 19 | Two tabs, same moment | Signed in, open the game in two tabs → expire the access token (as in 17) → reload both tabs together | Both stay signed in (Web Locks + grace period) | FR-031 |
| 20 | Instant revocation | Sign in with the same email on profiles A, B and C → Sign out in A → reopen the account screen in B | B still works (sign-out ends only A's session). Then request a password reset from C and set a new password through the email link → reopen the account screen in B and C within a minute: both are signed out at once, without waiting 10 minutes | FR-016, FR-020, SC-011 |
| 21 | Offline sign-out | Email account → DevTools Offline → Sign out → back online → reload | Signed out at once while offline; after going online, one `POST /auth/logout` is sent and that session's refresh token is rejected by the server | FR-020 |

## Deploy (user actions, once)

These are the user's actions. Agents never create accounts or handle real keys.

1. **Railway**:
   - New service from this GitHub repo: root directory `server`, watch paths `server/**`.
   - Add the Postgres plugin, and set the server service's `DATABASE_URL` to a reference to its **private** URL (e.g. `${{Postgres.DATABASE_URL}}`, not `DATABASE_PUBLIC_URL`); Railway doesn't inject it into other services.
   - Build command `npm ci && npm run build`, start command `npm run start:prod` (there is no `start` script). Check the build log shows Node 22.
   - Generate a public domain for the service; use it as `PUBLIC_BASE_URL`.
   - Set `PUBLIC_BASE_URL`, `ALLOWED_ORIGINS=https://gem-survivor.netlify.app,http://localhost:5173`, `JWT_ACCESS_SECRET` (generate with `openssl rand -base64 48`; never commit it), `RESEND_API_KEY`, `EMAIL_FROM` and `NODE_ENV=production`.
   - Health check path: `/health`.
2. **Resend**: create an API key; `EMAIL_FROM` must be an address on the verified domain (or Resend's test sender). Use a verified domain to send to any address; without one, only the account owner's own address receives mail.
3. **Netlify**: set `VITE_API_BASE_URL` to the Railway public URL for the production context, then trigger a new deploy (Vite inlines it at build time). `ALLOWED_ORIGINS` entries must be exact origins (scheme, host, port, no trailing slash); deploy previews won't match.
4. **Proxy check** (once, after the first deploy): open `<server URL>/health/ip` from Wi-Fi and from mobile data. The two `ip` values must differ and match your real public addresses. If both show the same internal address, adjust `TRUST_PROXY`.
