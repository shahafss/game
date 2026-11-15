# Implementation Plan: Spawns and dying enemies

**Branch**: `034-spawns-dying-enemies` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Status**: Approved by the user 2026-11-15 (with the three planner defaults: rush heading from the clamped middle, corpses freeze in the hero death phase, corpse cap 1,024)

**Input**: Feature specification from `specs/034-spawns-dying-enemies/spec.md`

## Summary

Two rules from the Unity rewrite plan. (1) Every enemy starts inside the map: rush lines, swarm clusters, the 220 px
push-out of edge spawns and splitter copies get the 48 px clamp that edge, ring and swarmer-group spawns already have;
the edge spawn point moves into a pure rule. (2) A killed enemy frees its slot at once, as today, but its sprite is
hidden and its 1,000 ms death clip plays on a separate view-only corpse sprite from a new bounded `CorpsePool`, so a new
spawn can never cut it short. Pool indices, `freeSlots()` and every RNG draw stay identical (research R1).

## Technical Context

**Language/Version**: TypeScript (strict), Vue 3 TSX + Phaser 4.0.0

**Primary Dependencies**: Phaser 4 (Arcade Physics, WebGL); no new dependency

**Storage**: N/A (no saved or server data changes)

**Testing**: Vitest + happy-dom (unit, Phaser mocks); Cypress for regression only

**Target Platform**: browser (desktop and phones), Capacitor later

**Project Type**: web game (client) + NestJS server (unchanged; shared rules copied by `sync-shared`)

**Performance Goals**: 60 fps with up to 3,000 live enemies on the reference phone; no extra run start or teardown cost

**Constraints**: allocation-free hot paths; bounded pool growth (constitution V); identical spawn and RNG sequences

**Scale/Scope**: about 8 source files, 1 new pool, 1 new rules file, ~8 test files

## Constitution Check

| Principle | Check |
|---|---|
| I Bridge-only boundary | No Vue or bridge change. Pass. |
| II Server-owned state | No player state or server change; `sync-shared` copies `eventShapes.rules.ts` and the new `spawnPoints.rules.ts`; the server does not call them. Pass. |
| III Test-first | Golden values and draw counts of today's spawn rules are pinned in tests **before** the change; corpse and kill-path tests written with the change. Pass. |
| IV Strict TS & style | No `any`, no semicolons, meaningful names. Pass. |
| V Mobile performance | `CorpsePool` prewarms 32 and grows by 32 to `CORPSE_CAP` 1,024 (constants in `src/data/crowd.config.ts`); per-kill handler bound once; full pool restarts the oldest corpse, allocating nothing. Pass. |
| VI Simplicity | One small pool and one small rules file; `isDying` paths removed. Pass. |
| VII Security | Not touched. Pass. |
| VIII Fair economy | Kill rewards unchanged (SC-005). Pass. |
| IX Portable logic | The edge spawn point moves from `StageDirector` into the pure `spawnPoints.rules.ts`; spawn randomness still comes from the server-seeded `spawn` stream. Pass. |

Re-check after design: pass, no Complexity Tracking entries.

## Project Structure

### Documentation (this feature)

```text
specs/034-spawns-dying-enemies/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/rules-and-pools.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/data/
├── eventShapes.rules.ts        # rush/swarm clamp (C1)
├── spawnPoints.rules.ts        # NEW: edge spawn point, clamp helper, constants (C2)
└── crowd.config.ts             # CORPSE_CAP, CORPSE_POOL_INITIAL, CORPSE_DEPTH
src/game/
├── entities/Enemy.ts           # die() without clip or callback; isDying removed (C3)
├── pools/EnemyPool.ts          # isDying special cases removed (C4)
├── pools/CorpsePool.ts         # NEW (C5)
├── systems/StageDirector.ts    # calls the rules; passes the inset bounds to rush/swarm
├── systems/EnemyAbilitySystem.ts  # splitter copies clamped (C6)
└── scenes/RunScene.ts          # builds CorpsePool; kill path; update; clearAll at boss start, DEV victory, shutdown()
tests/unit/
├── data/eventShapes.spec.ts, data/spawnPoints.spec.ts
├── pools/CorpsePool.spec.ts, pools/EnemyPool.spec.ts, systems/EnemyPoolVanish.spec.ts
├── entities/Enemy.spec.ts, game/enemyFreeze.spec.ts, game/runSceneObstacles.spec.ts, systems/obstacleAllocation.spec.ts
└── systems/StageDirector.spec.ts, systems/EnemyAbilitySystem.spec.ts
docs/unity-rewrite/inventory/   # 12 entry final; 03 and 10 lines marked "changed by 034"
ARCHITECTURE.md                 # pools/ line mentions corpses
```

**Structure Decision**: existing single client layout; server untouched apart from the automatic shared-rules copy.

## Order of work

1. Corpse pool, the new `die()`, the pool and scene changes and their tests (US1).
2. Pin today's spawn rule outputs (golden values, draw counts) in tests; then the clamp in rush, swarm, the new
   `edgeSpawnPoint`, swarmer groups and splitter copies (US2).
3. Docs: changes-log entry finalised, inventory lines 03 (behaviours 31, 33, 35, 107; edge case; oddities #1, #12) and
   10 (behaviour 28, oddity #1) marked as changed by 034; ARCHITECTURE.md pool list.
4. Gates: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests`, Cypress
   regression; the user's phone check.

The stories are independent; US1 goes first by priority.

## Complexity Tracking

None.
