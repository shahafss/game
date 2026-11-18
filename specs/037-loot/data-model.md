# Data Model: Loot (feature 037)

## ChestPiece (new, pure, `src/data/loot.rules.ts`)

One thing a chest spills. `chestPieces(roll)` returns them in this order:

| Position | Content | From |
|---|---|---|
| 0 .. d−1 | `{ kind: "gear", item: ItemRoll }` or `{ kind: "material", material: MaterialId }` | `roll.drops` in roll order |
| d | `{ kind: "gold", amount }` | `roll.gold` (when > 0) |
| d+1 (or d) | `{ kind: "diamonds", amount }` | `roll.diamonds` (when > 0) |

- `amount` is the raw roll value; gold is shown and granted after `applyGoldBonus`.
- A chest has 2 to 5 pieces (1–3 drops, gold always > 0, diamonds 0–n).

## RunClaim (changed, `src/types/api.ts`)

| Field | Type | Rule |
|---|---|---|
| kind | `"gear" \| "chest" \| "miniChest" \| "stone" \| "purity" \| "scroll"` | unchanged |
| index | integer ≥ 0 | unchanged (chest: the chest's number within its kind) |
| piece | integer ≥ 0, optional | **new**: required for `chest`/`miniChest`, absent otherwise |
| stageTimeMs | integer ≥ 0 | unchanged (chest: the stage time its boss or mini-boss died) |

Client claim key: `kind:index` or `kind:index:piece`.

## run_claims (changed, server)

- New column `piece integer NOT NULL DEFAULT 0`.
- Primary key `(run_id, kind, claim_key, piece)`.
- `granted` unchanged in shape: one piece grants at most one item, or one material, or gold, or diamonds.

## GearDropIdentity / GearDropKind (changed, `src/types/save.ts`)

- `GearDropKind`: `"gear" | "stone" | "purity" | "scroll" | "chestPiece" | "display" | "debug"` (`chestSpill` removed;
  `display` = the DEV showcase's visual-only materials).
- `GearDropIdentity` gains, for `chestPiece` only: `chestKind: ChestKind`, `piece: number`. `dropIndex` = chest index.

## GearDrop (changed entity)

Holds exactly one of: `item`, `material`, or `currency: "gold" | "diamonds"` with `amount`. State machine unchanged
(spilling → grounded (rest 1,000 ms) → pulled → collected → released).

## LootReport / run:loot-collected (changed)

- New optional `direct?: true`: the loot was credited without a ground pickup (full pool). Vue shows pickup lines.
- A chest opening no longer emits a report. A chest piece pickup emits one claim and its content.

## Snapshot (changed)

- New `ChestPieceLootSnapshot { type: "chestPiece", chestKind, chestIndex, piece, stageTimeMs, x, y }` (landing point
  while flying). Content is rebuilt on restore with `rollChestByIdentity` + `chestPieces`.
- `SpilledMaterialLootSnapshot` kept only for `display` drops. No migration of older saves.

## Validation rules

- Server: chest index under the existing limits; `piece < chestPieces(roll).length`; one grant per
  `(run, kind, index, piece)`.
- Client: a piece is reported at most once (the existing `collected` guard).

## Revision 2: kill coins

- `KillCoinPurse { gold: number; kills: number }` (pure, `src/data/killCoins.rules.ts`): unpiled kill gold and the
  gold-giving kills since the last pile. Reset at run start and on resume.
- `KillCoin` (entity): `amount`, `state: "resting" | "homing"`, `restMs`; reset on every spawn.
- No new snapshot field: `collectedGold` includes the alive coins and the purse (R14). No server or type change for
  `killGold`.
