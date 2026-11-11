# Brief 08: Server contract

Source: `docs/unity-rewrite/inventory/08-server-contract.md` (the "area file"). The NestJS server stays as it is (one instance, Postgres). Unity replaces the client only. It must match paths, camelCase JSON, headers, codes and request-id reuse exactly.

- **Exact bodies:** an unknown body field gets a 400.
- **Success:** accept any 2xx (200, 201, 202 `{}`, or 204 with no body).

## Calls (26)

- **Auth (10):** return a token pair plus the account, the account alone, or 204.
- **Player (2):** `GET /player/state` and `POST /player/actions {requestId, action}` both return the **whole** state with a `version`. The client keeps only newer versions. There are no deltas.
- **Runs (6):**
  - **Start:** `POST /runs {requestId, stageId, difficulty, dev?}` → `{runId, seed, loadout, materialFactor, xpFactor, state}`. The hero is the server's selected hero.
  - **Ping:** `POST /runs/:id/ping` is the 15 s heartbeat → 204. It syncs nothing.
  - **Claims:** `POST /runs/:id/claims {kind, index, stageTimeMs}`, **one claim per request** → a delta grant `{items, gold, diamonds, materials, repeat}`.
  - **End:** `POST /runs/:id/end {requestId, outcome, stageTimeMs, bossesKilled, killGold}` → `{result, state}`. The result is the server's capped outcome, XP, unlocks and loot.
  - **Resume:** `POST /runs/:id/resume` → only `{runId, seed, materialFactor}`.
  - **Abandon:** `POST /runs/:id/abandon {requestId}` → `{state}`. Works from any device.
  - **Surrender** is an end report with `outcome: surrender`. **Restart** is abandon, then start.
- **Health (1):** `GET /health`.
- **Admin (4):** return a player view or a history page.
- **Dev (3):** exist only on a server with dev tools.
- **Server-only:** HTML pages for email verification and password reset.

**Sizes:** the resume snapshot stays on the device. Bodies are tiny; the server keeps the default 100 KB JSON limit. DTO bounds: area file, Formulas 31 and 35–36.

## Auth and sessions

- **Guest accounts:**
  - The client calls `POST /auth/guest` automatically when it has no tokens. This creates the account, its starting state and a session.
  - Only the refresh token identifies a guest. It isn't tied to the device, never expires, and can't be recovered.
- **Email accounts:**
  - Register, sign in, or upgrade a guest in place. An upgrade keeps the same id and refresh token.
  - If the answer to an upgrade is lost, the retry gets `NOT_GUEST`. The client then checks `/auth/me`.
- **Tokens:**
  - The access token is a 600 s JWT that the client never decodes.
  - The refresh token is opaque and **rotates on every use**. Reusing an old one more than 30 s later counts as theft and ends the session.
  - Email sessions expire after 14 days idle or 90 days in total.
  - A server restart turns older access tokens into `TOKEN_EXPIRED`.
- **Refresh:**
  - The client refreshes early, under 30 s before expiry.
  - On a 401 (`TOKEN_EXPIRED`/`SESSION_*`) it refreshes and retries once, for the same account. Only one refresh runs at a time.
  - A later `SESSION_INVALID`/`SESSION_EXPIRED` **ends the session**. The game shows the reason, any live run pauses, and no new guest is made until the player chooses.
- **Storage:** today the tokens, auth record, pending-logout queue, device key and active-run record are in localStorage (see 09).
- **Sign-out (email only):**
  - The client abandons the run (5 s at most) and clears the session.
  - It sends `POST /auth/logout {refreshToken}` in the background, queued while offline, then starts a new guest.
  - Signing in from a guest **deletes that guest**.
- **Deleting an account:** email accounts must enter their password.
- **Password reset and verification:** server-hosted web pages, opened from email links. The client re-checks `/auth/me` on focus while the account is unverified.
- **Rate limits:**
  - Per IP, per account and route, and per email for failed sign-ins.
  - Over a limit: 429 with `Retry-After`.
  - The counters live in memory (Formulas 22–25).
- **Browser assumptions:**
  - The client uses `navigator.onLine`, the online/offline, visibility and focus events, and `crypto.getRandomValues`.
  - Web Locks, the multi-tab logic and CORS matter only for a WebGL build.
  - There are no cookies or redirects, so bearer headers work in native builds as they are.
  - Native builds need OS reachability, app pause/resume events, and secure storage (Keychain, Keystore, or an encrypted file on PC).

## Device key and "run active elsewhere"

- **Key:** a UUID v4 made on first launch and stored on the device. It is sent as `X-Device-Key` on `/player/*`, `/runs/*` and `/dev/*`, and required on start, ping, claims, end and resume.
- **Check:** the server compares the key with the one stored on the run. A missing or different key is another device:
  - the lobby turns view-only (`sameDevice: false`);
  - lobby actions get 409 `RUN_ACTIVE`;
  - run routes get `RUN_OTHER_DEVICE`.
- **Takeover:** only by abandoning the run. Runs never move between devices. The playing device finds out on its next ping, claim or end.
- **Expiry:** after more than 24 h with no activity. The server checks this lazily before player and run routes, and in an hourly sweep. Claims are still accepted for 24 h after a run ends, from the same device.
- **Port rule:** the key must survive restarts and updates, and must **never sync between machines** (no Steam Cloud, no iCloud).

## Transport

- **Timeouts:** each request has 10 s, inside a 12 s deadline per call. Failure kinds: offline, timeout, unreachable (which includes 502/503/504), and api with a code. Unknown codes are read as `INTERNAL`.
- **Retries** (each caller keeps its own policy, per decision #11):
  - **Lobby action:** one resend with the **same requestId**.
  - **Start:** never retried.
  - **Claims:** saved before sending, de-duplicated by `kind:index`, at most 6 in flight, retried until delivered. Dropped after a refusal or 3 `INTERNAL` answers in a row. `Retry-After` is honoured.
  - **End report:** saved before sending. The client waits up to 3 s for claims, then sends with the **same requestId** every 2 s for 15 s. After that it tries once at each launch, foreground or reconnect.
- **Idempotency:** the server keys actions, start, end, abandon and admin changes by (account, requestId), kept for 7 days. Claims are keyed by (run, kind, index); a repeat comes back with `repeat: true`.
- **Ordering:** each write locks the player row and adds 1 to the version. The client drops older versions and answers meant for an earlier account.
- **Offline:** requests are refused locally. The connection screen probes `/health` with a backoff from 3 s to 30 s, and the client refetches the state on reconnect.
- **In a run:**
  - A network failure pauses the game. The client probes `/health` (2, 4, 8, then every 15 s), flushes the claims, and resumes.
  - If the session ends, the run pauses until the same account signs in again.

## Error codes (36)

- **Session (401):** `TOKEN_EXPIRED`, `SESSION_INVALID`, `SESSION_EXPIRED` → refresh, or end the session.
- **Run (409):**
  - `RUN_ACTIVE {runId, sameDevice}` → the view-only lobby, or the "run already going" dialog.
  - `RUN_NOT_RESUMABLE` and `RUN_NOT_ACTIVE` carry a reason that picks the notice text.
  - `RUN_OTHER_DEVICE` → "ended elsewhere".
  - `CLAIM_REFUSED` → the claim is dropped silently.
- **Rule refusals (409/400):** `NOT_ENOUGH_*`, `ITEM_*`, `NODE_*`, `BALANCE_TOO_*`, `STAGE_LOCKED`, `MAX_LEVEL` and similar. The client undoes the optimistic change and shows its own text. `ITEM_IN_RUN` also refetches the state.
- **Transport:** `RATE_LIMITED` (with `Retry-After`), `VALIDATION_FAILED` (with `fields`), and `INTERNAL`. Run sync retries `INTERNAL`, which is also what unknown routes answer.

## What the server enforces

- **The server owns:**
  - balances, costs and upgrade rolls;
  - all locks, one active run, and one device;
  - the run's loadout, captured at start;
  - **all loot**: each claim is re-derived from `seed + kind:index + stage` with the shared sfc32 streams.
- **Caps:**
  - A claim is refused when its stage time goes past the stage length, or past the server's elapsed time × 1.02 + 3 s.
  - A claim is also refused when its index passes a limit derived from the spawn schedule and drop chances.
  - End reports are capped. A victory that falls short becomes a death.
  - XP, unlocks and best time are computed on the server.
  - Violations are flagged for review. Dev runs skip all caps.
- **Shared files the server runs:** `server/src/shared`, synced by `server/scripts/sync-shared.mjs`. The C# copies must give identical results, including catalog key order.
  - **Data:** `admin.config`, `characterStats.rules`, `enemies.config`, `enemyTypes.config`, `equipment.rules`, `fallbackCards.config`, `featuredTypes.rules`, `gearRarity.*`, `heroes.config`, `itemFactory`, `itemOptions.*`, `items.catalog`, `loot.*`, `materialDrops.*`, `materials.*`, `passiveSkills.*`, `rarity.config`, `rng`, `runLevel.rules`, `runLimits`, `skillChest.config`, `skills.catalog`, `spawnSchedule.rules`, `stages.*`, `timeline.rules`, `upgrade.*`.
  - **Types:** `character`, `ids`, `item`, `save`.
  - The combat, crowd, art and arena files are not run by the server.

## Versioning

**There is no API or client version check today.** If the clients' rule files drift from the server's, the only symptom is refused claims or capped end reports.

## Decisions that touch this area

- **#3 (server loadout and xpFactor are the truth):** Unity uses the values from the start answer and saves them in its run record, because resume returns neither. *Optional server change:* return both on resume.
- **#4 (surrender):** both Surrender buttons send `outcome: surrender`. The server already supports this.
- **#5 (result screen):** shows the server's `result.outcome` and waits in "saving" until the answer arrives.
- **#7 (resume as it was):** only the local snapshot grows. The server contract doesn't change.
- **#8 (no lost loot):** every drop is claimed and shown, including when the ground is full. Claim indices must stay in the server's order.
- **#2, #9, #11, #12:** no contract change.
  - #9: class-agnostic drops are kept.
  - #11: dev runs and the per-caller retry rules are kept.
  - #12: the server's level-up cap already assumes XP carries over between levels.
  - #2: with the 60 Hz fix, stage time stays inside the elapsed-time cap.
- **#15 (per-stage best time):** **needs a server change.** Store the best time per stage (perhaps per difficulty too) and expose it in the player state.

**Implied server changes:**

- per-stage best time (required, #15);
- loadout and xpFactor on resume (optional, #3).

## Open points for the architect

- **Versioning:** should the client send a version header that the server checks against a minimum (a server change)? How do rule-file changes reach both clients together?
- **Platform identities:** Game Center, Play Games, Steam and Sign in with Apple would need an identity table and new routes; accounts are only guest or email today. Apple requires Sign in with Apple if other third-party sign-ins are offered.
- **Guest recovery:** a guest is lost along with its refresh token. Platform-backed recovery could fix that, but not by syncing the device key.
- **Purchases:** no receipt validation exists. Paid gems need server routes for App Store, Play and Steam receipts, plus a ledger reason and per-transaction idempotency.
- **Email flows:** web pages only today. Should they deep-link back into the app?
- **Secure storage:** choose it per platform. Unity on PC has no keychain.
- **Scaling:** the revocation list and the rate limits live in memory, so they break with more than one server instance.
- **Phones:** iOS suspends background apps, so pings stop and the run can expire or be taken over.
- **PC:** two instances on one machine would share one device key. Enforce a single instance?
- **WebGL (if built):** needs the multi-tab logic and CORS back.
