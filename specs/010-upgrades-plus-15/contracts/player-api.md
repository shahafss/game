# Contract changes: player API (feature 010)

Changes to [specs/007-server-owned-state/contracts/player-api.md](../../007-server-owned-state/contracts/player-api.md). Everything not listed stays as it is. Types live in `src/types/api.ts` (shared with the server, type-only).

## `PlayerStateDto`

```ts
rareScrolls: number // >= 0, the server's balance
```

## `POST /player/actions` — `upgradeItem`

Request unchanged: `{ type: "upgradeItem", itemId }`.

Server order (one transaction, idempotent by `requestId`, as today):

1. Item exists and belongs to the account → else `409 ITEM_NOT_FOUND`.
2. Not locked by the active run → else `409 ITEM_IN_RUN`.
3. `getUpgradeStep(item.level)` is not null → else `409 MAX_LEVEL`.
4. `gold >= step.gold` → else `409 NOT_ENOUGH_GOLD`; `diamonds >= step.diamonds` → else `409 NOT_ENOUGH_DIAMONDS`; `rareScrolls >= step.rareScrolls` → else `409 NOT_ENOUGH_SCROLLS`. No roll is drawn and nothing is written on a refusal.
5. Draw `successRoll`, then `dropRoll`, from `ROLL_SOURCE`. Apply `applyUpgradeRoll`, write one `upgrade` ledger entry (all three deltas), and update the item.

Result:

```ts
{
  kind: "upgrade"
  success: boolean
  previousLevel: number
  newLevel: number
  leveledDown: boolean
  spent: { gold: number; diamonds: number; rareScrolls: number } // replaces diamondsSpent
}
```

## `POST /player/actions` — `dismantleItem`

The server draws `scrollRoll` only when `isDismantleScrollEligible(item)` (level ≥ 8 or legendary). Result:

```ts
{ kind: "dismantle"; refund: { gold: number; diamonds: number; rareScrolls: number } }
```

## New error codes (`ApiErrorCode`)

| Code | HTTP | When | Player message (`src/data/playerMessages.ts`) |
|---|---|---|---|
| `NOT_ENOUGH_GOLD` | 409 | A charge would take gold below 0 | "Not enough gold." |
| `NOT_ENOUGH_SCROLLS` | 409 | A charge would take rare scrolls below 0 | "Not enough rare scrolls." |

The ledger's own guard (`explainRefusal`) returns these too, as a backstop to step 4.

## `POST /runs/:runId/claims`

```ts
interface RunClaimResponse {
  items: Item[]
  gold: number
  diamonds: number
  rareScrolls: number // new; 0 for non-chest claims and chests before wave 20
  repeat: boolean
}
```

The scrolls come from `rollChestLoot(wave, true, rng)` with the same seeded `rng` as today, so the chest's items, gold and diamonds are unchanged for the same seed. A repeated claim answers with the stored grant (`granted.rareScrolls ?? 0`).

## `POST /runs/:runId/end` — `RunResultDto.loot`

```ts
loot: { items: Item[]; gold: number; diamonds: number; rareScrolls: number }
```

The sum over the run's claims, like gold and diamonds.

## Dev tools (DEV_TOOLS only)

- `POST /dev/player/grant`: `DevGrantRequest` gains `rareScrolls?: number` (integer, 0 to `DEV_MAX_AMOUNT`). `items[].level` accepts 0 to 15.
- `POST /dev/player/reset`: also zeroes `rareScrolls` (written to the ledger, as for the other balances).

## Rate limits

Unchanged. Upgrades and dismantles are the same action endpoint.
