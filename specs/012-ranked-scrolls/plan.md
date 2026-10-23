# Implementation Plan: Ranked Upgrade Scrolls and Materials as Inventory Items

**Branch**: `012-ranked-scrolls` | **Date**: 2026-10-21, drop model revised 2026-10-22 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/012-ranked-scrolls/spec.md`

## Summary

Upgrade scrolls get four ranks tied to rarity bands (Low = common + uncommon, Medium = rare, High = epic, Highest = legendary), and every upgrade from +1 costs 1/2/3 scrolls of the item's rank by 5-level step. Scrolls, Enhancement Stones and Purity Stones become one family of **materials**, shown as stacks of up to 5 in a new **Materials** tab of the inventory (the Weapon/Armor/Jewelry filters become **Gear | Materials** tabs on the Character screen and in the Blacksmith).

The server keeps **one count per (account, material)** in a new `player_materials` table; stacks are a pure view of that count (`toMaterialStacks`), which makes FR-009's stack rules hold by construction (research R2). Every material change goes through the ledger in a new `material_deltas` jsonb, guarded against going below zero inside the caller's locked, idempotent transaction (R3). Migration `0004` drops the three old counters after one `materials_reset` ledger entry per account explains the drop (FR-013, R4).

Drops follow one **stage-based model** (research R7, R8, R17, R18): each stage has a material budget per full normal run (scrolls, Enhancement Stones, Purity Stones) from a levelling formula on the stage number (0.18 / 0.11 / 0.022 on stage 1, ×4.54 on stage 5, ≈ ×20.5 at the limit; hard 1.5×). Per-kill and boss-chest chances are derived from the budget and the stage's wave table once per run (archetype weights, the boss as a heavy kill, so every boss chest can hold a scroll), so retuning waves keeps rewards per run. Scroll ranks follow stage odds (stage 1: 85/11/3.5/0.5%, levelling toward 40/30/20/10%). A below-frontier factor (full on the highest unlocked stage and 2 below, ×0.75 per further stage, floor 10%) is decided by the server at run start, stored on the run and applied on both sides. Kill scrolls use a new claim kind `scroll` and seeded stream `scrollDrops`, their rank derived from the run's seed per claim (R9); the chest's rank draw comes last (R10). The budget is tuned to the pacing target: on a stage-5 frontier at 1 h/day a common item reaches +10 in 12.0 days and +15 in 102.6 days (R18).

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4 (Arcade); NestJS 11 + Drizzle ORM (server). No new dependency.

**Storage**: Postgres. One migration `0004`: `player_materials`, `ledger_entries.material_deltas`, drop of three `player_states` columns, new check values ([data-model.md](data-model.md)).

**Testing**: Vitest (client and server, PGlite), `test:pg` (Docker Postgres), Cypress E2E (390×844)

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: one extra `rng()` draw and one multiply per non-boss kill, no allocation; the drop scales are computed once per run (a sum over ≤ 30 waves); scroll ground drops reuse the `GearDrop` pool; stacks and tabs computed once per state change (`computed`), never per render; tile animations transform/opacity only

**Constraints**: scroll rank and every material change decided on the server (FR-006, FR-014); chest pre-existing draws unchanged (FR-006, SC-005); materials never bought (Principle VIII); 010 gold/diamond/odds unchanged (FR-003); 011 stone rules unchanged

**Scale/Scope**: about 100 players. 5 new shared files (material type, materials config/rules, material drops config/rules), 6 shared files changed (upgrade config/rules, loot config/rules, run limits, streams), 1 migration, ledger + player state + actions + claims + dev on the server, about 12 Vue files (2 new: `MaterialTile`, `MaterialTooltip`), 4 Phaser files, 1 new E2E spec

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | No new bridge event; `run:loot-collected` changes its payload (`materials`) in `BridgeEventMap`. New `src/data`/`src/types` files are pure and reach the server through `sync-shared.mjs`. | ✅ |
| II Server-owned state | Material counts live only on the server (`player_materials`); the client's `state.materials` is filled from responses. Scroll ranks are derived on the server from the run seed; the below-frontier factor is decided by the server at run start and stored on the run; kill-drop claims are checked against `maxScrollDrops` with that factor. | ✅ |
| III Test-first | Each task starts with a failing test: rank map and roll, stacks, upgrade cost table, expected totals, drop-model simulation (budget, ranks, per minute, wave-table invariance), pacing test, chest golden (captured before the change), claims, ledger guard, migration, UI. Tests that encode rare scrolls or stone counters are updated in the task that changes them, with the reason. | ✅ |
| IV Style | TSX `defineComponent`, emotion object styles at the bottom, `rem`, no `any`. | ✅ |
| V Mobile/perf | One draw per kill, pooled drops, `computed` stacks; tabs are buttons ≥ 2.75rem tall. | ✅ |
| VI Simplicity | Counts, not stack rows (R2); one materials map replaces three counters on every path (state, DTO, ledger, claims, results, dev); no new module. Removed: rare scroll pill, inventory filters, the three counter columns and their code paths. The old ledger delta columns stay as history only (Principle VIII). | ✅ |
| VII Security | Upgrade, enhance and reset stay one locked, idempotent transaction with refusals before any roll; the ledger guard refuses a below-zero material and rolls the whole entry back; claims keep their per-(run, kind, index) idempotency and rate limit. | ✅ |
| VIII Fair economy | Every material change is a ledger entry, including the migration's reset (R4). The anvil shows rank, count needed, count owned and odds before the attempt. No shop entry; gems buy no material. | ✅ |
| IX Portable run logic | Budget, chances, rank odds, frontier factor, limits and stacks are pure in `src/data`; the kill draw uses the seeded `scrollDrops` stream, the rank the seed-derived per-claim stream. | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entry.

## Project Structure

### Documentation (this feature)

```text
specs/012-ranked-scrolls/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── player-api.md
│   └── inventory-ui.md
└── tasks.md
```

### Source Code (repository root)

```text
src/types/
├── material.ts                 # NEW: ScrollRank, MaterialId, MaterialCounts, MaterialStack
├── currency.ts                 # CurrencyDelta without the three counters
├── api.ts                      # PlayerStateDto.materials; Start/ResumeRunResponse.materialFactor; upgrade spent; RunClaim "scroll"; claim/result materials; dev grant
├── events.ts                   # run:loot-collected materials; cmd:start-run materialFactor
└── save.ts                     # scroll drop kind, ScrollLootSnapshot, nextScrollDropIndex, RunLootSnapshot.materials
src/data/
├── materials.config.ts         # NEW: MATERIALS, MATERIAL_IDS, SCROLL_RANK_BY_RARITY, MATERIAL_STACK_SIZE
├── materials.rules.ts          # NEW: scrollMaterialFor, toMaterialStacks, addMaterials
├── materialDrops.config.ts     # NEW: budgets, curve, weights, rank odds, frontier factor constants
├── materialDrops.rules.ts      # NEW: stageCurve, materialBudget, stageWaveTable, materialDropScales, materialDropChance, scrollRankOdds, rollScrollRank, materialFactor
├── upgrade.config.ts           # UpgradeStep.scrolls 1/2/3
├── upgrade.rules.ts            # UpgradeCost { scrolls, scrollMaterial }
├── loot.config.ts              # STONE_* and RARE_SCROLL_CHEST_CHANCES removed
├── loot.rules.ts               # stone chances removed; rollChestLoot(…, scales, stageNumber); ChestRoll.scrollRank (drawn last); chestMaterials
├── runLimits.ts                # maxScrollDrops; stone limits on the new scales; factor argument
├── runRandom.ts                # stream scrollDrops (optional on restore)
└── playerMessages.ts           # NOT_ENOUGH_SCROLLS text
src/composables/
├── useGameState.ts             # state.materials; applyServerState; canAfford; mergeRunGrant
├── useInventory.ts             # tab gear|materials, materialStacks; filters removed
├── useUpgrade.ts               # ranked scroll preview and missing reason
├── useEnhancement.ts           # stone counts from materials
├── useRunSync.ts               # claim/result materials
└── useDevTools.ts              # materials grant
src/components/meta/
├── InventoryGrid.tsx           # Gear | Materials tabs; materials grid
├── MaterialTile.tsx            # NEW
├── MaterialTooltip.tsx         # NEW
├── CurrencyBar.tsx             # scroll pill removed
├── UpgradeAnvil.tsx            # ranked scroll chip, owned count, rank-named reason
├── EnhanceAnvil.tsx            # counts from materials
├── BlacksmithView.tsx          # dev grant; material tap → tooltip, never anvil
└── StageCard.tsx               # "Material drops N%" below the frontier
src/components/game/RunResultModal.tsx  # scroll lines by rank
src/game/
├── systems/GearDropSystem.ts   # scrollDrops draw per non-boss kill; scroll drops, claims, snapshot
├── systems/BossDirector.ts     # chestMaterials
├── systems/RunLootLedger.ts    # materials
├── entities/GearDrop.ts        # scroll look
├── util/createLootCollectedHandler.ts  # materials
├── util/buildRunRandomWiring.ts       # scrollDrops stream, nextScrollDropIndex, materialFactor → drop scales
├── util/buildHeartbeatSnapshot.ts     # scroll drops in the resume snapshot
├── util/hydrateRunLoot.ts             # scroll drops restored with their index
├── util/spawnDebugGearDrop.ts         # dev spawn kind "scroll"
└── scenes/RunScene.ts          # wiring of the new stream; debug spawn handler
src/composables/usePersistence.ts       # isRunClaim + "scroll"; snapshot validation (nextScrollDropIndex); record materialFactor
server/src/
├── db/schema.ts                # player_materials; material_deltas; runs.material_factor; drops; checks; migration 0004
├── player-core/ledger.service.ts        # material deltas + guard
├── player-core/player-state.service.ts  # DTO materials; materialCounts()
├── player/actions.service.ts   # upgrade ranked scrolls; enhance/reset via materials
├── runs/runs.service.ts        # material factor at start (stored, returned on start and resume)
├── runs/claims.service.ts      # scroll kind, limit, rank; chest scales and materials; lootOf/storedGrant
├── runs/dto/run.dto.ts         # claim kind
└── dev/dev.dto.ts, dev.service.ts       # materials grant/reset
docs/vision.md                  # §4.2, §5.1, decision log
tests/unit/..., server/test/... # see tasks
cypress/e2e/materials.cy.ts     # NEW; upgrades.cy.ts, enhancement.cy.ts, run-loot.cy.ts updated
```

**Structure Decision**: the existing layout. Rules in `src/data`, UI in `src/components/meta`, run code in `src/game/systems`, server changes in the existing services. No new module.

## Design notes

- Decisions R1–R16: [research.md](research.md). API deltas: [contracts/player-api.md](contracts/player-api.md). Screen hooks and texts: [contracts/inventory-ui.md](contracts/inventory-ui.md).
- **Drop model (R7, R8)**: budgets per full normal run, scrolls / stones / purity: stage 1 **0.18 / 0.11 / 0.022**, stage 5 **0.82 / 0.50 / 0.10**, stage 50 3.39 / 2.07 / 0.41, stage 200 3.69 / 2.26 / 0.45; hard 1.5× per run, 0.75× per minute. Boss-chest scroll chances: stage 1 13.9%, stage 5 11.8 / 14.4 / 17.6%. Rank odds stage 1 → 5: Low 85 → 77%, Highest 0.5 → 2.2%. A retune changes only `materialDrops.config.ts`; the SC-002 and pacing tests re-check it.
- **Expected scrolls per item (R6)**: **5.4 to +5, 26.3 to +10, 224.7 to +15** (010: 100 rare scrolls to +15, none below +11).
- **Pacing (R18)**: stage-5 frontier, 1 h/day, 22 s per wave (measured at the Phase D gate; was 30 s), 50% wins, common item: **+10 in 8.8 days, +15 in 75.1 days** (±15% of 9 / 75, the target the user set at the Phase D gate; was 12.0 / 102.6 against 14 / 90). First Low scroll for a new player: mean about 32 minutes of stage-1 play.
- **Below-frontier factor (R17)**: decided at run start from the locked player row, stored in `runs.material_factor`, sent with start and resume, applied to kills, chests and limits on both sides, shown on the stage card.
- **Chest draw order (R10)**: every boss chest draws the scroll hit at the old position, then the stone and Purity draws, then the rank only on a hit. A golden test captured **before** the change pins items, gold and diamonds for fixed seeds; scroll and stone outcomes change by design (new chances).
- **Rename order**: the shared types and the materials map land first (one task), then the server (ledger → state/actions → claims → dev), then the client state, then the run, then the UI, so no batch has the old counters and the new map side by side for long. Server and client both compile at the end of each batch.
- **Old rows and saves**: old claim rows' scroll/stone numbers are ignored (balances were reset); a resume snapshot from before 012 maps its stone numbers into `materials`; the new stream and index read missing as fresh/0.

## Complexity Tracking

No deviations.
