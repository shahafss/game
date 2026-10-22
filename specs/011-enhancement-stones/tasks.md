---

description: "Task list for feature 011: enhancement stones, Purity Stones and the Blacksmith redesign"
---

# Tasks: Enhancement Stones and the Blacksmith Redesign

**Input**: Design documents from `specs/011-enhancement-stones/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/player-api.md, contracts/blacksmith-ui.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task writes or updates its tests first and sees them fail for the right reason. The exceptions are tests marked *guarding*: they pin behaviour expected to hold at once, and the task report says so. A test that encodes old behaviour (the 010 dismantle scroll, old names) is updated in the task that changes the behaviour, with the reason in the test.

**Words**: from this feature on, **upgrade** = +level and **enhance/enhancement** = stones and options (FR-017). After T003, `useEnhancement`/`EnhanceAnvil` mean stone code only.

**Gates for every task**: `npm run lint && npm run build && npm test`. Tasks that touch `src/types`, `src/data` or `server/` also run `npm run verify:server` (the server gets the shared folders through `sync-shared`). Tasks that change a type used by tests also run `npm run typecheck:tests && npm run typecheck:cypress`. Run the gates one after another, never in parallel. `Math.random` is allowed only for visual-only randomness (`tests/unit/ci/mathRandomAllowlist.spec.ts`); every gameplay draw uses a seeded stream or the server's `ROLL_SOURCE`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1–US6 in spec.md)

---

## Phase 1: Setup

- [X] T001 Run the baseline gates on branch `011-enhancement-stones` before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests && npm run typecheck:cypress`) and record the test counts in the task report. Nothing to edit.

---

## Phase 2: Foundational (blocks all stories)

**Purpose**: pin today's chest loot, do the renames, and add the option table, the stone balances, the option column and the client state. After this phase there is no way to spend or earn a stone yet (dev grants aside).

- [X] T002 *Guarding* golden values for chest loot (research R7; SC-007), before any change to `src/data/loot.rules.ts`. In `tests/unit/data/lootRules.spec.ts`, extend 010's golden table (seeds `"00000000000000000000000000000001"`, `"0123456789abcdef0123456789abcdef"`, `"ffffffffffffffffffffffffffffffff"`; chest indexes 0 and 1; waves 10, 20, 30) so it pins `items` (baseId, rarity), `gold`, `diamonds` **and** `rareScrolls`, and add waves 5 and 25. Capture the values by running today's code and write them as literals. The test must pass unchanged after T015 (which adds a 4th parameter: the test then passes `stageNumber` 1 and 5 and expects the same pre-existing fields). No source change.
- [X] T003 Renames for FR-017, no behaviour change except the tab label (research R11 "Renames"; contracts/blacksmith-ui.md "Navigation"). Move the files with a plain move (`mv`), never `git mv` or any other git command: agents don't change git state (constitution, Development Workflow); git detects the renames by content when the user commits.
  - `src/components/meta/EnhancementView.tsx` → `src/components/meta/BlacksmithView.tsx` (component `BlacksmithView`); `src/composables/useEnhancement.ts` → `src/composables/useUpgrade.ts` (`useUpgrade`, `UseUpgradeApi`; `UpgradePreview`, `UpgradeResult`, `DismantleResult` keep their names); `src/components/meta/CharacterUpgradesView.tsx` → `src/components/meta/SkillTreeView.tsx` (`SkillTreeView`).
  - `src/components/meta/NavigationShell.tsx` and `src/composables/useRunSession.ts` (it hard-codes the `"upgrades"` tab id, ~lines 17 and 49): `TabId` `"upgrades"` → `"skills"`, label "Skills" (⭐ kept); the Blacksmith tab renders `BlacksmithView`. `SkillTreeView`'s subtitle "Invest points earned from runs into permanent upgrades." → "...into permanent skills."
  - `src/composables/usePlayerActions.ts`: `NoticeScope` `"enhancement"` → `"upgrade"` for `upgradeItem` and `dismantleItem` and every `refuseBeforeItemChecks`/`refuseLockedItem` call for them (the name `"enhancement"` is re-added for stone actions in T009).
  - Rewording of comments and text that call +levels "enhancement": `src/styles/tokens.ts` ("Upgrade Glow System"), `src/game/scenes/RunScene.ts` (upgrade glow), `src/composables/useInventory.ts` (upgrade level), `src/components/game/LevelUpModal.tsx` ("Select a skill to strengthen your warrior").
  - Tests follow their files: `tests/unit/components/EnhancementView.spec.ts` → `BlacksmithView.spec.ts`, `tests/unit/composables/useEnhancement.spec.ts` → `useUpgrade.spec.ts`, `tests/unit/components/CharacterUpgradesView.spec.ts` → `SkillTreeView.spec.ts`; `NavigationShell.spec.ts` and `usePlayerActions.spec.ts` update names and the `"upgrade"` scope, with the reason "FR-017 rename". **Test first** in `NavigationShell.spec.ts`: the ⭐ tab's label is "Skills" and its id `skills`. Update any Cypress selector that uses the old tab label or id (grep `cypress/`).
  - Afterwards `grep -rni "enhance" src cypress tests` shows no hit except the T003 spec file names' history; list any remaining hit in the report.
- [X] T004 Shared option table and rules (research R1–R4, R15; data-model.md "Shared rules", "The option table"). Pure files, no Vue/Phaser/DOM. **Tests first**:
  - `tests/unit/data/itemOptionsConfig.spec.ts`: `ITEM_OPTIONS` equals the data-model table row by row (kind, group, min, max, step, cap); `OPTION_COUNT_CHANCES` is `[0.65, 0.27, 0.08]` and sums to 1; `ENHANCEABLE_SLOTS` is exactly weapon, armor, helmet, gloves, boots; `formatItemOption` gives "+7% Attack", "+2 Crit chance" (points), "Lifesteal 0.8%", "3% chance to freeze on hit", "+12% gold", "−5% skill cooldown".
  - `tests/unit/data/itemOptionsRules.spec.ts`: `rollItemOptions` with a counting RNG draws exactly `1 + 2 × count`; scripted draws give the expected count/kinds/values (count draw 0.64 → 1, 0.65 → 2, 0.92 → 3; value draw 0 → min, 0.999 → max; lifesteal values are multiples of 0.1 with one decimal, no float drift like 0.30000000000000004). **SC-001**: 10,000 rolls with `createRng(deriveSeed("sc001", "options"))`: shares of 1/2/3 options within ±1 point of 65/27/8, each kind's share within ±1 point of 1/12 of all options, every value on its grid within [min, max], never a duplicate kind. `isEnhanceable` true for the 5 slots and false for amulet and ring; `hasOptions` false for absent and `[]`.
  - `computeItemOptionTotals(inventory, equipped)`: sums only equipped items; two lifesteal 1.5 + 1.5 + ... capped at 5; an unequipped enhanced item adds nothing. `applyItemOptionsToStats`: `atkPct 10` on atk 50 → 55; `critChance 3` on 0.05 → 0.08; `critDmg 15` on 1.5 → 1.65; values rounded to 2 decimals. `computeRunEffects`: lifesteal 0.8 → 0.008, freeze 15 → 0.15, gold 40 → 0.4, skill cooldown 25 → 0.25. `lifestealHeal(200, 0.01) = 2`; `rollFreeze` draws nothing when the chance is 0 and returns `roll < chance` otherwise; `effectiveSkillCooldownMs(5000, 0.25) = 3750`; `applyGoldBonus(101, 0.4) = 141`.
  - `tests/unit/data/itemOptionsBalance.spec.ts` (**SC-004, FR-016**): from the shipped table, expected options per item = 1.43, per 5-piece set = 7.15, each kind 0.596 per set; expected stat totals ≈ 4.2% attack/HP/defense, 2.4% attack speed, 2.1% move speed, 6.0% pickup radius (±0.1), all ≤ the class set's 16%; expected effects ≈ 1.2 crit points, 6 crit-damage points, 0.6% lifesteal, 2.1% freeze, 6% gold, 3.3% cooldown. Worst case (5 items all carrying the same kind at max) never exceeds the cap after `computeItemOptionTotals`.

  Then the source: `src/types/item.ts` (`ItemOptionKind`, `ItemOption`, `Item.options?: readonly ItemOption[]`), `src/types/character.ts` (`RunEffects`, `NO_RUN_EFFECTS`), new `src/data/itemOptions.config.ts` and `src/data/itemOptions.rules.ts`. Nothing calls them yet.
- [X] T005 Server storage, ledger and dev tools for stones and options (research R8, R12; data-model.md "Server storage"; contracts/player-api.md "PlayerStateDto", "Dev endpoints"). **Tests first**:
  - `server/test/schema.spec.ts`: `player_states.enhancement_stones` and `purity_stones` exist, default to 0 and refuse -1; `items.options` defaults to `[]`; `ledger_entries.enhancement_stones_delta` and `purity_stones_delta` default to 0; `item_change` accepts `enhanced` and `options_reset`; `reason` accepts `enhance` and `reset_options`; `run_claims.kind` accepts `stone` and `purity`.
  - `server/test/ledger.spec.ts`: an entry with `enhancementStonesDelta: 2` / `purityStonesDelta: 1` raises the balances and stores the deltas; a delta below 0 is refused with `409 NOT_ENOUGH_STONES` / `409 NOT_ENOUGH_PURITY_STONES` and writes nothing.
  - `server/test/playerState.spec.ts`: `PlayerStateDto.enhancementStones`/`purityStones` are the stored balances; an item row with `options: []` comes out with no `options` field, one with options carries them.
  - `server/test/devTools.spec.ts`: grant `enhancementStones: 5, purityStones: 2` adds both with a `dev` ledger entry; above `DEV_MAX_AMOUNT` or negative is a `400`; an item grant with `options: [{ kind: "lifesteal", value: 5 }]` on a weapon stores them; unknown kind, duplicate kind, value ≤ 0 or above the cap, or options on a ring is a `400`; reset zeroes both stones.
  - `tests/unit/data/playerMessages.spec.ts`: the 5 new codes give the contract's messages.

  Then the source: `src/types/api.ts` (`PlayerStateDto` stones; `ApiErrorCode` + `ITEM_NOT_ENHANCEABLE`, `ITEM_ALREADY_ENHANCED`, `ITEM_NOT_ENHANCED`, `NOT_ENOUGH_STONES`, `NOT_ENOUGH_PURITY_STONES`; `DevGrantRequest` stones and item `options?`; `RunClaim.kind` is extended in T016, not here), `src/data/playerMessages.ts`, `server/src/db/schema.ts` (columns, checks, `RunClaimGrant.enhancementStones?`/`purityStones?`, `ItemSource` unchanged), migration via `npm --prefix server run db:generate` (expect `server/drizzle/0003_*.sql`; do not hand-edit unless the generator gets a check wrong, and say so), `server/src/player-core/ledger.service.ts` (deltas, `Balances`, guard, `explainRefusal` order: gold, diamonds, scrolls, stones, purity stones, points), `server/src/player-core/player-state.service.ts` (DTO; `itemRowToDto` sets `options` only when non-empty; item inserts write `options` default), `server/src/dev/dev.dto.ts` + `server/src/dev/dev.service.ts`. `server/src/runs/dto/run.dto.ts` stays `@IsIn(["gear","elite","chest"])` until T016. Also run `npm --prefix server run test:pg` once (Docker) and report.
- [X] T006 Client state for stones (data-model.md "Client state"; research R14). **Tests first** in `tests/unit/composables/useGameState.spec.ts`: `applyServerState` copies both stone counts; `canAfford({ enhancementStones: 1 })` and `canAfford({ purityStones: 1 })` follow the balances; `mergeRunGrant(items, gold, diamonds, rareScrolls, enhancementStones, purityStones)` adds them; the blank state has 0. `tests/unit/composables/useDevTools.spec.ts`: `grant({ enhancementStones: 5 })` is forwarded. Then the source: `src/types/currency.ts` (`CurrencyDelta` + `enhancementStones?`, `purityStones?`, carried by its helpers), `src/composables/useGameState.ts`, `src/composables/useRunSync.ts` (passes `0, 0` for now; T017 passes real values), `src/composables/useDevTools.ts`.

**Checkpoint**: stones exist as balances the client knows; items can carry options (dev grant); nothing spends or earns stones yet.

---

## Phase 3: User Story 1 - Enhance an item with a stone (Priority: P1) 🎯 MVP

**Goal**: the server rolls options for a stone; stats include them everywhere; the Enhance mode shows odds, ranges and the result (FR-001–FR-006, FR-011 stats, FR-014, FR-015).

**Independent Test**: spec US1 "Independent Test".

- [X] T007 [US1] Server `enhanceItem` (contracts/player-api.md "enhanceItem"; research R9). **Tests first** in new `server/test/enhancement.spec.ts`, with scripted `ROLL_SOURCE` rolls:
  - A helmet with no options and 2 stones: success; scripted rolls `[0.1, 0, 0.5]` give exactly one option of the first kind at its mid value; one `enhance` ledger entry with `enhancementStonesDelta -1`, `itemChange "enhanced"`, details `{ options, rolls }`; result `{ kind: "enhance", options }`; the item row's `options` equal the result; balance 1.
  - Refusals, each drawing no roll (the scripted source is not consumed) and writing nothing: unknown item `ITEM_NOT_FOUND`; item locked by the active run `ITEM_IN_RUN`; amulet and ring `ITEM_NOT_ENHANCEABLE`; item with options `ITEM_ALREADY_ENHANCED`; 0 stones `NOT_ENOUGH_STONES`. In that order: an amulet with options and 0 stones gives `ITEM_NOT_ENHANCEABLE`.
  - The same `requestId` twice spends one stone and returns the stored result (SC-006). An enhanced equipped item stays equipped.
  - In `server/test-pg/` (the `test:pg` suite, `npm --prefix server run test:pg`; follow the existing lock tests): two concurrent `enhanceItem` requests with different request ids on one item and 2 stones → exactly one succeeds, the other gets `ITEM_ALREADY_ENHANCED`, one stone spent.

  Then the source: `src/types/api.ts` (`PlayerAction` + `{ type: "enhanceItem"; itemId }`, `ActionResultDto` + `{ kind: "enhance"; options: ItemOption[] }`), `server/src/player/dto/player-action.dto.ts` (`EnhanceItemActionDto` with `LowerCaseId` + `IsUUID`, registered in `ACTION_SUBTYPES`), `server/src/player/actions.service.ts` (`enhanceItem`, refusals in contract order, `rollItemOptions(this.rollSource)`). Rate limits and the one-device rule come from the existing action path; a test asserts `RUN_ACTIVE` from another device.
- [X] T008 [US1] Options in the stats and the run loadout (research R3; SC-003, US1 AC6, US2 AC1, AC5). **Tests first**:
  - `tests/unit/data/characterStatsRules.spec.ts`: a hero wearing a weapon with `atkPct 10` and gloves with `critChance 3` gets `atk = round2(totalWithoutOptions × 1.1)` and `critChance + 0.03`; options apply after the passive tree; `ignoreItemOptions: true` gives today's numbers; a hero without options gets exactly today's numbers (*guarding*).
  - `tests/unit/composables/useCharacterStats.spec.ts`: the breakdown has `fromOptions` = total − total without options, and `fromGear`, `fromLevel` and `fromPassiveTree` are exactly what they are without options (`buildBreakdown`'s three existing calls pass `ignoreItemOptions: true`, and a fourth call gives the total with options); a computed `effects` (`ItemOptionTotals` effect kinds) lists the shown hero's non-zero effect totals.
  - `tests/unit/composables/useGameState.spec.ts`: `GameStateSnapshot.effects` equals `computeRunEffects(computeItemOptionTotals(inventory, equipped))` for the selected hero.
  - `tests/unit/composables/useGameplaySync.spec.ts`: `cmd:sync-loadout` carries `effects` from the snapshot (an enhanced hero's lifesteal reaches the payload). This is the loadout Phaser runs on (`RunScene.readLoadout`), so without it the effects would never reach the run.
  - `server/test/runs.spec.ts`: starting a run with an enhanced hero stores `loadout.stats` equal to the client's `computeCharacterStats` for the same state and `loadout.effects` equal to `computeRunEffects(...)` (SC-003); a `runs` row whose stored loadout has no `effects` reads as `NO_RUN_EFFECTS` wherever the server reads it.

  Then the source: `src/data/characterStats.rules.ts` (options last; `StatsContext.ignoreItemOptions`), `src/types/events.ts` (`HeroLoadout.effects: RunEffects`), `src/composables/useGameState.ts` (`GameStateSnapshot.effects`, filled in `toSnapshot`), `src/composables/useGameplaySync.ts` (forwards `snapshot.effects` in `cmd:sync-loadout`), `src/game/scenes/RunScene.ts` (`readLoadout`'s fallback gets `effects: NO_RUN_EFFECTS`; only that fallback may use it), `src/composables/useCharacterStats.ts` (`fromOptions`, effect totals), `server/src/runs/runs.service.ts` (`snapshotLoadout` effects; a small `loadoutEffects(run)` helper returning `run.loadout.effects ?? NO_RUN_EFFECTS` for later readers). Every test fixture that builds a `HeroLoadout` gets `effects: NO_RUN_EFFECTS` (run `npm run typecheck:tests && npm run typecheck:cypress`).
- [X] T009 [US1] Client enhance composable (research R11; contracts/player-api.md). **Tests first** in new `tests/unit/composables/useEnhancement.spec.ts`: `previewEnhance(itemId)` returns `{ canEnhance, reason?, stones, purityStones, countChances: [0.65, 0.27, 0.08], options: ITEM_OPTIONS }` with reasons `"no-stone"`, `"jewelry"`, `"has-options"`, `"item-not-found"`; `enhanceItem` sends `{ type: "enhanceItem", itemId }` through `usePlayerActions`, returns `{ kind: "success", options }` and maps each refusal code to its reason and the server message; while a run is active elsewhere it refuses locally with scope `"enhancement"`; a locked item is refused locally. `tests/unit/composables/usePlayerActions.spec.ts`: `enhanceItem` exists with notice scope `"enhancement"`. Then the source: new `src/composables/useEnhancement.ts`, `src/composables/usePlayerActions.ts` (`enhanceItem`, `NoticeScope` `"enhancement"` re-added for stone actions).
- [X] T010 [P] [US1] Option display on items and the Character screen (FR-015; contracts/blacksmith-ui.md "Option display elsewhere"). **Tests first**: `tests/unit/components/ItemTile.spec.ts` — an item with 2 options shows `item-option-pip` with `data-option-count="2"`, an item without none; `ItemCard.spec.ts` and `ItemTooltip.spec.ts` — `item-options` lists each `formatItemOption` line, absent for an un-enhanced item; `CharacterStatsPanel.spec.ts` — with an enhanced hero the stat rows include the option part and `hero-effects` lists the non-zero effects (e.g. "Lifesteal 0.8%"), absent when there are none. Then the source: `src/components/meta/ItemTile.tsx`, `ItemCard.tsx`, `ItemTooltip.tsx`, `CharacterStatsPanel.tsx` (styles at the bottom, `rem`, the pip with `translateZ(0)` if animated).
- [X] T011 [US1] Enhance mode in the Blacksmith (FR-014, FR-018 Enhance part; contracts/blacksmith-ui.md "BlacksmithView", "Enhance anvil"). **Tests first** in `tests/unit/components/BlacksmithView.spec.ts` and new `tests/unit/components/EnhanceAnvil.spec.ts`:
  - The mode switch (`blacksmith-mode-switch`, `mode-upgrade`, `mode-enhance`, `aria-selected`) defaults to Upgrade, changes with one click, keeps the selected item and keeps the same grid.
  - Enhance mode with 2 stones and an un-enhanced helmet selected: `enhance-stone-count` "Enhancement Stones: 2", `enhance-purity-count`, `enhance-count-chances` "1 option 65% · 2 options 27% · 3 options 8%", `enhance-option-list` with all 12 rows and ranges ("Attack +4–10% (max +30%)") and the line "Each option is equally likely (1 in 12, never twice on one item); values are random within the range." (Principle VIII: the odds of every outcome), `enhance-button` enabled. Clicking it calls `enhanceItem` once (a second click while pending does nothing) and then shows `enhance-result` with `data-option-count` and the option lines.
  - Disabled states with `enhance-blocked-reason`: no stone "You need an Enhancement Stone."; ring "Jewelry can't be enhanced."; enhanced item "Reset this item first." Amulet and ring tiles carry `data-enhanceable="false"` in Enhance mode. A failed request shows the server message and changes nothing.
  - DEV only: "+5 Stones" and "+2 Purity" call the dev grant.

  Then the source: `src/components/meta/BlacksmithView.tsx` (mode state, the switch, renders the existing upgrade anvil content in Upgrade mode and `EnhanceAnvil` in Enhance mode), new `src/components/meta/EnhanceAnvil.tsx` (no Reset yet; T020 adds it; the reveal uses CSS transform/opacity with `translateZ(0)`), `src/components/meta/InventoryGrid.tsx` (an optional prop to dim non-enhanceable tiles with `data-enhanceable`).

**Checkpoint**: US1 complete and testable with dev-granted stones: enhance any eligible item, see the options everywhere and in the hero's stats.

---

## Phase 4: User Story 2 - Options work in the run (Priority: P1)

**Goal**: lifesteal, freeze, more gold and skill cooldown act in runs; the server's gold limits follow the bonus (FR-011, FR-012, US2).

**Independent Test**: spec US2 "Independent Test".

- [X] T012 [US2] Lifesteal and freeze in the run (research R4, R13; FR-012). **Tests first**:
  - `tests/unit/systems/HitEffects.spec.ts` (new): with lifesteal 0.01, hits of 30, 40 and 30 heal the player 1 in total (fractions carried, not lost); never above `maxHp`; no heal when lifesteal is 0. With freeze 0.15 and a scripted `effects` stream, an enemy hit with roll 0.1 is frozen until `now + 1500`, a second freeze at `now + 1000` extends it to `now + 2500`, never beyond 1.5 s from the last freezing hit; a roll of 0.2 doesn't freeze; a boss is never frozen and draws no freeze roll; with freeze 0 no draw happens. `HitEffects` keeps only numbers and the references it got at construction (no array or object is created in `onHit`; reviewed, not measured).
  - New `tests/unit/game/enemyFreeze.spec.ts` (no Enemy unit test exists yet; mock the Phaser sprite and body the way `GearDropSystem.spec.ts` mocks its scene): a frozen enemy has zero velocity, doesn't enter its attack state and deals no contact damage (RunScene's overlap guard `enemy.isFrozen`), thaws after 1.5 s of game time, and clears its freeze and tint on `reset()`.
  - `tests/unit/game/runRandomWiring.spec.ts`: `RUN_STREAM_NAMES` ends with `"stoneDrops", "effects"`; `restore()` of a state without them keeps the 5 old streams and starts the 2 new ones fresh from the seed; a state missing an *old* stream still throws. `tests/unit/persistence/activeRunRecord.spec.ts`: `usePersistence` accepts a snapshot without the new streams.
  - `tests/unit/game/playerHeal.spec.ts` (new, mocking the scene like the existing Player-related tests): `Player.heal(amount)` raises `hp` up to `maxHp` and returns whether the integer HP changed.
  - The icy tint survives the 80 ms hit flash: while frozen, the end of the hit flash (`Enemy.update`, ~lines 330–332) restores the icy tint instead of clearing it. The freeze is a countdown advanced in `Enemy.update` with the game's delta (like `hitFlashTimer`), so it stays correct while the game is paused; `freeze()` sets the countdown to `max(remaining, FREEZE_DURATION_MS)`.

  Then the source: `src/data/runRandom.ts` (streams; optional new streams on restore), `src/composables/usePersistence.ts` (`hasValidRngStreams` requires only the old streams), new `src/game/systems/HitEffects.ts` (uses `lifestealHeal` and `rollFreeze` from `itemOptions.rules.ts`; holds no per-hit allocation), `src/game/entities/Enemy.ts` (hit listener called from `applyDamage` with `min(amount, hp before)` while alive; `freeze()`, `isFrozen`, a freeze countdown in `update`; the freeze guard goes in `trackTarget()` (~lines 219–279, called from `EnemyPool.ts:50`), where movement and the attack state machine live: zero velocity and no state change while frozen; the sprite's animation is paused on freeze and resumed on thaw, so a frozen enemy doesn't look like it is still swinging; icy tint `0x9fd8ff` set on freeze, kept through hit flashes, cleared on thaw/death/reset), `src/game/entities/Boss.ts` (hit listener for lifesteal only), `src/game/pools/EnemyPool.ts` and `src/game/systems/BossDirector.ts` (~line 70) where the entities are constructed. The enemy pool is built at `RunScene.ts:289`, before `buildRunRandomWiring` (`:295`) creates the streams, so give the pool and `BossDirector` a `setHitListener(listener)` that RunScene calls once `HitEffects` exists (it forwards to every pooled entity, current and future); don't reorder the scene's construction, `src/game/entities/Player.ts` (`heal`), `src/game/scenes/RunScene.ts` (build `HitEffects` from `loadout.effects` and `streams.effects`, pass it to the enemy and boss pools, skip contact damage from frozen enemies, emit HP for heals at most every 100 ms).
- [X] T013 [US2] Skill cooldown and more gold in the run (research R4). **Tests first**:
  - `tests/unit/systems/SpecialSkillSystem.spec.ts`: with `skillCooldownReduction 0.25` the Warrior's 5,000 ms cooldown is 3,750 ms and `run:special-cooldown` reports `cooldownMs: 3750`; with 0 it is unchanged (*guarding*).
  - `tests/unit/data/lootRules.spec.ts`: `goldForKill(goldValue, wave)` equals today's values (*guarding*); `goldForKill(4, 10, 0.4)` = `round(4 × 1.08^9 × 1.4)`.
  - `tests/unit/systems/BossDirector.spec.ts`: the chest's reported gold is `applyGoldBonus(roll.gold, goldBonus)`; items, diamonds and scrolls unchanged.
  - `tests/unit/game/RunSceneCapture.spec.ts` (or a new RunScene test following its setup): kill gold accumulates with the loadout's `goldBonus`.

  Then the source: `src/data/loot.rules.ts` (`goldForKill` 3rd parameter), `src/game/systems/SpecialSkillSystem.ts` (`effectiveSkillCooldownMs`), `src/game/systems/BossDirector.ts` (chest gold bonus for display), `src/game/scenes/RunScene.ts` (pass `goldBonus` and the reduction from `loadout.effects`).
- [X] T014 [US2] Server gold limits and chest gold with the bonus (contracts/player-api.md "POST /runs/:runId/end", "claims"; US2 AC4). **Tests first**:
  - `server/test/runEnd.spec.ts`: a run whose loadout has `goldBonus 0.4` accepts kill gold up to `floor(maxKillGold × 1.4)` with no flag, and caps and flags above it; a run with no `effects` in its stored loadout uses the old limit.
  - `server/test/runClaims.spec.ts`: a chest claim in a run with `goldBonus 0.4` grants `applyGoldBonus(chest.gold, 0.4)` gold in the ledger and the response; a repeat answers the stored amount; without the bonus the amount is today's (*guarding*).

  Then the source: `server/src/runs/end-caps.ts` (limit × `1 + goldBonus`; the caller passes `loadoutEffects(run).goldBonus`), `server/src/runs/runs.service.ts` (pass it), `server/src/runs/claims.service.ts` (chest gold bonus in `grant`).

**Checkpoint**: US2 complete. Every effect acts in a run; honest runs with more gold are never refused.

---

## Phase 5: User Story 3 - Earn stones in runs (Priority: P1)

**Goal**: stones and Purity Stones drop from enemies and boss chests at the tuned rates and are granted once by the server (FR-007 drops, FR-008–FR-010, SC-002, SC-007).

**Independent Test**: spec US3 "Independent Test".

- [X] T015 [US3] Drop rules, chest draws and limits (research R5–R7; data-model.md). **Tests first**:
  - New `tests/unit/data/stoneDrops.spec.ts`: `stoneDropChance("grunt", 1, 1)` = 0.000046 (> 0); multipliers 1/1/3/3/20/300 by archetype; ×1.02 per wave and ×1.05 per stage; `purityDropChance` = 1/5. **SC-002 analytic**: summing `quantity × weight share × chance` over `buildWaveDefinition` for every wave of a full normal run (non-boss archetypes per kill, the boss through its chest) gives 0.05 ± 10% on stage 1 and 0.5 ± 10% on stage 5, and stage 2–4 strictly between and rising; Purity 1/5 of each. **SC-002 simulation** (a sanity check; the exact ±10% targets are the analytic test above): 5,000 runs from one fixed seed (spawn archetypes by weight, two draws per kill like the game) give a stone mean within ±10% of 0.5 and a Purity mean within ±25% of 0.1 (about 2 standard deviations would make ±10% flaky). Pick the seed once; never change seeds to make it pass. Keep the test under 3 s.
  - `tests/unit/data/lootRules.spec.ts`: `rollChestLoot(wave, true, rng, stageNumber)` returns `enhancementStones` 1 iff the draw after the scroll draw (or after diamonds below wave 20) is `< stoneDropChance("boss", wave, stageNumber)`, then `purityStones` from the next draw `< purityDropChance(...)`; a counting RNG shows exactly 2 extra draws per boss chest; T002's golden values still pass for every pre-existing field.
  - `tests/unit/data/runLimits.spec.ts`: `maxStoneDrops("stage_1", "normal", 10)` ≈ 4.3, `("stage_5", "normal", 30)` ≈ 8.2, `("stage_5", "hard", 30)` ≈ 17.4 (±0.1, from the R6 formula); `maxPurityDrops` lower than the stone limit; both grow with the wave.
  - `tests/unit/data/stagesRules.spec.ts` (or the stages config test): `stageNumberOf("stage_1") = 1`, `"stage_5"` = 5; unknown throws.

  Then the source: `src/data/loot.config.ts` (`STONE_BASE_CHANCE = 0.000046`, `STONE_ARCHETYPE_MULTIPLIER`, `STONE_WAVE_GROWTH = 1.02`, `STONE_STAGE_GROWTH = 1.05`, `PURITY_CHANCE_DIVISOR = 5`), `src/data/loot.rules.ts` (`stoneDropChance`, `purityDropChance`, `ChestRoll` stones, `rollChestLoot` 4th parameter `stageNumber`, draw-order comment), `src/data/stages.config.ts` (`stageNumberOf`), `src/data/runLimits.ts` (`maxStoneDrops`, `maxPurityDrops` per research R6). Update both callers so everything compiles and behaves as before for existing fields: `src/game/systems/BossDirector.ts` (needs the run's stage number in its options; pass it from `RunScene`) and `server/src/runs/claims.service.ts` (`stageNumberOf(run.stageId)`); the stones they now receive are handled in T016/T017.
- [X] T016 [US3] Server: stone claims and chest stones (contracts/player-api.md "claims", "RunResultDto.loot"; research R6). **Tests first** in `server/test/runClaims.spec.ts`:
  - A `stone` claim index 0, wave 3, on a reachable stage-1 run grants 1 enhancement stone: one `run_loot` ledger entry `enhancementStonesDelta 1`, details `{ kind: "stone", index: 0, wave: 3 }`, response `{ items: [], gold: 0, diamonds: 0, rareScrolls: 0, enhancementStones: 1, purityStones: 0, repeat: false }`. The same claim again: `repeat: true`, no second grant. `purity` likewise.
  - Index at or above `maxStoneDrops` / `maxPurityDrops` is refused (`409 CLAIM_REFUSED`) and flagged `stone_index_over_limit` / `purity_index_over_limit`; a dev run skips the limit; the common rules (wave beyond stage, not reachable in time, above survived waves) apply to both kinds.
  - A chest claim grants `enhancementStones`/`purityStones` from `rollChestLoot` in the same ledger entry as its gold; old `run_claims` rows without the fields read as 0 in `lootOf` and repeats.
  - `server/test/runEnd.spec.ts`: `RunResultDto.loot` sums both stones over the run's claims.

  Then the source: `src/types/api.ts` (`RunClaim.kind` + `"stone" | "purity"`), `server/src/runs/dto/run.dto.ts` (`@IsIn(["gear","elite","chest","stone","purity"])`), `server/src/runs/claims.service.ts` (`findRefusal` cases, `grant`, `storedGrant`, `lootOf`), `src/types/api.ts` (`RunClaimResponse` and `RunResultDto.loot` stones), `server/src/dev/dev.service.ts` (`claim-debug-item` answers 0 stones).
- [X] T017 [US3] Client: stone drops in the run, pickup, resume and merge (research R6, R13, R14; data-model.md "Run state"). **Tests first**:
  - `tests/unit/systems/GearDropSystem.spec.ts`: every non-boss kill draws exactly twice from the `stoneDrops` stream (stone, then purity), whatever the outcome, and never from `dropChance` (gear drops for a seed are unchanged, *guarding*); a scripted hit spawns a `stone` (or `purity`) drop with index 0, 1, … per kind and no item; pickup reports `{ claims: [{ kind: "stone", index, wave }], items: [], ... enhancementStones: 1 }`; `getDropIndices()` includes `nextStoneDropIndex` and `nextPurityDropIndex`; a saved stone drop restores with its identity; `collectAllNow` reports stone claims.
  - `tests/unit/systems/RunLootLedger.spec.ts`: records stones; `seed()` of a snapshot without them gives 0.
  - `tests/unit/util/hydrateRunLoot.spec.ts`: a saved stone drop is restored with its kind, index and wave and no item.
  - `tests/unit/game/runRandomWiring.spec.ts`: a resume snapshot with `nextStoneDropIndex: 3` and `nextPurityDropIndex: 1` makes the next stone drop use index 3 and the next Purity drop index 1 (otherwise a resumed run would reuse index 0, the server would answer the stored grant, and the new stone would be lost).
  - `createLootCollectedHandler` test (existing spec, or new `tests/unit/util/createLootCollectedHandler.spec.ts`): a stone pickup records into `RunLootLedger` and the `run:loot-collected` payload carries the stone counts.
  - `tests/unit/persistence/heartbeatSnapshot.spec.ts`: a `MidRunSnapshot` without the stone indices or stone loot entries is still resumable (indices 0); a stone loot entry round-trips.
  - `tests/unit/composables/useRunSync.spec.ts`: a claim response's stones reach `mergeRunGrant`; a repeat is not merged twice.
  - `tests/unit/persistence/activeRunRecord.spec.ts`: an `ActiveRunRecordV1` whose `pendingClaims` holds `stone` and `purity` claims is valid and keeps them (today `usePersistence`'s claim check accepts only gear, elite and chest, so a pending stone claim would be dropped on reload).
  - DEV hook: `cmd:debug-spawn-loot` with `kind: "stone"` or `"purity"` spawns the run's next drop of that kind at the given offset (the counter advances and the pickup sends a real claim, like `spawnNextRegularDropAt`); a test in `GearDropSystem.spec.ts` covers `spawnNextStoneDropAt`.

  Then the source: `src/types/save.ts` (`GearDropKind` + `"stone" | "purity"`, `StoneLootSnapshot`, `MidRunSnapshot` indices optional, `RunLootSnapshot` stones optional, `LootReport` stones), `src/game/systems/GearDropSystem.ts` (draws with `stoneDropChance`/`purityDropChance` for the enemy's archetype, wave and stage; counters; spawn; claims; snapshot), `src/game/entities/GearDrop.ts` (a material payload with `item: null`; a distinct stone look: a small blue gem for the enhancement stone, a white one for Purity, drawn in code), `src/game/systems/RunLootLedger.ts`, `src/game/util/buildHeartbeatSnapshot.ts` (save stone drops and the two indices, ~lines 117–145), `src/game/util/hydrateRunLoot.ts` (restore them), `src/game/util/spawnDebugGearDrop.ts` (the DEV stone kinds), `src/game/util/buildRunRandomWiring.ts` (~lines 20 and 48–53: pass the two stone indices to `GearDropSystem` on resume), `src/game/util/createLootCollectedHandler.ts` (~lines 22–28: stones into the ledger and the payload), `src/types/events.ts` (`run:loot-collected` payload stones, ~line 118), `src/game/scenes/RunScene.ts` (pass the archetype and `stoneDrops` stream), `src/composables/usePersistence.ts` (claim kinds `stone` and `purity` valid in `pendingClaims`; stone loot entries; optional indices), `src/composables/useRunSync.ts` (real stone values to `mergeRunGrant`), `src/types/events.ts` (`cmd:debug-spawn-loot` kinds), and the DEV-only `useDevTools`/RunScene wiring for the new debug kinds. Boss kills don't call the stone draw (the chest has its own).
- [X] T018 [P] [US3] Stones in the run results (FR-015; contracts/blacksmith-ui.md). **Tests first** in `tests/unit/components/RunResultModal.spec.ts`: a result with `enhancementStones: 1, purityStones: 0` shows `run-result-stones` "Enhancement Stone ×1" and no `run-result-purity`; none when both are 0; old results without the fields show nothing. Then the source: `src/components/game/RunResultModal.tsx`.

**Checkpoint**: US3 complete. Stones are earned in real runs at the tuned rates and granted once.

---

## Phase 6: User Story 4 - Reset an item's options (Priority: P2)

**Goal**: a Purity Stone removes all options after a confirmation (FR-007 reset, FR-014).

**Independent Test**: spec US4 "Independent Test".

- [X] T019 [US4] Server `resetItemOptions` (contracts/player-api.md "resetItemOptions"). **Tests first** in `server/test/enhancement.spec.ts`: an enhanced boots item and 1 Purity Stone → options `[]`, one `reset_options` ledger entry with `purityStonesDelta -1`, `itemChange "options_reset"`, details `{ removed }`; result `{ kind: "resetOptions" }`; then `enhanceItem` works on it again. Refusals writing nothing, in order: `ITEM_NOT_FOUND`, `ITEM_IN_RUN`, `ITEM_NOT_ENHANCEABLE`, `ITEM_NOT_ENHANCED`, `NOT_ENOUGH_PURITY_STONES`. A repeated `requestId` spends one Purity Stone. Then the source: `src/types/api.ts` (`PlayerAction` + `resetItemOptions`, `ActionResultDto` + `{ kind: "resetOptions" }`), `server/src/player/dto/player-action.dto.ts` (`ResetItemOptionsActionDto`), `server/src/player/actions.service.ts`.
- [X] T020 [US4] Reset in the Enhance anvil (contracts/blacksmith-ui.md "Enhance anvil"). **Tests first**: `tests/unit/composables/useEnhancement.spec.ts` — `resetItemOptions` sends the action and maps `ITEM_NOT_ENHANCED`/`NOT_ENOUGH_PURITY_STONES`; `tests/unit/components/EnhanceAnvil.spec.ts` — `reset-button` disabled with `reset-blocked-reason` "This item has no options." / "You need a Purity Stone."; enabled for an enhanced item with a Purity Stone, opens a `ConfirmDialog` that lists every option to be lost and says one Purity Stone is used; cancel sends nothing; confirm sends once and the anvil then shows "No options yet" and an enabled Enhance (with a stone). Then the source: `src/composables/useEnhancement.ts`, `src/composables/usePlayerActions.ts` (`resetItemOptions`, scope `"enhancement"`), `src/components/meta/EnhanceAnvil.tsx`.

**Checkpoint**: US4 complete. Enhance → reset → enhance works with dev-granted stones.

---

## Phase 7: User Story 5 - A redesigned Blacksmith (Priority: P2)

**Goal**: the dismantle scroll chance is gone; the Upgrade anvil is redesigned without Equip; equip moves to the tooltip; words are consistent (FR-017, FR-018, FR-019, FR-019a).

**Independent Test**: spec US5 "Independent Test".

- [X] T021 [US5] Remove the dismantle scroll chance (FR-019a; research R10; contracts/player-api.md "dismantleItem"). **Tests first**, updating 010 tests with the reason "FR-019a (feature 011) removed the dismantle scroll chance": `tests/unit/data/upgradeRules.spec.ts` — `dismantle(item)` returns `{ gold, diamonds }` with today's formula for every level and rarity, never a scroll; `server/test/playerActions.spec.ts` — dismantling a +9 legendary draws no roll (scripted source untouched), grants gold and diamonds only, `rareScrollsDelta 0`; the ledger details include `options` when the item had any; `tests/unit/composables/useUpgrade.spec.ts` and `BlacksmithView.spec.ts` — no scroll text in the dismantle result or confirmation; the confirmation for an enhanced item says "Its options are lost."; `tests/unit/api/apiTypes.spec.ts` — the dismantle refund type is `{ gold: number; diamonds: number }`. Then the source: remove `DISMANTLE_RARE_SCROLL_CHANCE` and `isDismantleScrollEligible` from `src/data/upgrade.config.ts`, change `dismantle` in `src/data/upgrade.rules.ts`, `src/types/api.ts`, `server/src/player/actions.service.ts`, `src/composables/useUpgrade.ts`, `src/components/meta/BlacksmithView.tsx` (the `dismantle-scroll-chance` notice and the scroll part of the result text go), and `server/test-pg/playerRandomized.spec.ts` (~line 323 reads `refund.rareScrolls`), `tests/unit/composables/usePlayerActions.spec.ts` (~line 194, a refund literal with `rareScrolls: 0`) and `server/test/helpers/ledger.ts` (dismantle scroll mentions); update them with the same reason. Also run `npm --prefix server run test:pg`. `grep` shows no caller left (Principle VI).
- [X] T022 [US5] Upgrade anvil split, redesign, and equip through the tooltip (FR-018, FR-019; contracts/blacksmith-ui.md "Upgrade anvil", "BlacksmithView"). **Tests first**:
  - New `tests/unit/components/UpgradeAnvil.spec.ts`: every 010 assertion on the anvil still holds (cost rows, "Success 40%", on-failure line, missing materials, banners, max level, success burst colour), moved from `BlacksmithView.spec.ts` with the reason "split into UpgradeAnvil (feature 011)"; `upgrade-button` and `dismantle-button` exist.
  - `BlacksmithView.spec.ts`: there is no Equip/Unequip button inside `upgrade-anvil` or `enhance-anvil` in either mode; tapping a tile selects it for the anvil and opens the tooltip with Equip; clicking the tooltip's Equip equips it on the shown hero; an item worn by another hero opens the transfer confirmation (`useEquipWithTransfer`).
  - A words test (FR-017): the rendered text of `upgrade-anvil` (all states) contains no "enhanc" and that of `enhance-anvil` no "upgrad" (case-insensitive).
  - Empty state: in Enhance mode, with only jewelry and enhanced items, the anvil shows the empty-state text.

  Then the source: new `src/components/meta/UpgradeAnvil.tsx` (the 010 anvil content and logic from `BlacksmithView.tsx`, a redesigned frame: forged-iron panel, item portrait on a stone plinth, cost rows as chips; the 010 success burst and failure shake kept), `src/components/meta/BlacksmithView.tsx` (screen only: switch, grid with `onEquipToggle` → `requestEquip`, transfer modal, the selected mode's anvil; anvil Equip button and its handler removed), `src/components/meta/EnhanceAnvil.tsx` (frame matching the new look: a runed stone panel; empty state). Animations transform/opacity only, `translateZ(0)`; styles at the bottom; `rem`.
- [X] T023 [US5] Blacksmith E2E and updated 010 E2E (SC-005 support, SC-008). **Tests first** (they are E2E): update `cypress/e2e/upgrades.cy.ts` for the renamed hooks and removed scroll notice (reason: feature 011 redesign); new `cypress/e2e/enhancement.cy.ts` at 390×844 with the dev grant (5 stones, 2 Purity Stones, a `plate_helm`, a ring, gold): switch to Enhance in one tap; the ring's Enhance is disabled with "Jewelry can't be enhanced."; enhance the helmet → 1 stone spent, `enhance-result` shows 1–3 options, the tile shows `item-option-pip`; Enhance is now disabled with "Reset this item first."; reset through the confirmation → 1 Purity Stone spent, no options; the anvil has no Equip button and the tooltip's Equip works; the ⭐ tab reads "Skills". In a dev run (stage 1), spawn a stone with the `cmd:debug-spawn-loot` stone hook, pick it up, end the run: the result shows `run-result-stones` "Enhancement Stone ×1" and the Blacksmith's stone count rose by 1 (US3 AC4–AC5). Check the exact base ids in `specs/008-gear-slots/contracts/gear-catalog.md`. Run with the local E2E rules: server from `server/dist` with `RATE_LIMIT_PROFILE=test`, `DEV_TOOLS=1`, `NODE_ENV=development`; `perl -e 'alarm 120; exec @ARGV' npx cypress run --spec <spec>`; at most 5 runs per spec. Also run `class-sets.cy.ts` and `run-loot.cy.ts` once each. Gate: `npm run typecheck:cypress`.

**Checkpoint**: US5 complete. Two clearly separate jobs on one screen; 010 upgrade behaviour unchanged.

---

## Phase 8: User Story 6 - Options stay with the item (Priority: P3)

**Goal**: options survive upgrades and moves and vanish on dismantle (FR-013).

**Independent Test**: spec US6 "Independent Test".

- [X] T024 [US6] *Guarding* option-persistence tests (expected to pass at once; FR-013). `server/test/playerActions.spec.ts`: an item with options upgraded with a success, a failure and a level drop (scripted rolls) keeps exactly the same `options`; equipping it on another hero keeps them on the same row and the new hero's run loadout includes them (`loadout.effects` changes accordingly); dismantling it deletes it and grants no stone of either kind and no scroll. `tests/unit/composables/useGameState.spec.ts`: applying a server state where an item moved heroes keeps its options in the client copy. If any test fails, fix the cause in the same task and report it (it would be a bug, not a guard).

**Checkpoint**: US6 complete.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T025 [P] Update `docs/vision.md` (FR-024; research R16): §4.3 records the 12 options with ranges and caps, the 1/2/3 chances, the Purity Stone (reset required, 1/5 drop rate, no dismantle source), the drop curve (archetype multipliers, +2%/wave, +5%/stage, targets 0.05/0.5 per full normal run, hard ≈ 5×), the removed dismantle scroll chance and the "Skills" tab name; add a decision-log row dated 2026-10-21. Documentation only.
- [X] T026 Final verification: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests && npm run typecheck:cypress`, `npm --prefix server run test:pg`, one after another. Walk quickstart.md "What the automated tests prove" and confirm each row has a passing test. `grep -rni "enhance" src` hits only stone code (FR-017); `grep -rn "rareScrolls" src/data/upgrade*` finds no dismantle scroll. Report the test counts against T001.

---

## Dependencies & Execution Order

- **Setup (T001)** → **Foundational (T002 → T003 → T004 → T005 → T006)** → stories. T003 must land before T009 (the name `useEnhancement` is reused).
- **US1**: T007 → T008 → T009; T010 [P] after T008 (it reads `fromOptions` and effects); T011 after T009 and T010. MVP = Phase 2 + US1.
- **US2**: needs T008 (loadout effects). T012 → T013 (both edit `RunScene.ts`) → T014.
- **US3**: T015 after T013 (both edit `loot.rules.ts`, `BossDirector.ts`) and after T014 (both edit `claims.service.ts`); T016 → T017; T018 [P] after T016.
- **US4**: T019 after T007 (same service and test file); T020 after T011 and T019.
- **US5**: T021 after T020 (both edit `BlacksmithView`'s area and `usePlayerActions`), T022 after T021, T023 after T022.
- **US6**: T024 after T019 and T021.
- **Polish**: T025 any time; T026 last.

## Parallel Opportunities

- T010 (item display components) and T009 (composable) touch different files once T008 is done; T018 (RunResultModal) and T017 (Phaser side) likewise. T025 (docs) any time.
- The coordinator runs implementer batches one at a time (global instructions), so [P] only marks tasks that could share a batch without conflicts.

## Implementation Strategy

- **MVP**: Phases 1–3 (enhance with dev-granted stones, options in stats everywhere).
- Then US2 (effects in runs) and US3 (real drops): the feature's core loop.
- Then US4 (reset), US5 (redesign and dismantle change), US6 (guards), polish.

Coordinator note — suggested implementer batches: [T001–T003], [T004–T006], [T007–T009], [T010–T011], [T012–T014], [T015–T018], [T019–T020], [T021–T023], [T024–T026].

## Phase 10: Convergence

- [X] T027 Remove the duplicate `FREEZE_DURATION_MS` in `src/game/entities/HitListener.ts` (used by `Enemy.ts`) and use the shared constant from `src/data/itemOptions.config.ts`, so the run's 1.5 s freeze cannot drift from the shared rule per FR-012, plan: `itemOptions.config.ts` touch-point (partial)
