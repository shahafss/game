# Implementation Plan: Drop Options on Chest Gear, Hero XP Curve and Per-Hero Passive Points

**Branch**: `014-drop-options-hero-xp` (the user creates it from `dev`) | **Date**: 2026-10-26 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/014-drop-options-hero-xp/spec.md`

## Summary

**Drop options** (R1–R4): `Item` gets a second option group, `dropOptions` (server column `items.drop_options`); `options` stays the stone group. A boss chest's gear item on an enhanceable slot rolls drop options with 3% chance, using feature 011's roll (1/2/3 at 65/27/8%). The new draws come after every existing chest draw, so all existing chest outcomes for a seed stay the same. Stones skip kinds already on the item; enhance and reset look only at stone options; caps sum both groups. The UI shows the two groups everywhere options appear today (R11).

**Hero XP** (R5, R6): a table-based curve, `100 + 10.05·L^2.76·e^(−L/18)` XP per level (level 10 ≈ 0.68 h, 25 ≈ 11.7 h, 50 = 60 h at a flat ≈13,640 XP/h). XP per wave scales with the pacing model's wave length, which moves into `src/data/pacing.config.ts`, and a win doubles the run's XP. A replay factor (×0.75 per stage beyond 2, floor 10%) is measured from the hero's own `highestClearedStage`, fixed at run start in `runs.xp_factor`, and shown per hero on the stage card.

**Passive points** (R7, R8): points are derived per hero: `(level − 1) − ranks spent`. The per-run grant and the shared balance go away. The tree is rebuilt as ranked nodes (1 point per rank) with exclusive forks: root 4 → 3 branches × 15 → 2 specializations × 30. Every path holds 49 points; 28 nodes, 6 builds; the node list is a proposal for the gate. The action becomes `rankUpSkillNode`.

**Balance** (R9): all enemy base HP × 88/12 (grunt 12 → 88). Per-stage HP growth goes 1.06 → 1.0372, so stage 20 has 2× stage 1; damage growth stays 1.06. A pure `hitsToKill` check pins mean hits 3 / 6 at stages 1 / 20 (per class: W 3/6, A 4/8, M 2/4).

**Data** (R10): migrations 0005–0007 add the new columns, write off and drops `player_states.passive_points`, and reset hero progression and skill trees.

## Decisions needed at the gate

1. **Balance target per class** (spec conflict, R9): ±1 hit per class at stage 20 is impossible, because class hit damage differs 2.5×. Plan default: the 3 / 6 target applies to the mean over the classes, with per-class hits reported (stage 20: Warrior 6, Archer 8, Mage 4).
2. **Passive tree content** (R8): approve or change the 28-node, 6-build proposal and its numbers.
3. **Boss and elite HP** (R9): scaled ×7.33 like the others (spec default). A stage-1 boss then takes about 267 Warrior basic hits before in-run power-ups. Alternative: a smaller factor for bosses and elites.
4. **Pacing model vs tougher enemies** (R5 risk): XP and material pacing assume 22–30 s waves. With 3–8 hits per enemy, real waves may run longer. Plan default: accept, measure in Phase D, retune in a follow-up if needed.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4 (Arcade); NestJS 11 + Drizzle ORM. No new dependency.

**Storage**: Postgres; migrations 0005–0007 (new columns, one dropped column, hero progress and tree reset).

**Testing**: Vitest (client + server with PGlite), Cypress E2E (390×844)

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: no new per-frame work. The chest roll gains 1 draw (up to 7 on a hit) per chest. Option totals are still computed once per loadout. The XP table is computed once at module load. Fork-lock checks walk at most 3 ancestors.

**Constraints**: server decides drop options, XP, levels and points (II); new draws go last (seed stability); option caps unchanged; stone and Purity Stone drop rates unchanged; unlocks unchanged (per player)

**Scale/Scope**: about 100 players. New files: `src/data/pacing.config.ts`, `src/data/combatBalance.rules.ts`, migrations 0005–0007. Shared files changed: item/api/skills types, itemOptions config/rules, loot.rules, itemFactory, heroes.config, passiveSkills config/rules, characterStats.rules, rewards.rules (grant removed), waves.config, materialDrops.rules (constants shared). Server: schema, runs.service, claims.service, actions.service, player-state.service, ledger.service, dev dto/service. Phaser: BossDirector (dropOptions into createItem). Vue: ItemOptionsList, ItemCard, ItemTooltip, ItemTile, EnhanceAnvil, UpgradeAnvil, SkillTreeView, usePassiveSkillTree, usePlayerActions, useGameState, StageCard, RunResultModal. Docs: `docs/vision.md`.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | No new bridge event. The chest roll stays inside Phaser's `BossDirector` → `createItem`; Vue reads drop options from server state. New `src/data` files are pure. | ✅ |
| II Server-owned state | Drop options are rolled by the server from the run seed; XP, xp factor, highest cleared stage, levels and points are computed by the server from the checked run result and locked state. Points are derived from server-owned XP and tree, so the client can't send a balance. | ✅ |
| III Test-first | Each task starts with failing tests: chest golden (existing draws unchanged), drop option distribution, stone exclusion, reset/enhance refusals, XP anchors and monotonicity, replay factor table, tree path sums and fork locks, hits-to-kill. Tests encoding the flat XP, per-run points, boolean tree or 1.06 HP growth are updated in the task that changes the rule, with the reason. | ✅ |
| IV Style | TSX `defineComponent`, emotion object styles at the bottom, `rem`, no `any`, named constants. | ✅ |
| V Mobile/perf | Tree canvas scrolls vertically; node buttons ≥ 2.75 rem; no hot-path allocation added. | ✅ |
| VI Simplicity | `options` kept (no rename); points derived instead of stored; `computePassivePointsReward`, the shared balance, `cost`/`prerequisites` and the old tree are removed; the wave-length model gets one home. | ✅ |
| VII Security | `rankUpSkillNode` keeps the locked-row transaction, idempotency and rate limits; refusals write nothing. The dev grant validates `dropOptions` like `options`; dev tools stay behind `DEV_TOOLS`. | ✅ |
| VIII Fair economy | Ledger entries for loot (drop options listed), dismantle, skill ranks and the write-off. The drop option chance is shown in the Enhance view; nothing is bought. | ✅ |
| IX Portable run logic | XP, factor, curve, tree rules, drop option roll and `hitsToKill` are pure in `src/data`; randomness only from the run seed's chest stream. | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entry.

## Project Structure

### Documentation (this feature)

```text
specs/014-drop-options-hero-xp/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── player-api.md
│   ├── rules.md
│   └── ui.md
└── tasks.md
```

### Source Code (repository root)

```text
src/types/item.ts, api.ts, skills.ts      # dropOptions; HeroProgressionDto; ranked nodes; error codes
src/data/
├── pacing.config.ts            # NEW: waveSeconds (moved from tests helper)
├── combatBalance.rules.ts      # NEW: heroHitDamage, hitsToKill
├── itemOptions.config.ts       # DROP_OPTION_CHANCE
├── itemOptions.rules.ts        # rollItemOptions(excluded), hasDropOptions, totals over both groups
├── loot.rules.ts               # ItemRoll.dropOptions; chest draws appended
├── itemFactory.ts              # dropOptions passthrough
├── heroes.config.ts            # XP table, heroXpForRun(stage), heroXpFactor
├── passiveSkills.config.ts     # new 28-node ranked tree
├── passiveSkills.rules.ts      # ranks, fork lock, available points, bonus
├── characterStats.rules.ts     # ranked passive bonus
├── rewards.rules.ts            # per-run point grant removed
└── waves.config.ts             # HP multiplier, split stage HP/damage growth
src/game/systems/BossDirector.ts          # dropOptions into createItem
src/composables/useGameState.ts, usePassiveSkillTree.ts, usePlayerActions.ts
src/components/meta/ItemOptionsList.tsx, ItemCard.tsx, ItemTooltip.tsx, ItemTile.tsx,
  EnhanceAnvil.tsx, UpgradeAnvil.tsx, SkillTreeView.tsx, StageCard.tsx
src/components/game/RunResultModal.tsx
server/src/db/schema.ts + server/drizzle/0005_*.sql
server/src/runs/runs.service.ts, claims.service.ts
server/src/player/actions.service.ts, dto
server/src/player-core/player-state.service.ts, ledger.service.ts
server/src/dev/dev.dto.ts, dev.service.ts
docs/vision.md
tests/unit/..., server/test/..., cypress/e2e/...
```

**Structure Decision**: the existing layout. Rules in `src/data`, server changes in the existing services, UI in the existing components. Two new pure modules: the pacing model (shared by a rule and the tests) and the balance check.

## Design notes

- Decisions R1–R12: [research.md](research.md). Types: [data-model.md](data-model.md). API: [contracts/player-api.md](contracts/player-api.md). Rule signatures: [contracts/rules.md](contracts/rules.md). UI: [contracts/ui.md](contracts/ui.md).
- **Order of work**:
  1. Drop options rules and types: chest golden first.
  2. Server for drop options and the stone/reset changes.
  3. UI for drop options.
  4. XP curve, factor and pacing module.
  5. Tree rules, config, migration, and the server and state for points, XP and the factor.
  6. Skills and stage card UI.
  7. Balance.
  8. Docs and E2E.
  Each batch leaves client and server compiling and green.
- **E2E risk**: ×7.33 enemy HP slows tests that clear waves (run-loot, boss). They already use `cmd:debug-invulnerable`; if kills become too slow, the balance task adds a dev-only "one-hit" debug flag next to it rather than weakening assertions.
- **Server shared code**: `server/src/shared` is generated by `sync-shared.mjs` at build.

## Complexity Tracking

No deviations.
