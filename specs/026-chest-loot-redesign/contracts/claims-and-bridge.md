# Contract: Claims, bridge and UI (feature 026)

## Server: `POST /runs/:runId/claims` (shape unchanged)

Request and `RunClaimResponse` keep their shape (`items`, `gold`, `diamonds`, `materials`,
`repeat`). What changes is what a claim grants:

| Claim kind | Grant |
|------------|-------|
| `gear` | one item from `rollGearDrop` (now with `level` 0–5) |
| `chest` (index `k`) | `rollChestLoot(k + 1, rng, run.materialFactor, stage)`: every gear piece (rarity, level, options) as an item, `chestMaterials` as material counts (may be 2 of one kind), gold with the loadout gold bonus, diamonds |
| `miniChest` | `rollMiniChestLoot(stageTimeMs, rng, run.materialFactor, stage)`, same grant shape |
| `scroll`, `stone`, `purity` | unchanged |

- One transaction, one `run_claims` row per claim as today; each item is one ledger row
  (`itemChange: "created"`, `details` gain `level`), gold/diamonds/materials one ledger row.
- The dev-run `forceGear` branch goes (FR-015). Normal runs still refuse a chest index at or above
  the bosses reached (`chest_index_over_bosses`); dev runs skip the limits.
- Plausibility (FR-014): `maxGearDrops` reads the new hard factor; `maxScrollDrops` /
  `maxStoneDrops` / `maxPurityDrops` read the new kill scales. No new refusal rule.

## Bridge (`src/types/events.ts`)

- `run:ground-tooltip-opened` payload `art: GroundDropArt`: the item variant gains `level: number`.
- `run:loot-collected` and the run-end loot: unchanged shape; items now may carry `level > 0`.
- No new event.

## UI

- `GroundTooltip`: an item label reads `<item name>` for level 0 and `<item name> +N` for
  `N > 0` (FR-016), in the same aura colour.
- The label text comes from `groundLabelName` (`src/itemArt/aura.ts`), which appends ` +N`.
- `RunItemsList` (pause overlay, resume modal) and `RunResultModal`'s own item grid show `+N`
  after an item's name.
- The material tooltip's sources read just "any enemy" (user, Phase B gate).
- The enhancement anvil's note reads "Chest gear has a 3% chance to come with 1–3 drop options."
  (mini chest pieces roll options too, FR-008).
- Lobby views already show `item.level` (`ItemTile`, `ItemCard`, `ItemTooltip`, Blacksmith,
  paper doll).
