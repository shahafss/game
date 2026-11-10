# Contract: equip action with the class lock (feature 031)

Endpoint and request shape are unchanged (`POST /player/actions`, action
`{ type: "equip", itemId, heroId }`, feature 007). Only the refusal set grows.

## Server checks, in order

| # | Condition | Status | Code |
|---|---|---|---|
| 1 | `heroId` is not a known hero | 400 | `INVALID_ACTION` |
| 2 | the account owns no item `itemId` | 409 | `ITEM_NOT_FOUND` |
| 3 | the item was granted by the account's active run | 409 | `ITEM_IN_RUN` |
| 4 | `!canHeroEquip(heroId, item.baseId)` | 409 | **`ITEM_WRONG_CLASS`** (new) |
| — | otherwise | 200 | `applyEquip` result written |

- A refusal changes nothing (no item row, no ledger row) and is rolled back with the action's
  transaction. Rate limiting and request-id replay are unchanged.
- `unequip` has no class check.
- Error body: `{ code: "ITEM_WRONG_CLASS", message: "The item belongs to another class." }`, no
  `details`.

## Client behaviour

| Situation | What the lobby does |
|---|---|
| Wrong-class equip started anywhere in the lobby (`usePlayerActions.equip`) | Refused locally before sending: no optimistic change, `equipment` notice = `wrongClassMessage(<class hero name>)`, outcome `{ ok: false, kind: "refused", code: "ITEM_WRONG_CLASS" }` |
| `useEquipWithTransfer.requestEquip` on a wrong-class item another hero wears | Refused as above; the transfer prompt never opens |
| Server answers `ITEM_WRONG_CLASS` (old client, hand-made request) | Optimistic change rolled back (`restoreServerEquipment`), notice = class message |

## Exhaustive code maps that must list the new code

- `src/types/api.ts` `ApiErrorCode`
- `src/api/http.ts` (client known codes)
- `server/src/common/api-error.filter.ts` (server known codes)
- `src/data/playerMessages.ts` `MESSAGES`
- `server/test/sharedTypes.spec.ts` (type assertion)
