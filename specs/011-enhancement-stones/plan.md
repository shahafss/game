# Implementation Plan: Enhancement Stones and the Blacksmith Redesign

**Branch**: `011-enhancement-stones` | **Date**: 2026-10-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/011-enhancement-stones/spec.md`

## Summary

An **enhancement stone** gives a weapon, armor, helmet, gloves or boots 1–3 random options from one shared 12-row table (six stat percentages, six effects, each capped over all gear). A **Purity Stone** removes them so another stone can be tried. Both are server-held balances (two columns and two ledger deltas, like rare scrolls). Options live on the item row as jsonb. The server rolls with its crypto roll source inside the locked, idempotent action transaction (`enhanceItem`, `resetItemOptions`).

Options reach play through one pure path. `computeItemOptionTotals` caps them, `computeCharacterStats` applies the stat and crit options last, and `computeRunEffects` turns lifesteal, freeze, more gold and skill cooldown into a `RunEffects` block on `HeroLoadout`. The Character screen, the run and the server's run snapshot all use these functions, so they agree (SC-003). In the run, a small `HitEffects` system hooks the one damage choke point (`applyDamage`) for lifesteal and freeze; freeze draws from a new seeded stream.

Stones drop from enemies through two new claim kinds, `stone` and `purity`, on the existing claims route. The client draws the chance from a new seeded stream, and the server checks the index against a plausibility limit, the 007 gear pattern. Boss chests draw a stone and a Purity Stone after all existing draws, so existing chest loot is unchanged for a seed. Drop chances are tuned to the spec's targets (0.05 per full stage-1 run, 0.5 per full stage-5 run). That needs +2% per wave and +5% per stage instead of the spec's "about +4% / +25%" (research R5; accepted by the user at the Phase B gate, 2026-10-21; FR-008 amended).

The Blacksmith becomes one screen with an Upgrade | Enhance switch over one shared grid and two redesigned anvils, with no Equip on the anvil. The code is renamed so "enhancement" means stones only, and the ⭐ tab becomes "Skills". 010's dismantle scroll chance is removed.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4 (Arcade); NestJS 11 + Drizzle ORM (server). No new dependency.

**Storage**: Postgres. One migration `0003`: two stone balances, two ledger deltas, `items.options` jsonb, new check values ([data-model.md](data-model.md))

**Testing**: Vitest (client and server, PGlite), `test:pg` (Docker Postgres), Cypress E2E (390×844)

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: no allocation per hit or per kill (lifesteal, freeze and stone draws are plain numbers); the HP event for heals is throttled to 100 ms; option totals and effects are computed once per state change (`computed`/snapshot), never per frame; anvil animations use transform/opacity only

**Constraints**: every option roll on the server (FR-006); chest draw order unchanged for existing draws (FR-010); stones never bought (FR-020); options never change on upgrade (FR-013); 010 upgrade behaviour unchanged (FR-019)

**Scale/Scope**: about 100 players. 2 new shared files (option table and rules), 5 shared files extended (loot, limits, stats, streams, stages), 1 migration, 3 server services and 2 DTO files, about 12 Vue files (3 new: `BlacksmithView`, `UpgradeAnvil`, `EnhanceAnvil`; 2 renamed), 5 Phaser files, 1 new E2E spec

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | No new bridge event. Effects travel in `HeroLoadout` (already on `cmd:sync-loadout`); stones reach Vue from the server's claim answer, as loot does today. New `src/data` files are pure and synced by `sync-shared.mjs` (it copies the whole folder). Vue imports no Phaser code. | ✅ |
| II Server-owned state | Option rolls are drawn on the server (`ROLL_SOURCE`); stone and Purity balances and `items.options` are server state in `PlayerStateDto`. Enemy stone drops are granted by the server per claim, within limits from the stage, time, waves and drop table. | ✅ |
| III Test-first | Each task starts with a failing test (table, roll distribution, totals and caps, stats agreement, drop-rate simulation, golden chest loot, claims limits, enhance/reset atomicity, UI). Server tasks pass `verify:server`. Tests encoding the dismantle scroll (010) are updated in the task that removes it, with the reason. | ✅ |
| IV Style | TSX `defineComponent`, emotion object styles at the bottom, `rem`, no `any`. | ✅ |
| V Mobile/perf | Hit effects and drop draws allocate nothing; heal HP events throttled; freeze is a timestamp check in `Enemy.update`; stone drops use the existing `GearDrop` pool; lobby animations are transform/opacity with `translateZ(0)`; totals in `computed`. | ✅ |
| VI Simplicity | Stones are two counters beside rare scrolls (no materials layer); options are one jsonb column; stone drops reuse `GearDropSystem` and the claims route; the 803-line view is split by job. Removed: dismantle scroll chance and its helpers. Dev buttons behind `import.meta.env.DEV`. | ✅ |
| VII Security | Enhance and reset are one locked, idempotent transaction with refusals before any roll; the ledger's never-negative guard covers both stones; the existing per-account rate limit covers the new actions; the one-device rule applies. | ✅ |
| VIII Fair economy | Every stone and option change is a ledger entry. The 1/2/3 chances and every option range are shown before Enhance; Reset lists what is lost (FR-014). No shop entry; gems buy nothing here. "More gold" raises only gold earned in runs. | ✅ |
| IX Portable run logic | Option rolls, totals, caps, stat application, effects (heal, freeze roll, cooldown, gold), stone chances and limits are pure in `src/data`. Freeze and stone drops draw from new seeded run streams (`effects`, `stoneDrops`). | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entry.

## Project Structure

### Documentation (this feature)

```text
specs/011-enhancement-stones/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── player-api.md
│   └── blacksmith-ui.md
└── tasks.md
```

### Source Code (repository root)

```text
src/types/
├── item.ts                     # ItemOptionKind, ItemOption, Item.options?
├── character.ts                # RunEffects, NO_RUN_EFFECTS
├── currency.ts                 # CurrencyDelta + enhancementStones, purityStones
├── events.ts                   # HeroLoadout.effects
├── save.ts                     # stone drop kinds, StoneLootSnapshot, stone indices, RunLootSnapshot stones
└── api.ts                      # PlayerStateDto stones; enhanceItem/resetItemOptions actions + results;
                                # dismantle refund without scrolls; RunClaim kinds; claim/result stones; error codes; dev grant
src/data/
├── itemOptions.config.ts       # NEW: ITEM_OPTIONS, OPTION_COUNT_CHANCES, ENHANCEABLE_SLOTS, FREEZE_DURATION_MS, formatItemOption
├── itemOptions.rules.ts        # NEW: rollItemOptions, totals + caps, applyItemOptionsToStats, computeRunEffects,
                                #      lifestealHeal, rollFreeze, effectiveSkillCooldownMs, applyGoldBonus
├── characterStats.rules.ts     # options applied last; ignoreItemOptions
├── loot.config.ts              # stone base chance, multipliers, growth, purity divisor
├── loot.rules.ts               # stoneDropChance, purityDropChance, rollChestLoot stones (last), goldForKill bonus
├── runLimits.ts                # maxStoneDrops, maxPurityDrops
├── runRandom.ts                # streams stoneDrops, effects (optional on restore)
├── stages.config.ts            # stageNumberOf
├── upgrade.config.ts           # dismantle scroll chance removed
├── upgrade.rules.ts            # dismantle(item) without scrolls
└── playerMessages.ts           # 5 new codes
src/composables/
├── useUpgrade.ts               # RENAMED from useEnhancement.ts (upgrade + dismantle)
├── useEnhancement.ts           # NEW meaning: previewEnhance, enhanceItem, resetItemOptions
├── usePlayerActions.ts         # enhanceItem, resetItemOptions; NoticeScope "upgrade" + "enhancement"
├── useGameState.ts             # stones in state/snapshot/apply/merge/canAfford; GameStateSnapshot.effects
├── useCharacterStats.ts        # fromOptions; effect totals for the Character screen
├── useGameplaySync.ts          # forwards snapshot.effects in cmd:sync-loadout
├── useRunSync.ts               # stones in mergeRunGrant
├── usePersistence.ts           # new streams optional
└── useDevTools.ts              # stone grants
src/components/meta/
├── BlacksmithView.tsx          # RENAMED from EnhancementView.tsx: mode switch + grid + anvil; tooltip equip
├── UpgradeAnvil.tsx            # NEW: the 010 anvil content, redesigned, no Equip, no scroll notice
├── EnhanceAnvil.tsx            # NEW: options, counts, chances, option list, Enhance, Reset, reveal
├── SkillTreeView.tsx           # RENAMED from CharacterUpgradesView.tsx
├── NavigationShell.tsx         # tabs: blacksmith → BlacksmithView; upgrades → skills "Skills"
├── ItemTile.tsx, ItemCard.tsx, ItemTooltip.tsx   # option pip and option lines
└── CharacterStatsPanel.tsx     # options in stats; effects list
src/components/game/RunResultModal.tsx  # stones in loot
src/game/
├── systems/HitEffects.ts       # NEW: lifesteal + freeze per hit (pure rules, no allocation)
├── systems/GearDropSystem.ts   # stone/purity drops: draws, counters, pickup claims, snapshot
├── systems/SpecialSkillSystem.ts       # effective cooldown
├── systems/BossDirector.ts     # rollChestLoot with stage; chest gold bonus
├── entities/Enemy.ts           # hit listener; freeze state
├── entities/Boss.ts            # hit listener (lifesteal only)
├── entities/GearDrop.ts        # material payload, stone look
├── entities/Player.ts          # heal()
└── scenes/RunScene.ts          # wiring: effects, streams, kill gold bonus, frozen enemies deal no contact damage
server/src/
├── db/schema.ts                # columns + checks; migration 0003 via db:generate
├── player-core/ledger.service.ts        # stone deltas, NOT_ENOUGH_STONES / _PURITY_STONES
├── player-core/player-state.service.ts  # DTO stones; itemRowToDto options
├── player/actions.service.ts   # enhanceItem, resetItemOptions; dismantle without roll
├── player/dto/player-action.dto.ts      # two new action DTOs
├── runs/claims.service.ts      # stone/purity kinds, limits, chest stones, chest gold bonus, lootOf
├── runs/dto/run.dto.ts         # claim kinds
├── runs/runs.service.ts        # snapshotLoadout effects; old rows default
├── runs/end-caps.ts            # kill-gold cap × (1 + goldBonus)
└── dev/dev.dto.ts, dev.service.ts       # grant/reset stones; dev item options
docs/vision.md                  # §4.3 decided; decision log
tests/unit/..., server/test/... # see tasks
cypress/e2e/enhancement.cy.ts   # NEW
```

**Structure Decision**: the existing layout. Rules in `src/data`, UI in `src/components/meta`, run code in `src/game/systems` and entities, server changes in the existing services. No new module.

## Design notes

- Decisions R1–R16: [research.md](research.md). API deltas: [contracts/player-api.md](contracts/player-api.md). Screen hooks and texts: [contracts/blacksmith-ui.md](contracts/blacksmith-ui.md).
- **Drop-rate shape (R5)**, accepted by the user 2026-10-21 and written into FR-008: the spec's earlier "+4% per wave, +25% per stage" gives 1.33 stones per stage-5 run when stage 1 is at 0.05, so the plan uses +2%/+5% to meet both targets. A later retune changes only `STONE_WAVE_GROWTH`, `STONE_STAGE_GROWTH`, `STONE_BASE_CHANCE` and the SC-002 test targets change.
- **Chest draw order (R7)**: stone and Purity draws come after the wave-20+ scroll draw. A golden test captured *before* the change pins items, gold, diamonds and scrolls for fixed seeds. The more-gold bonus is applied to chest gold *after* the roll, so the roll's output is unchanged.
- **Old rows and saves**: `items.options` defaults to `[]`; `runs.loadout.effects`, `run_claims.granted` stones, resume snapshots' new streams, indices and stones all read missing as zero or fresh.
- **Rename order**: the rename (EnhancementView → BlacksmithView/UpgradeAnvil, useEnhancement → useUpgrade, Upgrades tab → Skills) lands first, in its own task with tests renamed, before any stone code uses the name `useEnhancement` again, so no batch has two meanings of one name.
- **Hard difficulty** gives about 5× the stones of normal, as it does for gear drops (5× enemies, 5 bosses per boss wave). The SC-002 targets are for normal difficulty.

## Complexity Tracking

No deviations.
