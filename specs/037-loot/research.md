# Research: Loot (feature 037)

All decisions below were taken from the code as of `eebbec2` (dev after 036) and the approved spec. No open
questions remain.

## R1. One ordered list of chest pieces, shared by the game and the server

- **Decision**: a new pure rule `chestPieces(roll: ChestRoll): ChestPiece[]` in `src/data/loot.rules.ts`. Order: the
  chest's drops in roll order (each gear piece or material unit is one piece), then the gold (when > 0), then the
  diamonds (when > 0). A piece's number is its position in this list. Gold and diamonds in the list are the raw roll
  values; the gold bonus is applied by whoever grants or shows it (`applyGoldBonus`), as today.
- **Rationale**: the server already re-rolls a chest from `(seed, kind, index, stageTimeMs, materialFactor, stage)`
  (`rollChestClaim`, `server/src/runs/claims.service.ts:54-65`) and the game rolls the same chest at the opening
  (`BossDirector.ts:418-485`). A shared list order gives both sides the same meaning for "piece 3 of mini chest 5"
  with no extra state. The roll and its draw order are untouched (FR-014, SC-005).
- **Alternatives**: send the piece content in the claim (rejected: the server must decide drops, constitution II);
  encode the piece inside the existing `index` (`index * 8 + piece`) (rejected: unreadable, breaks the per-kind limits).

## R2. Where the chest roll lives

- **Decision**: move the body of the server's `rollChestClaim` into `src/data/loot.rules.ts` as
  `rollChestByIdentity(seed, kind, index, stageTimeMs, materialFactor, stageNumber)`. The server and `BossDirector`
  both call it; the game also calls it on resume to rebuild a saved chest piece's content.
- **Rationale**: constitution IX (drop rules pure and shared); one function removes the risk that the opening and the
  restore disagree.

## R3. Server: claims per chest piece

- **Decision**: `RunClaim` gets an optional `piece` (integer ≥ 0), required for `chest` and `miniChest`, forbidden
  for the other kinds. `run_claims` gets a `piece integer NOT NULL DEFAULT 0` column and its primary key becomes
  `(run_id, kind, claim_key, piece)`. A chest piece claim: the existing chest-index limits, then
  `piece < chestPieces(roll).length` (else refused, rule `chest_piece_out_of_range`, review flag as today), then it
  grants that one piece: a gear piece creates one item (source `chest`), a material unit grants 1 of it, the gold piece
  grants `applyGoldBonus(gold, goldBonus)`, the diamond piece grants the diamonds. Repeats answer the stored grant.
  Ledger rows carry `piece` in their details.
- **Migration**: drizzle-kit generates `0012_*.sql` (column, new key). No data step: old chest claims keep `piece 0`
  and the sole player's data may be wiped.
- **Rationale**: the smallest change to a working, idempotent claim path (constitution VII: atomic, retry-safe).
- **Alternatives**: a new `chestPiece` kind with its own table (rejected: duplicates the limits and the result
  aggregation in `lootOf`).

## R4. Ground drops for chest pieces

- **Decision**: the visual-only `chestSpill` kind is replaced by a claimable kind `chestPiece`. Its identity adds
  `chestKind` ("boss" | "mini") and `piece`; `dropIndex` stays the chest index. A `GearDrop` holds an item, a material,
  or a currency (`gold` | `diamonds` with an amount). The dev loot showcase's materials, which are visual only today,
  get their own kind `display` (no claim, unchanged behaviour).
- **Pickup**: picking up a chest piece reports one claim `{kind: "chest" | "miniChest", index, piece, stageTimeMs}`
  and its content (item, one material, or gold/diamonds), through the same `onLootCollected` path as kill drops, so the
  ledger and the Vue claim pump need no new flow.
- **Opening**: `BossDirector` stops reporting at the opening (no claim, no currency, no materials). It spills every
  piece; a piece the full pool refuses is credited at once (R5).

## R5. A full ground never loses a drop

- **Decision**: `GearDropSystem.spawnDrop` returns whether the drop was placed. When the pool is full, the system
  reports the drop at once through `onLootCollected` with its claim (kill drops: the index already taken, so the order
  is unchanged; chest pieces: their chest and piece) and a new report flag `direct: true`. The DEV hooks
  `spawnNextStoneDropAt` / `spawnNextScrollDropAt` advance their counter before placing, like `spawnNextRegularDropAt`,
  and go through the same path.
- **Rationale**: matches architecture 4.6 ("credited and claimed immediately… claim index used in order").
- The report path allocates (a small object per credit); it only runs when the pool is full, which is rare, so the
  per-frame paths stay allocation-free (constitution V).

## R6. Pickup line

- **Decision**: `run:loot-collected` gets an optional `direct?: true`. A new Vue component
  `src/components/game/PickupLines.tsx`, mounted in the run HUD, listens to it and shows one line per credited thing,
  in the contract's format: `"+ " + groundLabelName(art)` in `groundLabelColor(art)` ("+ Plate Helm +3",
  "+ Medium Upgrade Scroll"), and "+ 184 Gold" / "+ 3 Diamonds". Lines fade over 2,000 ms, at most 4 (oldest removed),
  `pointer-events: none`, cleared on `run:ended` and unmount. Victory force-credits (`collectAllNow`) are not direct.
- A refused chest piece is reported by `BossDirector` only (one owner); a refused kill drop by `GearDropSystem`.
- **Rationale**: one existing event, no new bridge channel; the Vue side owns the text (constitution I); the line and
  the ground tooltip name a drop the same way.

## R7. Saving and resuming chest pieces

- **Decision**: chest pieces are saved only as their own entries: `forEachAliveDrop` (which saves every drop with an
  item as `gear`) skips `chestPiece` drops, and a new iterator `forEachAliveChestPiece` feeds a new snapshot entry `ChestPieceLootSnapshot { type: "chestPiece", chestKind, chestIndex, piece,
  stageTimeMs, x, y }`. Restore re-rolls the chest with `rollChestByIdentity` and spawns that piece. `hydrateRunLoot`
  gets the run seed, material factor, stage number and gold bonus as inputs (the gold bonus is set before the hydrate,
  `RunScene.ts:630` before `:739`), so a restored gold pile shows `applyGoldBonus(amount)` like the opened one. `SpilledMaterialLootSnapshot` stays only for the DEV showcase
  (`display` kind). Old saves with `spilledMaterial` chest entries or `chestSpill` items are not migrated (data may be
  wiped): restore ignores entries it cannot place.
- **Rationale**: saving only the identity keeps the save small and makes the content always equal to the server's.

## R8. Gold and diamond art

- **Decision**: add two keys, `gold_pile` and `diamond`, to the item-art build (`scripts/item-art/config.ts`): the
  diamond from the gems pack already used (`craftpix-net-668473-rpg-gems-icons-pack`, `PNG/3.png`), the gold from a new
  pack folder `craftpix-net-606038-100-rpg-game-icons`, `PNG/without background/4.png`. They are ordinary art keys
  (54 in all): a lobby icon and an atlas frame each, because the pipeline and its tests require every key to have
  both (`tests/unit/itemArt/itemAssetsBudget.spec.ts`, `buildConfig.spec.ts`, `art.spec.ts`, `assets.spec.ts`). Budgets:
  about 308 of 600 KB lobby and 76 of 150 KB atlas are used today. Aura colours: gold `#e8c33a`, diamond `#e05aa8`
  (tokens). Ground label: "Gold ×184" / "Diamonds ×3".
- **Rationale**: same pipeline and licence as the other CraftPix icons; packs stay outside the repository.

## R9. A chest's time is fixed

- A mini chest's roll depends on its `stageTimeMs`. The server refuses a piece whose `stageTimeMs` differs from an
  already claimed piece of the same chest (contract), so pieces always come from one roll.

## R10. Pickup distance (unchanged)

- Pieces land 40–80 px from the chest and rest 1,000 ms; the base pickup radius is 80 px, so a hero standing at the
  chest pulls them in after the rest, as chest spills do today (feature 025). Kept as it is unless the user decides
  otherwise at the plan gate.

## R11. What does not change

- Kill drop rolls, indices, class-blind bases and hard mode's factor (decision #9).
- Kill gold reporting (once at the run end, within today's caps). *(Revision 2: how kill gold reaches the counter
  changes, see R12–R15.)*
- The victory flow; chest pieces simply join the pull and the 2.5 s force-credit as ordinary claimable drops.
- The result screen (it already lists the server's grants).

## Revision 2 (2026-11-17): kill coins

### R12. When a pile drops and what it holds

- Decision: a pure purse in `src/data/killCoins.rules.ts`: `KillCoinPurse { gold: number; kills: number }` and
  `addKillGold(purse, gold, isBoss): number` (mutates the purse, returns the pile amount or 0). A kill with gold 0
  (swarmer) changes nothing. Each other kill adds `goldForKill(...)` (today's amount, gold bonus included) and counts 1;
  at `KILL_COIN_PILE_EVERY = 10` counted kills, or on a boss kill, it returns the purse's gold and empties it.
  `takePurse(purse)` returns and empties the rest (victory, snapshot).
- Why: total kill gold is exactly today's (SC-007); no random draw, so no stream or index changes (FR-014). "About 1 in
  10" in the user's words is every tenth gold-giving kill.
- Splitter: the parent pays nothing (today); each copy's kill goes through the purse.

### R13. KillCoinSystem

- Decision: a new system modelled on `XpSystem` with its own `KillCoinPool` (`ObjectPool`, cap `KILL_COIN_POOL_CAP =
  48`, fully prewarmed: `KILL_COIN_POOL_INITIAL = 48`, so it never grows). A `KillCoin` is one plain sprite from the loot
  atlas (`gold_pile` frame) at `KILL_COIN_SCALE = 0.7` of a chest pile (multiplied by the ground loot scale `LOOT_DISPLAY_PX / LOOT_TEXTURE_PX`, about 20 px), depth 4 like `GearDrop`, **no Glow filter** (up to
  48 filtered sprites would cost render time in crowded fights). States: `resting` (`KILL_COIN_REST_MS = 1_000`, no
  bob) then `homing` at `KILL_COIN_HOMING_SPEED = 420` px/s (XP gems use 320; no pickup radius), collected within
  `KILL_COIN_COLLECT_RADIUS = 18` px (same as XP gems). All constants live in `src/data/killCoins.rules.ts`.
  `countAlive()` and `aliveTotal()` are allocation-free loops.
  The landing point goes through `resolveDropPoint`. `onCollect(amount)` is a constructor callback (RunScene adds to
  `runGold`). A full pool calls `onCollect` at once (no pickup line, FR-023).
- Not shared with `GearDropSystem`: coins never take one of the 60 ground places (FR-023), never claim, never show a
  tooltip, and live about 1–2 s.
- Why: smallest system that matches XP gems' proven pattern; allocation-free `update()`.

### R14. Run end, victory, save and resume

- Death and surrender: the run reports `killGold = runGold` (counted gold only); coins alive and the purse are dropped
  (FR-024).
- Victory (FR-025): `VictoryCollectorOptions` gains `killCoins` (`countAlive`, `startVictoryPull`, `creditAllNow`) and
  a `creditPurse()` callback. `startVictoryPull()` ends every rest and makes coins spawned later skip the rest (the
  final boss's pile drops at its death, just before the collection). The early finish (today: no chests and no drops)
  also requires `killCoins.countAlive() === 0`. `finish()` always calls `killCoins.creditAllNow()` and `creditPurse()`
  before `onDone`, on both the early and the force-limit path, so `cmd:debug-trigger-victory` (no chests, no drops) also
  counts every coin and the purse. `RunScene.updateVictoryCollect` calls `killCoins.update(delta)` before
  `tickRunCounters` (XP gems are not updated there; coins must be).
- Snapshot (FR-026): `HeartbeatSnapshotContext` gains `coinGold` (`killCoins.aliveTotal()`) and `purseGold`
  (`purse.gold`); `buildHeartbeatSnapshot` writes `collectedGold = runGold + coinGold + purseGold`. Resume sets
  `runGold = collectedGold`, an empty purse and no coins; nothing is double-counted because the restored scene has no
  coins. A surrender from the Resume dialog reports the saved `collectedGold` (`useRunSync.ts`), so it keeps the gold
  the save counted (spec FR-024 exception).
- HUD: `run:run-counters.killGold` stays `runGold`, so the counter rises on arrival.

### R15. Server (unchanged)

- `killGold` is still reported once at the end and capped by `maxKillGold`; counted gold is never more than earned gold,
  so the cap still holds (FR-027). The Gold Purse fallback card still adds to `runGold` directly.

### R16. DEV "Spawn chest" button

- Decision: a button in `DevControls.tsx` ("Spawn chest", `data-testid="dev-spawn-chest"`) emitting
  `cmd:debug-spawn-loot` with kind `chest`, `dx: 120, dy: 0` (outside the 80 px pickup radius, so the player walks
  onto it). The panel is already DEV-only.
