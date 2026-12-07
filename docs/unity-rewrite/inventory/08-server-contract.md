# 08 — Server contract (src/api, auth, sessions, server-enforced rules)

## Overview

The game needs its NestJS server for everything that persists: the server owns the player state, and the client only asks it for things. The client talks to it through `src/api`, an Axios wrapper with one typed function per endpoint, plus four composables. `useAuth` handles guest, email accounts and sessions. `useConnection` and `useHealthProbeLoop` track whether the server can be reached. The callers `usePlayerActions`, `useRunSync`, `useAdmin` and `useDevTools` decide the retry and request-id policy.

Every request goes through one pipeline. If the device is offline or no server is configured, the client refuses the request locally. Otherwise each call gets a 12 s deadline, the `X-Device-Key` header on run and player routes, and a Bearer access token, which the client refreshes early and on a 401. The answer is mapped to an `ApiResult` that never throws.

On the server side, every game rule that changes the state is checked again, using the same shared rule files the client plays with. `server/src/shared` is a generated copy of `src/data` and `src/types`, so this file cites the `src/` originals. The checked rules cover lobby actions, run start, loot claims and end reports with plausibility caps, one active run per account and "one active device", rate limits and idempotency.

The Unity port replaces the client half only. The server stays as it is, so the port must reproduce this contract byte for byte: the paths, the JSON shapes, the headers, the status and code handling, and the request-id reuse rules.

Pointers. The local storage of tokens, the auth record, the device key and the active-run record is covered in 09-state-persistence. The run lifecycle in Phaser, `run:*` events and pause/resume is in 01-run-loop. Lobby screens, the connection screen and the admin panel UI are in 07-meta-ui. Loot rolls, chest contents and material drop chances are in 04-loot-items. Stage length, bosses and the spawn schedule are in 05-stages-visuals and 03-enemies. Hero XP and levels are in 02-hero-combat.

## Behaviours

### A. HTTP layer (src/api)

1. **Single entry point.** Every server call except the token refresh goes through `apiRequest(method, path, { body?, auth? })`, which never throws and returns `{ ok: true, data } | { ok: false, error: ApiFailure }`. src/api/client.ts:15-51.
2. **Local refusals before sending.** If no base URL is configured, the result is `{kind:"disabled"}` (src/api/client.ts:20; src/api/http.ts:199,427). If `navigator.onLine === false`, it is `{kind:"offline"}`, and nothing is sent (src/api/client.ts:21-23).
3. **Overall deadline.** Each `apiRequest` makes an AbortController with a `setTimeout` of `API_DEADLINE_MS`. When the deadline fires, the request is aborted and the call resolves `{kind:"timeout"}`. The same signal is shared by the refresh-lock wait, the early refresh, the request and its one retry. src/api/client.ts:25-50; src/api/http.ts:431-435.
4. **Axios instance.** `baseURL` is `VITE_API_BASE_URL`, trimmed and with trailing slashes removed. The timeout is `REQUEST_TIMEOUT_MS` per HTTP request, and the header `Content-Type: application/json` is sent on every request, including GETs. src/api/http.ts:403-422.
5. **Device key header.** The header `X-Device-Key: <uuid>` is added only when the path matches `^/(player|runs|dev)(?:[/?#]|$)` and a key is known. The key comes from a synchronous provider that `useAuth` supplies. src/api/http.ts:84-86,317-320; src/composables/useAuth.ts:338-345.
6. **Auth modes.** `auth: true` reads the stored token set. `auth: { accessToken }` sends that token directly, with no refresh and no retry; it is used only to clean up a session that is not the stored one. When `auth` is omitted, no Authorization header is sent. src/api/http.ts:26-27,321-326; src/api/auth.ts:14-20.
7. **Missing token set.** An `auth:true` call with an empty token store ends the session (`SESSION_INVALID`, used token = null) and fails with 401 `SESSION_INVALID` "No session" without sending. src/api/http.ts:327-331,174-178.
8. **Early refresh.** If the stored access token expires in less than `EARLY_REFRESH_WINDOW_MS`, the client refreshes before sending, passing the stored set as `stale`. If a joined refresh returned another account's set, the call fails with `SESSION_INVALID` (fail closed). The request carries `sentRefreshToken` and `sentAccountId` of the set that signs it. src/api/http.ts:340-357.
9. **401 refresh-and-retry, once.** If a response is 401 with code `TOKEN_EXPIRED`, `SESSION_INVALID` or `SESSION_EXPIRED` and the request was not already retried, the client marks it retried and refreshes. Then it retries once, pinned to the original account. The pin is the refreshed refresh token, or the same non-null account id. Two cases keep the original error and send no retry. One (checked before the refresh, so no refresh is made): the stored set has meanwhile become another account's set, or a rotated set with an unknown account id. Two (checked after the refresh): the refresh returned another account. src/api/http.ts:361-395,332-339.
10. **Ending the session.** After the one retry, a 401 with `SESSION_INVALID` or `SESSION_EXPIRED` calls `endSession(code, sentRefreshToken)`. That clears the store only while it still holds that refresh token, then calls `onSessionEnded(code)`. Concurrent endings for the same token are de-duplicated. A `TOKEN_EXPIRED` on the retry does not end the session. src/api/http.ts:206-226,396-399.
11. **Single-flight refresh.** `refreshTokens` keeps one in-tab promise. When the Web Locks API exists, the attempt runs inside `navigator.locks.request("gem-survivor-refresh")`, so tabs serialize. Inside the lock it re-reads the store:
    - An empty store is reported as an ended session only for a call that had no token set.
    - A store already rotated by another tab is reused without a request, but only for the same account.
    - Otherwise it sends `POST /auth/refresh { refreshToken }` without auth.
    - A 401 `SESSION_*` from the refresh ends the session.
    - A success is saved with `buildTokenSet`.
    - It never throws, and the deadline makes it resolve `{kind:"timeout"}`.

    src/api/http.ts:241-311.
12. **Failure mapping (`toApiFailure`).**
    - A failure built by the interceptors is returned as it is.
    - An aborted signal gives `timeout`.
    - HTTP 502/503/504 give `unreachable`, whatever the body.
    - Any other response gives `{kind:"api", status, body, retryAfterSeconds?}`. The body is used only if `code` is one of the 37 known codes and `message` is a string; otherwise it becomes `{code:"INTERNAL", message:"Unexpected response"}`.
    - `ECONNABORTED`/`ETIMEDOUT` give `timeout`.
    - Any other network error gives `offline` if `navigator.onLine === false`, else `unreachable`.
    - A non-Axios throw gives `{kind:"api", status:0, body:INTERNAL}`.

    src/api/http.ts:131,154-197.
13. **Retry-After parsing.** The header is read as `Number(value)`. It is kept only if it is finite and at least 0, so HTTP-date forms are dropped. src/api/http.ts:164-167.
14. **No body on 204.** A 204 response yields `data: undefined`. src/api/http.ts:437.
15. **Token set from a pair.** The access-token expiry is computed on the device as `now + accessTokenExpiresIn*1000`, and the account id is stored with the tokens. The client never decodes the JWT. src/api/tokenSet.ts:6-12.
16. **UUID v4** comes from `crypto.getRandomValues`, because `crypto.randomUUID` needs a secure context. It is used for request ids and the device key. `isUuid` validates the stored device key. src/api/uuid.ts:1-24.
17. **Typed error details.** `errorDetails(body, code)` returns `details` only when `body.code === code`. src/api/errorDetails.ts:7-14.
18. **Run paths.** Run paths are built as `/runs/${encodeURIComponent(runId)}/${action}`, and the dev claim path also encodes its run id. src/api/runs.ts:21-22,57.

### B. Accounts, sessions and auth (client useAuth + server auth)

19. **Every player has an account.** On launch, `initialize` does the following:
    - It loads the device key; if storage is unreadable, it uses a per-page-load fallback UUID.
    - It loads the auth record and the token set, and clears a cached account that has no tokens.
    - It sets `ready`.
    - If a server is configured, it flushes the pending logouts.
    - If tokens exist and the device is online, it fetches `GET /auth/me` in the background.
    - If there are no tokens, it creates a guest automatically.

    src/composables/useAuth.ts:86-94,300-325.
20. **Automatic guest.** `createGuestAutomatically` does nothing while any of these hold: not ready, no server, a session exists, offline, an ended-session reason is shown, a run is paused for an ended session, a user action is busy, or the last error is `RATE_LIMITED` (which waits for the player's Retry). It runs again on the `online` event. src/composables/useAuth.ts:347-352,429-436.
21. **`continueAsGuest`.** It calls `POST /auth/guest` and reports the result to `useConnection`. If another tab stored a session meanwhile, it adopts that session instead. In that case it deletes the new guest with the guest's own explicit access token. If a run is paused for another account, it abandons that run. It then refetches the state. src/composables/useAuth.ts:381-421.
22. **User actions are single-flight.** While `busy !== null`, a second call returns false and sends nothing. Each call clears `lastError` at its start, and a throw sets `lastError = "INTERNAL"`. src/composables/useAuth.ts:158-173.
23. **Storing a session.** `storeSession(pair)` does these steps in order:
    - If the account changes (a different signed-in account, or not the account whose run was paused), it first wraps up the old account's run with the old tokens, waiting at most `ABANDON_RUN_TIMEOUT_MS`.
    - It saves the token set.
    - It bumps the session generation. A different account also clears the game state and the admin state and refetches `/player/state`.
    - It writes the record with the account and `endedReason: null`.
    - If the pair belongs to the account whose run was paused, it resumes that run.

    src/composables/useAuth.ts:113-134,181-199.
24. **Sign in (`POST /auth/login`).** The client captures the previous token set and status, logs in and stores the session. Then, in the background, it cleans up the previous session:
    - An email session is only logged out.
    - A guest, or a session of unknown kind, is refreshed first. If it is still a guest, it is **deleted** with its explicit access token. If it turned out to be email, it is logged out.
    - A 401 during cleanup means the session is already gone. A network failure queues the refresh token as a pending logout. Any other failure falls back to a logout.

    src/composables/useAuth.ts:484-533,581-600.
25. **Register (`POST /auth/register`).** It is allowed only with no session. If another tab stored a session meanwhile, the registered account wins, and the other session is cleaned up like on sign-in. src/composables/useAuth.ts:603-639. **Changed by 035:** this client flow is removed (`register` in `useAuth.ts`); only the server route stays.
26. **Upgrade guest to email (`POST /auth/upgrade`, auth).** The server keeps the account id and the refresh token, so the response has no refresh token. The client stores `{...response, refreshToken: <currently stored one>}`, but only if all of these hold:
    - the install and the session generation are unchanged;
    - the stored set is not another account's;
    - an unknown-account stored set is still the one the upgrade started with.

    If the answer is 409 `NOT_GUEST`, the earlier upgrade's answer was probably lost. The client re-reads `/auth/me` and counts it as success if the account is now `email` with the same id. src/composables/useAuth.ts:438-481.
27. **Sign out.** This is for email accounts only (`status === "email"`).
    - The client first abandons the current run (at most 5 s).
    - It clears the local session: the record first, then the token set.
    - After the busy window it sends `POST /auth/logout` in the background. A network failure queues the token in the pending-logout list.
    - Then it creates a new guest.

    src/composables/useAuth.ts:206-212,537-553.
28. **Delete account (`POST /auth/account/delete`, auth).** Guests send `{}` and email accounts send `{password}`. Only a 204 clears the local session, after which a new guest is created. A result that comes back after the session generation changed is dropped silently. src/composables/useAuth.ts:557-579.
29. **Password reset request (`POST /auth/password-reset/request`).** Any 2xx counts as success, and the UI shows neutral text. src/composables/useAuth.ts:642-654.
30. **Resend verification (`POST /auth/verification/resend`, auth).** It is sent only with a session. src/composables/useAuth.ts:658-671.
31. **Verification re-check.** On `focus`, or `visibilitychange` to visible, the client calls `GET /auth/me` again. It does so only while the account is email and unverified, and at most once per `VERIFICATION_RECHECK_MIN_INTERVAL_MS`. src/composables/useAuth.ts:235-238,354-368.
32. **Background `/auth/me`.** The result replaces the cached account only if the session generation and the install are unchanged and a session still exists. src/composables/useAuth.ts:221-231.
33. **Pending logouts (offline sign-out).** The queued tokens are taken from the list and each one is sent to `POST /auth/logout`. A token that fails on the network goes back on the list. This runs on launch and on the `online` event, and only one flush runs at a time. src/composables/useAuth.ts:240-256.
34. **Session ended callback.** `onSessionEnded(code)` runs as follows:
    - It bumps the generation, which clears the game state.
    - If another tab has stored a newer set, it only refetches the state.
    - Otherwise it pauses a running run (see 70), writes `endedReason`, and sets `hasSession = false`.
    - It then tries the automatic guest, which stays quiet if a reason is set.

    `nextEndedReason` picks the reason: a guest, or a reason already `guest`, gives `"guest"`. `SESSION_EXPIRED`, or a reason already `expired`, gives `"expired"`. An email account, an unknown account, or a reason already `invalid` gives `"invalid"`. With no session at all it gives `null` (unless the code is `SESSION_EXPIRED` or a reason is already set, by the order above), and a new guest is created at once. src/composables/useAuth.ts:263-298.
35. **Error kinds to text.** `authMessages.messageFor(kind, context?)` gives the player text. Raw server text is never shown. In the `"delete"` context, `INVALID_CREDENTIALS` reads "The password is incorrect.". Every unlisted kind gives "Something went wrong. Try again.". src/data/authMessages.ts:7-51.
36. **Client credential validation.** It mirrors the server DTOs. The email is trimmed and lower-cased, must be 3 to 254 characters, and must match `^[^\s@]+@[^\s@]+\.[^\s@]+$`. The password must be 8 to 128 characters; "too-short" is checked before "too-long". src/data/authValidation.ts:4-34.
37. **Server: guest.** `POST /auth/guest` creates, in one transaction, an account (`kind:"guest"`), its starting player state (behaviour 88), its first session (no expiry) and a token pair with `hasProgress:false`. server/src/auth/auth.controller.ts:152-156; server/src/auth/auth.service.ts:43-55.
38. **Server: register.** The password is hashed first. Then one transaction inserts an email account, the starting state and a session with an absolute limit. A unique-index violation gives 409 `EMAIL_TAKEN`. The verification email is sent after the commit, and a send failure only logs. server/src/auth/auth.service.ts:172-198,305-315.
39. **Server: login.**
    - The login limiter keyed on the normalized email first reserves a slot (5 failures per 15 min).
    - Exactly one scrypt verify runs, against a dummy hash when there is no email account with that address.
    - A mismatch gives 401 `INVALID_CREDENTIALS`, and the reserved slot counts as the failure.
    - On success the row is locked and its hash checked again (a concurrent reset makes it fail), a new email session is created, and the limiter is cleared.

    server/src/auth/auth.controller.ts:101-123; server/src/auth/auth.service.ts:205-232; server/src/auth/login-limiter.ts:6-30.
40. **Server: refresh with rotation.** The server finds the session by the presented token's SHA-256 hash, in the current, previous or retired slots, under a row lock.
    - The current token is rotated: current moves to previous, the old previous joins the retired list (kept to the last 5), and a new token is issued.
    - The previous token, or a retired one at most 30 s old, is forgiven: the current token is retired, the previous one is kept, and a new token is issued.
    - A retired token older than 30 s is treated as theft. The session is deleted, its sid revoked, and the answer is 401 `SESSION_INVALID`.
    - An expired email session is deleted with 401 `SESSION_EXPIRED`.
    - An unknown token gives 401 `SESSION_INVALID`.
    - A successful rotation sets `lastUsedAt = now` and answers a full `TokenPairResponse` with a fresh `hasProgress`.

    server/src/auth/sessions.service.ts:69-168; server/src/auth/auth.controller.ts:135-142.
41. **Server: session expiry.** A guest session has `absoluteExpiresAt = null` and never expires. An email session expires at `now ≥ absoluteExpiresAt` (90 days after creation, or after the upgrade) or `now ≥ lastUsedAt + 14 days`. `lastUsedAt` moves on every rotation and on `/auth/me` (at most once per hour). server/src/auth/sessions.service.ts:14-19,48-67,170-174,213-235; server/src/auth/auth.controller.ts:186-193.
42. **Server: upgrade.**
    - The handler needs an access token and checks the per-account limit of 5 per hour before any other work; a body that fails validation never counts.
    - It reads the kind from the account row, never from the token, and answers 409 `NOT_GUEST` if the account is not a guest.
    - It hashes the password, then sets `kind:"email"`, the email, the hash and `upgradedAt` under a `kind = guest` condition. A unique-index violation gives 409 `EMAIL_TAKEN`.
    - It gives the session the email limits and sends a verification email.
    - It issues a new access token for the same session.

    server/src/auth/auth.controller.ts:55-74; server/src/auth/auth.service.ts:122-165.
43. **Server: resend verification.** The per-account limit is 3 per hour, and every request that reaches the handler counts. A guest gets 409 `NOT_GUEST`, and an already verified account gets nothing (still 204). A new link invalidates the unused older ones. server/src/auth/auth.controller.ts:76-93; server/src/auth/auth.service.ts:258-265; server/src/auth/email-tokens.service.ts:25-48.
44. **Server: password-reset request.** The answer is always 202 `{}` for a valid email. A background job runs after the reply: a per-email cap of 3 per hour, where every request counts and an over-cap request does nothing; a lookup of an email account; a 1 h token; and the email. server/src/auth/auth.controller.ts:125-133; server/src/auth/password-reset.service.ts:59-82.
45. **Server: logout.** It needs no access token, only the refresh token in the body. It deletes the session whose current or previous token matches and revokes its sid. If none matches, it answers 401 `SESSION_INVALID`. server/src/auth/auth.controller.ts:144-150; server/src/auth/sessions.service.ts:177-187.
46. **Server: delete account.** The kind is read from the row.
    - An email account goes through the same login limiter, keyed by its email, and a missing or wrong password gives 401 `INVALID_CREDENTIALS`.
    - The deletion is conditional on the kind (and the password hash) being unchanged; otherwise it gives 401 `INVALID_CREDENTIALS`. The sessions are deleted in the same transaction and revoked after the commit.
    - A guest needs no password.

    server/src/auth/auth.controller.ts:158-184; server/src/auth/auth.service.ts:267-302.
47. **Server: `/auth/me`.** It answers `{account}` with `hasProgress` read from `player_states.progressed_at`. A missing account row gives 401 `SESSION_INVALID`. server/src/auth/auth.controller.ts:186-193; server/src/auth/auth.service.ts:58-88.
48. **Server: access-token guard.** The guard is stateless and does these checks in order:
    - The header must match `^Bearer (\S+)$`; otherwise 401 `SESSION_INVALID`.
    - The token is verified with HS256, the issuer and audience, and a clock tolerance of 30 s. An expired token gives 401 `TOKEN_EXPIRED`, and any other problem gives 401 `SESSION_INVALID`.
    - A token issued before this server process booted gives 401 `TOKEN_EXPIRED`, which forces a database-checked refresh.
    - A sid on the in-memory revocation list (entries kept 11 min) gives 401 `SESSION_INVALID`.

    server/src/auth/access-token.guard.ts:8-39; server/src/auth/access-tokens.service.ts:8-94; server/src/auth/revocation-list.ts:5-41.
49. **Server: email-link pages (no client calls).** These are HTML pages, never JSON, and are exempt from throttling:
    - `GET /auth/verify-email?token=` verifies on GET.
    - `GET /auth/password-reset?token=` shows the form without using up the token.
    - `POST /auth/password-reset` (form body) sets the password, verifies the email, uses up the token and deletes every session of the account.

    Tokens must match `^[A-Za-z0-9_-]{43}$`. server/src/auth/pages.controller.ts:15-78; server/src/auth/password-reset.service.ts:28-123; server/src/auth/pages.ts:37-50.

### C. Connection status and probes

50. **Connection status.** `status` is `"offline"` when the browser is offline, else `"server-unreachable"` when the server could not be reached, else `"online"`. The `online` event clears the unreachable flag. src/composables/useConnection.ts:16-22,59-78.
51. **`reportResult(outcome)`.** A success sets the server reachable. `unreachable` or `timeout` sets it unreachable. An `api` failure sets it unreachable only for status 502/503/504, and reachable for any other status (see Oddities). `offline` and `disabled` change nothing. src/composables/useConnection.ts:29-47.
52. **`retry()`.** It probes `GET /health` without auth and returns the resulting status. src/composables/useConnection.ts:50-53.
53. **Probe loop.** The first wait is 3 000 ms. After every attempt the wait doubles, up to 30 000 ms, and the growth survives stop and start (`reset()` returns it to 3 000 ms). There is at most one probe in flight. `probeNow()` probes at once without resetting the wait. A late answer from an older start/stop generation is dropped. The connection-required screen runs this loop only while the status is `server-unreachable` and the page is visible, and resets it when the status goes offline (see 07-meta-ui). src/composables/useHealthProbeLoop.ts:4-97.

### D. Player state and lobby actions

54. **`GET /player/state` (auth, optional device key).** The server first expires a stale run, then answers the `PlayerStateDto` from one read-only REPEATABLE READ snapshot. `activeRunRef.sameDevice` is true only when the request carried the run's device key. server/src/player/player.controller.ts:30-40; server/src/player-core/player-state.service.ts:194-267.
55. **Newest state wins.** The client applies a state only if `dto.version > lastAppliedVersion`. An account change resets the version to −1 and bumps the epoch, and answers to requests from an older epoch are dropped. src/composables/useGameState.ts:105-117,311-345,351-388.
56. **`POST /player/actions`.** The body is `{requestId: uuid, action}`. The server first runs the lazy expiry (in its own transaction, see 83), then does these steps in one transaction:
    - It locks the `player_states` row.
    - It looks up the request id: if (account, requestId) is stored with kind `action`, it returns the stored `result` and the **current** state. If it is stored with another kind, it answers 400 `VALIDATION_FAILED`.
    - It checks the run device: while the account has an active run on another device (a missing key counts as another device), it answers 409 `RUN_ACTIVE` with `{runId, sameDevice:false}`.
    - It applies the action.
    - It bumps the version by 1 and stores the result.

    Refusals are not stored, so the same id may be sent again. server/src/player/player.controller.ts:42-54; server/src/player/actions.service.ts:64-107; server/src/player/idempotency.service.ts:35-58.
57. **Action rules the server enforces.**
    - `equip`: the hero must exist (400 `INVALID_ACTION`), the item must be owned (409 `ITEM_NOT_FOUND`), the item must not be locked by the active run (409 `ITEM_IN_RUN`), and the class lock applies (409 `ITEM_WRONG_CLASS`). The swap uses `applyEquip`.
    - `unequip`: the hero must exist and the slot must be one of the 7.
    - `selectHero`: the hero must exist.
    - `selectStage`: the stage must exist (400) and be unlocked (409 `STAGE_LOCKED`). If the stored difficulty is `hard` and the stage is not in `normalWonStages`, the same write sets it to `normal` (feature 042; no error).
    - `selectDifficulty`: the difficulty must be `normal` or `hard` (400); `hard` on a stage not in `normalWonStages` gives 409 `HARD_LOCKED` (feature 042).
    - `rankUpSkillNode`: `canRankUpNode` gives unknown → 400 `INVALID_ACTION`, maxed → `NODE_MAXED`, fork_locked → `NODE_FORK_LOCKED`, prerequisites → `NODE_LOCKED`, points → `NOT_ENOUGH_POINTS`.
    - `upgradeItem`: found, then not in run, then `MAX_LEVEL`, then gold, then diamonds, then scrolls of the item's rank. Two server rolls are drawn (success, then level drop), and the cost is always spent.
    - `dismantleItem`: found and not in run; refunds gold and diamonds only.
    - `enhanceItem`: found, not in run, the item can be enhanced (`ITEM_NOT_ENHANCEABLE`), it has no options yet (`ITEM_ALREADY_ENHANCED`), and there is 1 Enhancement Stone (`NOT_ENOUGH_STONES`).
    - `resetItemOptions`: like `enhanceItem`, but the item must have options (`ITEM_NOT_ENHANCED`) and needs 1 Purity Stone (`NOT_ENOUGH_PURITY_STONES`).

    server/src/player/actions.service.ts:109-520 (formulas: 04-loot-items, 02-hero-combat).
58. **Ledger guard on balances.** Every currency or item change is a ledger row written in the same transaction. A change that would take gold, diamonds or a material count below 0 matches no row and is refused with `NOT_ENOUGH_GOLD`, `NOT_ENOUGH_DIAMONDS`, `NOT_ENOUGH_SCROLLS` ("You need N <Rank> scroll(s)."), `NOT_ENOUGH_STONES` or `NOT_ENOUGH_PURITY_STONES`. Any entry whose reason is not `account_created` sets `progressed_at` once, and the ledger never clears it (only a dev reset does, see Oddity 6); that value is `hasProgress`. server/src/player-core/ledger.service.ts:59-236; server/src/player-core/material-messages.ts:5-13.
59. **Upgrade rolls come from the server.** `randomInt(0, 1_000_000) / 1_000_000`. server/src/player/roll-source.ts:8-11.
60. **Client action pipeline (`runAction`).** These checks run in order:
    - view-only, while a run is on another device ("run-elsewhere");
    - the state is not ready;
    - offline: refused locally, with one single-flight `/health` probe;
    - another non-select action is in flight ("busy", shown in the scope).

    Then the client shows the optimistic change (equip and unequip only) and sends with a **new requestId per user attempt**. src/composables/usePlayerActions.ts:168-194,264-327.
61. **Lobby action retry.** `sendWithRetry` sends once. If the result is `unreachable` or `timeout`, it sends **once more with the same requestId**. Both results are reported to `useConnection`. src/composables/usePlayerActions.ts:229-245.
62. **After an action fails.**
    - An optimistic change is rolled back.
    - The refusal text is shown in the action's scope.
    - A network failure of an optimistic action, an `ITEM_IN_RUN` or a `RUN_ACTIVE` triggers `GET /player/state`.
    - An answer that arrives after an account change returns "stale" and touches nothing.

    src/composables/usePlayerActions.ts:291-311.
63. **Selections: the last intent wins.** Each selection field has one request in flight. The newest intent replaces the queued one, and every step of the chain gets a new requestId. A selection equal to the current value sends nothing. A refusal with no newer intent restores the server's value, and a network failure or `RUN_ACTIVE` refreshes the state. `settleSelections()` lets a run start wait for the selections in flight. src/composables/usePlayerActions.ts:331-435,532-540.
64. **Local short-cuts that send nothing.** `unequip` of an empty slot succeeds locally after the view-only check. `equip` refuses locally for an item that is missing, locked by the run, or of the wrong class. Upgrade, dismantle, enhance and reset refuse locally for an item locked by the run. src/composables/usePlayerActions.ts:446-529.
65. **Reconnect refresh.** When the status changes to `online` from anything else and a state is loaded, the client refetches `/player/state`. src/composables/usePlayerActions.ts:199-206.

### E. Runs, claims and "run active elsewhere"

66. **Start (`POST /runs`, auth, required device key).** The client does these steps in order:
    - It refuses if the lobby is view-only, the status is not online, the state is not ready, or there is no account.
    - It allows one start at a time.
    - It waits for the selections in flight.
    - It delivers the record of an earlier run. If its claims and end report cannot all be delivered, it gives a "connection" failure.
    - It sends `{requestId: new uuid, stageId, difficulty, dev?: true in DEV builds}`. There is no automatic retry.
    - On success it applies `state`, writes the run record (`runId`, `seed`, `materialFactor`), starts the ping timer and emits `cmd:start-run`.
    - The client **ignores** `loadout` and `xpFactor` from the answer.

    src/composables/useRunSync.ts:822-834,963-1046.
67. **Server start.**
    - A body with `dev:true` on a server without dev tools gives 400 `VALIDATION_FAILED` `fields.dev`.
    - The server runs the lazy expiry, locks the row, and looks up the request id (kind `run_start`). A repeat returns the stored `{runId, seed, loadout, materialFactor, xpFactor}` and the current state.
    - The stage must exist (400 `INVALID_ACTION`) and be unlocked (409 `STAGE_LOCKED`). A `hard` run on a stage not in `normalWonStages` gives 409 `HARD_LOCKED` (feature 042).
    - An existing active run gives 409 `RUN_ACTIVE` with `{runId, sameDevice}`.
    - Otherwise the server snapshots the selected hero's equipped items and stats, makes a 32-hex seed, computes `materialFactor` and `xpFactor`, inserts the run, sets the selected stage and difficulty to the run's, and bumps the version.

    The hero is always the server's `selectedHeroId`; the client never sends it. server/src/runs/runs.service.ts:88-114,432-513.
68. **`RUN_ACTIVE` on start.** With `sameDevice:false`, the client refetches the state and the lobby turns view-only, with no dialog. With `sameDevice:true`, the "run already going" dialog opens. Its Abandon sends `POST /runs/:id/abandon` (new requestId) and then the same start again with a new requestId. Its Cancel sends nothing. src/composables/useRunSync.ts:836-916,993-1007.
69. **Ping.** While a run is live, a timer fires every `PING_INTERVAL_MS` (the 15 s count from the start or resume). A tick skips the ping while the player has paused, while a ping is in flight, or while the connection is lost. A network failure marks the connection lost. `RUN_NOT_ACTIVE` or `RUN_OTHER_DEVICE` means "ended elsewhere": the record is cleared, a notice shows, the game returns to the lobby and the state is refetched. The server's ping is one conditional update of `lastActivityAt` (active, same account, same device). It answers 204, or 409 `RUN_OTHER_DEVICE` when the run exists with another key, else 409 `RUN_NOT_ACTIVE`. src/composables/useRunSync.ts:446-493,291-303; server/src/runs/runs.service.ts:117-142.
70. **Session ended during a run.** The run pauses (`cmd:connection-lost`), and only signing in again to the **same** account resumes it, adopting the new state epoch. Any other account abandons the run. While the run is paused for this reason, the device does not auto-create a guest. src/composables/useRunSync.ts:549-584; src/composables/useAuth.ts:184-199,429-436.
71. **Connection lost during a run.** The client probes `GET /health` (never ping), waiting 2 000, 4 000, 8 000 and then 15 000 ms (repeating) between probes. Once the server answers, it flushes the pending claims; if they deliver while the status is online, it emits `cmd:connection-restored`. A loop replaced by a newer loop leaves quietly. A loop that is no longer needed for another reason (the run ended, the account changed, or the connection-lost flag was cleared) clears the flag and emits `cmd:connection-restored`. src/composables/useRunSync.ts:508-539.
72. **Claims (`POST /runs/:id/claims`).** The body is `{kind, index, stageTimeMs}`; **changed by 037:** a `chest` or `miniChest` claim also carries `piece` (integer 0..15, required for those kinds, absent for the others; 400 `VALIDATION` otherwise) and the pending-claim key adds the piece (a chest has one claim per piece). The client does the following:
    - It writes the claims to the persisted record **before** sending.
    - It de-duplicates them by `kind:index` (`kind:index:piece` for chest and miniChest claims since 037, whose `run_claims` key also holds the piece).
    - It keeps at most 6 claim requests in flight, and a single-flight per key.
    - On success it merges the grant into the state, unless the answer has `repeat:true`, the key was already confirmed, or the account changed meanwhile. It marks the key confirmed.
    - A network failure keeps the claim pending and marks the connection lost.
    - `INTERNAL` keeps it pending, but after 3 consecutive answers the claim is dropped with the "results partly lost" notice.
    - `RATE_LIMITED` schedules one pump after `Retry-After` s (or 5 s).
    - Other retryable codes (`TOKEN_EXPIRED`, `SESSION_*`) keep it pending.
    - `RUN_NOT_ACTIVE` or `RUN_OTHER_DEVICE` while the run is live means "ended elsewhere".
    - Anything else (`CLAIM_REFUSED`, `VALIDATION_FAILED`, a closed run) drops the claim.

    src/composables/useRunSync.ts:185,237-248,311-432,588-608.
73. **Server claim.** The server runs the lazy expiry and locks the row, then checks:
    - The run must be the caller's (409 `RUN_NOT_ACTIVE`) and on the same device (409 `RUN_OTHER_DEVICE`).
    - It must accept claims: active, or ended less than 24 h ago. Abandoned or expired runs never do (409 `RUN_NOT_ACTIVE`).
    - The key (run, kind, index) must be new. Otherwise the stored grant is returned with `repeat:true`, without the items that have been dismantled since.

    Then come the refusal rules. A refusal writes a review flag (except on dev runs) and, after the commit, gives 409 `CLAIM_REFUSED`. The rules are:
    - For an ended run, the claim's stage time must not exceed the result's stage time. This applies to dev runs too.
    - The claim's stage time must not exceed the stage length.
    - It must not exceed `maxStageTimeFor(server elapsed)`. For an ended run the elapsed time stops at `endedAt`.
    - The index must be below the per-kind limit (formula 32).

    Otherwise the server derives the contents itself from `seed`, `kind:index` and the stage. Gear gives 1 rolled item. Chest and miniChest give a chest roll, with the gold bonus applied after the roll. **Changed by 037:** a chest or miniChest claim grants one piece only, the one at position `piece` of `chestPieces(rollChestByIdentity(...))` (shared rules): one item (source `chest`), one material unit, the gold (with the gold bonus) or the diamonds. `run_claims` is keyed by (run, kind, claim_key, piece) (migration 0012, `piece integer NOT NULL DEFAULT 0`); a repeat of the same piece answers its stored grant with `repeat: true`; a piece at or above `chestPieces(...).length` is refused 409 `CLAIM_REFUSED` (rule `chest_piece_out_of_range`), and a piece whose stage time differs from an already claimed piece of the same chest is refused the same way (rule `chest_piece_time_mismatch`); both flag the run for review (dev runs are not flagged). A whole-chest claim stored before 037 counts as piece 0 (data may be wiped). Scroll gives 1 scroll of a rank the server rolls. Stone and purity give 1 stone. It writes items and ledger rows, records the claim, updates `lastActivityAt` and bumps the version. server/src/runs/claims.service.ts:55-361.
74. **End report (`POST /runs/:id/end`).** On `run:ended` the client does the following:
    - It builds `{requestId: new uuid, outcome: victory|death, stageTimeMs, bossesKilled, killGold}` and persists it in the record (`status:"ending"`) **before** any request, so the run can never be offered for resume again.
    - It opens a 15 000 ms window, pumps the claims, and waits up to 3 000 ms for the pending ones.
    - It sends the end report with the **same requestId on every attempt**, waiting 2 000 ms between attempts while the window is open.
    - Outside the window, each trigger makes one attempt. The triggers are reconnect, the page becoming visible, and launch.
    - If the window closes while the result screen still shows "saving", the result becomes unavailable and the game returns to the lobby.

    src/composables/useRunSync.ts:734-802.
75. **End answers.**
    - 200: the client applies `state` and shows the result, or, for a late success, a "results saved" notice.
    - `INTERNAL`: retry, but after 3 in a row the end report is dropped with "results partly lost".
    - `SESSION_*`: the record stays and is sent after the player signs in.
    - Network failures and `RATE_LIMITED`/`TOKEN_EXPIRED`: retry.
    - `RUN_NOT_ACTIVE`: dropped, with a text chosen from `details.reason` (abandoned → ended elsewhere; victory/death/surrender → saved; missing or expired → expired), and the state is refetched.
    - `RUN_OTHER_DEVICE`: dropped with "ended elsewhere".
    - Any other code: dropped with that code's text.

    src/composables/useRunSync.ts:671-728.
76. **Server end.** The server runs the lazy expiry, locks the row, and looks up the request id (kind `run_end`, storing `{runId, result}`). A repeat with a different run id gives 400 `VALIDATION_FAILED`. Inside `finish` it checks:
    - The run must exist for the account (409 `RUN_NOT_ACTIVE`).
    - The device key must match (409 `RUN_OTHER_DEVICE`).
    - The run must be active. Otherwise it gives 409 `RUN_NOT_ACTIVE` with `{reason: endReason}` when it has one.

    A dev run only cuts the stage time to the stage length. Other runs go through `capEndReport` (formula 33), and every violation writes a review flag. Then the server grants:
    - kill gold;
    - hero XP;
    - the best stage time of the run's stage and difficulty (a surrender counts like a death; feature 033; per stage and difficulty since feature 035);
    - the next stage, on a victory, and the selected stage becomes the newest unlocked one (feature 042: that auto-selection resets a stored `hard` to `normal`);
    - the stage added to `normalWonStages`, on a Normal victory (feature 042);
    - the highest cleared stage, on a victory.

    On a non-dev run it flags claims above the accepted stage time (it never takes them back). It stores the result, sets the run `ended` and bumps the version. The answer is `{result, state}`. server/src/runs/runs.service.ts:221-428; server/src/runs/end-caps.ts:30-110.
77. **Resume (`POST /runs/:id/resume`, required device key).**
    - The client sends this only for its own `running` record that has a snapshot.
    - On the server it is one conditional update of `lastActivityAt` (active, same account, same device), and the answer is `{runId, seed, materialFactor}` with the stored values.
    - Otherwise the server answers 409 `RUN_NOT_RESUMABLE` with `reason`: `ended`, or `expired` (abandoned with end reason expired), or `abandoned` (abandoned, or not this account's run), or `other_device`.
    - On `RUN_NOT_RESUMABLE` the client flushes the claims, deletes the record, refetches the state and shows the reason text.
    - On success it takes the server's seed and factor if they differ from the record's, and starts Phaser from the snapshot.

    src/composables/useRunSync.ts:1049-1101; server/src/runs/runs.service.ts:145-174.
78. **Abandon (`POST /runs/:id/abandon`, device key optional, any device).** The body is `{requestId}`, kind `run_abandon`. The server sets `status:"abandoned"` and `endReason:"abandoned"` (409 `RUN_NOT_ACTIVE` if not active) and bumps the version. A repeat must name the same run (400 otherwise). The answer is `{state}`. Claimed loot stays, and there are no end rewards. The client always sends a new requestId per abandon. It treats `RUN_NOT_ACTIVE` as "already gone"; in that case there is no state in the answer, so the view-only path refetches it. src/composables/useRunSync.ts:861-874,928-953; server/src/runs/runs.service.ts:180-214.
79. **Surrender (the resume dialog).** The client pumps the claims and waits up to 3 000 ms. It persists the end report `{new requestId, outcome:"surrender", stageTimeMs, bossesKilled, killGold}`, taking the numbers from the snapshot (0 when there is none), and delivers it with the same retry rules as 74-75. src/composables/useRunSync.ts:1108-1143.
80. **Restart (the pause menu).** The client pumps the claims, waits up to 3 000 ms, sends abandon (a new id) and then starts with the same stage and difficulty. A network failure on the abandon keeps the current run going. If the new start fails, the game returns to the lobby. src/composables/useRunSync.ts:1149-1178.
81. **Account switch during a run.** The client sends with the old session, best effort, and `useAuth` stops waiting after 5 s. It flushes the claims. A finished run whose report is pending gets one end attempt, or an attempt already on its way counts as that one. Otherwise, or if the attempt fails, it abandons the run with a new id. The record of that run is always deleted. A run paused for an ended session sends nothing. src/composables/useRunSync.ts:1186-1235.
82. **Launch and resend triggers.** Once auth is ready, an account exists and the state is loaded, an `ending` record re-sends its claims and end report, and a `running` record is offered for resume while its claims are pumped. The pending work is sent again on `visibilitychange` to visible and when the status becomes online. When the status leaves online, the run is marked as connection-lost. src/composables/useRunSync.ts:1240-1254,1288-1344.
83. **Lazy and swept expiry on the server.** An active run whose `lastActivityAt` is **strictly** older than 24 h becomes `abandoned` with `endReason:"expired"`. This runs in its own transaction, with a version bump, before every player and run route, and in an hourly sweep. Activity means start, ping, resume, a new claim grant, end, or a dev debug claim. server/src/runs/run-expiry.service.ts:14-104.
84. **One active device.** `activeRunRef` (`{runId, sameDevice, lockedItemIds}`) drives the view-only lobby when `sameDevice` is false. In that state every action, selection and start is refused locally with nothing sent, and only "Abandon run" calls the server. The playing device finds out on its next ping, claim or end (behaviour 69). src/composables/useGameState.ts:541-542; src/composables/usePlayerActions.ts:168-173; src/composables/useRunSync.ts:928-953.
85. **Run-locked items.** `lockedItemIds` lists the items that the active run's claims granted and that still exist. The client adds each newly granted item to the list at once, until the next state replaces it. src/composables/useGameState.ts:451-469; server/src/player-core/player-state.service.ts:171-186.

### F. Admin (feature 024)

86. **`GET /admin/status`.** Any signed-in account may call it, and it answers `{isAdmin}` from the `ADMIN_ACCOUNT_IDS` list (lower-cased). The `/admin/players/*` routes run `AccessTokenGuard`, then the per-account limit, then `AdminGuard` (403 `ADMIN_ONLY` before any validation or lookup). The client hides the panel on any failure. Any `ADMIN_ONLY` answer ends the admin's rights on screen and clears the view, the draft and the history. server/src/admin/admin.controller.ts:32-85; server/src/admin/admin.guard.ts:11-24; src/composables/useAdmin.ts:162-209.
87. **Admin operations.**
    - **find**: the query goes in the body (`POST`). It must be a UUID or contain `@`, else 400 `fields.query`. A miss gives 404 `PLAYER_NOT_FOUND`.
    - **change**: `POST /admin/players/:accountId/changes`. The server validates the currencies (each at most once, within `ADMIN_MAX_AMOUNT`), the grant base ids (they must be in the catalog) and the removal ids (no duplicates), and needs at least one change. Then it locks the target row (404 if missing) and looks up the request id, keyed on the **target** account with kind `admin`. It checks the balances: a removal larger than the balance gives 409 `BALANCE_TOO_LOW`, and a grant that would pass the stored maximum gives 409 `BALANCE_TOO_HIGH`, both with details. A removal id that is not the target's gives 409 `ITEM_NOT_FOUND`. It writes the ledger with reason `admin`, the item rows (`source:"admin"`, no options), bumps the target's version and answers the `AdminPlayerView`.
    - **history**: `GET`, newest first, 20 changes per page, with the cursor `?before=<positive int>` taken from `nextBefore`.

    The client keeps one requestId per draft. After an answer that may have been lost (offline, timeout, unreachable, status ≥ 500), the draft is locked, and "Apply again" resends the identical request. A refusal gives the draft a new id. A change applied to the admin's own account also refreshes their own state in the background. server/src/admin/admin.service.ts:53-372; server/src/admin/account-id.pipe.ts:5-28; src/composables/useAdmin.ts:212-449.

### G. Account bootstrap and dev-only tools

88. **Starting state of a new account.** Gold 0, diamonds 0, no best stage times (`bestStageTimes` is `{}`; feature 035), hero `warrior`, stage `stage_1`, difficulty `normal`, unlocked `[stage_1]`, `normalWonStages` `[]` (feature 042), empty hero progression and skill tree, `progressedAt` null, version 0. It also gets one common starter weapon per hero, already equipped: warrior `dex_sword`, mage `dex_staff`, archer `dex_bow`. These are written with reason `account_created`, so they do not count as progress. `STARTER_WEAPONS=0`, allowed in development and test only, turns them off. server/src/player-core/player-state.service.ts:24-137; server/src/player-core/player-core.module.ts:17-22.
89. **Dev routes exist only when `DEV_TOOLS=1` and `NODE_ENV` is development or test.** Otherwise there is no `/dev` controller, the routes answer 404, and `DEV_TOOLS=1` in production stops startup. They need an access token, but have no per-account limit and no idempotency. server/src/app.module.ts:41-47; server/src/common/dev-tools-flag.ts:12-14; server/src/config/config.ts:80-88.
90. **`POST /dev/player/grant`.** It validates the hero XP (known heroes, whole numbers from 0 to 100 000 000), the stages (they must exist), the materials (the 6 ids, whole numbers from 0 to 100 000 000), and the items. Items must be in the catalog; their options must be known kinds, each kind once, with `0 < value ≤ cap`, only on slots that can be enhanced; drop options may number at most 3 and may not share a kind with the stone options. The server then adds the gold, diamonds and materials (ledger reason `dev`), creates the items (`source:"dev"`), adds the XP, unlocks the stages, adds `winStagesOnNormal` stages to `normalWonStages` (and unlocks them; feature 042) and bumps the version. It answers a `PlayerStateDto`. server/src/dev/dev.service.ts:38-103,230-293; server/src/dev/dev.dto.ts:22-75.
91. **`POST /dev/player/reset`.** It writes reversing ledger entries, deletes all items, claims and runs, puts back the starting values, grants the starter weapons again (reason `dev`) and bumps the version. server/src/dev/dev.service.ts:106-154.
92. **`POST /dev/runs/:id/claim-debug-item` `{baseId, rarity}`.** Only an active dev run of the caller qualifies; otherwise 409 `RUN_NOT_ACTIVE`. It creates exactly that item at level 0 and answers a `RunClaimResponse` with `repeat:false`. The client sends each debug item once, in DEV builds only, never queues or retries it, and merges the answer. src/composables/useRunSync.ts:438-442; src/composables/useDevTools.ts:41-51; server/src/dev/dev.service.ts:157-180.
93. **Client dev tools.** `grant` and `reset` apply the answered state if the epoch is unchanged. A failure only logs a console warning, and nothing retries. The Blacksmith and Enhance screens call `grant`. Nothing in the game calls `reset`; only Cypress does (cypress/support/server.ts:287). src/composables/useDevTools.ts:6-53.

### H. Server-wide request handling

94. **Validation.** A global `ValidationPipe` runs with `whitelist`, **`forbidNonWhitelisted`** and `transform`. An unknown body property gives 400 `VALIDATION_FAILED`, and `fields` maps each top-level property to its first message (a nested error is reported on the top-level property that holds it). So the client must send exactly the documented shapes. server/src/configure-app.ts:10-53.
95. **Error filter.**
    - Page routes always answer HTML.
    - A `ThrottlerException` gives 429 `{code:"RATE_LIMITED", message:"Too many requests. Try again later."}` with a `Retry-After` header: the throttler's value, a named `retry-after-*` header's value, or `"60"`.
    - A known `ApiErrorBody` passes through with its status.
    - Any other 4xx gives 400/413 → `VALIDATION_FAILED` "Invalid request.", and every other 4xx (for example a 404 unknown route) → `INTERNAL` "Request failed.", with the original status.
    - Anything else gives 500 `INTERNAL` "Something went wrong. Try again later.".

    server/src/common/api-error.filter.ts:8-179.
96. **Device key validation.** If present, the key must be a UUID (400 `fields["X-Device-Key"]: "must be a UUID"`); it is lower-cased. It is **required** on start, ping, resume, claims and end (400 `"is required"`). It is optional on `/player/*`, abandon and the dev grant and reset. `:runId` and `:accountId` must be UUIDs (400). server/src/common/device-key.pipe.ts:7-50; server/src/runs/run-id.pipe.ts:4-10; server/src/admin/account-id.pipe.ts:5-11.
97. **Rate limiting.** There is a global per-IP throttle on every route except the pages, a per-route per-IP override, a per-account fixed-window limit per route (`AccountThrottlerGuard`; a route that names no limit is a server bug, never an unlimited route) and the auth-specific limiters (constants 22-25). Every limit sets `Retry-After` in seconds. All the counters are in memory, in a single instance. server/src/app.module.ts:33-36; server/src/common/profile-throttler.guard.ts:13-48; server/src/common/account-throttler.guard.ts:16-112; server/src/auth/window-limiter.ts:8-73.
98. **CORS** (relevant only to a WebGL build). The origins come from `ALLOWED_ORIGINS`. The allowed headers are `Authorization`, `Content-Type` and `X-Device-Key`, with no credentials and a preflight `maxAge` of 600 s. server/src/configure-app.ts:54-61.
99. **Health.** `GET /health` answers `{status:"ok"}`, and `GET /health/ip` answers `{ip}`, which only checks `TRUST_PROXY` after a deploy; the client never calls it. Both fall under the global 120/min per-IP throttle. server/src/health/health.controller.ts:4-16.

### I. Who enforces what (summary)

| Rule | Server (authoritative) | Client (mirror, UX only) |
|---|---|---|
| Credential format | DTO decorators (credentials.dto.ts:11-23, password-reset-request.dto.ts:6-13, delete-account.dto.ts:4-9) | authValidation.ts:19-34 before sending |
| Rate limits | All of them (H.97) | Only honours `Retry-After` for claims; auto-guest stops on `RATE_LIMITED` |
| Balances, costs, rolls, refunds, options | actions.service.ts + ledger.service.ts; RNG on the server | UI `canAfford` only (useGameState.ts:425-430) |
| Class lock, run lock, stage lock, node rules | actions.service.ts:147-299,313-320 | Locally refused first for class lock and run lock (usePlayerActions.ts:453-529) |
| Hero, stage and difficulty exist | actions.service.ts, runs.service.ts:439-443 | none |
| One active run per account | runs.service.ts:445-454 + unique index | RUN_ACTIVE dialog |
| One active device | actions.service.ts:93-107, the device check on runs | view-only lobby |
| Run loadout and hero | snapshot at start (runs.service.ts:493-513) | the client uses its **own** loadout and ignores the server's |
| Loot contents | derived from seed+kind+index (claims.service.ts:252-361) | the client's own roll is display only (04-loot-items) |
| Claim plausibility, end caps, XP, unlocks, best time | claims.service.ts:175-250; end-caps.ts; runs.service.ts:315-428 | none: the client reports raw numbers |
| Request idempotency | `action_requests` (account, requestId) for actions, start, end, abandon and admin; (run, kind, index) for claims | reuses a requestId only for its one network retry (actions), for every end attempt, and for admin "Apply again" |
| "Hard" difficulty | `HARD_LOCKED` on `selectDifficulty` and on start for a stage not in `normalWonStages`; the Normal win is recorded at run end (actions.service.ts, runs.service.ts; feature 042) | Hard is shown locked and never sent; `shownDifficulty` falls back to Normal (useStageManager.ts, hardLock.rules.ts) |

## Formulas and constants

Client:

1. `REQUEST_TIMEOUT_MS = 10_000` ms per HTTP request (Axios). src/api/http.ts:87.
2. `API_DEADLINE_MS = 12_000` ms per `apiRequest` call, covering the lock wait, early refresh, request and retry. src/api/client.ts:8.
3. `EARLY_REFRESH_WINDOW_MS = 30_000` ms: refresh when `Date.parse(accessTokenExpiresAt) − Date.now() < 30_000`. src/api/http.ts:88,341-342.
4. Token expiry on the device: `accessTokenExpiresAt = new Date(Date.now() + accessTokenExpiresIn × 1000).toISOString()`. With the server's 600 s, a refresh happens about 570 s after issue. src/api/tokenSet.ts:9.
5. `REFRESH_LOCK_NAME = "gem-survivor-refresh"`; `UNREACHABLE_STATUSES = [502, 503, 504]`; `DEVICE_KEY_HEADER = "X-Device-Key"`; `DEVICE_KEY_PATH = /^\/(player|runs|dev)(?:[/?#]|$)/`. src/api/http.ts:84-90.
6. UUID v4: 16 random bytes; `bytes[6] = (bytes[6] & 0x0f) | 0x40`; `bytes[8] = (bytes[8] & 0x3f) | 0x80`; lower-case hex in 8-4-4-4-12 groups. Validation: `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`. src/api/uuid.ts:4-24.
7. `ABANDON_RUN_TIMEOUT_MS = 5_000` ms, the longest a sign-in or sign-out waits for the old run's wrap-up. src/composables/useAuth.ts:113.
8. `VERIFICATION_RECHECK_MIN_INTERVAL_MS = 3000` ms. src/composables/useAuth.ts:235.
9. Probe loop: `PROBE_FIRST_DELAY_MS = 3_000` ms, `PROBE_MAX_DELAY_MS = 30_000` ms, `next = min(next × 2, 30_000)`. The doubling happens after every attempt, including the first, so the waits go 3 000, 6 000, 12 000, 24 000, 30 000 … ms. src/composables/useHealthProbeLoop.ts:4-5,62.
10. Credentials: `PASSWORD_MIN_LENGTH = 8`, `PASSWORD_MAX_LENGTH = 128`, `EMAIL_MIN_LENGTH = 3`, `EMAIL_MAX_LENGTH = 254`, `EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/`, `normalizeEmail = trim().toLowerCase()`. src/data/authValidation.ts:4-16.
11. Run sync: `MAX_CLAIMS_IN_FLIGHT = 6`; `CLAIM_WAIT_MS = 3_000` ms; `END_REPORT_WINDOW_MS = 15_000` ms; `END_RETRY_MS = 2_000` ms; `MAX_CONSECUTIVE_INTERNAL = 3`; `DEFAULT_RATE_LIMIT_WAIT_SECONDS = 5` s; `PING_INTERVAL_MS = 15_000` ms; `PROBE_BACKOFF_MS = [2_000, 4_000, 8_000, 15_000]` ms, where the last value repeats. src/composables/useRunSync.ts:59-73.
12. Claim key: `` `${kind}:${index}` ``. src/composables/useRunSync.ts:185.
13. Retryable run-route codes: `RATE_LIMITED`, `INTERNAL`, `TOKEN_EXPIRED`, `SESSION_INVALID`, `SESSION_EXPIRED`, plus the failure kinds `unreachable`, `timeout`, `offline` and `disabled`. src/composables/useRunSync.ts:231-248.
14. Lobby single retry: only on `unreachable` and `timeout`. Admin "may be lost": `offline`, `timeout`, `unreachable`, or `api` with status ≥ 500. src/composables/usePlayerActions.ts:229-230; src/composables/useAdmin.ts:318-322.
15. API base URL: `VITE_API_BASE_URL`; the development value is `http://localhost:3000`. .env.development; src/api/http.ts:404.

Server (contract values):

16. Access token: JWT HS256, `iss = "gem-survivor-api"`, `aud = "gem-survivor-client"`, claims `{sub: accountId, sid: sessionId, kind, iat, exp}`, `ACCESS_TOKEN_LIFETIME_SECONDS = 600` s, verify `clockTolerance = 30` s, `JWT_ACCESS_SECRET` at least 32 characters. server/src/auth/access-tokens.service.ts:8-11,54-71; server/src/config/config.ts:41,133-138.
17. Refresh and email tokens: `base64url(32 random bytes)` = 43 characters; the server stores only `sha256` in lower-case hex. `RefreshDto.refreshToken` length is exactly 43. server/src/auth/tokens.ts:3-13; server/src/auth/auth.controller.ts:31-37.
18. Sessions: `IDLE_LIMIT_MS = 14 × 86_400_000 = 1_209_600_000` ms; `ABSOLUTE_LIMIT_MS = 90 × 86_400_000 = 7_776_000_000` ms (email only); `RACE_FORGIVENESS_MS = 30_000` ms; `TOUCH_INTERVAL_MS = 3_600_000` ms; `MAX_RETIRED = 5`. server/src/auth/sessions.service.ts:14-19.
19. Revocation list entry lifetime `11 × 60 × 1000 = 660_000` ms; `bootTimeSeconds = floor(boot ms / 1000)`; a token is refused when `iat < bootTimeSeconds`. server/src/auth/revocation-list.ts:6,16; server/src/auth/access-token.guard.ts:26.
20. Email token lifetimes: `verify_email = 24 × 3_600_000 = 86_400_000` ms; `reset_password = 3_600_000` ms. server/src/auth/email-tokens.service.ts:12-16.
21. Password hash: scrypt `N = 32768`, `r = 8`, `p = 1`, key length 64 bytes, salt 16 bytes, `maxmem = 64 × 1024 × 1024` bytes; format `scrypt$N$r$p$<salt b64>$<hash b64>`. server/src/auth/password.ts:3-33.
22. Per-IP throttles (limit / window): global `120 / 60_000` ms; `/auth/guest` `10 / 3_600_000`; `/auth/register` `10 / 3_600_000`; `/auth/login` `20 / 900_000`; `/auth/upgrade` `10 / 3_600_000`; `/auth/verification/resend` `10 / 3_600_000`; `/auth/password-reset/request` `10 / 3_600_000`; `/auth/refresh` `30 / 60_000`; `/player/*`, `/runs/*`, `/admin/players/*` `1_200 / 60_000`. `RATE_LIMIT_PROFILE=test` multiplies only the six `AuthRouteThrottle` limits (guest, register, login, upgrade, resend, password-reset request) by `100`; `/auth/refresh` uses a plain `@Throttle` and is not multiplied. server/src/app.module.ts:33; server/src/auth/auth.controller.ts:58,79,96,103,127,137,153; server/src/common/account-throttler.guard.ts:57; server/src/common/profile-throttler.guard.ts:15.
23. Per-account limits per route (limit / window ms): `playerActions 120 / 60_000`, `playerState 60 / 60_000`, `runStart 120 / 3_600_000`, `runClaims 300 / 60_000`, `runPing 10 / 60_000`, `runEnd 60 / 3_600_000`, `runAbandon 60 / 3_600_000`, `runResume 60 / 3_600_000`, `adminStatus 30 / 60_000`, `adminFind 60 / 60_000`, `adminChange 30 / 60_000`, `adminHistory 60 / 60_000`. server/src/common/account-throttler.guard.ts:20-34.
24. Auth limiters: upgrade `5 / 3_600_000` ms per account; resend `3 / 3_600_000` ms per account; login and delete failures `5 / 900_000` ms per normalized email (an email account without an email is keyed by its id); password-reset sends `3 / 3_600_000` ms per email (silent). server/src/auth/auth.controller.ts:51-52,170; server/src/auth/login-limiter.ts:6-7; server/src/auth/password-reset.service.ts:20-21,52.
25. `Retry-After` seconds from a window limiter: `max(1, ceil((windowEndsAt − now) / 1000))`; throttler fallback `"60"`. server/src/auth/window-limiter.ts:70-72; server/src/common/api-error.filter.ts:9.
26. Run expiry: `RUN_EXPIRY_MS = 24 × 3_600_000 = 86_400_000` ms; stale means `lastActivityAt < now − 86_400_000`; the sweep runs every `3_600_000` ms. server/src/runs/run-expiry.service.ts:12-15,102-104.
27. Claims accepted after the end while `now − endedAt < 86_400_000` ms. server/src/runs/claims.service.ts:47,167-171.
28. Idempotency rows are kept `7 × 86_400_000 = 604_800_000` ms, with a cleanup every `86_400_000` ms. server/src/player/idempotency.service.ts:13-15.
29. Run seed: `randomBytes(16).toString("hex")` = 32 hex characters. Run id: `randomUUID()`. server/src/runs/runs.service.ts:51,457-458.
30. Upgrade roll: `randomInt(0, 1_000_000) / 1_000_000`, in [0, 1). server/src/player/roll-source.ts:8-11.
31. DTO bounds:
    - Run DTOs: `requestId` a UUID; `stageId` a string ≤ 64 characters; claim `index` an integer from 0 to 1 000 000; `stageTimeMs` an integer from 0 to `MAX_STAGE_TIME_MS = 86_400_000`; `bossesKilled` an integer from 0 to `BOSS_COUNT = 3`; `killGold` an integer from 0 to 100 000 000; `difficulty` ∈ {normal, hard}; claim `kind` ∈ {gear, chest, miniChest, stone, purity, scroll}.
    - Lobby actions: `requestId` and the item ids must be UUIDs, and item ids are lower-cased.

    server/src/runs/dto/run.dto.ts:19-49; src/data/runLimits.ts:26; src/data/stages.config.ts:14; server/src/player/dto/player-action.dto.ts:16-118.
32. Plausibility limits (shared file, `t` = stage time in ms):
    - `maxStageTimeFor(elapsedMs) = elapsedMs × 1.02 + 3_000`.
    - `maxRegularKillsBy = scheduledSpawnsBy + eventEnemiesBy`.
    - `dropLimit(kills, chance) = kills × chance + 4 × sqrt(kills × chance × (1 − chance)) + 3`.
    - `maxGearDrops = dropLimit(maxRegularKills, gearDropChance(difficulty, stage))`.
    - Scroll, stone and purity limits use `dropLimit(maxRegularKills, best materialDropChance of the mix at t)`, with the run's stored `materialFactor`.
    - `maxMiniChests = miniBossesBy(t)`; `maxBossChests = bossesReachedBy(t)`.
    - `maxKillGold = (regular × bestGold × goldTimeScale(t) + miniBosses × elite.goldValue × goldTimeScale(t) + bossesReached × boss.goldValue × goldTimeScale(∞) + maxFallbackGold) × 1.25`.
    - `maxFallbackGold = (maxRunLevelUpsBy + CHEST_UPGRADES × skillChestsReachedBy) × FALLBACK_GOLD_BASE × goldTimeScale(∞)`.
    - `maxRunLevelUpsBy`: the largest number of level-ups whose cumulative `runXpRequired` ≤ (regular × best xpValue + miniBosses × elite.xpValue + bosses × boss.xpValue), on `stageXpScale`.

    A claim is refused when `index ≥ limit`. src/data/runLimits.ts:26-214; server/src/runs/claims.service.ts:175-250.
33. End caps, in this order:
    - `stageTimeMs = min(reported, stageLengthMs)`, flag `stage_time_beyond_stage`.
    - Then `min(…, floor(maxStageTimeFor(elapsed)))`, flag `duration`/`stage_time_not_reachable`.
    - `bossesKilled = min(reported, bossesReachedBy(stage, stageTimeMs))`.
    - A victory with `stageTimeMs < stageLengthMs` or `bossesKilled < 3` becomes `death`. It is flagged only if no earlier violation was flagged.
    - `killGold = min(reported, floor(maxKillGold(stage, difficulty, stageTimeMs) × (1 + goldBonus)))`.
    - `capped` = any violation. A dev run is `capped` only when its stage time was cut.

    server/src/runs/end-caps.ts:30-110; server/src/runs/runs.service.ts:283-299.
34. End rewards:
    - `heroXp = round(heroXpForRun(stageTimeMs, isVictory) × run.xpFactor)`, where `heroXpForRun = round(154.6 × stageTimeMs / 60_000) × (victory ? 2 : 1)`.
    - `passivePointsEarned = levelAfter − levelBefore`.
    - `bestStageTimes[stageId][difficulty] = max(old, stageTimeMs)` for the run's stage and difficulty only (`withBestStageTime`), also on a surrender (revised in feature 033: a surrender follows the death rules; revised in feature 035: it was one account-wide `bestStageTimeMs`).
    - A ledger row (`run_end`; `details.outcome` stays `surrender` for a surrender) is written when `killGold ≠ 0 || stageTimeMs ≥ 1000`; that row sets `hasProgress`. `run_surrender` is no longer written (old rows keep it).

    server/src/runs/runs.service.ts:315-359; src/data/heroes.config.ts:34,164-165.
35. Admin limits:
    - Per change: `ADMIN_MAX_AMOUNT` gold 1 000 000, diamonds 10 000, each material 1 000; `ADMIN_MAX_COPIES = 10`; `ADMIN_MAX_GRANT_LINES = 10`; `ADMIN_MAX_REMOVALS = 50`; note 1 to 500 characters after trimming; `amount` an integer ≥ 1; `level` from 0 to 15.
    - `MAX_STORED_BALANCE = 2_147_483_647`.
    - Query ≤ 320 characters; `HISTORY_PAGE_SIZE = 20`.

    src/data/admin.config.ts:8-31; server/src/admin/admin.dto.ts:38-95; server/src/admin/admin.service.ts:35.
36. Dev limits: `DEV_MAX_AMOUNT = 100_000_000`; at most 100 items, 50 stages and 3 drop options; option count ≤ the number of option kinds. server/src/dev/dev.dto.ts:22-27.
37. CORS preflight `maxAge = 600` s; server defaults `PORT = 3000`, `TRUST_PROXY = 1`. server/src/configure-app.ts:60; server/src/config/config.ts:42-43.

## Data

The DTOs are small and the port should copy them field for field. All shapes live in src/types/api.ts, src/types/admin.ts and src/types/auth.ts. JSON names are camelCase. Every `*Ms` is milliseconds and every `*ExpiresIn` is seconds.

- **AccountDto**: `id` (uuid), `kind` ("guest" | "email"), `email` (string | null; null for guests), `emailVerified` (always false for guests), `createdAt` (ISO 8601), `hasProgress`. src/types/api.ts:9-25.
- **TokenPairResponse**: `accessToken`, `accessTokenExpiresIn` (600), `refreshToken` (43 characters), `account`. **UpgradeResponse**: the same without `refreshToken`. **AccountResponse**: `{account}`. **CredentialsRequest**: `{email, password}`. **RefreshRequest**: `{refreshToken}`. **PasswordResetRequest**: `{email}`. **DeleteAccountRequest**: `{password?}`. src/types/api.ts:27-64.
- **ApiErrorBody**: `{code, message, fields?: Record<string,string>, details?}`. `details` exists only for `RUN_ACTIVE` `{runId, sameDevice}`, `RUN_NOT_RESUMABLE` `{reason: "ended"|"abandoned"|"expired"|"other_device"}`, `RUN_NOT_ACTIVE` `{reason?: RunEndReason}`, `BALANCE_TOO_LOW` `{currency, owned, requested}` and `BALANCE_TOO_HIGH` `{currency, owned, max}`. src/types/api.ts:66-149.
- **Error codes (37)**: VALIDATION_FAILED, EMAIL_TAKEN, INVALID_CREDENTIALS, TOKEN_EXPIRED, SESSION_INVALID, SESSION_EXPIRED, NOT_GUEST, RATE_LIMITED, INTERNAL, RUN_ACTIVE, RUN_NOT_RESUMABLE, RUN_NOT_ACTIVE, RUN_OTHER_DEVICE, CLAIM_REFUSED, NOT_ENOUGH_GOLD, NOT_ENOUGH_DIAMONDS, NOT_ENOUGH_SCROLLS, NOT_ENOUGH_POINTS, NOT_ENOUGH_STONES, NOT_ENOUGH_PURITY_STONES, ITEM_NOT_ENHANCEABLE, ITEM_ALREADY_ENHANCED, ITEM_NOT_ENHANCED, ITEM_NOT_FOUND, ITEM_IN_RUN, ITEM_WRONG_CLASS, NODE_LOCKED, NODE_MAXED, NODE_FORK_LOCKED, STAGE_LOCKED, HARD_LOCKED, MAX_LEVEL, INVALID_ACTION, ADMIN_ONLY, PLAYER_NOT_FOUND, BALANCE_TOO_LOW, BALANCE_TOO_HIGH. The client treats any other code as `INTERNAL` "Unexpected response". src/types/api.ts:66-122; src/api/http.ts:92-131.
- **Status per code**:

  | Status | Codes |
  |---|---|
  | 400 | VALIDATION_FAILED, INVALID_ACTION (VALIDATION_FAILED also comes with 413 for a body that is too large; added in verification) |
  | 401 | TOKEN_EXPIRED, SESSION_INVALID, SESSION_EXPIRED, INVALID_CREDENTIALS |
  | 403 | ADMIN_ONLY |
  | 404 | PLAYER_NOT_FOUND; an unknown route gives INTERNAL |
  | 409 | EMAIL_TAKEN, NOT_GUEST, every RUN_*, CLAIM_REFUSED, every NOT_ENOUGH_*, every ITEM_*, every NODE_*, STAGE_LOCKED, HARD_LOCKED, MAX_LEVEL, BALANCE_TOO_* |
  | 429 | RATE_LIMITED |
  | 500 | INTERNAL |

  The 502/503/504 statuses come from the proxy and become client kind `unreachable`. server/src/** (`apiError` call sites).
- **PlayerStateDto**:
  - `gold`, `diamonds`: integers.
  - `materials`: only the non-zero counts of the 6 ids `scroll_low`, `scroll_medium`, `scroll_high`, `scroll_highest`, `enhancement_stone`, `purity_stone`; a missing key means 0.
  - `bestStageTimes`: `{stageId: {normal?, hard?}}` in ms (feature 035; it was `bestStageTimeMs`, one number).
  - `selectedHeroId`, `selectedStageId`, `selectedDifficulty`; `unlockedStages: StageId[]`.
  - `normalWonStages: StageId[]` (feature 042): the stages the player has won on Normal; Hard opens per stage only for these. A victorious Normal run adds its stage; the dev grant `winStagesOnNormal` fills it for tests.
  - `heroProgression: {heroId: {xp, level, passivePoints, highestClearedStage}}`. Only heroes with a stored row appear; `level` and `passivePoints` are derived on the server.
  - `skillTree: {heroId: {nodeId: rank}}`.
  - `inventory: Item[]`, oldest first and ties by id. `options` and `dropOptions` are present only when non-empty, and `weaponType` only when set.
  - `heroEquipment: {heroId: {slot: itemId}}`.
  - `activeRunRef: {runId, sameDevice, lockedItemIds} | null`.
  - `hasProgress`; `version`, a number that increases by 1 per change.

  src/types/api.ts:151-212; server/src/player-core/player-state.service.ts:34-47,202-267.
- **PlayerAction** (10 types): `equip{itemId, heroId}`, `unequip{heroId, slot}`, `selectHero{heroId}`, `selectStage{stageId}`, `selectDifficulty{difficulty}`, `rankUpSkillNode{heroId, nodeId}`, `upgradeItem{itemId}`, `dismantleItem{itemId}`, `enhanceItem{itemId}`, `resetItemOptions{itemId}`. **PlayerActionRequest**: `{requestId, action}`. **PlayerActionResponse**: `{state, result}`. **ActionResultDto**: `ok`; or `upgrade{success, previousLevel, newLevel, leveledDown, spent{gold, diamonds, scrolls, scrollMaterial}}`; or `dismantle{refund{gold, diamonds}}`; or `enhance{options}`; or `resetOptions`. src/types/api.ts:211-248.
- **Runs**:
  - `StartRunRequest{requestId, stageId, difficulty, dev?}` → `StartRunResponse{runId, seed (32 hex), loadout: HeroLoadout{heroId, stats, inventory, equipped, effects}, state, materialFactor (1 down to 0.1), xpFactor (1 down to 0.1)}`.
  - `RunClaim{kind, index, stageTimeMs}` → `RunClaimResponse{items, gold, diamonds, materials ({} for gear; a miniChest can carry scrolls or stones in its drops 2-3, although the type comment says "{} for gear and elite claims"), repeat}`.
  - `EndRunRequest{requestId, outcome: victory|death|surrender, stageTimeMs, bossesKilled (0..3), killGold}` → `EndRunResponse{result: RunResultDto, state}`.
  - `RunResultDto{outcome, stageTimeMs, bossesKilled, heroXp, xpFactor, killGold, passivePointsEarned, levelBefore, levelAfter, newlyUnlockedStageIds, loot{items, gold, diamonds, materials}, capped}`.
  - `AbandonRunRequest{requestId}` → `AbandonRunResponse{state}`.
  - `ResumeRunResponse{runId, seed, materialFactor}`.
  - `RunEndReason` = outcome | "abandoned" | "expired".

  src/types/api.ts:253-354.
- **Dev**: `DevGrantRequest{gold?, diamonds?, materials?, heroXp?: {heroId: xp}, items?: [{baseId, rarity, level?, options?, dropOptions?}], unlockStages?, winStagesOnNormal?}`; `DevClaimDebugItemRequest{baseId, rarity}`. src/types/api.ts:356-381.
- **Admin**:
  - `AdminStatusResponse{isAdmin}`; `AdminFindRequest{query}`.
  - `AdminPlayerView{account{id, kind, email}, gold, diamonds, materials (all 6 ids, zeros included), items: (Item & {equippedHeroId, source})[], version}`.
  - `AdminChangeRequest{requestId, note, currencies?: [{currency: "gold"|"diamonds"|MaterialId, direction: "grant"|"remove", amount}], grantItems?: [{baseId, rarity, level, copies}], removeItemIds?}`.
  - `AdminHistoryResponse{changes: [{requestId, at, adminAccountId, note, currencies (signed), itemsGranted, itemsRemoved: [{itemId, baseId, rarity, level}]}], nextBefore: number|null}`.

  src/types/admin.ts:1-77.
- **Client-only auth types**: `TokenSetV1{version:1, accessToken, accessTokenExpiresAt (ISO), refreshToken, accountId|null}`; `AuthRecordV1{version:1, guestReminderSeen, account|null, endedReason: "expired"|"invalid"|"guest"|null}`; `DeviceRecordV1{version:1, deviceKey (uuid)}`. `TokenStore` has `load`, `save`, `clear`, `addPendingRevocation` and `takePendingRevocations`. `AuthStatus` is "none" | "guest" | "email" | "unknown". `AuthAction` has the 8 user actions (**Changed by 035:** 7, `"register"` is removed). src/types/auth.ts:1-68. Storage keys: `gem-survivor.auth.v1`, `gem-survivor.tokens.v1`, `gem-survivor.pending-logout.v1`, `gem-survivor.device.v1`, `gem-survivor.active-run.v1` (see 09-state-persistence). src/composables/usePersistence.ts:13-17,115-195.

## Inputs and outputs

### Endpoint catalogue (every call in src/api plus the server-only routes)

Abbreviations: **A** = Bearer access token (`auth:true`); **DK** = X-Device-Key (req = required, opt = optional, — = not sent); "IP" = per-IP limit; "acct" = per-account limit.

| # | Client fn (file) | Method + path | Auth / DK | Request body | Success | Main errors | Limits |
|---|---|---|---|---|---|---|---|
| 1 | `createGuest` (auth.ts:22) | POST /auth/guest | — / — | none | 201 TokenPair | 429 | IP 10/h |
| 2 | `register` (auth.ts:25; **Changed by 035:** removed from the client, the route stays) | POST /auth/register | — / — | `{email, password}` | 201 TokenPair | 400, 409 EMAIL_TAKEN, 429 | IP 10/h |
| 3 | `login` (auth.ts:28) | POST /auth/login | — / — | `{email, password}` | 200 TokenPair | 400, 401 INVALID_CREDENTIALS, 429 | IP 20/15 min; 5 failures/15 min per email |
| 4 | `refresh` (auth.ts:32) and the internal refresh (http.ts:263) | POST /auth/refresh | — / — | `{refreshToken}` (43 chars) | 200 TokenPair (rotated) | 401 SESSION_INVALID / SESSION_EXPIRED, 429 | IP 30/min |
| 5 | `upgrade` (auth.ts:37) | POST /auth/upgrade | A / — | `{email, password}` | 200 UpgradeResponse | 400, 401, 409 NOT_GUEST / EMAIL_TAKEN, 429 | IP 10/h; acct 5/h |
| 6 | `fetchMe` (auth.ts:40) | GET /auth/me | A / — | — | 200 `{account}` | 401 | global |
| 7 | `logout` (auth.ts:43) | POST /auth/logout | none, or explicit A when given / — | `{refreshToken}` | 204 | 401 SESSION_INVALID | global |
| 8 | `resendVerification` (auth.ts:54) | POST /auth/verification/resend | A / — | none | 204 | 401, 409 NOT_GUEST, 429 | IP 10/h; acct 3/h |
| 9 | `requestPasswordReset` (auth.ts:57) | POST /auth/password-reset/request | — / — | `{email}` | 202 `{}` | 400, 429 | IP 10/h; 3/h per email, silent |
| 10 | `deleteAccount` (auth.ts:62) | POST /auth/account/delete | A or explicit A / — | `{password?}` | 204 | 401 INVALID_CREDENTIALS / SESSION_*, 429 | global; 5 failures/15 min per email |
| 11 | `getPlayerState` (player.ts:11) | GET /player/state | A / opt | — | 200 PlayerStateDto | 401, 429 | IP 1 200/min; acct 60/min |
| 12 | `sendAction` (player.ts:18) | POST /player/actions | A / opt | `{requestId, action}` | 200 `{state, result}` | 400 VALIDATION_FAILED / INVALID_ACTION, 409 (see D.57, RUN_ACTIVE), 429 | IP 1 200/min; acct 120/min |
| 13 | `startRun` (runs.ts:24) | POST /runs | A / req | `{requestId, stageId, difficulty, dev?}` | 201 StartRunResponse | 400, 409 STAGE_LOCKED / HARD_LOCKED / RUN_ACTIVE, 429 | acct 120/h |
| 14 | `claimLoot` (runs.ts:27) | POST /runs/:runId/claims | A / req | `{kind, index, stageTimeMs}` | 200 RunClaimResponse | 400, 409 RUN_NOT_ACTIVE / RUN_OTHER_DEVICE / CLAIM_REFUSED, 429 | acct 300/min |
| 15 | `pingRun` (runs.ts:30) | POST /runs/:runId/ping | A / req | none | 204 | 409 RUN_NOT_ACTIVE / RUN_OTHER_DEVICE, 429 | acct 10/min |
| 16 | `resumeRun` (runs.ts:33) | POST /runs/:runId/resume | A / req | none | 200 ResumeRunResponse | 409 RUN_NOT_RESUMABLE, 429 | acct 60/h |
| 17 | `endRun` (runs.ts:36) | POST /runs/:runId/end | A / req | EndRunRequest | 200 EndRunResponse | 400, 409 RUN_NOT_ACTIVE (+reason) / RUN_OTHER_DEVICE, 429 | acct 60/h |
| 18 | `abandonRun` (runs.ts:39) | POST /runs/:runId/abandon | A / opt | `{requestId}` | 200 `{state}` | 400, 409 RUN_NOT_ACTIVE, 429 | acct 60/h |
| 19 | `devGrant` (runs.ts:47) | POST /dev/player/grant | A / opt | DevGrantRequest | 200 PlayerStateDto | 400; 404 when dev is off | global |
| 20 | `devReset` (runs.ts:50) | POST /dev/player/reset | A / opt | none | 200 PlayerStateDto | 404 when dev is off | global |
| 21 | `devClaimDebugItem` (runs.ts:53) | POST /dev/runs/:runId/claim-debug-item | A / sent but unused | `{baseId, rarity}` | 200 RunClaimResponse | 400, 409 RUN_NOT_ACTIVE; 404 when dev is off | global |
| 22 | `getAdminStatus` (admin.ts:11) | GET /admin/status | A / — | — | 200 `{isAdmin}` | 401, 429 | global IP; acct 30/min |
| 23 | `findPlayer` (admin.ts:15) | POST /admin/players/find | A / — | `{query}` | 200 AdminPlayerView | 400, 403, 404 PLAYER_NOT_FOUND, 429 | IP 1 200/min; acct 60/min |
| 24 | `applyAdminChange` (admin.ts:22) | POST /admin/players/:accountId/changes | A / — | AdminChangeRequest | 200 AdminPlayerView | 400, 403, 404, 409 BALANCE_TOO_LOW / BALANCE_TOO_HIGH / ITEM_NOT_FOUND, 429 | acct 30/min |
| 25 | `getAdminHistory` (admin.ts:35) | GET /admin/players/:accountId/history[?before=n] | A / — | — | 200 AdminHistoryResponse | 400, 403, 404 | acct 60/min |
| 26 | `useConnection.retry` (useConnection.ts:51) | GET /health | — / — | — | 200 `{status:"ok"}` | — | global |
| — | (server only) | GET /health/ip; GET /auth/verify-email; GET and POST /auth/password-reset | — | — | JSON / HTML | — | pages exempt |

### Callbacks and events in and out of this area

- In: `configureApi({tokenStore, onSessionEnded, deviceKeyProvider, adapter?})` comes from `installAuth`. src/api/http.ts:29-40; src/composables/useAuth.ts:339-345.
- Out: `onSessionEnded(code)` goes to `useAuth`, which calls `useRunSync.pauseRunForEndedSession`, `useGameState.clearState` (through the generation bump) and `useAdmin.resetAdmin`. src/composables/useAuth.ts:103-110,274-298.
- In from the browser: the `online` and `offline` events (useConnection, useAuth); `visibilitychange` and `focus` (the verification re-check, the run resend); `navigator.onLine`; `navigator.locks`.
- Out to Phaser (via PhaserBridge, see 01-run-loop): `cmd:start-run`, `cmd:connection-lost`, `cmd:connection-restored`, `cmd:return-to-lobby`. In from Phaser: `run:loot-collected`, `run:heartbeat`, `run:ended`, `run:paused`, `run:resumed`. src/composables/useRunSync.ts:258-265,495-501,1035-1041,1293-1299.

## Timings and order

1. **Client request pipeline**, in this order:
   - `isApiEnabled`, else `disabled`.
   - `navigator.onLine`, else `offline`.
   - The deadline timer starts (12 000 ms).
   - Request interceptor: device-key header; then the auth mode. For `true`: load the store (empty → end the session, 401), check the retry pin, refresh early if the token expires in under 30 s (single-flight, Web Lock), and set the Bearer header.
   - The HTTP request (10 000 ms Axios timeout).
   - Response interceptor, only for a 401 on an `auth:true` request: at most one refresh plus one retry; then end the session on `SESSION_*`.
   - `toApiFailure` mapping.
   - The caller reports the result to `useConnection`. src/api/client.ts:15-51; src/api/http.ts:313-441.
2. **Server request pipeline**, in this order:
   - CORS.
   - The global per-IP throttle, with the route override.
   - `AccessTokenGuard`.
   - `AccountThrottlerGuard`.
   - `AdminGuard`, on admin player routes.
   - Param and body pipes: `ParseUUIDPipe` for `:runId`/`:accountId`, `DeviceKey`/`RequiredDeviceKey`, then the `ValidationPipe`.
   - The handler: the lazy run expiry, in its own transaction; the main transaction with `SELECT … FOR UPDATE` on `player_states`; the idempotency lookup; the run-device check; the rules; the ledger and other writes; a version bump of exactly +1; the DTO read in the same transaction. server/src/app.module.ts:33-36; server/src/configure-app.ts:32-62; server/src/player/actions.service.ts:64-88.
3. **Launch order.**
   - `installAuth`: load the device key, then the auth record, then the tokens; then `ready`; then flush the pending logouts, `/auth/me`, or the auto-guest.
   - Then `/player/state` (09-state-persistence).
   - Then `processLaunchRecord`, once auth is ready, an account exists and the state is loaded. src/composables/useAuth.ts:300-325; src/composables/useRunSync.ts:1323-1334.
4. **Sign-in, register and new-guest switch order.** Capture the old session; send the request; abandon the old run (≤ 5 000 ms) with the old tokens; save the new tokens; bump the generation (clearing the state and the admin state, refetching the state); write the record; resume the paused run if it is the same account; clean up the old session in the background. src/composables/useAuth.ts:181-199,581-600. **Changed by 035:** "register" is removed from the client; the order stays for sign-in and new guest.
5. **Sign-out order.** Load the refresh token; abandon the run (≤ 5 000 ms); write the record (account null); clear the tokens; bump the generation; after `busy` clears, send the background logout and then the auto-guest. src/composables/useAuth.ts:537-553.
6. **Run start order.** Settle the selections; deliver the earlier record (claims, then the end report); send `POST /runs`; apply the state; persist the record; start the 15 000 ms ping timer; `nextTick`; then `cmd:start-run`. src/composables/useRunSync.ts:963-1046.
7. **Run end order.**
   - `run:ended`.
   - Persist the record with `pendingEnd` (status `ending`) and clear `activeRun`.
   - Publish the result screen as "saving", and start the 15 000 ms window.
   - Pump the claims, and wait up to 3 000 ms for them to settle.
   - Send the end report; while the window is open, retry every 2 000 ms.
   - Apply the state, and show "saved" or "unavailable". src/composables/useRunSync.ts:757-788.
8. **Claim order.** Persist the record, then send (`persist().then(pumpClaims)`), so a claim is never only in memory. src/composables/useRunSync.ts:603-606.
9. **Server writes in a claim and an end.** A claim refusal commits its review flag first and only then throws `CLAIM_REFUSED`. The expiry runs in its own transaction before the main one, so it stays even when the request is then refused. server/src/runs/claims.service.ts:99-107; server/src/runs/run-expiry.service.ts:37-57.
10. **Admin change order.** Body checks; target exists and is locked; idempotency; balances; removals (the ledger row, then the delete); grants; version bump; view. server/src/admin/admin.service.ts:81-194.

## Edge cases

1. **Lost answer of a lobby action.** The single network retry reuses the requestId, so the server answers the stored result plus the current state. After a second network failure, the client refetches `/player/state` (optimistic actions only). The version check makes a crossed answer harmless. src/composables/usePlayerActions.ts:233-245,303-305; src/composables/useGameState.ts:312.
2. **A request id reused for another kind.** The server answers 400 `VALIDATION_FAILED` "This request id was used for another request.". An end or abandon id reused for another run answers 400 "…used for another run." (a start has no run id to compare, so a reused start id just returns its stored run). server/src/player/idempotency.service.ts:46-49; server/src/runs/runs.service.ts:516-520.
3. **Rotation race across tabs.** The previous refresh token, and retired ones up to 30 s old, still refresh. A client that loses the race reads the other tab's set inside the Web Lock and makes no request. server/src/auth/sessions.service.ts:96-149; src/api/http.ts:256-262.
4. **Another account signed in, in another tab, during a call.** Every refresh and retry is pinned to the account the request was sent under. A mismatch fails with `SESSION_INVALID` and **ends nothing**. src/api/http.ts:56-63,332-339,349-351,384-391.
5. **A token set from before `accountId` existed** (`accountId: null`). It may only be continued by the same refresh token, and it gains the id on its next refresh. src/types/auth.ts:26-31; src/composables/usePersistence.ts:121-123.
6. **Server restart.** Every access token issued earlier answers `TOKEN_EXPIRED`, and the client refreshes and retries transparently. server/src/auth/access-token.guard.ts:24-28.
7. **Deleted account with a live access token.** The guard answers 401 `SESSION_INVALID` first, because the deletion revoked the session ids (in memory, one instance). Behind it, `/player/*` and the `/runs/*` routes that lock the row (start, claims, end, abandon) answer 401 `SESSION_INVALID` from the row lock; ping and resume take no lock and would answer 409. The refresh then fails (sessions cascade), and the session ends. server/src/auth/auth.service.ts:301; server/src/auth/access-token.guard.ts:29-31; server/src/player-core/player-state.service.ts:150-152,211-212.
8. **Guest whose session ended.** The ended reason is `"guest"` ("can't be restored"), and no new guest is created until the player chooses. src/composables/useAuth.ts:267-268; src/data/authMessages.ts:35.
9. **Guest left by signing in to another account.** It is permanently deleted in the background (behaviour 24). The UI warns first only when the guest has progress (`GUEST_LEAVE_WARNING`). src/composables/useAuth.ts:509-533; src/data/authMessages.ts:31-32.
10. **Upgrade answer lost.** A retry gets `NOT_GUEST`. The client re-reads `/auth/me` and treats an email account with the same id as success. src/composables/useAuth.ts:454-464.
11. **Device storage unreadable.** The client uses a fallback device key that lasts for the page load. After a reload with broken storage the run looks like "another device": a missing or different key counts as another device in behaviours 56, 69 and 84. src/composables/useAuth.ts:82-94.
12. **Run expired on the server while the device was away.** A resume answers `RUN_NOT_RESUMABLE` `expired`. An end report answers `RUN_NOT_ACTIVE` with `reason: "expired"`. Claims are refused (`RUN_NOT_ACTIVE`, since an abandoned run never accepts claims). server/src/runs/runs.service.ts:163-173,264-271; server/src/runs/claims.service.ts:167-171.
13. **Loot collected offline after the run ended.** Claims are still accepted for 24 h after `endedAt`, if their stage time ≤ the accepted result stage time and they come from the same device. server/src/runs/claims.service.ts:165-186.
14. **Claim repeat after a dismantle.** The stored grant is returned without the dismantled items, with `repeat:true`, and the client merges nothing. server/src/runs/claims.service.ts:411-437; src/composables/useRunSync.ts:326-335.
15. **Account changed while a run request was out.** The old record is closed, but the new account gets no notices and no merged grants (epoch check). src/composables/useRunSync.ts:319-344,687-698.
16. **Two run starts at once.** One active run per account is guaranteed by the row lock and by a partial unique index on (account) where status is active. server/src/runs/runs.service.ts:445-454.
17. **Selection to the current value, or unequip of an empty slot.** Nothing is sent. src/composables/usePlayerActions.ts:428,477-480.
18. **Admin acting on their own account.** The change also refreshes their own lobby state in the background. src/composables/useAdmin.ts:355-360.
19. **A 404 for the admin's target.** It gives `PLAYER_NOT_FOUND`, never a 401, so it cannot end the admin's own session (the admin service uses its own lock). server/src/admin/admin.service.ts:94-101.
20. **Port note.** The multi-tab logic (Web Locks, account pinning, "another tab stored a session") exists because browser tabs share storage. A Unity desktop or mobile build has one instance. A WebGL build still shares origin storage between tabs.

## Oddities

1. **DEV builds always start dev runs.** The client adds `dev: true` to every start when `import.meta.env.DEV` (src/composables/useRunSync.ts:986-987). A dev run skips every plausibility cap and never writes review flags (server/src/runs/claims.service.ts:187; server/src/runs/runs.service.ts:285-289), so local play and E2E never exercise the anti-cheat limits. Also, a DEV client pointed at a server without dev tools cannot start any run: it gets 400 `VALIDATION_FAILED` `fields.dev` (server/src/runs/runs.service.ts:95-99), which the lobby shows as a generic refusal.
2. **Dead check in `reportResult`.** `useConnection.reportResult` checks `error.status` against 502/503/504 for `api` failures (src/composables/useConnection.ts:14,40-41). But `toApiFailure` already turns those statuses into `unreachable` (src/api/http.ts:186), so that branch can only set "reachable". The status list is also duplicated.
3. **Retry and timeout policies differ by caller.**
   - Lobby actions retry once, only on `unreachable`/`timeout`, and ignore `Retry-After` (src/composables/usePlayerActions.ts:229-245).
   - Run claims and end reports give up after 3 `INTERNAL` answers in a row (so at most 2 resends), and honour `Retry-After` (claims only; src/composables/useRunSync.ts:59-73,372-375).
   - Admin locks the draft on any status ≥ 500 (src/composables/useAdmin.ts:318-322).
   - Start has no retry.

   Separately, the 12 000 ms deadline (src/api/client.ts:8) is shorter than an early refresh plus a request at 10 000 ms each (src/api/http.ts:87). Such a call reports `timeout` although the refresh may have succeeded and been stored.
4. **Unknown routes answer code `INTERNAL`** with status 404, "Request failed." (server/src/common/api-error.filter.ts:162-170). The run-sync code counts `INTERNAL` as retryable (src/composables/useRunSync.ts:244). A route that was removed or misspelled would be sent until it got 3 `INTERNAL` answers in a row and then reported as "results partly lost" instead of failing clearly.
5. **The client ignores the server's run loadout.** `StartRunResponse.loadout` and `xpFactor` are never read (src/composables/useRunSync.ts:1011). Phaser plays with the client's own snapshot (`game.snapshot()`, src/composables/useRunSync.ts:1033), while the server uses its snapshot for the gold bonus of chest gold and of the end cap (server/src/runs/claims.service.ts:267; server/src/runs/runs.service.ts:296). `settleSelections` waits for hero, stage and difficulty only, not for an equip still in flight (src/composables/usePlayerActions.ts:532-540). So the two loadouts can differ, for example when Start is pressed during an equip.  **Changed by 038:** the client now reads `StartRunResponse.loadout` and `xpFactor`: the run plays with that loadout (gold bonus included), a start answer without a valid loadout is a start failure, and `xpFactor` is stored with the run record only. The server is unchanged.
6. **Dev reset leaves `hasProgress = true`.** `startingValues()` clears `progressedAt` (server/src/player-core/player-state.service.ts:134). But the starter weapons are then granted with reason `"dev"` (server/src/dev/dev.service.ts:149), and every non-`account_created` ledger entry sets progress (server/src/player-core/ledger.service.ts:113,127-129). Only `STARTER_WEAPONS=0` avoids it.
7. **Dev debug items are not run claims.** They are not written to `run_claims` (server/src/dev/dev.service.ts:157-179), so they never appear in `lockedItemIds` (server/src/player-core/player-state.service.ts:171-186) or in the run result's `loot` (server/src/runs/claims.service.ts:367-409). The client still marks them locked until the next state arrives (src/composables/useGameState.ts:457-462). The route also checks no device key, although the client sends one. `devReset` has no in-game caller (only cypress/support/server.ts:287).
8. **Guest sessions never expire.** `absoluteExpiresAt` is null, so `isExpired` is always false and the idle limit doesn't apply either (server/src/auth/sessions.service.ts:63,227-235). A guest refresh token stays valid until it is revoked, reused after rotation, or the account is deleted.
9. **No-op actions still bump the version.** For example a `selectHero` to the hero already selected. Every stored action does `bumpVersion` (server/src/player/actions.service.ts:82), but the client normally short-circuits these (src/composables/usePlayerActions.ts:428,477-480).
10. **Admin changes ignore the target's active run.** No `RUN_ACTIVE` or `ITEM_IN_RUN` check is made (server/src/admin/admin.service.ts:81-194). An admin can remove an item the active run granted, or change balances while the player's other device is in a run.
11. **The run-device check runs inside the idempotent work.** A stored repeat of an action, start or end is answered before the device check (server/src/player/actions.service.ts:73-80; server/src/runs/runs.service.ts:231-237,261). So the same requestId from another device gets the stored answer. A start repeat returns its run even if that run has ended since. The client never reuses start ids, so this is unreachable today.
12. **The login limiter is keyed by email, not by IP or account.** Anyone can lock an address out of sign-in and account deletion for up to 900 000 ms (until the window the first attempt opened ends) with 5 wrong passwords (server/src/auth/login-limiter.ts:6-30; server/src/auth/auth.controller.ts:111-115,170-177).
13. **Inconsistent HTTP status codes.** `/auth/guest`, `/auth/register` and `POST /runs` answer **201**, the Nest default, while the other POSTs set 200, 202 or 204 explicitly (server/src/auth/auth.controller.ts:95-99,152-156; server/src/runs/runs.controller.ts:42-50). `/auth/password-reset/request` answers 202 with body `{}`, which the client returns as `data` because only a 204 maps to `undefined` (src/api/http.ts:437). The Unity client must accept any 2xx.
14. **Throttling gaps.** `AdminStatusController` and `DevController` have no `@Throttle(PLAYER_API_IP_THROTTLE)`, so the global 120/min per IP applies. `DevController` also has no per-account limit (server/src/admin/admin.controller.ts:34-49; server/src/dev/dev.controller.ts:16-18).
15. **In-memory single-instance state.** The revocation list, all limiters and the boot-time rule are in memory (server/src/auth/revocation-list.ts:8-11; server/src/auth/window-limiter.ts:8-13). Running more than one server instance would weaken revocation and the limits. This is a server matter, recorded because the client depends on the `TOKEN_EXPIRED`-after-restart behaviour.

## Files covered

- src/api/admin.ts
- src/api/auth.ts
- src/api/client.ts
- src/api/errorDetails.ts
- src/api/http.ts
- src/api/player.ts
- src/api/runs.ts
- src/api/tokenSet.ts
- src/api/uuid.ts
- src/types/api.ts
- src/types/auth.ts
- src/types/admin.ts
- src/composables/useAuth.ts
- src/composables/useConnection.ts
- src/composables/useHealthProbeLoop.ts
- src/composables/usePlayerActions.ts
- src/composables/useDevTools.ts
- src/composables/useAdmin.ts
- src/composables/useRunSync.ts
- src/data/authValidation.ts
- src/data/authMessages.ts
- src/data/runLimits.ts
- src/data/admin.config.ts
- server/src/app.module.ts
- server/src/configure-app.ts
- server/src/config/config.ts
- server/src/health/health.controller.ts
- server/src/common/account-throttler.guard.ts
- server/src/common/api-error.filter.ts
- server/src/common/api-error.ts
- server/src/common/dev-tools-flag.ts
- server/src/common/device-key.pipe.ts
- server/src/common/profile-throttler.guard.ts
- server/src/auth/auth.controller.ts
- server/src/auth/pages.controller.ts
- server/src/auth/pages.ts
- server/src/auth/dto/credentials.dto.ts
- server/src/auth/dto/delete-account.dto.ts
- server/src/auth/dto/password-reset-request.dto.ts
- server/src/auth/auth.service.ts
- server/src/auth/sessions.service.ts
- server/src/auth/access-tokens.service.ts
- server/src/auth/access-token.guard.ts
- server/src/auth/current-session.decorator.ts
- server/src/auth/revocation-list.ts
- server/src/auth/login-limiter.ts
- server/src/auth/window-limiter.ts
- server/src/auth/tokens.ts
- server/src/auth/password.ts
- server/src/auth/email-tokens.service.ts
- server/src/auth/password-reset.service.ts
- server/src/player/player.controller.ts
- server/src/player/dto/player-action.dto.ts
- server/src/player/actions.service.ts
- server/src/player/idempotency.service.ts
- server/src/player/roll-source.ts
- server/src/player-core/player-state.service.ts
- server/src/player-core/player-core.module.ts
- server/src/player-core/ledger.service.ts
- server/src/player-core/material-messages.ts
- server/src/runs/runs.controller.ts
- server/src/runs/dto/run.dto.ts
- server/src/runs/run-id.pipe.ts
- server/src/runs/runs.service.ts
- server/src/runs/claims.service.ts
- server/src/runs/end-caps.ts
- server/src/runs/run-expiry.service.ts
- server/src/runs/review-flags.service.ts
- server/src/runs/loadout-effects.ts
- server/src/admin/admin.controller.ts
- server/src/admin/admin.dto.ts
- server/src/admin/admin.guard.ts
- server/src/admin/account-id.pipe.ts
- server/src/admin/admin.service.ts
- server/src/dev/dev.controller.ts
- server/src/dev/dev.dto.ts
- server/src/dev/dev.service.ts
