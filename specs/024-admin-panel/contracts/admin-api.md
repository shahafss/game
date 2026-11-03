# Contract: Admin API (feature 024)

All routes need `Authorization: Bearer <access token>` (401 `SESSION_INVALID` / `TOKEN_EXPIRED` without a valid one, as on every route). Bodies and answers are JSON; types are in `src/types/admin.ts` ([data-model.md](../data-model.md)). Errors use the existing `ApiErrorBody`.

Guards: `/admin/status` → `AccessTokenGuard`, `AccountThrottlerGuard`. Every other route → `AccessTokenGuard`, `AccountThrottlerGuard`, `AdminGuard` on the controller class (the per-account limit applies to non-admins too), plus `@Throttle(PLAYER_API_IP_THROTTLE)`. A non-admin gets **403 `ADMIN_ONLY`** on every route below except `/admin/status`, before any validation or lookup, with an identical body (FR-001, FR-004).

## GET /admin/status

Rate limit `adminStatus` (30/min per account).

200 → `{ "isAdmin": true }` or `{ "isAdmin": false }`. Says nothing about other accounts.

## POST /admin/players/find

Rate limit `adminFind` (60/min). Body `{ "query": string }`.

- UUID → by account id; contains `@` → by normalized email; else 400 `VALIDATION_FAILED` (`fields.query`).
- 200 → `AdminPlayerView`.
- 404 `PLAYER_NOT_FOUND` "No account was found."

## POST /admin/players/:accountId/changes

Rate limit `adminChange` (30/min). `:accountId` must be a UUID (400 `VALIDATION_FAILED` with `fields.accountId` otherwise; same on the history route). Body `AdminChangeRequest`:

```json
{
  "requestId": "6f1c…",
  "note": "Refund for the 2026-11-02 upgrade bug",
  "currencies": [
    { "currency": "gold", "direction": "grant", "amount": 500 },
    { "currency": "purity_stone", "direction": "remove", "amount": 2 }
  ],
  "grantItems": [{ "baseId": "<catalog id>", "rarity": "rare", "level": 7, "copies": 1 }],
  "removeItemIds": ["9b2e…"]
}
```

Answers:

| Status | Code | When | Details |
|---|---|---|---|
| 200 | — | applied, or a repeat of an applied `requestId` (same answer as the first time) | `AdminPlayerView` after the change |
| 400 | `VALIDATION_FAILED` | any rule in data-model.md "Validation rules" (`fields` names the top-level field, for example `currencies` or `grantItems`; the app's validation pipe reports nested errors only at the top level, and the service's own checks use the same top-level names) | |
| 400 | `VALIDATION_FAILED` | `requestId` already used for another kind of request on this account | |
| 404 | `PLAYER_NOT_FOUND` | no account with that id | |
| 409 | `ITEM_NOT_FOUND` | a `removeItemIds` entry isn't the target's item (409, like the player routes) | |
| 409 | `BALANCE_TOO_LOW` | a removal is larger than the balance at the moment it applies | `{ currency, owned, requested }` (sent with `apiErrorWithDetails`) |
| 409 | `BALANCE_TOO_HIGH` | a grant would pass 2,147,483,647 | `{ currency, owned, max }` (sent with `apiErrorWithDetails`) |
| 429 | `RATE_LIMITED` | over `adminChange` | `Retry-After` |

Every non-200 answer means nothing changed. Order of checks: body shape → target exists → lock → idempotency lookup → balances → items → writes. Effects of a 200 (not a repeat): ledger rows of research R6, item rows created and deleted, target `version` +1.

## GET /admin/players/:accountId/history?before=<n>

Rate limit `adminHistory` (60/min). `before` optional, a positive integer from a previous `nextBefore`.

- 200 → `AdminHistoryResponse`: at most 20 changes, newest first; `nextBefore` is null on the last page.
- 404 `PLAYER_NOT_FOUND`.

An account with no admin changes answers `{ "changes": [], "nextBefore": null }`.

## Logging

No admin route logs its body, query, note or email (FR-018).
