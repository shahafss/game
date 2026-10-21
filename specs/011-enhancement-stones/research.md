# Research: Enhancement Stones and the Blacksmith Redesign (feature 011)

The spec has no open NEEDS CLARIFICATION. Each entry records a design decision taken from the code as it stands after 010 (`dev` at 541b65e). The words follow FR-017: **upgrade** = +level, **enhance/enhancement** = stones and options.

## R1. Option table as shared data

- **Decision**: a new pure file `src/data/itemOptions.config.ts` holds exactly the FR-004 table: `ITEM_OPTIONS`, one row per kind, `{ kind, group: "stat" | "effect", min, max, step, cap, label }`. Values are in the units the player reads: percent for the six stat options, lifesteal, freeze, more gold and skill cooldown; points for crit chance and crit damage. `step` is 1, except lifesteal at 0.1. `OPTION_COUNT_CHANCES = [0.65, 0.27, 0.08]` (1, 2, 3 options). `ENHANCEABLE_SLOTS` is the 5 slots weapon, armor, helmet, gloves and boots, reused from `CLASS_SET_SLOTS` (the same 5).
  - Kinds: `atkPct`, `hpPct`, `defPct`, `attackSpeedPct`, `moveSpeedPct`, `pickupRadiusPct`, `critChance`, `critDmg`, `lifesteal`, `freezeChance`, `goldBonus`, `skillCooldown`.
- **Rationale**: one table drives the anvil's odds and range list (FR-014), the server's roll (FR-006) and the stats (FR-011). A unit test compares it to the spec row by row (SC-001).
- **Alternatives**: values stored as fractions (0.07) were rejected because the ranges and the 0.1% lifesteal step are written in percent, and fractions drift in float math (0.1 + 0.2).

## R2. The roll

- **Decision**: `rollItemOptions(rng)` in `src/data/itemOptions.rules.ts`. Draw order: one draw for the count (65/27/8), then for each option one draw for the kind (uniform over the kinds not taken yet, so no duplicates) and one draw for the value (uniform over the `(max − min) / step + 1` grid points, rounded to the step's decimals). It draws exactly `1 + 2 × count` numbers. The server passes its crypto `ROLL_SOURCE` as `rng` and records every draw in the ledger details. `isEnhanceable(item)` is true for the 5 slots, and `hasOptions(item)` for an item with at least one option.
- **Rationale**: all equal weights (Clarifications Q1). Drawing the kind from the remaining kinds keeps the 12 equal (each kind appears with the same chance) and needs no re-draw loop.
- **Alternatives**: re-drawing on a duplicate gives the same distribution with an unbounded draw count.

## R3. Stats and effects: one calculation for the Character screen, the run and the server

- **Decision**:
  - `computeItemOptionTotals(inventory, equipped)` sums the options of the equipped items per kind and caps each kind at its `cap` (FR-004, FR-011). Options count on any equipped item, whatever its class. They don't count toward the class set or the aura.
  - `computeCharacterStats` applies them **last**, after base, archetype, level, gear (with the class set) and the passive tree: `atk`, `hp`, `def`, `attackSpeed`, `moveSpeed` and `pickupRadius` are multiplied by `1 + pct / 100`; `critChance += points / 100` and `critDmg += points / 100` (the stats store crit as fractions: 0.05 and 1.5). Each stat an option changes is rounded to 2 decimals like `scaleItemStats`; stats no option touches are left as they are, so a hero without options gets exactly today's numbers. A `StatsContext.ignoreItemOptions` flag lets the breakdown compute the total without options.
  - The spec says options are a percentage of the hero's total stat "after gear, levels and the class set". The passive tree is applied before the options too, so the percentage covers every permanent source and there is one final step. This is the simplest reading that keeps one order everywhere.
  - `computeRunEffects(totals)` returns `RunEffects = { lifesteal, freezeChance, goldBonus, skillCooldownReduction }` as fractions (0.008 = 0.8%). `HeroLoadout` gains `effects: RunEffects`. On the client, `GameStateSnapshot` gains `effects` (computed in `useGameState.toSnapshot`) and `useGameplaySync` forwards it in `cmd:sync-loadout`; that is the loadout Phaser runs on (`RunScene.readLoadout`). The server fills it in `RunsService.snapshotLoadout`. Both use the same pure functions. Rows of `runs.loadout` written before 011 have no `effects`; every server reader uses `loadout.effects ?? NO_RUN_EFFECTS`.
  - The Character screen's breakdown gains a `fromOptions` column: `buildBreakdown`'s three existing calls pass `ignoreItemOptions: true` (so `fromGear`, `fromLevel` and `fromPassiveTree` are unchanged), and a fourth call gives the total with options; `fromOptions` is the difference, and the screen lists the effect totals (crit chance, crit damage, lifesteal, freeze, more gold, skill cooldown) under the stats.
- **Rationale**: SC-003 needs the three places to agree, and today they already call one function (`useGameState.toSnapshot`, `useCharacterStats`, `RunsService.snapshotLoadout`). Putting options inside it, and effects next to it, keeps that.
- **Alternatives**: adding the effects to `CharacterStats` was rejected: `StatKey` and `applyStatBlock` drive item stats, passives and the stats panel, and an effect is not an item stat.

## R4. Effects in the run (Principle IX)

The rules are pure in `src/data/itemOptions.rules.ts`; Phaser only applies them.

- **Lifesteal**: `lifestealHeal(damageDealt, lifesteal)`. The one choke point for all hero damage is `applyDamage` on `Enemy` and `Boss` (projectiles, melee, lightning and the special skill all call it). Both get a hit listener at pool construction, `HitEffects` (a small system, `src/game/systems/HitEffects.ts`), which `applyDamage` calls with the damage actually dealt (`min(amount, hp before the hit)`) while the target is alive. `HitEffects` keeps the fractional heal and calls a new `Player.heal(amount)`, which never goes above `maxHp`. The HP event is emitted at most every 100 ms for heals, so a fast weapon doesn't spam the bridge. No allocation per hit (Principle V).
- **Freeze**: `rollFreeze(rng, freezeChance)`. On each hit on an `Enemy` (never a `Boss`, FR-012), when `freezeChance > 0`, one draw from a new seeded run stream `effects`. A freeze sets a countdown advanced in `Enemy.update` (like `hitFlashTimer`, so it holds while paused) to `max(remaining, 1500)`; the hit flash restores the icy tint while frozen. A frozen enemy has zero velocity, skips its attack state and deals no contact damage (the overlap callback in `RunScene` checks `enemy.isFrozen`), and shows an icy tint that clears when it thaws or dies. The freeze is not saved in a resume snapshot (it lasts 1.5 s).
- **Skill cooldown**: `effectiveSkillCooldownMs(baseMs, reduction) = round(baseMs × (1 − reduction))`. `SpecialSkillSystem` builds its `SkillCooldown` with it. The HUD already reads `cooldownMs` from the `run:special-cooldown` event.
- **More gold**: `goldForKill(goldValue, wave, goldBonus = 0)` multiplies before rounding, so a run without the option gives exactly today's numbers. Chest gold gets `applyGoldBonus(gold, goldBonus) = round(gold × (1 + goldBonus))` **after** `rollChestLoot`, on the server (the grant) and in `BossDirector` (the display), so the roll itself is unchanged (SC-007). Run-end rewards and dismantle refunds are not touched (spec Assumptions).
- **Rationale**: Principle IX asks for pure rules and seeded randomness. Every effect is a pure function plus one Phaser call site. The `effects` stream keeps freeze draws from shifting crit rolls in the `combat` stream.

## R5. Stone drop chances (FR-008, SC-002)

The shape in FR-008 ("about +4% per wave and 25% per stage") and the targets (0.05 per full stage-1 run, 0.5 per full stage-5 run) can't both hold. Later waves already have more and stronger enemies, so stage 5 has about 27× the weighted kills of stage 1 with +4%/+25%, not 10×. Measured with the real wave table (`buildWaveDefinition`, normal difficulty, every enemy of a full run killed, archetype weights as spawned):

| Growth per wave / per stage | Stage-5 / stage-1 ratio |
|---|---|
| +4% / +25% (FR-008 wording) | 26.6 |
| +4% / 0% | 10.9 |
| **+2% / +5% (chosen)** | **10.2** |
| +1% / +10% | 10.8 |

- **Decision**: the targets win, since they are the user's explicit grind answer (Clarifications Q3) and SC-002's measured test. The plan keeps the archetype multipliers 1/3/20/300 and uses **+2% per wave and +5% per stage**, which keeps both directions of FR-008 (later waves and later stages give a higher chance per kill) and hits both targets:
  - `stoneDropChance(archetype, wave, stageNumber) = STONE_BASE_CHANCE × ARCHETYPE_MULTIPLIER × 1.02^(wave−1) × 1.05^(stageNumber−1)`, with `STONE_BASE_CHANCE = 0.000046` (a grunt in wave 1 of stage 1: 0.0046%, above zero).
  - Purity Stone: `stoneDropChance / 5` (FR-007), its own draw.
  - Expected stones per full normal run: stage 1 **0.049**, stage 2 0.114, stage 3 0.198, stage 4 0.344, stage 5 **0.503**; Purity Stones 1/5 of that (stage 5: 0.10). A Monte Carlo check over 20,000 stage-5 runs: mean 0.50, at least one stone in 39.5% of runs (spec: about 40%).
  - **Hard** difficulty has 5× the enemies and 5 bosses per boss wave, so it gives about 5× the stones (stage 5: about 2.5 per run), like it already does for gear drops.
- **Accepted by the user at the Phase B gate (2026-10-21)**; FR-008 now states +2% per wave and +5% per stage.
- **Bosses**: the boss's 300× chance is the boss chest's draw (FR-008 "each boss chest has its own draw"; US3 AC3). Boss kills draw nothing else, so a boss never counts twice. A wave-10 chest on stage 1 has a 1.65% stone chance, a wave-30 chest on stage 5 2.98%.
- `stageNumber` is the stage's 1-based position in `STAGES` (`stageNumberOf(stageId)` in `stages.config.ts`).

## R6. Claim path for stones from enemies (FR-009)

- **Decision**: two new claim kinds, `stone` and `purity`, beside `gear`, `elite` and `chest`, through the same `POST /runs/:runId/claims`. Each kind has its own index counter (k-th stone of the run). A claim grants exactly one stone of its kind; the contents need no seed, so the server grants without a roll.
  - **Client**: on every non-boss kill, `GearDropSystem` (renamed in comments only; the class keeps its name) draws twice from a new seeded run stream `stoneDrops`: first the enhancement-stone draw, then the Purity draw, always both, so the stream's position depends only on the number of kills. A hit spawns a pooled ground drop with kind `stone` or `purity` and no item. It is pulled and collected like gear and reports the claim on pickup. Drop counters `nextStoneDropIndex` and `nextPurityDropIndex` join `getDropIndices()` and the resume snapshot.
  - **Server limit**: `maxStoneDrops(stageId, difficulty, upToWave)` and `maxPurityDrops(...)` in `runLimits.ts`. They use the same `dropLimit` formula as gear (mean + 4 standard deviations + 3), with an upper bound for the mean: every non-boss enemy of a wave counted at the wave's highest non-boss multiplier (so an elite wave counts every enemy as an elite). A claim with `index >= limit` is refused and flagged, like gear. Limits: stage 1 normal about 4.3, stage 5 normal about 8.2, stage 5 hard about 17. The flat +3 dominates, which is the point: honest runs are never refused, and a client can't claim dozens.
  - The existing rules still apply to the new kinds: the wave must be reachable in the time played, within the stage, and at most the survived waves of an ended run.
  - Grant: one `run_loot` ledger entry with `enhancementStonesDelta: 1` or `purityStonesDelta: 1`, details `{ kind, index, wave }`; `run_claims.granted` stores `{ itemIds: [], gold: 0, diamonds: 0, enhancementStones, purityStones }`. A repeat answers with the stored grant.
- **Rationale**: this is exactly the 007 pattern for gear (client draws the chance from a seeded stream, server checks index plausibility, grants once per (run, kind, index)), so it reuses the claim table, idempotency, review flags and resume.
- **Alternatives**: one `stone` kind with a material field was rejected: the primary key is (run, kind, index), and two counters in one kind would collide. Counting stones only at run end was rejected: a run that crashes would lose them, and US3 AC4 asks for a grant per picked-up stone.

## R7. Chest stones drawn last (FR-010, SC-007)

- **Decision**: `rollChestLoot(wave, isBoss, rng, stageNumber)` gains a fourth parameter and two results, `enhancementStones` and `purityStones` (0 or 1 each). For boss chests, after every existing draw (items, gold, diamonds, then the wave-20+ scroll draw), it draws the stone (`rng() < stoneDropChance("boss", wave, stageNumber)`) and then the Purity Stone (`rng() < that / 5`). Non-boss chests (no caller today) draw nothing new. Both callers (`ClaimsService.grant` and `BossDirector.grantChestRewards`) pass the run's stage number. A golden test, captured **before** the change, pins items, gold, diamonds and scrolls for a set of seeds and waves.
- **Rationale**: 010's R5 pattern; existing chests keep their loot for the same seed.

## R8. Storage: materials and options (migration 0003)

- **Decision**:
  - `player_states.enhancement_stones` and `player_states.purity_stones`: `integer NOT NULL DEFAULT 0`, check `>= 0`.
  - `ledger_entries.enhancement_stones_delta` and `ledger_entries.purity_stones_delta`: `integer NOT NULL DEFAULT 0`. The `item_change` check gains `enhanced` and `options_reset`; the `reason` check gains `enhance` and `reset_options`.
  - `items.options`: `jsonb NOT NULL DEFAULT '[]'`, an `ItemOption[]` (`{ kind, value }`). Existing items get `[]` (spec Assumptions: no options rolled for them).
  - `run_claims` kind check gains `stone` and `purity`. `RunClaimGrant` gains optional `enhancementStones` and `purityStones` (missing = 0 for rows written before 011).
  - `npm --prefix server run db:generate` writes `0003_*.sql`; `schema.spec.ts` and `test:pg` cover the new checks.
- **Client type**: `Item.options?: readonly ItemOption[]`. Absent or empty means not enhanced. `itemRowToDto` sets `options` only when the array is not empty (like `weaponType`), so existing fixtures and saves stay valid and old run snapshots resume.
- **Rationale**: stones are counted balances like rare scrolls (spec Assumptions; 010 R3), and the ledger's never-negative path covers them. Options belong to the item and move with it (FR-013), so they live on the item row.
- **Alternatives**: a generic materials table was rejected again: two more counters don't justify a layer (Principle VI). A separate `item_options` table was rejected: 0–3 small entries read and written with the item.

## R9. Server actions: enhance and reset

- **Decision**: two new player actions on `POST /player/actions`, inside the existing locked, idempotent transaction (rate limit, one-device rule and `requestId` repeat answer included, FR-022):
  - `{ type: "enhanceItem", itemId }`: refuses in this order, before any roll: `ITEM_NOT_FOUND`, `ITEM_IN_RUN`, `ITEM_NOT_ENHANCEABLE` (amulet or ring), `ITEM_ALREADY_ENHANCED` (FR-005), `NOT_ENOUGH_STONES`. Then `rollItemOptions(this.rollSource)`, one ledger entry (`reason: "enhance"`, `enhancementStonesDelta: -1`, `itemChange: "enhanced"`, details `{ options, rolls }`), and the item's `options` written. Result `{ kind: "enhance", options }`.
  - `{ type: "resetItemOptions", itemId }`: `ITEM_NOT_FOUND`, `ITEM_IN_RUN`, `ITEM_NOT_ENHANCEABLE`, `ITEM_NOT_ENHANCED`, `NOT_ENOUGH_PURITY_STONES`. One ledger entry (`reason: "reset_options"`, `purityStonesDelta: -1`, `itemChange: "options_reset"`, details `{ removed: options }`), options set to `[]`. Result `{ kind: "resetOptions" }`.
  - The ledger's `explainRefusal` gains `NOT_ENOUGH_STONES` and `NOT_ENOUGH_PURITY_STONES` as a backstop. All new codes join `ApiErrorCode` and `src/data/playerMessages.ts`.
  - **Upgrades keep options** (FR-013): `upgradeItem` writes only `level` and `investedDiamonds`, as today, so options are untouched by construction; a test pins it. **Equip** moves the row, options included.
- **Rationale**: same shape as `upgradeItem` (010 R2, R4): refuse before rolling, one ledger entry per action, server-only randomness (FR-006, Principle II).

## R10. Dismantle: no scroll, options lost (FR-019a, FR-013)

- **Decision**: `dismantle(item)` returns `{ gold, diamonds }` with today's formula. `DISMANTLE_RARE_SCROLL_CHANCE`, `isDismantleScrollEligible`, the server's scroll roll, the `refund.rareScrolls` field of the dismantle result and the anvil's "25% chance of a rare scroll" notice are removed (Principle VI: no dead code). The ledger entry records `rareScrollsDelta: 0` (the column default) and adds `options` to its details when the item had any. The dismantle confirmation says "Its options are lost" for an enhanced item. 010 tests expecting a dismantle scroll are updated in the same task, with the reason "FR-019a (feature 011) removed the dismantle scroll chance".

## R11. Blacksmith redesign and renames (FR-017, FR-018)

- **Decision**:
  - **Renames**: `EnhancementView.tsx` → `BlacksmithView.tsx` (the screen: mode switch + shared grid + one anvil); the upgrade anvil moves into `UpgradeAnvil.tsx`; `useEnhancement.ts` → `useUpgrade.ts` (`previewUpgrade`, `upgradeItem`, `dismantleItem`; types `UpgradePreview`, `UpgradeResult` keep their names; `UseEnhancementApi` → `UseUpgradeApi`). The `NoticeScope` `"enhancement"` used by upgrade and dismantle becomes `"upgrade"`. `CharacterUpgradesView.tsx` → `SkillTreeView.tsx`, nav tab id `"upgrades"` → `"skills"`, label "Skills" (⭐ icon kept), and its subtitle stops saying "upgrades". Comments that call upgrade glow "enhancement glow" (`tokens.ts`, `RunScene.ts`) and the level-up modal's "enhance your warrior" are reworded. Tests follow their files (`EnhancementView.spec.ts` → `BlacksmithView.spec.ts`, etc.). In-run level-up card code (`activeUpgrades`, `weapon-upgrade`) is a different system, saved in run snapshots, and stays as is.
  - **New stone code**: `useEnhancement.ts` (now for stones: `previewEnhance`, `enhanceItem`, `resetItemOptions`) and `EnhanceAnvil.tsx`. `NoticeScope` `"enhancement"` now names these actions.
  - **Layout** (390×844, touch-first): the 🔨 tab keeps its name. At the top, an **Upgrade | Enhance** segmented switch (one tap, `role="tablist"`). Below it, the shared `InventoryGrid`. Below that, the mode's anvil panel. In Enhance mode, amulets and rings are dimmed in the grid with a "Jewelry can't be enhanced" note on select.
  - **No Equip/Unequip on the anvil**: the anvil's Equip button is removed. Tapping a tile already selects it and opens `ItemTooltip` with its Equip/Unequip action (`showEquipAction`); `BlacksmithView` handles the grid's `equipToggle` with `useEquipWithTransfer`, so the move-between-heroes confirmation stays.
  - **Upgrade anvil**: the 010 content (item, target level, cost rows, success chance, on-failure line, missing materials, Upgrade, Dismantle), without the dismantle scroll notice, in a redesigned frame. Its success burst and failure shake stay (010 behaviour, FR-019) inside a new frame.
  - **Enhance anvil**: the item with its options (or "No options"), the stone and Purity Stone counts, the 1/2/3 chances, the 12-option list with ranges (collapsible, open by default the first time), Enhance (disabled with the reason: no stone, jewelry, or "Reset this item first"), and Reset (disabled with the reason, and a `ConfirmDialog` that lists the options to be lost). Result animation: a stone-sparkle reveal of the rolled options one by one, made with CSS transforms and opacity (Principle V). A failed request shows the server's message and changes nothing.
  - **Option display**: `formatItemOption(option)` in `itemOptions.config.ts` gives the player-facing line ("+7% Attack", "Lifesteal 0.8%", "3% chance to freeze on hit"). `ItemCard`, `ItemTooltip` and the anvil list the options; `ItemTile` shows a small gem pip with the option count (1–3) on enhanced items (FR-015).
- **Rationale**: the switch keeps one tab and one grid (Clarifications Q4). Splitting the 803-line view into a screen and two anvils keeps each file focused (Principle VI).

## R12. Development tools (FR-023)

- **Decision**: `DevGrantRequest` gains `enhancementStones` and `purityStones` (0–`DEV_MAX_AMOUNT`), and `DevGrantItemDto` gains optional `options` (kinds from the table, no duplicates, `0 < value <= cap`, so effects can be tested at high values, US2). The dev reset zeroes both stones. The Enhance anvil's DEV buttons: "+5 Stones", "+2 Purity". All behind `import.meta.env.DEV` and the server's dev flag.

## R13. Run streams and resume

- **Decision**: `RUN_STREAM_NAMES` gains `stoneDrops` and `effects` at the end. A snapshot saved before 011 lacks them: `createRunRandom().restore` and `usePersistence`'s `hasValidRngStreams` treat a missing **new** stream as "start fresh from the seed" instead of refusing the resume, while the 5 old streams stay required. `MidRunSnapshot` gains `nextStoneDropIndex` and `nextPurityDropIndex` (missing = 0), and the loot snapshot gains a stone drop entry `{ type: "stone", material, dropIndex, wave, x, y }`. `RunLootSnapshot` (the run's collected record) gains `enhancementStones` and `purityStones` (missing = 0).
- **Rationale**: the edge case "a run resumed after a reload keeps the stones dropped but not yet granted" (spec). Old snapshots only exist across a deploy, so a light fallback is enough (memory: keep rare cases light).

## R14. Run results and counts

- **Decision**: `RunResultDto.loot` and `RunClaimResponse` gain `enhancementStones` and `purityStones`, summed in `ClaimsService.lootOf`. `useRunSync.mergeRunGrant` passes them on. `RunResultModal` shows "Enhancement Stone ×N" and "Purity Stone ×N" when earned. `PlayerStateDto` and `useGameState` gain both counts (state, snapshot, `applyServerState`, `canAfford` via `CurrencyDelta`). `CurrencyBar` is unchanged; the counts show in the Enhance anvil (FR-015).

## R15. Balance check (FR-016, SC-004)

- **Decision**: a unit test computes, from the shipped table, the expected per-kind total for a fully enhanced 5-piece set (7.15 options, each kind 0.596 times on average, each at its mean value) and checks it against FR-016's numbers and the class-set gain: every stat kind's expected total ≤ 16% (attack, HP and defense come to 4.2%). A second test checks that no total ever exceeds its cap, with the worst case (all 5 items carrying the same kind at its maximum).

## R16. Vision document (FR-024)

- **Decision**: `docs/vision.md` §4.3 records the decided options, caps, 1/2/3 chances, the Purity Stone, the drop curve (with the chosen growth), the removed dismantle scroll chance and the "Skills" tab name; a decision-log row is added.
