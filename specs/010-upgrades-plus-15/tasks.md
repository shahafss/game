---

description: "Task list for feature 010: upgrades to +15 with failure rules and rare scrolls"
---

# Tasks: Upgrades to +15

**Input**: Design documents from `specs/010-upgrades-plus-15/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/player-api.md, contracts/visuals.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task writes or updates its tests first and sees them fail for the right reason. The exceptions are tests marked *guarding*: they pin behaviour expected to hold at once, and the task report says so. A test that encodes the old behaviour (diamond-only brackets, cap +10, 4 glow tiers) is updated in the task that changes the behaviour, with the reason in the test.

**Gates for every task**: `npm run lint && npm run build && npm test`. Tasks that touch `src/types`, `src/data` or `server/` also run `npm run verify:server` (the server gets the shared folders through `sync-shared`). Tasks that change a type used by tests also run `npm run typecheck:tests && npm run typecheck:cypress`. Run the gates one after another, never in parallel.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1–US4 in spec.md)

---

## Phase 1: Setup

- [X] T001 Run the baseline gates on branch `010-upgrades-plus-15` before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests && npm run typecheck:cypress`) and record the test counts in the task report. Nothing to edit.

---

## Phase 2: Foundational (blocks all stories)

**Purpose**: pin today's chest loot, then add the rare-scroll balance and the +15 cap end to end (storage, ledger, state, display, dev tools). After this phase there is no upgrade or scroll source yet.

- [X] T002 *Guarding* golden values for chest loot (research R5), before any change to `src/data/loot.rules.ts`. In `tests/unit/data/lootRules.spec.ts`, add a table test: for the seeds `"00000000000000000000000000000001"`, `"0123456789abcdef0123456789abcdef"` and `"ffffffffffffffffffffffffffffffff"`, chest indexes 0 and 1, and waves 10, 20 and 30, call `rollChestLoot(wave, true, createRng(deriveSeed(seed, "chest:" + index)).next)` and assert the exact `items` (baseId, rarity), `gold` and `diamonds`. Capture the values by running today's code, then write them into the test as literals. The test must pass unchanged after T008. No source change.
- [X] T003 Server storage, ledger and shared types for rare scrolls and the +15 cap (research R3, R4, R10; data-model.md "Server storage"; contracts/player-api.md "PlayerStateDto", "New error codes", "Dev tools"). **Tests first**:
  - `server/test/schema.spec.ts`: `player_states.rare_scrolls` exists, defaults to 0, and refuses -1; `items.level` accepts 15 and refuses 16; `ledger_entries.rare_scrolls_delta` defaults to 0.
  - `server/test/ledger.spec.ts`: an entry with `rareScrollsDelta: 3` raises `player_states.rare_scrolls` by 3 and stores the delta; a delta that would go below 0 is refused with `409 NOT_ENOUGH_SCROLLS` and writes nothing; a gold delta below 0 is refused with `409 NOT_ENOUGH_GOLD` (replacing the "gold underflow is a bug" throw).
  - `server/test/playerState.spec.ts`: `PlayerStateDto.rareScrolls` is the stored balance.
  - `server/test/devTools.spec.ts`: `POST /dev/player/grant` with `rareScrolls: 5` adds 5 with a `dev` ledger entry; `rareScrolls` above `DEV_MAX_AMOUNT` or negative is a `400`; an item grant with `level: 15` works and `level: 16` is a `400`; `POST /dev/player/reset` zeroes the scrolls.
  - `tests/unit/data/playerMessages.spec.ts`: `NOT_ENOUGH_GOLD` → "Not enough gold." and `NOT_ENOUGH_SCROLLS` → "Not enough rare scrolls.".

  Then the source: `MAX_ITEM_LEVEL = 15` in `src/types/item.ts`. In `src/types/api.ts`: `PlayerStateDto.rareScrolls: number`, `DevGrantRequest.rareScrolls?: number`, and `ApiErrorCode` gains `NOT_ENOUGH_GOLD` and `NOT_ENOUGH_SCROLLS`. Add the messages in `src/data/playerMessages.ts`. In `server/src/db/schema.ts`: `rareScrolls: integer("rare_scrolls").notNull().default(0)` with check `player_states_rare_scrolls_check` "`>= 0`", and `rareScrollsDelta: integer("rare_scrolls_delta").notNull().default(0)` on `ledger_entries`; `items_level_check` follows `MAX_ITEM_LEVEL`. Generate the migration with `npm --prefix server run db:generate` (expect `server/drizzle/0002_*.sql` with the two columns and the redefined `items_level_check`) and do not hand-edit the generated SQL unless the generator gets the check wrong; say so in the report. Update `server/src/player-core/ledger.service.ts` (`LedgerEntryInput.rareScrollsDelta`, `CurrencyChange.rareScrolls`, `Balances.rareScrolls`, guarded and applied like the other balances, `explainRefusal` order: gold, diamonds, scrolls, points), `server/src/player-core/player-state.service.ts` (DTO field), and `server/src/dev/dev.dto.ts` + `server/src/dev/dev.service.ts` (grant and reset). Also run `npm --prefix server run test:pg` once (Docker) and report the result.
- [X] T004 Client state and display of the scroll balance (research R8, R10; data-model.md "Client state"). **Tests first**:
  - `tests/unit/composables/useGameState.spec.ts`: `applyServerState` copies `rareScrolls`; `canAfford({ gold: 100, diamonds: 2, rareScrolls: 1 })` is false when any one of the three is short and true when all are enough; `mergeRunGrant(items, gold, diamonds, rareScrolls)` adds the scrolls.
  - `tests/unit/components/CurrencyBar.spec.ts`: the bar shows the scroll balance (`data-testid="currency-rare-scrolls"`) next to gold and diamonds.
  - `tests/unit/components/EnhancementView.spec.ts`: in DEV, a "+5 Scrolls" button calls the dev grant with `{ rareScrolls: 5 }`.

  Then the source: `CurrencyDelta` in `src/types/currency.ts` gains `rareScrolls?` (and `zeroCurrencyDelta`/`addCurrencyDelta` carry it); `src/composables/useGameState.ts` (`rareScrolls` in the container, blank state, snapshot, `applyServerState`, `canAfford`, `mergeRunGrant` with a 4th parameter); `src/composables/useRunSync.ts` passes `0` for now (T009 passes the real value); `src/composables/useDevTools.ts` accepts `rareScrolls`; `src/components/meta/CurrencyBar.tsx` shows the balance with a scroll icon (📜) and `rem` sizing that still fits 390 px; `src/components/meta/EnhancementView.tsx` gets the DEV-only "+5 Scrolls" button next to "+25 Diamonds".

**Checkpoint**: scrolls exist as a balance the player sees; items may be stored up to +15; nothing spends or grants scrolls yet.

---

## Phase 3: User Story 1 - Upgrade an item along the new ladder (Priority: P1) 🎯 MVP

**Goal**: the approved table, its preview, and the server's two-roll attempt with all three costs (FR-001–FR-006, FR-009, FR-010, SC-001–SC-006).

**Independent Test**: spec US1 "Independent Test".

- [X] T005 [US1] Shared upgrade table and rolls (research R1, R2; data-model.md "Shared rules"). **Tests first** in `tests/unit/data/upgradeRules.spec.ts`. Replace the bracket tests and state why (feature 010 replaces the brackets with the per-level table):
  - `UPGRADE_STEPS` has 15 rows, `targetLevel` 1…15, equal row by row to spec FR-002 (success, gold, diamonds, rare scrolls, level-drop chance), for example `+10 → { successChance: 0.45, gold: 1400, diamonds: 11, rareScrolls: 0, levelDropChance: 0.25 }` and `+15 → { 0.2, 3500, 35, 3, 0.5 }`. `getUpgradeStep(l)` returns the row for `l + 1`, and `null` for 15, -1 and 16.
  - `applyUpgradeRoll(item, successRoll, dropRoll)`: success iff `successRoll < successChance`; on failure the item drops one level iff `levelDropChance > 0` and `dropRoll < levelDropChance`. For every level 0–14 and a grid of rolls (0, chance − ε, chance, 0.999), the level ends at L+1, L or L−1 only, never drops for targets ≤ +7, and never goes below 6 (SC-003). `spent` equals the step's three costs on success and on failure. `investedDiamonds` grows by `spent.diamonds`. It throws at +15 and does not change the input.
  - SC-002: with `createRng(deriveSeed("sc002", String(level)))`, 20,000 attempts per level show success and level-drop rates within 2 points of the table.
  - SC-005: with a seeded RNG, 2,000 simulated climbs from +0 give mean totals within 5% of about 11,000 gold and 70 diamonds to +10, and about 167,000 gold, 1,460 diamonds and 100 scrolls to +15. Use the exact expected values from the Markov formula E[L] = (c + (1 − p)·d·E[L−1]) / p as the reference and print them in the report. Keep the test under 2 s.
  - `tests/unit/data/characterStatsRules.spec.ts` (*guarding*, SC-006): an item at +15 scales by 2.5× (`LEVEL_SCALE_PER_LEVEL` unchanged).

  Then the source: `src/data/upgrade.config.ts` gets `UpgradeStep`, `UPGRADE_STEPS` and `getUpgradeStep`. `src/data/upgrade.rules.ts` gets the new `applyUpgradeRoll` signature and `UpgradeCost` type. **Keep** `getUpgradeBracket`, `diamondCostForUpgrade`, `getSuccessChance` and `canUpgradeLevel` exported until T007 removes them (callers still compile). `dismantle` is unchanged here. **Gates for T005 (plan review W1)**: the new `applyUpgradeRoll` signature and `spent` field break `server/src/player/actions.service.ts` (lines ~321–348) until T006 updates it, so T005 runs only the client gates (`npm run lint && npm run build && npm test`, `npm run typecheck:tests`). Its `npm run verify:server` runs at the end of T006, which must leave both green. T005 and T006 go in the same batch.
- [X] T006 [US1] Server upgrade action (contracts/player-api.md "upgradeItem"; research R2, R4). **Tests first** in `server/test/playerActions.spec.ts`, with scripted `ROLL_SOURCE` rolls. Replace the bracket-era cases and state why:
  - +0 → +1 with 70 gold: success, one `upgrade` ledger entry with `goldDelta -70`, `diamondsDelta 0`, `rareScrollsDelta 0`, details `{ fromLevel: 0, toLevel: 1, successRoll, dropRoll }`; result `spent: { gold: 70, diamonds: 0, rareScrolls: 0 }`.
  - +4 failure (success roll 0.95): level stays 4, gold spent.
  - +9 → +10 failure with drop roll 0.1: level 8, `itemChange "downgraded"`, `leveledDown: true`; with drop roll 0.9: level 9, `"upgrade_failed"`.
  - +10 → +11 with 1,750 gold, 14 diamonds and 1 scroll: charged exactly, scroll balance −1.
  - Each shortfall alone (gold, diamonds, scrolls) gives `409 NOT_ENOUGH_GOLD` / `NOT_ENOUGH_DIAMONDS` / `NOT_ENOUGH_SCROLLS`, draws no roll (the scripted source is not consumed) and writes nothing.
  - +15 gives `409 MAX_LEVEL`.
  - An item equipped on a hero stays equipped and in the inventory after a failure with a level drop (FR-004).
  - The same `requestId` sent twice charges once and returns the stored result (SC-004).

  Then the source: `server/src/player/actions.service.ts` `upgradeItem` uses `getUpgradeStep`, checks in contract order, draws `successRoll` then `dropRoll`, records one ledger entry with the three deltas, and updates `level` and `investedDiamonds`. In `src/types/api.ts`, the upgrade `ActionResultDto` replaces `diamondsSpent` with `spent: { gold: number; diamonds: number; rareScrolls: number }`. Make the minimal matching change in `src/composables/useEnhancement.ts` (`UpgradeSuccess`/`UpgradeFailure` carry `spent`) so the client compiles, and update every test that uses the old `diamondsSpent` field: `tests/unit/composables/useEnhancement.spec.ts`, `tests/unit/composables/usePlayerActions.spec.ts` (~line 173), `tests/unit/api/apiTypes.spec.ts` (~lines 132–139: the `expectTypeOf` assertion becomes `spent: { gold: number; diamonds: number; rareScrolls: number }`), `tests/unit/components/EnhancementView.spec.ts` (~line 80) and `server/test/playerActions.spec.ts` (~lines 766, 808). The preview and UI come in T007. Gates: all, including `npm run verify:server` (which T005 deferred) and `npm run typecheck:tests`.
- [X] T007 [US1] Anvil preview and UI (research R8; FR-005, FR-009). **Tests first**:
  - `tests/unit/composables/useEnhancement.spec.ts`: `previewUpgrade` for an item at +7 returns `{ nextLevel: 8, gold: 910, diamonds: 6, rareScrolls: 0, successChance: 0.55, levelDropChance: 0.15 }`. With 900 gold it gives `canAttempt: false`, `missing: ["gold"]`; with nothing it gives `missing: ["gold", "diamonds"]` (scrolls are listed only when the step needs them). At +15: `reason: "max-level"`. Refusal codes map to `insufficient-gold` / `insufficient-diamonds` / `insufficient-scrolls`.
  - `tests/unit/components/EnhancementView.spec.ts`: for a +3 item the cost block shows a gold row only, "Success 90%" and "On failure: level kept". For a +10 item it shows gold 1,750, diamonds 14, scrolls 1, "Success 40%" and "On failure: 30% chance of level −1". When the player can't pay, the button is disabled and the text names each missing material with the amount short (for example "Need 3 more diamonds"). Failure banners say "Materials lost". At +15 it shows "MAX" and no cost block.

  Then the source: `src/composables/useEnhancement.ts` (`UpgradePreview` = step fields + `missing`), `src/components/meta/EnhancementView.tsx` (cost rows per material with `data-testid="anvil-cost-gold|diamonds|scrolls"`, the success row, the on-failure row, the missing-materials line, banner texts; amounts with thousands separators, e.g. `toLocaleString("en-US")`). Remove the unused `simulate()` from `src/composables/useEnhancement.ts` (~lines 190–201; returned but never called) and the now-unused `getUpgradeBracket`, `diamondCostForUpgrade`, `getSuccessChance`, `canUpgradeLevel` and `UPGRADE_BRACKETS` from `src/data/upgrade.config.ts`; `grep` shows no caller left in `src/`, `server/src`, `tests/` or `server/test` (Principle VI).

**Checkpoint**: US1 complete. Items climb the approved ladder to +10 with the shown costs and odds; +11 to +15 work once scrolls are granted (dev grant).

---

## Phase 4: User Story 2 - Push past +10 with rare scrolls (Priority: P2)

**Goal**: both scroll sources, by chance, granted by the server (FR-007, FR-013, SC-002 for scrolls).

**Independent Test**: spec US2 "Independent Test".

- [X] T008 [US2] Chest scroll roll (research R5). **Tests first** in `tests/unit/data/lootRules.spec.ts`: `rollChestLoot` returns `rareScrolls` 0 for waves 1–19 without drawing more numbers than today (a counting RNG shows the draw count is unchanged). At wave 20–29, `rareScrolls` is 1 iff the draw after the diamonds is `< 0.3`; at wave ≥ 30, iff it is `< 0.6`. Over 20,000 seeded chests, the rates are within 2 points of 30% and 60% (SC-002). The T002 golden values still pass unchanged. Then the source: `RARE_SCROLL_CHEST_CHANCES` in `src/data/loot.config.ts` (data-model.md: `[{ fromWave: 30, chance: 0.6 }, { fromWave: 20, chance: 0.3 }]`, first match wins), and `rollChestLoot` in `src/data/loot.rules.ts` adds `rareScrolls` as its last draw. Update the draw-order comment. `tests/unit/systems/BossDirector.spec.ts` stays green (Phaser ignores the field).
- [X] T009 [US2] Server chest grant, run result and client merge (contracts/player-api.md "POST /runs/:runId/claims", "RunResultDto.loot"). **Tests first**:
  - `server/test/runClaims.spec.ts`: a chest claim at wave 20 whose seeded roll gives a scroll grants it, in the same `run_loot` ledger entry as the chest's gold and diamonds (`rareScrollsDelta 1`), stores `granted.rareScrolls`, and answers `rareScrolls: 1`. Pick the seed in the test by searching seeds with the shared `rollChestLoot`. A repeated claim answers the stored value and grants nothing more. A chest at wave 10 grants 0. A stored grant without `rareScrolls` (a row written before 010) reads as 0.
  - `server/test/runEnd.spec.ts`: `RunResultDto.loot.rareScrolls` is the sum over the run's claims.
  - `tests/unit/composables/useRunSync.spec.ts`: a claim answer with `rareScrolls: 1` raises the client balance by 1; a repeat doesn't.
  - `tests/unit/components/RunResultModal.spec.ts`: a result with `loot.rareScrolls: 2` shows "2" with the scroll label (`data-testid="result-rare-scrolls"`); with 0, or with the field missing (a result stored before 010 and returned by a repeated end request), the row is not shown and nothing breaks (`loot.rareScrolls ?? 0`).

  Then the source: `src/types/api.ts` (`RunClaimResponse.rareScrolls`, `RunResultDto.loot.rareScrolls`), `server/src/db/schema.ts` (`RunClaimGrant.rareScrolls?: number`), `server/src/runs/claims.service.ts` (`grant`, `storedGrant`, `lootOf`), `server/src/dev/dev.service.ts` (`claim-debug-item` answers `rareScrolls: 0`), `src/composables/useRunSync.ts` (pass the value to `mergeRunGrant`), `src/components/game/RunResultModal.tsx`.
- [X] T010 [US2] Dismantle scroll (research R6; contracts/player-api.md "dismantleItem"). **Tests first**:
  - `tests/unit/data/upgradeRules.spec.ts`: `isDismantleScrollEligible` is true for level ≥ 8 or rarity `legendary`, false otherwise. `dismantle(item, scrollRoll)` gives `rareScrolls` 1 iff eligible and `scrollRoll < 0.25`. Gold and diamonds equal today's formula for levels 0–15 (the +15 level bonus is `round(25 × 1.4^15)` = 3,889). Over 20,000 seeded rolls the rate is within 2 points of 25%.
  - `server/test/playerActions.spec.ts`: dismantling a +8 item with a scripted roll of 0.1 grants 1 scroll in the `dismantle` ledger entry (`details.scrollRoll` set); with 0.9 it grants none; dismantling a +3 common draws no roll (the scripted source is not consumed).
  - `tests/unit/components/EnhancementView.spec.ts`: for an eligible selected item (+8 or higher, or legendary) the anvil shows "Dismantle: 25% chance of a rare scroll" (`data-testid="dismantle-scroll-chance"`) before the dismantle is confirmed, and an ineligible item shows no such line (FR-013, Principle VIII); the dismantle banner adds "+1 rare scroll" when the refund has one.

  Then the source: `src/data/upgrade.config.ts` (`DISMANTLE_RARE_SCROLL_CHANCE = 0.25`, `isDismantleScrollEligible`), `src/data/upgrade.rules.ts` (`dismantle(item, scrollRoll)` → `DismantleRefund`), `src/types/api.ts` (dismantle `refund.rareScrolls`), `server/src/player/actions.service.ts` (`dismantleItem`), `src/composables/useEnhancement.ts`, and `src/components/meta/EnhancementView.tsx`.

**Checkpoint**: US2 complete. Scrolls drop from late boss chests and high-gear dismantles, never guaranteed, and +11 to +15 can be reached in normal play.

---

## Phase 5: User Story 3 - Upgraded gear looks the part (Priority: P3)

**Goal**: 10 per-level glow steps from +6 (FR-011, SC-007).

**Independent Test**: spec US3 "Independent Test".

- [X] T011 [US3] Glow steps in tokens, lobby and run (research R7; contracts/visuals.md "Glow steps"). **Tests first**:
  - New `tests/unit/styles/glowSteps.spec.ts`: `getGlowStep(l)` is `null` for 0–5 and defined for 6–15 (16 clamps to 15). The contract table's colours are all different. Blur, spread, `scaleMul` and `alphaMax` rise strictly from step to step, and the pulse period never gets longer. `getGlowStyle(5)` is the empty class, and `getGlowStyle(6) !== getGlowStyle(7)`. `getGlowConfig(3)` is the none config.
  - `tests/unit/components/ItemTile.spec.ts` and `tests/unit/components/ItemCard.spec.ts`: a +5 item has no glow class and a +6 item has the +6 step class (replace the old tier expectations, with the reason).
  - `tests/unit/game/playerAppearance.spec.ts`: a pure helper `armorGlowKey(armorItem)` (moved next to `resolveAppearanceItems` in `src/game/entities/playerAppearance.ts`) is `""` for no armor or levels 0–5 and differs for every level 6–15.

  Then the source: `src/styles/tokens.ts` replaces `GLOW_TIERS`, `GlowTierKey`, `getGlowTierKey` and the 4 tier classes with `GLOW_STEPS`, `getGlowStep`, one precomputed class per step, and `getGlowConfig` returning the step's Phaser values. Pulses animate `opacity`/`transform` of a pseudo-element, not `box-shadow` (Principle V). `src/game/entities/Player.ts` drops `GLOW_PULSE` and reads the pulse from the step, rebuilding only when `armorGlowKey` changes. `src/components/meta/EnhancementView.tsx` (success burst colour) and `src/components/meta/PaperDollView.tsx` use the new API. The anvil's success flash (user decision at the Phase B gate): a success to +1–+5 still flashes, in the neutral parchment colour `rgba(232, 227, 208, 0.7)` (today's tier-1 colour, kept as `ANVIL_FLASH_NEUTRAL` in tokens), and from +6 in that level's glow colour. Test in `tests/unit/components/EnhancementView.spec.ts`: a success to +3 renders the burst with the neutral colour, and a success to +8 with the +8 step colour. Remove every old export (grep shows no caller).

**Checkpoint**: US3 complete. The user checks the 10 steps by eye at Phase D (quickstart step 6).

---

## Phase 6: User Story 4 - A fully upgraded hero wears an aura (Priority: P3)

**Goal**: an aura from all-+11 to all-+15 over the 5 class slots, in the run and on the paper doll (FR-015, SC-008).

**Independent Test**: spec US4 "Independent Test".

- [X] T012 [US4] Aura rule and steps (research R9; data-model.md; contracts/visuals.md "Hero aura"). **Tests first**:
  - New `tests/unit/data/heroAura.spec.ts`: `heroAuraStep` takes one level (or `null` for empty) per `CLASS_SET_SLOTS` slot. It returns `null` when any slot is empty or the lowest level is ≤ 10, and otherwise the lowest level. Cover `[11,13,15,15,15] → 11`, `[15×4, 10] → null`, `[15×4, null] → null`, `[15×5] → 15` and `[14,15,15,15,15] → 14`. `heroAuraStepFor(inventory, equipped)` ignores the amulet and rings at any level and skips ids missing from the inventory.
  - `tests/unit/styles/glowSteps.spec.ts`: `AURA_STEPS` covers 11–15, and scale, alpha, lobby size and opacity rise strictly while the pulse never slows.

  Then the source: new `src/data/heroAura.rules.ts` (imports only `@/types` and `@/data`, Principle I) and `AURA_STEPS` plus `getAuraStep(step)` in `src/styles/tokens.ts`.
- [X] T013 [US4] Aura on the paper doll. **Tests first** in `tests/unit/components/PaperDollView.spec.ts`: the Warrior wearing the 5 class pieces at +11, +12, +13, +14 and +15 shows an aura layer with `data-aura-step="11"`. With one piece at +10, or one class slot empty, there is no aura layer. Amulet and rings at +15 don't matter. Changing the shown hero to one without an aura removes it. Then the source: `src/composables/useCharacterStats.ts` exposes `auraStep` as a `computed` for the shown hero (the same pattern as `classSetCount`), and `src/components/meta/PaperDollView.tsx` passes it to `HeroComposite`, which renders the gradient layer behind the body. It animates `opacity`/`transform` only, with `translateZ(0)`, and has styles at the bottom of the file.
- [X] T014 [US4] Aura in the run. **Tests first** in `tests/unit/game/playerAppearance.spec.ts`: a pure helper `auraKeyFor(snapshot)` in `src/game/entities/playerAppearance.ts` returns `heroAuraStepFor(snapshot.inventory, snapshot.equipped)` as a key (`""` for none) and changes only when the step changes. Then the source: `src/game/entities/Player.ts` keeps one additive `glow_mask` aura sprite behind all layers. The aura check runs before `updateAppearance`'s early return on an unchanged armor glow key (or the two keys are combined), so a change of aura alone is not skipped (plan review suggestion). It is built with its yoyo tween (scale and alpha from `getAuraStep`) only when `auraKeyFor` changes, the old sprite and tween are destroyed first, and the aura is torn down in the player's `destroy`/scene `shutdown`. No per-frame allocation (Principle V). No bridge change (Principle I).

**Checkpoint**: US4 complete. The user checks the 5 steps by eye at Phase D (quickstart step 7).

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T015 [P] Update `docs/vision.md` (research R11). In §4.2, replace "Exact numbers are decided in that feature's design" with the approved table (or a pointer to `specs/010-upgrades-plus-15/spec.md` FR-002 and its expected totals), the two scroll sources with their chances, the per-level glow from +6, and the hero aura (+11 to +15, 5 class slots, lowest piece). Mark §10 open question 2 answered on 2026-10-19 and move it into the "Answered" line. Add a decision-log row dated 2026-10-19. Documentation only; no gates beyond lint.
- [X] T016 New E2E `cypress/e2e/upgrades.cy.ts` (SC-001, FR-005, FR-009, FR-015). Use the dev grant: 20,000 gold, 200 diamonds, 5 scrolls and a common `dex_sword` at level 10.
  1. At the Blacksmith anvil the +10 item shows gold 1,750, diamonds 14, scrolls 1, "Success 40%" and "On failure: 30% chance of level −1".
  2. After one attempt the balances drop by exactly 1,750, 14 and 1 whatever the outcome, and the item's level is 9, 10 or 11.
  3. After a dev reset (which also deletes items), grant only a `dex_sword` at level 10 and no currencies: the button is disabled and the missing materials are named.
  4. Grant `dex_sword`, `plate_cuirass`, `plate_helm`, `plate_gauntlets` and `plate_greaves` at level 11 and equip them on the Warrior: the Character screen shows `[data-aura-step="11"]`. Unequip the helmet: no aura element.

  Check the exact base ids in `specs/008-gear-slots/contracts/gear-catalog.md`. Run with the local E2E rules: server from `server/dist` with `RATE_LIMIT_PROFILE=test`, `DEV_TOOLS=1`, `NODE_ENV=development`; `perl -e 'alarm 120; exec @ARGV' npx cypress run --spec cypress/e2e/upgrades.cy.ts`; at most 5 runs. Also run `cypress/e2e/run-loot.cy.ts` and `cypress/e2e/class-sets.cy.ts` once each the same way (they touch loot and the paper doll). Gate: `npm run typecheck:cypress`.
- [X] T017 Final verification: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests && npm run typecheck:cypress`, `npm --prefix server run test:pg`, one after another. Walk quickstart.md "What the automated tests prove" and confirm each row has a passing test. Report the test counts against T001.

---

## Dependencies & Execution Order

- **Setup (T001)** → **Foundational (T002 → T003 → T004)** → stories.
- **US1**: T005 → T006 → T007. MVP.
- **US2**: needs T003–T004 and T005 (it uses the rules file); T008 → T009, and T010 after T007 (same files: `upgrade.rules.ts`, `useEnhancement.ts`, `EnhancementView.tsx`).
- **US3**: T011 after T007 (it edits `EnhancementView.tsx` and `PaperDollView.tsx`).
- **US4**: T012 after T011 (it extends `tokens.ts` and `glowSteps.spec.ts`), then T013 and T014 (T014 after T011 because both edit `Player.ts` and `playerAppearance.ts`).
- **Polish**: T015 can run any time; T016 after T014; T017 last.

Coordinator note: run batches one at a time (global instructions). Suggested batches: [T001–T004], [T005–T007], [T008–T010], [T011], [T012–T014], [T015–T017].

## Parallel Opportunities

- T015 (docs) touches no code and can go with any batch.
- T008 (`loot.*`) and T010 (`upgrade.*`) touch different rules files, but T010 also edits `EnhancementView.tsx` and `actions.service.ts`. Keep them sequential under the one-batch-at-a-time rule.

## Implementation Strategy

1. MVP = Phases 1–3. The new ladder to +10 with gold and diamonds already delivers the vision's core rules.
2. Then US2 (scrolls), which opens +11 to +15 in normal play.
3. Then the visuals (US3, US4), approved by the user's eye at Phase D.

---

## Phase 8: Item glow on the hero (scope change after Phase D feedback, 2026-10-20)

**Goal**: the equipped weapon and armor themselves glow along their own outline, each in its own level's step, in the run and on the Character screen's hero picture (FR-011 as changed on 2026-10-20, US3 scenarios 4–5, research R12, contracts/visuals.md "Item glow on the hero"). The armor halo is replaced. Lobby item tiles are unchanged. Nothing is tuned per asset: the weapon and armor PNGs are placeholders.

- [X] T018 [US3] Outline values, the paper-doll glow class and the glow key (R12). **Tests first**:
  - `tests/unit/styles/glowSteps.spec.ts`: every `GLOW_STEPS` entry has `outlineStrengthMin`, `outlineStrengthMax` and `outlineRem` equal to the contract table; all three rise strictly from step to step, and `outlineStrengthMin < outlineStrengthMax` within each step. `getHeroItemGlowStyle(level)` is `""` for 0–5, one class per step for 6–15 (the same class on repeated calls, different between steps), and its registered Emotion style contains a `drop-shadow` in the step colour.
  - `tests/unit/game/playerAppearance.spec.ts`: `heroItemGlowKey(weapon, armor)` is `""` when both are missing or at +0–+5; it differs for every pair of (weapon step, armor step) tried, including a weapon at +13 with armor at +5 vs a weapon at +5 with armor at +13; it is the same for two items at the same levels with different ids or base ids. Replace the `armorGlowKey` tests (state why: R12 makes the weapon glow too).

  Then the source: the three fields and `getHeroItemGlowStyle` (classes precomputed once per step at module load, opacity-only pulse keyframes, `translateZ(0)`) in `src/styles/tokens.ts`; `heroItemGlowKey` in `src/game/entities/playerAppearance.ts`, replacing `armorGlowKey`. Keep `Player.ts` compiling (call the new helper); T019 does the rest.
- [X] T019 [US3] Shader outline in the run (R12). **Tests first**: a small mocked-scene unit test (new `tests/unit/game/playerGlow.spec.ts`, mocking the scene, sprite, container, filters and tweens; extract a small helper from `Player.ts` if that makes it testable without Phaser's renderer): from +6 `addGlow` is called once for the weapon and once for the armor container, with the step colour, quality 6, distance 10 and Glow `scale` `1 / WEAPON_SPRITE_SCALE` (weapon) or 1 (armor), and `setPaddingOverride(null)` follows; the armor container's `setSize` is called **before** `enableFilters`; below +6 there is no filter; on a key change the old filters are removed and their tweens stopped before new ones are added; `destroy` removes both and stops the tweens. Then the source in `src/game/entities/Player.ts`:
  - The weapon sprite gets one internal `Glow` filter: `enableFilters()`, `filters.internal.addGlow(phaserColor, outlineStrengthMin, 0, 1 / WEAPON_SPRITE_SCALE, false, 6, 10)`, then `setPaddingOverride(null)` on the returned controller. One yoyo tween of `outerStrength` between `outlineStrengthMin` and `outlineStrengthMax` over `durationMs`.
  - In the constructor, `Player` builds one armor sub-`Container` at (0,0) and puts the armor layer's primitives in it instead of adding them to the player container directly, in the same depth slot (between body and head; today `Player.ts:156-162` adds `layers.all.flatMap(layer => layer.children)`). `buildPlayerLayers` and `PlayerLayer` stay unchanged and `layer.children` keeps pointing at the primitives, so `applyTransform`, `setVisible`, `setTint` and the hit flash work as before. Size the sub-container with `setSize(w, h)` **before** `enableFilters()` (a 0-size container switches filters to the full-screen context for good, `Filters.js:272-281`): `w`/`h` symmetric about (0,0) (Container origin is 0.5), derived from that hero's armor primitives' bounds at build time plus the animator's bob/sway (`PlayerAnimator.ts:7-9`) and the stroke. Then the same Glow filter (Glow `scale` 1), padding and tween in the armor's step.
  - Remove the armor halo: the `glow_mask` sprite behind the armor, `GlowSlot`, `glowSprites`/`glowTweens`, `applyGlowWithPulse`, and `attachGlowSprite`/`glowAnchor` if nothing else uses them; remove `getGlowConfig` from `tokens.ts` (and its tests) if no caller is left (grep; Principle VI). Keep the `glow_mask` texture for the aura.
  - Rebuild only when `heroItemGlowKey` changes; tear down in `destroy`. No per-frame allocation, no bridge change (Principles I, V). An item below +6 has no filter at all.
- [X] T020 [US3] Bounds check in a real run (R12 performance gate, Principle V). Extend `cypress/e2e/upgrades.cy.ts`: equip the Warrior with `dex_sword` and `plate_cuirass` at +15 (dev grant), start a run, reach the player through `win.__bridge__.game` (as `cypress/e2e/run-loot.cy.ts` already reads the private `game`), and assert for the weapon sprite and the armor sub-container: filters enabled, `filtersFocusContext === false`, and the filter area (`filterCamera.width`/`height`) at most about the object's own size plus padding, far below the canvas size (e.g. under a third of the canvas width). With both at +5, no filter is present. Run with the local E2E rules, at most 5 runs. The frame-rate check itself is the user's phone at Phase D (quickstart 6b); say so in the report.
- [X] T021 [US3] Outline glow on the Character screen's hero picture (R12). **Tests first** in `tests/unit/components/PaperDollView.spec.ts` (or a new `PaperDollPart.spec.ts`): with a `dex_sword` at +13 and `plate_cuirass` (SVG-drawn armor) at +5, the weapon part has `data-glow-step="13"` and a glow copy carrying `getHeroItemGlowStyle(13)`, and the armor part has no glow copy and no `data-glow-step`; `plate_cuirass` at +8 gets the +8 glow copy (SVG fallback glows too); `dex_vest` (PNG) at +8 likewise; a helmet, gloves or boots at +15 add no glow to the hero picture; changing an item's level updates the step. Then the source: `HeroComposite` in `src/components/meta/PaperDollView.tsx` passes each part's level; `src/components/meta/PaperDollPart.tsx` renders, for weapon and armor from +6, a copy of whatever the part draws (PNG, `ITEM_ICONS` component or SVG fallback) directly under the plain content with the class from `getHeroItemGlowStyle`; no class is built during render.
- [X] T022 Docs and verification for Phase 8. Update `docs/vision.md` §4.2's glow bullet: the equipped weapon and armor glow along their outline on the hero, in the run and on the Character screen; add a one-line decision-log row dated 2026-10-20. Add a quickstart "What the automated tests prove" row for the hero item glow (the T018/T021 tests). Run `npm run lint && npm run build && npm test`, `npm run typecheck:tests && npm run typecheck:cypress`, and `npm run verify:server` only if `src/types` or `src/data` changed, one after another. Run `cypress/e2e/upgrades.cy.ts` and `cypress/e2e/class-sets.cy.ts` once each with the local E2E rules (they touch the paper doll), at most 5 runs per spec.

**Dependencies**: T018 → T019 → T020 (checks T019 in a real run) → T021 → T022. T021 doesn't depend on T019/T020 but touches different files; run one at a time. Suggested batches: [T018–T020], then [T021–T022].

## Phase 9: Convergence

- [X] T023 Remove the stale `getGlowConfig(level)` line from the API list in `specs/010-upgrades-plus-15/contracts/visuals.md` (T019 removed the function; the run's glow now reads `GLOW_STEPS` through `HeroItemGlow`), so the contract matches `src/styles/tokens.ts` per plan: R12 / T019 (contradicts)
