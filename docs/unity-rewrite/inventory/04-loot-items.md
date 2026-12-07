# 04 — Loot and items (ground loot, chests, showcase, rarity, options, catalog, materials, rewards, equipment, set bonuses, upgrades, stones, scrolls)

## Overview

This area covers everything an item or a material is and how it moves:

- The **item model**: a 21-entry catalog of bases in 7 equip slots, 5 rarities with stat
  multipliers baked in at creation, an upgrade level 0..15, stone options and permanent drop
  options. Class gear (weapon, armor, helmet, gloves, boots) is locked to one hero; amulets and
  rings are classless. **Class set bonuses no longer exist**: feature 031 removed them
  (`src/data/characterStats.rules.ts:17`), so a worn item counts at its plain level-scaled stats.
- **In-run drops**: every regular kill draws a 1% gear chance (hard: times a per-stage factor),
  two stone draws and one scroll draw from dedicated seeded streams. Mini-bosses drop a small
  chest, bosses a boss chest; a chest holds 1-3 drops (the first always gear) plus gold and
  diamonds. Every drop's content is derived from the run seed plus the drop's kind and index, so
  the server re-derives the same thing when the client claims it.
- **Ground drops** (`GearDrop`, pooled, 60 max): bob on the ground, get pulled to the hero inside
  the pickup radius at 320 px/s, are collected at 18 px; chest contents spill out 40-80 px and
  rest 1000 ms first; a victory pulls everything; a mouse click shows a name tooltip.
- **Reporting**: each pickup or chest opening is recorded in the run's `RunLootLedger` and
  emitted as `run:loot-collected` with claims; Vue turns claims into `POST /runs/:id/claims`
  and the **server grants** the loot (the client's item copies are display only).
- **Material model**: scrolls (4 ranks), Enhancement Stones and Purity Stones dropped by a
  per-stage budget, split between kill chances and chest slots, cut by a below-frontier factor.
- **Lobby economy (server-decided)**: equip/unequip with the class lock, upgrade attempts to
  +15 (gold + diamonds + scrolls of the item's rank, success and level-drop rolls), dismantle
  refunds, Enhancement Stone options (1-3 options, 12 kinds, capped per hero), Purity Stone
  reset.

All rule files under `src/data/` are pure and are **copied verbatim to the server**
(`server/src/shared/data/`, by `server/scripts/sync-shared.mjs` before every server build/test),
so the client and the server run the same functions. The RNG (`sfc32` + `deriveSeed`) lives in
`src/data/rng.ts` (01-run-loop documents it); loot outcomes depend on it bit-for-bit.

## Behaviours

### A. Item model and catalog

1. An `Item` has `id`, `baseId`, `slot`, `rarity`, `level`, `baseStats` (already rarity-scaled),
   `investedDiamonds`, optional `weaponType`, optional `options` (stone, 1-3) and optional
   `dropOptions` (boss/mini chest, 1-3). `src/types/item.ts:90-110`
2. Item levels are 0..15 (`MIN_ITEM_LEVEL` 0, `MAX_ITEM_LEVEL` 15). `src/types/item.ts:48-49`
3. The catalog is a frozen object keyed by base id; `getItemBase` looks a base up, returns
   `undefined` for an unknown id. `src/data/items.catalog.ts:3-145,173`
4. A base's class hero: weapons by `weaponType` (sword→warrior, bow→archer, staff→mage), armor-like
   gear by `theme` (plate→warrior, leather→archer, cloth→mage); amulets, rings and unknown bases
   have none. `src/data/items.catalog.ts:148-159,179-184`
5. `CLASS_SLOTS` = weapon, armor, helmet, gloves, boots; these are also the enhanceable slots
   (`ENHANCEABLE_SLOTS = CLASS_SLOTS`). `src/data/items.catalog.ts:169`, `src/data/itemOptions.config.ts:107`
6. `createItem` builds an item from a base: copies `slot` and `weaponType` from the base,
   multiplies every numeric base stat by the rarity's `statMultiplier` rounded to 2 decimals,
   defaults `level` 0 and `investedDiamonds` 0, and adds `dropOptions` only when the list is
   non-empty. Throws `Unknown item baseId` for a missing base. The caller supplies the id (client
   `nanoid(10)`, server `randomUUID()`). `src/data/itemFactory.ts:17-50`
7. The server stores each item's `baseStats` on its row (jsonb), so a later catalog change does not
   change existing items. `server/src/db/schema.ts:216-245`
8. New accounts get one common, equipped starter weapon per hero (warrior `dex_sword`, mage
   `dex_staff`, archer `dex_bow`, source `starter`); `STARTER_WEAPONS=0` turns it off (dev/test
   only). `server/src/player-core/player-state.service.ts:24-31,77-104`

### B. Gear rarity and drop level

9. The stage's rarity band: uncommon is the newest tier on stages 1-14, rare on 15-29, epic on
   30-50; a stage above 50 uses the last band at full progress. `src/data/gearRarity.config.ts:13-17`, `src/data/gearRarity.rules.ts:27-32`
10. Rarity odds per (source, stage), built in this order: (1) legendary share (chests only, stages
    41+), (2) a boss chest's early tier (rare on stages 10-14, epic on 25-29), (3) the newest tier
    takes `share × remainder`, (4) the older tiers split the rest, each half of the tier above.
    Memoized per `source:stage` and frozen. `src/data/gearRarity.rules.ts:44-100`
11. Rolling a rarity uses exactly one draw against cumulative thresholds, legendary first, then
    epic, rare, uncommon; otherwise common. `src/data/gearRarity.rules.ts:103-114`
12. Rolling a drop's upgrade level uses exactly one draw: below `1 - upgradeChance` → +0; above it
    the rest of [0,1) is rescaled to the weights 16/8/4/2/1 for +1..+5. `src/data/gearRarity.rules.ts:123-134`

### C. Kill drops (in the run)

13. On every enemy kill RunScene adds kill gold, spawns the XP gem and calls
    `gearDrops.tryDropFromEnemy(x, y, archetype, stageTimeMs)` — except a splitter, which pays
    nothing itself (its copies carry XP, gold and drops). `src/game/scenes/RunScene.ts:1653-1689`
    **Changed by 037 (Revision 2):** the kill's gold no longer goes straight to `runGold`; it goes to a purse (`killCoins.rules.ts`) and reaches `runGold` only when a coin pile arrives (see 21). The XP gem and the drop roll are unchanged.
14. `tryDropFromEnemy` returns at once for `elite`, `boss` and `splitter`: none of the streams moves
    for them. `src/game/systems/GearDropSystem.ts:277-280`
15. Gear chance: one draw from the `dropChance` stream, hit when
    `draw < gearDropChance(difficulty, stage) × gearChanceShare(archetype)` (`splitterCopy` 1/3,
    every other kill type 1; 03-enemies owns `gearChanceShare`). On a hit the gear counter `k`
    increments and the item is rolled from a fresh generator
    `createRng(deriveSeed(runSeed, "gear:" + k))`: base, rarity (kill odds), level (kill upgrade
    chance) — 3 draws. No drop options on kill drops. `src/game/systems/GearDropSystem.ts:281-289,733-739`, `src/data/loot.rules.ts:305-310`
16. The base of any drop is a uniform pick over all 21 catalog keys in object key order
    (`Math.floor(draw × 21)`), regardless of the hero's class. `src/data/loot.rules.ts:66-68`
17. Material draws on every regular kill, always all three, whatever the outcome: `stoneDrops`
    draw for the Enhancement Stone, `stoneDrops` draw for the Purity Stone, `scrollDrops` draw for
    a scroll; each hit when `draw < materialDropChance(scales, kind, archetype, t, stage)`.
    `src/game/systems/GearDropSystem.ts:291-297`
18. Spawn order for one kill: gear drop (if hit), then stone, Purity Stone, scroll; each material
    drop takes the next index of its own counter (`nextStoneDropIndex`, `nextPurityDropIndex`,
    `nextScrollDropIndex`). `src/game/systems/GearDropSystem.ts:283-318`
19. A scroll drop's rank is fixed at spawn: `rollScrollRank(createRng(deriveSeed(runSeed,
    "scroll:" + k)).next, stage)` — the same roll the server makes for the claim, so the picture
    shows the rank that will be granted. `src/game/systems/GearDropSystem.ts:769-776`, `src/data/materialDrops.rules.ts:335-340`
20. Every drop spawned through `spawnDrop` gets a visual-only random scatter of ±12 px on x and y
    (`(Math.random() - 0.5) × 24`), then is pushed out of obstacles (`resolveDropPoint`, 05-stages-visuals).
    `src/game/systems/GearDropSystem.ts:741-763,779-785`
    **Changed by 038:** the scatter is skipped for a restored drop (the exact saved point is kept); the push out of obstacles still runs and leaves an already pushed point where it is.
21. Kill gold: `goldForKill(goldValue, stage, t, goldBonus) = round(goldValue × goldTimeScale(stage, t)
    × (1 + goldBonus))`, accumulated per kill in `runGold` (also for bosses and the Gold Purse
    fallback card with base 40), reported once in `run:ended.killGold`. `src/data/loot.rules.ts:317-322`, `src/game/scenes/RunScene.ts:1669,1709,2077-2083`
    **Changed by 037 (Revision 2):** the amount per kill is unchanged (gold bonus included), but it is no longer added to `runGold` at the kill. `addKillGold(purse, gold, isBoss)` (`src/data/killCoins.rules.ts`) adds it to a purse; every `KILL_COIN_PILE_EVERY = 10`th gold-giving kill (a kill with gold 0, such as a swarmer, does not count) and every boss kill empties the purse into one coin pile dropped at the kill's position. A mini-boss counts as a regular kill; a splitter's parent pays nothing and each copy's kill goes through the purse. No random draw, so no stream or drop index changes. The pile lands (out of any rock), rests `KILL_COIN_REST_MS = 1 000` ms of game time, then homes at `KILL_COIN_HOMING_SPEED = 420` px/s from any distance (no pickup radius, no tooltip, no claim) and adds its gold to `runGold` within `KILL_COIN_COLLECT_RADIUS = 18` px of the hero. Piles live in their own pool of 48 (`KILL_COIN_POOL_CAP`, all built at scene create, never grows) and never take one of the 60 ground places. A full coin pool counts the gold at once, with no pickup line. The Gold Purse fallback card still adds straight to `runGold`.
    Death and surrender report only the gold that has arrived: gold still in the purse or in a pile is lost (a pile in flight is not counted), except what a resumed run's saved `collectedGold` already counted (FR-026). Total gold earned is unchanged, so the server's `maxKillGold` cap still holds and the server contract is unchanged.

### D. Material drop model (stage budget)

22. A run's expected drops of a kind = per-minute stage-1 budget × budget curve × stage minutes
    × (1.5 on hard). `src/data/materialDrops.rules.ts:56-64`
23. The budget curve rises from 1 (stage 1) toward 16: `1 + 15 × (1 - exp(-(max(1, s) - 1) / 38.75))`.
    `src/data/materialDrops.rules.ts:48-50`
24. A kill's weight = archetype weight × `MATERIAL_TIME_RISE ^ stageFraction(t)`; mini-bosses and
    bosses are not kills here. `src/data/materialDrops.rules.ts:83-91`
25. The expected total kill weight of a full run is a Simpson sum over 1-s cells of
    `spawnRateAt × mean weight of the stream mix` (stream entries weighted by `weight ×
    slotsPerDraw`), plus each timeline event's `count × weight` (a `mix` event uses the mix mean
    with slot factor 1; mini-boss and `elite` events skipped). Cached per (stage, difficulty).
    `src/data/materialDrops.rules.ts:99-166`
26. Chest scales (per stage, normal only): normal budget ÷ (normal kill weight + expected chest
    slot weight), where the chest slot weight is `expectedExtraSlots × slot weight × time rise` per
    mini chest (at the mini-boss start time) and per boss chest (at the boss time). Cached.
    `src/data/materialDrops.rules.ts:182-213`
27. One chest slot's material chances (scroll, stone, purity) = chest scale × slot weight
    (1200 mini, 1500 boss) × time rise at the chest's stage time — the same on normal and hard and
    at every material factor. `src/data/materialDrops.rules.ts:221-233`
28. Kill chance scales of one run = `factor × (budget(kind, stage, difficulty) − expected chest
    materials on that difficulty) ÷ expected kill weight(stage, difficulty)`; built once per run in
    `buildRunRandomWiring` (idle wiring always factor 1). `src/data/materialDrops.rules.ts:265-278`, `src/game/util/buildRunRandomWiring.ts:58-99`
29. A kill's chance for a kind = `min(1, scale[kind] × killWeight(archetype, t))`. `src/data/materialDrops.rules.ts:298-304`
30. Scroll rank odds move from the stage-1 odds to the limit odds with progress
    `1 - exp(-(max(1, s) - 1) / 20)`; one draw against cumulative odds low→highest, falling back to
    `highest`. `src/data/materialDrops.rules.ts:307-328`
31. Material factor (below-frontier cut): `max(0.1, 0.75 ^ max(0, highest − stage − 2))`, where
    `highest` is the largest unlocked stage number (1 for an empty list; unknown ids skipped). The
    server decides it at run start from the locked player row and stores it on the run; unlocking a
    stage mid-run changes nothing. `src/data/materialDrops.rules.ts:343-358`, `server/src/runs/runs.service.ts:56-57,462`
32. `expectedRunMaterials` re-derives `factor × budget` (test helper only). `src/data/materialDrops.rules.ts:284-295`

### E. Chests (boss and mini)

33. A boss death drops a boss chest at the boss position with the next boss-chest index and the
    stage time of the death (`setStageTime` before the call); a mini-boss (`isElite`) kill drops a
    small chest with the next mini index. Both pop in from scale 0.15 to their resting scale.
    `src/game/systems/BossDirector.ts:154-164,224-228,487-510`, `src/game/scenes/RunScene.ts:1676-1679,1700-1702`
34. Every frame BossDirector opens each alive, closed chest whose centre is within the hero's
    `pickupRadius` (no rest delay for chests). `src/game/systems/BossDirector.ts:247-257`
35. Opening kills the pop-in tween, sets `isOpen`, plays the open tween, and grants the rewards
    when it ends. `src/game/systems/BossDirector.ts:404-409`, `src/game/entities/Chest.ts:120-133`
36. Granting (once per chest, guarded by `alive`): roll with `createRng(deriveSeed(runSeed,
    "chest:" + i))` → `rollChestLoot(i + 1, rng, materialFactor, stage)` for a boss chest, or
    `"miniChest:" + i` → `rollMiniChestLoot(chest.stageTimeMs, rng, materialFactor, stage)`;
    release the chest; create each gear piece (`nanoid(10)` id) and spill it (identity
    `chestSpill`, index = chest index); a piece the full pool refuses goes into the report's
    `items`; spill each material unit as a visual-only drop (a refused one is simply not shown);
    then report one claim (`chest` or `miniChest`, index, stage time), the refused items, gold
    with the gold bonus applied after the roll, diamonds, and materials. `src/game/systems/BossDirector.ts:418-485`
    **Changed by 037:** opening a chest grants and records nothing and reports nothing. `BossDirector` rolls the chest with `rollChestByIdentity`, releases it and spills every piece of `chestPieces` (each gear piece, each material unit, one gold pile, one diamond pile when the chest has diamonds) as a `chestPiece` drop. A piece the full pool refuses is credited at once with its claim and `direct: true`.
37. Boss chest roll, draw order: drop count (boss row `min(max(i,1),3)`), gold, diamonds, then the
    drops. Gold `round((20 + tier × 8 + draw × 20) × 3)`, diamonds `max(1, floor(tier × 0.5 + draw
    × 3))` with `tier = 10 × bossIndex` (not clamped). `src/data/loot.rules.ts:221-247`
38. Mini chest roll, draw order: drop count (mini row), gold, diamond chance, then the drops. Gold
    `round((5 + draw × 10) × goldTimeScale(stage, t) × 2)`, diamonds 1 when `draw < 0.25` else 0;
    the difficulty does not matter. `src/data/loot.rules.ts:249-280`
39. Chest drops: drop 1 is always a gear piece. Drops 2 and 3 each draw a slot number `u` against
    the slot's chances at factor `f`: `u ≥ q_total` → a gear piece; otherwise one more draw for the
    scroll rank (always, even when unused), then `u < q_scroll×f` → scroll of that rank,
    `< (q_scroll+q_stone)×f` → Enhancement Stone, `< (q_scroll+q_stone+q_purity)×f` → Purity
    Stone, else the slot is empty (cut by the factor) and nothing is added.
    `src/data/loot.rules.ts:176-204`
40. A chest gear piece draws: base, rarity (mini or boss odds), level (mini or boss upgrade
    chance), the drop-option draw (always), and only when the base's slot is enhanceable and
    `draw < 0.03`, `rollItemOptions(rng)` (1 + 2 × count more draws, no excluded kinds).
    `src/data/loot.rules.ts:152-165`
41. `chestItems` lists the gear pieces in drop order; `chestMaterials` counts materials by id
    (two scrolls of one rank → 2). `src/data/loot.rules.ts:283-296`
42. On the victory cap, `completeOpeningNow` kills any open tween and grants every alive chest at
    once. `src/game/systems/BossDirector.ts:318-327`
43. Dev chest (`cmd:debug-spawn-loot` kind `chest`): a closed boss chest with the next boss index
    at the current stage time, no pop-in. `src/game/systems/BossDirector.ts:344-358`, `src/game/scenes/RunScene.ts:1008-1012`
44. When an arena gives its obstacles back, every unopened chest and every non-spilling ground drop
    is pushed out of the obstacles. `src/game/systems/BossDirector.ts:368-380`, `src/game/systems/GearDropSystem.ts:634-646`, `src/game/scenes/RunScene.ts:2222-2226`

### F. Ground drops (GearDrop entity and GearDropSystem)

45. Pool of 60 `GearDrop`s, all built up front; `acquire` returns null when 60 are alive and the
    drop is then not spawned. `src/game/systems/GearDropSystem.ts:36,175-179`
46. A drop holds either an item (gear, chest-spilled gear, debug) or a material (stone, purity,
    scroll, chest-spilled material); its identity is `{dropKind, dropIndex, stageTimeMs}` with
    kinds `gear | stone | purity | scroll | chestSpill | debug`. `src/game/entities/GearDrop.ts:49-76`, `src/types/save.ts:39-57`
    **Changed by 037:** the kinds are now `gear | stone | purity | scroll | chestPiece | display | debug`. `chestPiece` replaces `chestSpill` and also carries `chestKind` and `piece` (`dropIndex` is the chest index); a drop can hold gold or diamonds (a pile with its amount). `display` is the DEV showcase's visual-only material.
47. Spawn: sets state `grounded`, frame = the art key (fallback frame when the atlas lacks it),
    Glow colour by rarity/material (no glow for common items and Low scrolls), scale 0.5, then
    starts the bob. A drop with neither item nor material shows the fallback frame without glow.
    `src/game/entities/GearDrop.ts:135-190`
48. Bob: tween `y → y − 5` over 900 ms, `Sine.InOut`, yoyo, repeat forever. `src/game/entities/GearDrop.ts:280-290`
49. Chest spill: random angle and distance 40..80 px (`Math.random`, visual only), landing clamped
    to the world bounds then pushed out of obstacles, flight tween 350 ms `Quad.Out`; on landing
    the drop becomes `grounded`, gets a 1000 ms rest and starts bobbing. `src/game/systems/GearDropSystem.ts:656-683`, `src/game/entities/GearDrop.ts:196-216`
    **Changed by 037:** the spill now covers every chest piece, gold and diamond piles included.
50. Update (per frame, allocation-free): spilling and collected drops are skipped. A grounded drop
    counts its rest down; during a victory pull it enters the victory pull; else, not resting and
    within `pickupRadius` (read every frame) → `startPull`; else it stays and is hidden when its
    centre is more than 32 px outside the camera view (shown again when back). A pulled drop is
    always visible, collected at ≤ 18 px, otherwise moves `pullSpeed × dt` straight at the hero,
    snapping onto the hero (and collecting) when the step reaches the distance.
    `src/game/systems/GearDropSystem.ts:191-254`
    **Changed by 037:** a chest piece rests and is pulled like any drop.
51. Collecting: marks `collected` before reporting. A chest-spilled material only plays the flash
    (no report). Anything else reports its claim (none for `chestSpill` and `debug`), and either
    `items: [item]` (plus `debugItems` for a debug drop) or `materials: {id: 1}`. Then the 220 ms
    flash (scale ×1.8, alpha 0, `Cubic.Out`) and release. `src/game/systems/GearDropSystem.ts:691-722,793-801`, `src/game/entities/GearDrop.ts:249-260`
    **Changed by 037:** a chest piece is collected like any claimable drop: it records that piece in the ledger and reports one claim `{kind: chest | miniChest, index, piece, stageTimeMs}` with its item, one material unit, gold or diamonds. Only `display` and `debug` drops send no claim.
52. Snapshot iterators (for the heartbeat): items (including chest-spilled and debug items) at
    position or, while flying, at the landing point; stones (material as `enhancementStone` /
    `purityStone`); scrolls (no rank saved); chest-spilled materials (landing point while flying).
    `src/game/systems/GearDropSystem.ts:325-391,602-622`
    **Changed by 037:** chest pieces are saved only as `chestPiece` entries (identity and landing point, no content); `forEachAliveDrop` skips them. Only `display` drops use the old spilled-material entries.
53. Restore: saved gear, stones, scrolls and spilled materials are spawned again through
    `spawnDrop` (with a fresh ±12 px scatter), keeping their identity; a scroll's rank is
    recomputed from its index; restored chest spills do not rest; chests are re-spawned closed
    without pop-in. `src/game/util/hydrateRunLoot.ts:36-83`, `src/game/systems/GearDropSystem.ts:464-466,488-490,512-514,589-596`
    **Changed by 038:** a restored drop keeps its saved position (no new scatter), so the restore no longer calls `spawnDrop`'s scatter step; the push out of rocks stays.
    **Changed by 037:** a saved chest piece is re-rolled with `rollChestByIdentity` + `chestPieces` and spawned again as a real pickup.
54. Ground tooltip (mouse only): a left click (never touch, never the press that aims the Void
    Blink, only while interactive) picks the nearest drop within 18 px (ties: the later pool entry
    wins; spilling, collected, hidden, dead and art-less drops are skipped) and emits
    `run:ground-tooltip-opened {art, x, y}` in screen px; at render it emits `-moved` when the screen
    position changed by ≥ 0.5 px; it closes (`-closed`) when the drop is collected, released, re-used
    (spawn serial changed) or hidden, on a click on empty ground, and before `run:ended`.
    `src/game/systems/GroundTooltipSystem.ts:63-140`, `src/game/util/groundPick.ts:17-41`
55. Ground art: armor-like items use the hero look the item maps to by rarity (`lookForItem`,
    02-hero-combat) joined with the slot (e.g. `knight2-helmet`); weapons and jewelry use the base
    id; materials use the material id; anything else `fallback`. The label is the display name plus
    ` +N` when level > 0, or the material name; its colour is the aura colour, else the common colour.
    `src/itemArt/art.ts:56-70`, `src/itemArt/aura.ts:55-80`

### G. Reporting, ledger, claims

56. One loot handler per run: when the run is live it records items, then currency (only when
    gold or diamonds ≠ 0), then materials (only when non-empty) in the ledger, builds the snapshot
    (which therefore already counts this collection) and emits `run:loot-collected` with copies.
    `src/game/util/createLootCollectedHandler.ts:18-37`, `src/game/scenes/RunScene.ts:510-516`
57. The ledger keeps the whole run's collected items, gold, diamonds and materials; `seed` restores
    it from a resume snapshot (also reading pre-012 `enhancementStones` / `purityStones` fields).
    `src/game/systems/RunLootLedger.ts:10-74`
58. Vue (`useRunSync.handleLootCollected`) uses only `claims`, `snapshot` and `debugItems`: new
    claim keys are added to the pending list, the record and the active run are saved, then the
    claim pump sends them; the server's claim response is what changes the player state
    (09-state-persistence / 08-server-contract own the pump). `src/composables/useRunSync.ts:589-608`
59. Server claim: one grant per (run, kind, index); a repeat answers the stored grant with
    `repeat: true`. A gear claim re-rolls `rollGearDrop` from `"gear:" + index`; a scroll claim
    re-rolls the rank from `"scroll:" + index`; a stone/purity claim grants one stone; a chest
    claim re-rolls `rollChestLoot` / `rollMiniChestLoot` from `"chest:"`/`"miniChest:" + index` with
    the run's stored material factor, and grants **all** its gear pieces, gold (with the run
    loadout's gold bonus), diamonds and materials at once. `server/src/runs/claims.service.ts:55-65,252-361`
    **Changed by 037:** a chest claim names one `piece` and grants only that piece (one item, one material unit, the gold with the bonus, or the diamonds). The `run_claims` key is (run, kind, claim_key, piece). Refusals `chest_piece_out_of_range` and `chest_piece_time_mismatch` (see 08).
60. Claim acceptance: the run must be active, or ended less than 24 h ago (abandoned → refused);
    then refusals: an ended run's claim above its result's stage time; (non-dev only) stage time
    beyond the stage length, beyond `maxStageTimeFor(elapsed)`, or an index at or above the kind's
    limit. A refusal writes a review flag (non-dev runs only) and answers 409 `CLAIM_REFUSED` (dev
    runs too).
    `server/src/runs/claims.service.ts:110-250`
61. Claim limits: gear `dropLimit(maxRegularKills(t), gearDropChance)`; scroll/stone/purity
    `dropLimit(maxRegularKills(t), best kill chance of the mix at t)`; mini chest = mini-bosses
    started by t; boss chest = bosses reached by t. `src/data/runLimits.ts:136-214`
62. Items granted by a still-active run are locked: equip, upgrade, dismantle, enhance and reset
    are refused with `ITEM_IN_RUN` (unequip is not checked). `server/src/player/actions.service.ts:313-320`, `server/src/player-core/player-state.service.ts:171-186`

### H. Victory collection

63. Last boss killed: the stage stops, combat systems clear, then `VictoryCollector.begin()`
    releases all XP gems (no XP), starts opening every closed chest and pulls every grounded or
    pulled drop to the hero regardless of radius. `src/game/scenes/RunScene.ts:1743-1764`, `src/game/systems/VictoryCollector.ts:55-61`, `src/game/systems/BossDirector.ts:306-312`, `src/game/systems/GearDropSystem.ts:408-419`
    **Changed by 037:** unpicked chest pieces on the ground are pulled like other drops, and `completeOpeningNow` opens every closed chest, so its pieces spill and join the pull.
64. Victory pull speed per drop = `max(320, distance / 900 ms × 1000)` px/s, fixed when the drop
    enters the pull; drops still flying (or spawned later) join when they land, skipping the rest.
    `src/game/systems/GearDropSystem.ts:215-220,685-688`
    **Changed by 037:** chest pieces that land during the victory join the pull like other drops.
65. Each victory frame (unscaled delta): hero movement, drops, tooltip, BossDirector, effects,
    counters, collector. When no chest and no drop is alive → `endRun(true)`. At 2500 ms of
    accumulated delta: finish every chest, then `collectAllNow` (releases everything; spilled
    materials silently; reports all remaining items, claims, materials and debug items in one
    report with gold 0), then `endRun(true)`. `src/game/scenes/RunScene.ts:1306-1321`, `src/game/systems/VictoryCollector.ts:63-83`, `src/game/systems/GearDropSystem.ts:425-461`
    **Changed by 037:** at the 2500 ms limit `collectAllNow` credits every remaining chest piece (claims included) like other drops; none of these reports is `direct`.
    **Changed by 037 (Revision 2):** the victory collection also pulls every kill coin at once (`killCoins.startVictoryPull()`; piles dropped later, such as the final boss's, skip the rest) and the early finish waits until no coin is alive. `finish()` (early or at the 2500 ms limit) credits every alive coin and the purse's remaining gold to `runGold` exactly once, so the final boss's gold reaches `killGold` too. `updateVictoryCollect` updates the coin system.

### I. Run-end rewards

66. `run:ended.rewards` = `{ currency: { gold: ledger.gold + killGold, diamonds: ledger.diamonds },
    items: copy of ledger items, xp: heroXpForRun(stageTimeMs, victory) }`. Vue does not read
    `rewards`; it sends `killGold` in the end report. `src/game/util/buildRunRewards.ts:8-16`, `src/game/scenes/RunScene.ts:1795-1808`
    **Changed by 037 (Revision 2):** `killGold` (= `runGold`) now holds gold that arrived as coins, the victory credit and the Gold Purse fallback, not every kill's gold at the kill; at a death or surrender, un-arrived gold is not in it.
67. `rewards.rules.ts` only re-exports `heroXpForRun` (`round(154.6 × t / 60000) × (2 on victory)`,
    02-hero-combat owns hero XP). `src/data/rewards.rules.ts:4`, `src/data/heroes.config.ts:164-165`
68. Server end report: kill gold is capped to `floor(maxKillGold(stage, difficulty, t) × (1 +
    goldBonus))` and granted; chest gold and drops were already granted by claims; the run result
    lists everything the run's claims granted (items dismantled since are left out).
    `server/src/runs/end-caps.ts:96-107`, `server/src/runs/claims.service.ts:367-409`

### J. Equipment and class lock

69. `applyEquip` moves the item off any other hero wearing it, replaces the hero's item in that
    slot (the old one is just unequipped), and always returns a new object (also for a no-op).
    `src/data/equipment.rules.ts:16-35`
70. `applyUnequip` empties one slot (a copy when already empty). `src/data/equipment.rules.ts:38-47`
71. `canHeroEquip(hero, baseId)`: true for classless bases (amulets, rings, unknown ids) and for
    the item's own class hero only. Checked for new equips only. `src/data/equipment.rules.ts:54-57`
72. `pickerItemsFor` keeps the eligible items plus the item worn in the slot even when wrong-class
    (legacy items stay visible). `src/data/equipment.rules.ts:64-68`
73. Server equip: unknown hero → 400 `INVALID_ACTION`; missing item → 409 `ITEM_NOT_FOUND`; run-locked
    → 409 `ITEM_IN_RUN`; wrong class → 409 `ITEM_WRONG_CLASS`; then writes the wearer changes,
    unequips first so the unique (account, hero, slot) index never collides. The client applies
    equip/unequip optimistically and rolls back on refusal. `server/src/player/actions.service.ts:141-210`, `src/composables/usePlayerActions.ts:453-491`
74. Equipping an item another hero wears asks the player to confirm a transfer first (client
    prompt; the server always moves the item). A view-only lobby (run on another device), a
    run-locked item and a wrong-class item are refused before any prompt. `src/composables/useEquipWithTransfer.ts:22-51`
75. Item class lines: weapons "`Sword · Warrior weapon`", armor-like "`Plate · Warrior gear`"
    (capitalised type/theme, hero display name), none for jewelry; the lock line for a hero who
    may not equip it: "`Can be equipped by Mage only`". `src/components/meta/gearThemeLine.ts:12-36`

### K. Item stats and options

76. An item's stats at its level: every base stat × `(1 + level × 0.1)`, rounded to 2 decimals; no
    set bonus. Hero stats = base + hero base + hero-level bonus + each worn item (in EQUIP_SLOTS
    order) + passive bonus, then options last. `src/data/characterStats.rules.ts:15-27,48-73`
77. Option totals: sum stone and drop options of the worn items per kind, round to the step's
    decimals, cap each kind at its cap. `src/data/itemOptions.rules.ts:84-104`
78. Stat options: percent kinds multiply their stat by `(1 + p/100)` rounded to 2 decimals; crit
    chance and crit damage add `points/100`, also rounded to 2 decimals; a stat whose option total
    is 0 stays untouched (unrounded).
    `src/data/itemOptions.rules.ts:110-128`
79. Run effects (fractions, rounded to 4 decimals): lifesteal, freezeChance, goldBonus,
    skillCooldownReduction = total/100. Computed by the server at run start into the stored loadout
    and by the client for the lobby; RunScene hands them to hit effects, gold and the special skill.
    Every server reader goes through `loadoutEffects(run)`, which treats a run row without
    `effects` (pre-011) as no effects. `src/data/itemOptions.rules.ts:131-136`, `server/src/runs/runs.service.ts:493-512`, `server/src/runs/loadout-effects.ts:9-10`, `src/game/scenes/RunScene.ts:2004-2009`
80. Effect helpers: lifesteal heal = damage × lifesteal (unrounded); freeze draws only when chance
    > 0; special cooldown = `round(base × (1 − reduction))`; gold after bonus = `round(gold × (1 +
    bonus))`. (02-hero-combat owns where they apply.) `src/data/itemOptions.rules.ts:139-154`
81. Rolling options (Enhancement Stone and chest drop options): one draw for the count (1/2/3 at
    0.65/0.27/0.08, thresholds rounded to 10 decimals), then per option one draw for the kind
    (uniform over the remaining kinds in table order, never twice) and one for the value (uniform
    over the grid `min..max` by `step`, rounded to the step's decimals). Exactly `1 + 2 × count`
    draws; `excludedKinds` are removed from the pool first. `src/data/itemOptions.rules.ts:33-75`
82. Enhance (server): item must exist, not be run-locked, be enhanceable (else 409
    `ITEM_NOT_ENHANCEABLE` "Jewelry can't be enhanced."), have no stone options (else
    `ITEM_ALREADY_ENHANCED`), and the player must own an Enhancement Stone (`NOT_ENOUGH_STONES`);
    options roll from the secure roll source excluding the drop options' kinds; one stone spent;
    the rolls are recorded in the ledger. `server/src/player/actions.service.ts:439-482`
83. Reset (Purity Stone, server): same checks but needs existing stone options (`ITEM_NOT_ENHANCED`)
    and a Purity Stone (`NOT_ENOUGH_PURITY_STONES`); clears the stone options only (drop options
    stay). `server/src/player/actions.service.ts:486-520`

### L. Upgrades and dismantle

84. One attempt from level L uses row `UPGRADE_STEPS[L]` (target L+1); none at L ≥ 15 or for a
    non-integer / negative level. `src/data/upgrade.config.ts:121-126`
85. Attempt: success when `successRoll < successChance` → level + 1; else, when the row's
    `levelDropChance > 0` and `dropRoll < levelDropChance` → level − 1; the cost (gold, diamonds,
    scrolls of the item's rank) is spent either way and the diamonds are added to
    `investedDiamonds`. `src/data/upgrade.rules.ts:34-65`
86. Server upgrade: `ITEM_NOT_FOUND`, `ITEM_IN_RUN`, `MAX_LEVEL`, then `NOT_ENOUGH_GOLD`,
    `NOT_ENOUGH_DIAMONDS`, `NOT_ENOUGH_SCROLLS` (only the item's rank counts), all before any roll;
    then two secure rolls (success first, level-drop second) are always drawn and recorded. The
    scroll refusal text is "`You need N <Rank> scroll(s).`" (singular for 1).
    `server/src/player/actions.service.ts:322-398`, `server/src/player-core/material-messages.ts:5-13`
87. The client only previews (cost, chances, what is missing as text) and waits for the server.
    `src/composables/useUpgrade.ts:130-183`
88. Dismantle: gold = rarity base + `round(25 × 1.4^max(0, level))`, diamonds = `floor(invested × 0.75)`;
    never scrolls or stones; the item row is deleted (which also unequips it). `src/data/upgrade.config.ts:128-150`, `server/src/player/actions.service.ts:400-433`

### M. Materials

89. Six materials in display order: Low, Medium, High, Highest scroll, Enhancement Stone, Purity
    Stone. Scroll rank by item rarity: common/uncommon → low, rare → medium, epic → high,
    legendary → highest. `src/data/materials.config.ts:27-91`
90. Inventory tiles: per material in display order, full stacks of 5 then one partial stack; key
    `${id}#${position}`. `src/data/materials.rules.ts:15-39`
91. `addMaterials` sums two count sets and drops keys that end at 0; `scrollRankLabel` capitalises the
    rank ("" for stones); `scrollRankRarity` maps Low→common, Medium→rare, High→epic,
    Highest→legendary (used for colours). `src/data/materials.rules.ts:42-69`
92. The server applies material deltas in `MATERIAL_IDS` order; a balance below 0 refuses the whole
    ledger entry. `server/src/player-core/ledger.service.ts:151-180`
  **Changed by 037:** a chest opening records nothing; each chest piece pickup does (one claim per piece).

### N. Dev hooks and loot showcase

93. `cmd:debug-spawn-loot` (DEV builds; ignored before start, after the end and while paused) at
    hero + (dx, dy): `chest` → dev boss chest; `gear` with an item → a `debug` drop (no claim,
    counter untouched; pickup sends `debugItems`); `gear` without item → the run's next real gear
    drop exactly there; `stone`/`purity`/`scroll` → the next real drop of that kind; `material` →
    a display-only drop (`display`, index 0; **Changed by 037:** no longer `chestSpill`). `src/game/util/spawnDebugGearDrop.ts:12-45`, `src/game/scenes/RunScene.ts:1002-1022`, `src/game/systems/GearDropSystem.ts:473-562`
94. A picked-up debug item is granted by `POST /dev/runs/:runId/claim-debug-item` with only `baseId` and
    `rarity` (level 0, no options), fire-and-forget. `src/game/systems/GearDropSystem.ts:788-791`, `server/src/dev/dev.service.ts:156-180`
95. Loot showcase (DevControls button): 11 drops on a 140 px ring around the hero, evenly spaced from
    angle 0: a `plate_helm` debug gear drop at each of the 5 rarities, then Enhancement Stone,
    Purity Stone and the 4 scroll ranks as display-only material drops. `src/data/lootShowcase.rules.ts:5-45`, `src/components/game/DevControls.tsx:118-137`

## Formulas and constants

### Rarity
- Stat multipliers: common 1.0, uncommon 1.25, rare 1.6, epic 2.1, legendary 2.85 (`src/data/rarity.config.ts:9-15`).
- Created item stat = `round(base × multiplier × 100) / 100`.

### Gear rarity odds (`src/data/gearRarity.config.ts`)
- Bands: uncommon stages 1-14, rare 15-29, epic 30-50 (`first`, `last`).
- `progress = min(1, (s − band.first) / (band.last − band.first))` (no lower clamp).
- Newest-tier share `= 0.1 + (0.6 − 0.1) × progress + bonus[source]`, bonus kill 0, mini 0.15, boss 0.3.
- Newest odds `= share × remainder`; older tiers (nearest first) get `(1 − share) × remainder × 0.5^rank / Σ 0.5^rank`.
- Boss early tier: rare on stages 10-14, epic on 25-29: `0.02 + 0.02 × (s − first)` (2% to 10%).
- Legendary (chests only): entry stage 41, last 50; mini `0.0005 → 0.002`, boss `0.005 → 0.02`, linear, held above 50; `remainder = 1 − legendary`.
- Sample values (computed from the code): stage 1 kill common 0.9 / uncommon 0.1; boss common 0.6 / uncommon 0.4. Stage 50 boss: common 0.014, uncommon 0.028, rare 0.056, epic 0.882, legendary 0.02.

### Drop level (`src/data/gearRarity.config.ts:60-63`)
- Upgrade chance: kill 0.3, mini 0.5, boss 0.8.
- Weights +1..+5: 16, 8, 4, 2, 1 (total 31). `position = ((draw − (1 − c)) / c) × 31`.

### Kill gear (`src/data/loot.rules.ts`)
- `GEAR_DROP_CHANCE_REGULAR = 0.01`; splitter copy × 1/3; splitter, elite, boss: no roll.
- Hard: `0.01 × hardGearChanceFactor(s)`, `factor = (1.5 × (Nk_normal × 0.01 + Nc_normal) − Nc_hard) / (Nk_hard × 0.01)` where `Nk` = scheduled stream + event kills of a full run, `Nc` = Σ expected chest gear (`1 + E × (1 − q_total)`) over mini chests (at mini-boss start) and boss chests (at boss times). Memoized. Computed values: stage 1 0.757762, stage 10 0.703808, stage 50 0.662462 (hard's per-kill chance is below normal's).
- `HARD_GEAR_RUN_MULTIPLIER = 1.5`.

### Chests (`src/data/loot.config.ts:26-40`, `src/data/loot.rules.ts`)
- Drop-count odds (1/2/3): mini 0.7 / 0.22 / 0.08; boss 1: 0.5 / 0.35 / 0.15; boss 2: 0.3 / 0.45 / 0.25; boss 3 (and above): 0.15 / 0.45 / 0.4.
- Expected extra slots `p2 + 2 × p3`: mini 0.38; boss 0.65, 0.95, 1.25.
- `BOSS_CHEST_TIER_STEP = 10` → tier 10/20/30. Boss gold `round((20 + tier × 8 + u × 20) × 3)` → boss 1: 300..360, boss 2: 540..600, boss 3: 780..840. Boss diamonds `max(1, floor(tier × 0.5 + u × 3))` → 5..7, 10..12, 15..17.
- Mini gold `round((5 + u × 10) × goldTimeScale(s, t) × 2)`; mini diamond chance 0.25 (one diamond).
- Drop options: chance 0.03 per chest gear piece on an enhanceable slot (`DROP_OPTION_CHANCE`).
- Gold bonus on chest gold applied after the roll: `round(gold × (1 + goldBonus))`.

### Material model (`src/data/materialDrops.config.ts`)
- Per-minute stage-1 budget: scroll 0.03226, stone 0.009855, purity 0.001971.
- `PURITY_CHANCE_DIVISOR = 5` (declared; see Oddities).
- Curve gain 15, levelling 38.75: `curve(s) = 1 + 15 × (1 − e^(−(max(1,s)−1)/38.75))` (stage 5 ≈ 2.4712, 20 ≈ 6.8136, 50 ≈ 11.7644).
- Budget `= perMinute × curve × (stageLengthMs / 60000) × (1.5 hard)`; every stage is 900000 ms today, so stage 1 normal: scroll 0.4839, stone 0.147825, purity 0.029565 per full run.
- Archetype weights: grunt 1, runner 1, brute 3, swarmer 0.25, shaman 3, bomber 3, shieldbearer 3, splitter 3, splitterCopy 1.
- Slot weights: mini 1200, boss 1500 (in grunt kills).
- `MATERIAL_TIME_RISE = 1.02 ^ 9` (≈ 1.19509), applied as `rise ^ stageFraction(t)`.
- `stageFraction(s, t) = min(1, max(0, t / stageLengthMs(s)))` (`src/data/enemies.config.ts:255-256`); `goldTimeScale(s, t) = TIME_GOLD_RISE ^ stageFraction(s, t)` with `TIME_GOLD_RISE = 1.08 ^ 9` (`src/data/enemies.config.ts:248,259-260`; 03-enemies owns them), used by kill gold and mini chest gold. (added in verification)
- Scroll rank odds stage 1: low 0.85, medium 0.11, high 0.035, highest 0.005; limit: 0.4 / 0.3 / 0.2 / 0.1; levelling 20.
- Material factor: full stages 2, step 0.75, floor 0.1.
- Sample chest slot chances (computed): stage 1 mini at 0 ms: scroll 0.042806, stone 0.013077, purity 0.002615; stage 1 boss 1: scroll 0.056782, stone 0.017346, purity 0.003469. Sample kill scales stage 1 normal f=1: scroll ≈ 3.56714e-5, stone ≈ 1.08971e-5, purity ≈ 2.17943e-6 per unit weight.

### Ground loot (`src/data/loot.config.ts`, `src/data/groundLoot.config.ts`)
- Magnet speed 320 px/s; collect radius 18 px; base hero pickup radius 80 px (`src/types/character.ts:32`).
- Spill distance 40..80 px; flight 350 ms `Quad.Out`; rest after landing 1000 ms (game time).
- Victory pull target 900 ms; victory cap 2500 ms.
- Display: longest side 28 px; atlas cell 56 px → scale 0.5. Depth 4 (chests 5).
- Glow: outer strength 4, inner strength 0, scale 4, knockout false, quality 6, distance 4, padding override null; initial colour 0xffffff.
- Cull margin 32 px; click radius 18 px; tooltip label offset 22 px (used by the Vue label); tooltip move epsilon 0.5 px.
- Scatter ±12 px; bob −5 px / 900 ms; collect flash ×1.8 / 220 ms.
- Aura colours (`src/styles/tokens.ts:42-91`): uncommon #6ea74a, rare #5b92c4, epic #a876d8, legendary #e8a23a, common none (label #b5a992); scrolls by rank rarity (Low none); Enhancement Stone #7dd3fc; Purity Stone #c4b5fd.
- Chest texture 32 × 28 px procedural; mini chest scale 0.6; pop-in 0.15 → rest scale, 340 ms `Back.Out`; open ×1.6 + alpha 0, 380 ms `Cubic.Out`. Pool 20 chests.
- Showcase ring radius 140 px; base `plate_helm`.

### Item options (`src/data/itemOptions.config.ts:21-98`)
| kind | group | min | max | step | cap |
|---|---|---|---|---|---|
| atkPct | stat | 4 | 10 | 1 | 30 |
| hpPct | stat | 4 | 10 | 1 | 30 |
| defPct | stat | 4 | 10 | 1 | 30 |
| attackSpeedPct | stat | 2 | 6 | 1 | 20 |
| moveSpeedPct | stat | 2 | 5 | 1 | 15 |
| pickupRadiusPct | stat | 5 | 15 | 1 | 40 |
| critChance | effect | 1 | 3 | 1 | 10 (points) |
| critDmg | effect | 5 | 15 | 1 | 50 (points) |
| lifesteal | effect | 0.5 | 1.5 | 0.1 | 5 (%) |
| freezeChance | effect | 2 | 5 | 1 | 15 (%) |
| goldBonus | effect | 5 | 15 | 1 | 40 (%) |
| skillCooldown | effect | 3 | 8 | 1 | 25 (%) |
- The table order is the kind-draw order (load-bearing). Option count odds 0.65 / 0.27 / 0.08. Freeze lasts 1500 ms (bosses immune, 02-hero-combat).
- Lines: `+7% Attack`, `+N Crit chance`, `Lifesteal N%`, `N% chance to freeze on hit`, `+N% gold`, `−N% skill cooldown` (U+2212 minus) etc. (`src/data/itemOptions.config.ts:114-131`).

### Item level and upgrades
- `LEVEL_SCALE_PER_LEVEL = 0.1` → +15 is ×2.5.
- Upgrade table (`src/data/upgrade.config.ts:18-118`), target: success / gold / diamonds / scrolls / level-drop:
  +1 1 / 70 / 0 / 1 / 0; +2 1 / 100 / 0 / 1 / 0; +3 1 / 180 / 0 / 1 / 0; +4 0.9 / 280 / 0 / 1 / 0;
  +5 0.8 / 420 / 0 / 1 / 0; +6 0.7 / 560 / 2 / 2 / 0; +7 0.6 / 700 / 4 / 2 / 0; +8 0.55 / 910 / 6 / 2 / 0.15;
  +9 0.5 / 1120 / 8 / 2 / 0.2; +10 0.45 / 1400 / 11 / 2 / 0.25; +11 0.4 / 1750 / 14 / 3 / 0.3;
  +12 0.35 / 2100 / 18 / 3 / 0.35; +13 0.3 / 2450 / 21 / 3 / 0.4; +14 0.25 / 2800 / 28 / 3 / 0.45;
  +15 0.2 / 3500 / 35 / 3 / 0.5.
- Server rolls: `randomInt(0, 1000000) / 1000000` (crypto), so a roll is a multiple of 1e-6 in [0, 0.999999] (`server/src/player/roll-source.ts:8-11`).
- Dismantle gold by rarity: common 25, uncommon 60, rare 150, epic 400, legendary 1000; level bonus `round(25 × 1.4^level)` (+0 → 25, +15 → 3889); diamond refund ratio 0.75 (floor).

### Materials
- Stack size 5 per tile. Scrolls per attempt: 1 at +1..+5, 2 at +6..+10, 3 at +11..+15.

### Item power (lobby sort, 07-meta-ui)
- `Σ |baseStats| × (1 + level × 0.1)` (`src/composables/useInventory.ts:24-27`).

### Claim limits (`src/data/runLimits.ts:36-38,137-140`)
- `dropLimit(kills, p) = kills × p + 4 × sqrt(kills × p × (1 − p)) + 3`.

## Data

- **`src/data/items.catalog.ts` — `ITEM_CATALOG`**: 21 `ItemBase` entries `{ baseId, displayName,
  slot, baseStats: Partial<StatBlock>, weaponType? (weapons), theme? (armor-like) }`. 3 per slot:
  weapon (sword/bow/staff), armor (leather/plate/cloth), helmet, gloves, boots (plate/leather/cloth
  each), amulet ×3, ring ×3. Stat keys used: atk, hp, def, moveSpeed (px/s), attackSpeed,
  critChance (fraction), critDmg (fraction), pickupRadius (px). **Key order is load-bearing** (the
  base draw indexes `Object.keys`): `dex_sword, dex_bow, dex_staff, dex_vest, dex_amulet, dex_ring,
  plate_cuirass, cloth_robe, plate_helm, leather_cap, cloth_hood, plate_gauntlets,
  leather_gloves, cloth_wraps, plate_greaves, leather_boots, cloth_sandals, vitality_amulet,
  fury_amulet, might_ring, reach_ring`. Also `GEAR_THEME_HERO`, `WEAPON_TYPE_HERO`,
  `HERO_GEAR_THEME` (balance model only), `CLASS_SLOTS`.
- **`src/data/itemOptions.config.ts` — `ITEM_OPTIONS`**: 12 rows (table above); order is the kind
  draw order.
- **`src/data/upgrade.config.ts` — `UPGRADE_STEPS`**: 15 rows `{targetLevel 1..15, successChance,
  gold, diamonds, scrolls, levelDropChance}` (table above).
- **`src/data/materials.config.ts` — `MATERIALS`**: 6 rows `{id, kind: scroll|stone, rank?, name,
  description, uses, sources}`; order = display order and `MATERIAL_IDS` order (ledger order).
- **`src/data/gearRarity.config.ts`**, **`src/data/loot.config.ts`**,
  **`src/data/materialDrops.config.ts`**, **`src/data/groundLoot.config.ts`**,
  **`src/data/rarity.config.ts`**: scalar constants listed under Formulas.
- **Loot atlas** `src/assets/items/loot-atlas.webp` + `.json`: 512 × 512, 52 frames named by
  `ITEM_ART_KEYS` (36 armor-like look-slot pictures, 3 weapons, 6 jewelry, 6 materials,
  `fallback`), loaded as texture `item_loot` (`src/game/scenes/RunScene.ts:342-344`).
- **Persisted shapes** (`src/types/save.ts:23-165,204-218`): `GearLootSnapshot {type:"gear", item, x, y,
  dropKind, dropIndex, stageTimeMs}`, `StoneLootSnapshot {type:"stone", material:
  "enhancementStone"|"purityStone", dropIndex, stageTimeMs, x, y}`, `ScrollLootSnapshot`,
  `SpilledMaterialLootSnapshot {material, chestIndex, stageTimeMs, x, y}`, `ChestLootSnapshot
  {chestIndex, stageTimeMs, chestKind: boss|mini, x, y}`, `RunLootSnapshot {items, gold,
  diamonds, materials?}` plus the counters `nextGearDropIndex`, `nextStoneDropIndex?`,
  `nextPurityDropIndex?`, `nextScrollDropIndex?`, `nextChestIndex`, `nextMiniChestIndex` in
  `MidRunSnapshot` (09-state-persistence owns the snapshot as a whole).
- **Server rows**: `items` (`options` and `drop_options` jsonb arrays, default `[]`;
  `equipped_hero_id`; `source` gear_drop|chest|dev|starter|admin), `player_materials` (count per
  material), `run_claims` (`granted: {itemIds, gold, diamonds, materials}`), `runs.material_factor`
  (08-server-contract owns the schema).

## Inputs and outputs

**In (Phaser side)**
- `RunScene.onEnemyKilled` / `onBossKilled` → `GearDropSystem.tryDropFromEnemy`, `BossDirector.dropMiniChest` / `onBossKilled`.
- `cmd:start-run {stageId, difficulty, seed, materialFactor?, resumeSnapshot?}` → `buildRunRandomWiring` (streams `dropChance`, `stoneDrops`, `scrollDrops`; scales; restored counters).
- Loadout `effects` → `applyRunEffects` (gold bonus to kill gold and BossDirector chest gold).
- `cmd:debug-spawn-loot {kind, dx, dy, item?, material?}` (DEV).
- Pointer down (mouse) → ground tooltip.
- Arena obstacles returned → `resolveObstacles` on drops and chests.

**Out (Phaser side)**
- `run:loot-collected {claims: RunClaim[], items, gold, diamonds, materials?, snapshot, debugItems?}` — one per pickup, or victory force-credit. **Changed by 037:** not sent per chest opening; the payload also has `direct?: true` (credited without a ground pickup because the pool was full).
- `run:ground-tooltip-opened {art, x, y}`, `run:ground-tooltip-moved {x, y}` (one reused object), `run:ground-tooltip-closed {}`.
- `run:ended.rewards` and `run:ended.killGold`.
- Heartbeat snapshot `loot[]` entries and counters (through the iterators).

**Server calls (contract; 08-server-contract owns the endpoints)**

| What | Client | Server |
|---|---|---|
| Kill gear content | rolls for display (`rollGearDrop`, client item id) | re-rolls from seed on `gear` claim, creates the real item |
| Scroll rank | rolls at spawn for the picture | re-rolls on `scroll` claim and grants |
| Stones | spawn the picture | `stone`/`purity` claim grants 1 |
| Chest contents | rolls, spills gear, shows materials | `chest`/`miniChest` claim grants all gear, gold (+gold bonus), diamonds, materials |
| Drop chance / limits | rolls chance per kill | checks only index < limit (no per-kill check) |
| Material factor | received at run start | decided at start, stored on run |
| Kill gold | sums per kill | caps at end, grants |
| Equip/unequip | optimistic, class-lock pre-check | decides (class lock, run lock) |
| Upgrade / dismantle | preview only | decides (crypto rolls), charges, refunds |
| Enhance / reset | pre-checks only | decides (crypto rolls), charges |
| Stats / run effects | computes for lobby | computes at run start into the stored loadout |
| Set bonus | none | none (removed in 031) |

## Timings and order

1. **Per frame (main loop)**: … XP gems → `gearDrops.update` → skill chests → ground tooltip
   check → `bossDir.update` (boss tracking, then chest proximity) → arena constrain → stage director … , all on the
   scaled `effectiveDelta` (debug speed × blink slow-motion). `src/game/scenes/RunScene.ts:1209-1210,1238-1245`
2. **Per kill**: kill gold → XP gem → gear chance draw (+gear roll and gear spawn on a hit) → stone
   draw → purity draw → scroll draw → spawn stone, purity, scroll (in that order) → mini chest if
   elite → `run:enemy-killed`. `src/game/systems/GearDropSystem.ts:281-318`
3. **Chest**: boss death → chest at death time (pop-in 340 ms) → hero in pickup radius → open
   tween 380 ms → roll → release chest → spill gear pieces (350 ms flight, 1000 ms rest) → spill
   material units → one report (ledger then snapshot then emit). The snapshot is taken after the
   chest's release and after the spills, so it holds the spills and not the chest.
4. **Pickup**: grounded (rest over) → inside radius → pulled (320 px/s) → ≤ 18 px → state
   `collected` → report (ledger, snapshot, emit) → 220 ms flash → release.
5. **Victory**: final boss killed → stop stage, clear combat → collector begin (gems cleared,
   chests opening, drops pulled) → each frame check empty → or at 2500 ms finish chests then
   force-credit drops → `endRun(true)` → tooltip closed → `run:ended`.
6. **Resume**: ledger seeded from `collectedLoot` before systems are built; counters from the
   snapshot; `hydrateRunLoot` after the hero is placed; stones/scrolls restored with index only.
7. **Lobby actions**: each runs in one transaction with the account row locked; refusals happen
   before any roll, so only paid attempts draw rolls.

## Edge cases

- Pool full (60 drops): **Changed by 037:** a kill rolls all four draws and takes every index before placing or crediting; a drop the pool refuses (gear, stone, Purity Stone, scroll, or a chest piece) is credited at once, with its claim at its in-order index and `direct: true`, and the HUD shows a pickup line (06). Nothing is lost. The DEV hooks `spawnNextRegularDropAt`, `spawnNextStoneDropAt` and `spawnNextScrollDropAt` advance their counter first and credit directly on a full ground.
  Before 037: a kill's gear drop was lost after its index advanced (never claimed); stone and scroll indices also advanced. A chest's gear piece went into the report's `items`; a chest material was not shown (still granted).
- Chest pool full (20): unchanged by 037 (user decision 2026-11-17: a run has at most 3 boss chests and about 10 to 14 mini-boss chests, so 20 unopened chests cannot happen). A new chest is silently not dropped, but the boss/mini counter is not
  advanced either (counter increments inside `spawn` args after acquire). `src/game/systems/BossDirector.ts:154-164,487-499`
- A boss index above 3 (dev chest): drop-count row and boss time clamp to boss 3, but gold and
  diamonds use the unclamped tier (boss 4 → tier 40). `src/data/loot.rules.ts:80-81,227-236`
- Stage above 50: rarity uses the last band at full progress, legendary held at its stage-50 value.
- A chest gear piece on a jewelry slot never gets drop options (the 0.03 draw is still made).
- In a chest, a material factor below 1 only cuts material slots to empty (on kills it scales the
  chances, behaviour 28); it never turns them into gear
  and never shifts later draws (the rank draw is always made).
- A pulled drop that is culled is shown again while flying in. A resting chest spill can be culled.
- The last rest frame: the rest is decremented after the `isResting` check, so the pull starts the
  frame after the rest reaches 0.
- A drop already `collected` is never collected twice (`collectDrop` guard).
- `collectAllNow` releases a spilled material without reporting; a drop with neither item nor
  material is skipped (not released).
- Resume of a snapshot saved before features 011/012: missing stone/scroll counters start at 0;
  old ledger stone fields are folded into materials.
- Claim of an ended run is accepted for 24 h after its end (offline loot sent later).
- A repeat claim answers what the first grant gave, minus items dismantled since.
- Unequip never checks the class lock or the run lock; a wrong-class legacy item stays worn and is
  still shown in the picker.
- Enhance of an item with drop options never rolls a kind the drop options have.

## Oddities

1. **Chest gear is granted twice in different forms.** The server grants every chest gear piece
   on the chest claim (when the chest opens); the client only records a spilled piece in the
   ledger (pause overlay, resume dialog) when it is picked up. If the hero dies before picking it
   up, the item is still owned, but the in-run lists never showed it. `server/src/runs/claims.service.ts:263-270`, `src/game/systems/BossDirector.ts:447-460`
   **Changed by 037 (decision #8):** fixed. Chest loot is owned only once picked up, piece by piece; the in-run lists and the server agree. Unpicked chest loot at a death or surrender is not owned.
2. **Client item copies have throw-away ids.** Kill and chest items are created with `nanoid(10)`
   ids that never match the server's UUIDs; only the server's items enter the inventory. The
   `items`, `gold`, `diamonds` and `materials` fields of `run:loot-collected`, and the whole
   `run:ended.rewards` object, are not read by Vue at all. `src/composables/useRunSync.ts:589-608`, `src/game/util/buildRunRewards.ts:8-16`
3. **Debug items lose their level.** `toDebugItem` sends only `baseId` and `rarity`; the dev
   endpoint creates the item at level 0. The loot showcase's five `plate_helm` drops, when picked up
   in a dev run, create real items; the showcase materials grant nothing. `src/game/systems/GearDropSystem.ts:788-791`, `server/src/dev/dev.service.ts:169`
4. **Restored drops move.** Every restore goes through `spawnDrop`, which adds a new ±12 px
   scatter, so each resume shifts saved drops slightly. `src/game/systems/GearDropSystem.ts:464-466,751-753`
    **Changed by 038:** a restore keeps the exact saved position; only the ±12 px scatter is skipped. The push out of rocks stays and does not move an already pushed point.
5. **`PURITY_CHANCE_DIVISOR = 5` is unused** in code: the purity budget is a hard-coded
   0.001971 (one fifth of the stone budget). `src/data/materialDrops.config.ts:21-28`
6. **Dead or test-only exports**: `isItemMaxLevel`, `isValidItem` (`src/types/item.ts:112-115`),
   `rarityIndex` (`src/data/rarity.config.ts:17`), `CatalogItemId` (`src/data/items.catalog.ts:171`),
   `expectedRunMaterials` (tests only), `GearDropSystem.materialOf` is a one-line wrapper.
7. **Hard drops less gear per kill than normal** (factor 0.659877 (stage 40) to 0.757762 (stage 1) on stages 1-50) because hard has
   more kills and more chests; the comment calls it a factor "in (0, 1)". Intended by the formula,
   surprising to players. `src/data/loot.rules.ts:111-137`
8. **Hero XP replay factor reuses the material factor constants** (`MATERIAL_FACTOR_FLOOR`,
   `MATERIAL_FACTOR_STEP`, `MATERIAL_FACTOR_FULL_STAGES`): tuning materials would change hero XP.
   `src/data/heroes.config.ts:171-179`
9. **Mixed material naming**: the stone snapshot stores `enhancementStone` / `purityStone`
   (camelCase) while everything else uses `enhancement_stone` / `purity_stone`. `src/types/save.ts:45`, `src/game/systems/GearDropSystem.ts:368`
10. **Kill-drop base is classless**: 3 of 21 bases are weapons and only 1 fits the current hero;
    5 of the 15 class pieces fit a given hero. No hero bias exists in the roll. `src/data/loot.rules.ts:68`
11. **Dismantle level bonus applies at +0**: `round(25 × 1.4^0) = 25`, so a common +0 item gives
    50 gold, not 25. `src/data/upgrade.config.ts:140-141`
12. **Dev boss chests shift real chest indices**: a dev chest takes the next boss index, so the
    next real boss chest is rolled as a later boss's chest. `src/game/systems/BossDirector.ts:344-358`
13. **Comment vs code**: `LOOT_DISPLAY_PX` says "longest side", but the drop is scaled uniformly by
    28/56 = 0.5, so the displayed size is half of whatever the atlas frame is. (Verification: every
    frame of the current atlas has its longest source side at 56 px, trimmed frames keep a 56 × 56
    source size, so the comment holds today; it only breaks if the art build changes.)
    `src/data/groundLoot.config.ts:3-7`, `src/game/entities/GearDrop.ts:78`
14. **Duplicated constants**: the XP gem magnet (320 px/s) and collect radius (18 px) are separate
    literals in `src/game/systems/XpSystem.ts:12-19`, equal to `LOOT_MAGNET_SPEED` /
    `LOOT_COLLECT_RADIUS` by convention only.
15. **The enhance refusal text says "Jewelry can't be enhanced."** for any non-class slot. (Verification:
    the non-class slots are exactly amulet and ring, so the text is right for enhance; the odd part
    is that the Purity Stone reset refuses with the same `ITEM_NOT_ENHANCEABLE` "Jewelry can't be
    enhanced." text at line 497.) `server/src/player/actions.service.ts:450,497`
16. **Upgrade cost at the cap**: `applyUpgradeRoll` throws at level 15 (callers check first).
17. **Chest material slot chances do not depend on difficulty**, while the kill chances do; hard's
    1.5× material budget is made up by its kill chances after subtracting what its own chests
    give (on stages 9+ hard's per-weight kill scale even ends up below normal's because hard has
    more kills). `src/data/materialDrops.rules.ts:204-233,265-278`
18. **Set bonuses were removed** (feature 031); tests still mention them only as "no set bonus"
    regressions. Nothing in the code computes one.
19. **Model time vs real time for mini chests**: the budget fit and the hard gear factor evaluate a
    mini chest at the mini-boss's start time, but a real mini chest rolls at the mini-boss's death
    time, so its time rise (materials) and `goldTimeScale` (gold) are slightly higher than modelled.
    `src/data/materialDrops.rules.ts:169-172`, `src/game/scenes/RunScene.ts:1676-1679`
20. **Stale comments**: the `run:loot-collected` doc still says "one claim for a gear or elite
    drop" (elites no longer drop gear; they drop a mini chest), and the GearDropSystem header names
    `useGameplaySync` (the handler is in `useRunSync`). `src/types/events.ts:163-176`, `src/game/systems/GearDropSystem.ts:112-116`
21. **Victory pull is not a guaranteed arrival**: the speed is fixed from the distance when the drop
    enters the pull; if the hero walks away, the drop arrives later than 900 ms (the 2500 ms cap
    still credits it). `src/game/systems/GearDropSystem.ts:685-688`
22. **Pulled drops can be shoved by obstacles**: `resolveObstacles` moves pulled and victory-pulled
    drops too (only spilling and collected ones are skipped). `src/game/systems/GearDropSystem.ts:634-646`

## Files covered

- src/data/gearRarity.config.ts
- src/data/gearRarity.rules.ts
- src/data/groundLoot.config.ts
- src/data/itemFactory.ts
- src/data/itemOptions.config.ts
- src/data/itemOptions.rules.ts
- src/data/items.catalog.ts
- src/data/loot.config.ts
- src/data/loot.rules.ts
- src/data/lootShowcase.rules.ts
- src/data/materialDrops.config.ts
- src/data/materialDrops.rules.ts
- src/data/materials.config.ts
- src/data/materials.rules.ts
- src/data/rarity.config.ts
- src/data/rewards.rules.ts
- src/data/equipment.rules.ts
- src/data/upgrade.config.ts
- src/data/upgrade.rules.ts
- src/data/characterStats.rules.ts
- src/data/runLimits.ts
- src/game/entities/Chest.ts
- src/game/entities/GearDrop.ts
- src/game/systems/GearDropSystem.ts
- src/game/systems/RunLootLedger.ts
- src/game/systems/BossDirector.ts
- src/game/systems/VictoryCollector.ts
- src/game/systems/GroundTooltipSystem.ts
- src/game/util/buildRunRewards.ts
- src/game/util/createLootCollectedHandler.ts
- src/game/util/groundPick.ts
- src/game/util/spawnDebugGearDrop.ts
- src/game/util/hydrateRunLoot.ts
- src/game/util/buildRunRandomWiring.ts
- src/itemArt/aura.ts
- src/itemArt/art.ts
- src/types/item.ts
- src/types/material.ts
- src/types/currency.ts
- src/types/itemArt.ts
- src/composables/useUpgrade.ts
- src/composables/useEquipWithTransfer.ts
- src/components/meta/gearThemeLine.ts
- server/src/runs/claims.service.ts
- server/src/runs/loadout-effects.ts
- server/src/player/actions.service.ts
- server/src/player/roll-source.ts
- server/src/player-core/material-messages.ts
