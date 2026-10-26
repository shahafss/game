# Implementation Plan: 50 Stages with Stage-Based Gear Rarity

**Branch**: `013-stages-gear-rarity` (the user creates it from `dev`) | **Date**: 2026-10-23 (revised 2026-10-25) | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/013-stages-gear-rarity/spec.md`

## Summary

The five hand-written stages become **50 generated stages** (`buildStage(n)`): five themes with Roman tier numerals, 10/15/20/25/30 waves by block of 10, unlock only by clearing the stage before (research R1). Every wave rule takes the stage number: boss waves are the round waves only, with half a regular wave of company and `bossCount` bosses (1; 2 or 3 on the last boss wave of stages 21–40 / 41–50; always 5 on hard), and enemies scale per stage (HP and damage ×1.06, count +4% to ×2.5, speed +0.5% to +20%) on top of the per-wave curve (R2). The spawn interval shrinks with the count multiplier (floor 20 ms), so a wave's spawning takes about as long on every stage. A start-stage table lists today's four enemy types at stage 1 for feature 014.

Gear progresses **by tier, in order, through rarity bands by stage** (R3, user decision 2026-10-25 second round), never through the player's items: one new pure module `gearRarity`. Entry stages: uncommon 8, rare 15, epic 30, legendary 41; nothing drops below its entry stage. Inside a band, kills drop the newest tier at a share growing 10% → 90% and the tier below otherwise; elites get +30 points; a boss chest holds gold, diamonds and materials, plus by chance (25%, +25 points per later boss wave) one item of the stage's newest tier, or from stage 41 rarely a legendary (chest 0.5% → 2%, elite 0.05% → 0.2%). Legendary's stat multiplier goes 3.0 → 2.85 so +15 of a tier beats +8 of the next (FR-021). Reported, not asserted: a full 7-slot set of the newest tier takes about 1.3 h on stage 8, 0.9 h on 15, 0.6 h on 30; a legendary about every 18 h on stage 41 and 4.6 h on stage 50. How long a player stays in a band is set by the per-stage difficulty, tuned in Phase D toward leaving a band when that tier is around +8 to +10. Regular kills draw their new rarity after the base and elites keep rarity-then-base, so their bases are unchanged for a seed; chests draw gear chance, base, rarity (fixed count), gold, diamonds, materials (R4). Hard's gear chance per kill is a pure per-stage factor `hardGearChanceFactor(s)` (0.266 on stage 1 to 0.293 on stages 31–50) so a full hard run gives 1.5× a full normal run's items, chests included (R5).

The material budget becomes **per wave** on a new curve (0.01303 scrolls per wave on stage 1, gain 18.84, levelling 51.75, × wave count), and a boss wave's chest weight is shared by its bosses (R6). The pacing model's wave length is 22 s on stage 1, +0.2 s per stage, 30 s from stage 41. Fit: first Low scroll after 45 min; stage-5 common +10/+15 in 9.3/79.6 days; stage-20 rare +15 in 91.5 days; stage-50 epic +15 in 70.4 days; materials per hour never drop from one stage to the next (thinnest step 40→41, +0.2%). Run limits and the chest claim checks read the stage, and the server refuses a chest index at or above the run's possible boss deaths (R7). The lobby gets a jump bar (Frontier + five blocks) over the existing carousel (R8). Enemies beyond the 500-alive limit wait to spawn instead of being thrown away (R2), and a test-only switch, reachable only in development test runs, fills developer chests with gear for the browser tests (R13). `docs/vision.md` is updated (R11).

The first review's two spec conflicts were answered by the user on 2026-10-25 (spec Clarifications).

## Decisions at the gate (2026-10-26)

- Ladder between sources: chest ≥ elite ≥ regular on average, ties allowed (R3).
- No enemy is ever skipped: spawns beyond the 500-alive limit wait for room; one limit on every device, checked in Phase D (R2).
- A test-only switch makes a developer chest always hold gear in development test runs only, behind the existing production guards (R13).
- **Open, plan default:** a resumed run keeps the not-yet-spawned enemies of its wave (the heartbeat saves spawn progress, R2).
- Passive points and hero XP stay as they are; they move to the next feature together with chest drop options.

## Phase D additions (2026-10-26, user play-test)

- **Touch damage** (FR-023, R14): touching an enemy, elite or boss deals its damage, with one shared 400 ms touch window; the axe swing keeps its own rule but runs 2× faster (attack clips at 20 fps, 0.5 s loop). Pure helper `src/game/util/touchDamage.ts`, wired in `RunScene`'s two overlaps.
- **Nearest-target aiming** (FR-024, R15): one helper picks the closest enemy or boss; `CombatSystem`, `ProjectileAttack` and `HitscanLightning` use it; bosses lose their priority.
- **Stage difficulty** (SC-007): no retune now; the user re-tests stages 1, 10, 11 and 20 after FR-023/FR-024, and any retune of the per-stage scaling is a later fix task.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4 (Arcade); NestJS 11 + Drizzle ORM (server). No new dependency.

**Storage**: Postgres; no schema change, no migration (R10).

**Testing**: Vitest (client and server, PGlite), Cypress E2E (390×844)

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: one extra `rng()` draw per regular gear drop (only on a hit), no new per-kill work otherwise (the hard gear factor is computed once per run); wave definitions built once per wave start (as today); material scales once per run; up to 2.5× today's enemies per wave on late stages within the existing 500-enemy pool (frame rate judged in Phase D, SC-007)

**Constraints**: all drops server-decided from the seed with the same shared rules (FR-016); regular and elite draws keep their place, chests draw one item (SC-005); scroll rank odds, below-frontier factor and hard 1.5× material budget unchanged (FR-012, FR-013); gold/diamond/XP rules unchanged

**Scale/Scope**: about 100 players. 2 new shared files (`gearRarity.config.ts`, `gearRarity.rules.ts`), 9 shared files changed (stages config/rules, waves config, loot rules, rarity config, material drops config/rules, run limits, stage type), 3 server files (runs, claims, dev dto), 4 Phaser files (SpawnDirector, BossDirector, GearDropSystem, RunScene + wiring), 3 Vue files (StageCarousel, StageCard, new StageJumpBar), `docs/vision.md`

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | No new bridge event or payload; `run:wave-changed` keeps `isBossWave`. New `src/data` files are pure (no Vue/Phaser/DOM) and reach the server through `sync-shared.mjs`. The jump bar talks only to `useStageManager`. | ✅ |
| II Server-owned state | Unlocks stay server-decided from the checked end report (`markStageCompleted` only). Gear rarity, chest contents and material outcomes are derived by the server from the seed; the client's rolls are display copies. Run limits follow the new structure, so claims beyond it are refused. | ✅ |
| III Test-first | Every task starts with a failing test; the chest/base golden is captured before the loot rules change (T006); simulations pin SC-002/003/004/006. Tests that encode 5 stages, highest-wave unlocks, boss-only boss waves or wave-based rarity are updated in the task that changes the rule, with the reason. | ✅ |
| IV Style | TSX `defineComponent`, emotion object styles at the bottom, `rem`, no `any`, named constants for every tuning value. | ✅ |
| V Mobile/perf | Jump bar chips ≥ 2.75 rem; 50 cards rendered normally (small list); no allocation added to hot paths (wave definition per wave start; regular/elite rarity odds and the hard threshold computed once per run in `GearDropSystem`; chest odds per chest). | ✅ |
| VI Simplicity | Generated stages replace the list; `unlockCondition`, `evaluateUnlocks` and the wave-shift rarity weights are removed; one rarity module for all sources; no new abstraction beyond it. | ✅ |
| VII Security | Claim idempotency per (run, kind, index) and the chest-per-boss limit stay inside the locked transaction; a new pure check refuses chest indexes beyond the run's possible boss deaths (FR-017); the test-only chest switch (FR-022) applies only to dev runs, which the production server refuses and cannot enable (R13); no new endpoint. | ✅ |
| VIII Fair economy | No new currency or purchase; ledger records every grant as today; odds shown for spending are unchanged (no new spend). | ✅ |
| IX Portable run logic | Stage, wave, boss count, scaling, rarity, drop chance, budget rules and the spawn batch size (`spawnBatchSize`, R2) are pure in `src/data`; Phaser only places sprites and renders; randomness from the run seed's streams and labels. | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entry.

## Project Structure

### Documentation (this feature)

```text
specs/013-stages-gear-rarity/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── run-rules.md
│   └── stage-select-ui.md
└── tasks.md
```

### Source Code (repository root)

```text
src/types/stages.ts              # StageConfig: + stageNumber, − unlockCondition
src/data/
├── stages.config.ts             # STAGE_THEMES, buildStage, waveCountForStage, STAGES (50), stageNumberOf
├── stages.rules.ts              # markStageCompleted only; evaluateUnlocks removed
├── waves.config.ts              # stage-aware definitions, bossCount, count/speed/HP scaling, spawn interval ÷ count multiplier, ENEMY_START_STAGE
├── gearRarity.config.ts         # NEW: entry stages, band shares, elite bonus, legendary shares, chest gear chance
├── gearRarity.rules.ts          # NEW: newestTier, newestTierShare, gearRarityOdds, chestGearChance, rollRarityFromOdds
├── rarity.config.ts             # legendary statMultiplier 2.85; unused dropWeight removed
├── loot.rules.ts                # hardGearChanceFactor, gearDropChance(isElite, difficulty, stage), rollGearDrop(rng, source, stage), rollChestLoot (gear chance, 0–1 item, bossCount)
├── materialDrops.config.ts      # per-wave budget, curve gain/levelling
├── materialDrops.rules.ts       # materialBudgetCurve, per-wave budget × waves, boss weight per wave, chestMaterialChance
└── runLimits.ts                 # stage-aware timing, gold, gear/elite/material limits, bossesInWave, bossesUpToWave
src/game/
├── systems/SpawnDirector.ts     # stageNumber; bosses spawned at wave start alongside regulars
├── systems/BossDirector.ts      # stageNumber + difficulty: boss stats, chest rarity and material chance
├── systems/GearDropSystem.ts    # difficulty-aware chance; rollGearDrop with source and stage
├── util/buildRunRandomWiring.ts # unchanged API; stage table now stage-aware
└── scenes/RunScene.ts           # passes stageNumber/difficulty; restore uses stage stats
src/composables/useStageManager.ts   # frontierStageId, blocks for the jump bar
src/components/meta/
├── StageJumpBar.tsx             # NEW
├── StageCarousel.tsx            # hosts the jump bar; scrollToStage
└── StageCard.tsx                # "Stage N", "Clear <previous>" lock line
server/src/
├── runs/runs.service.ts         # unlock: markStageCompleted only
├── runs/claims.service.ts       # stage-aware chest and gear rules, chest_index_over_bosses; new roll signatures
├── runs/end-caps.ts             # stage-aware limits
└── dev/dev.dto.ts               # MAX_STAGES 50
docs/vision.md                   # §3, §4.2, §4.3, §4.4, decision log
tests/unit/..., server/test/..., cypress/e2e/stage-lock.cy.ts
```

**Structure Decision**: the existing layout. Rules in `src/data`, run code in `src/game/systems`, UI in `src/components/meta`, server changes in the existing services. One new rules module (`gearRarity`), because three sources share one curve.

## Design notes

- Decisions R1–R12: [research.md](research.md). Shared rule signatures and API behaviour: [contracts/run-rules.md](contracts/run-rules.md). Lobby: [contracts/stage-select-ui.md](contracts/stage-select-ui.md).
- **Order of work**: stages and waves first (everything reads them), then the golden capture, then rarity and loot, then the material budget and pacing, then run limits and the server, then the Phaser systems, then the lobby, then the docs. Each batch leaves client and server compiling and green.
- **Tuning knobs** (all in `src/data` configs, re-checked by tests): per-stage HP/damage, count and speed growth (Phase D timing); entry stages, band shares, elite bonus, legendary shares and chest gear chance (SC-002, FR-010); per-wave budget, gain, levelling and boss weight (SC-003, SC-004); the hard gear factor is derived, not tuned (SC-006).
- **Golden values** (SC-005): captured in T006, before T008 changes `loot.rules.ts`: for fixed seeds, the base of regular and elite drops only. Rarities, chest contents and material outcomes change by design (FR-008, FR-013, FR-016); T008 pins the new chest draw order instead.
- **Server shared code**: `server/src/shared` is generated by `sync-shared.mjs` at build; no manual copy.

## Complexity Tracking

No deviations.
