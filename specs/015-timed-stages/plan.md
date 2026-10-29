# Implementation Plan: Timed Stages (Survivor.io-style)

**Branch**: `015-timed-stages` (the user creates it from `dev`) | **Date**: 2026-10-28 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/015-timed-stages/spec.md`

## Summary

Waves go away everywhere: shared rules, API, server, snapshot, HUD and tests. A stage becomes **15:00 of stage time** with bosses at 05:00 / 10:00 / 15:00. The new shared rules are all pure and live in `src/data`:

- **Stage clock** (`stageClock.rules.ts`): stage time, phases and boss minutes.
- **Spawn schedule** (`spawnSchedule.rules.ts`): a closed-form spawn count `N(t)`, the enemy mix by time, and strength and gold growth by time (×3.5 HP/damage and ×2 gold over the stage).
- **Timeline** (`timeline.rules.ts`): rush, ring, swarm and mini-boss events generated from the stage number (R4).
- **Arena** (`arena.rules.ts`) and **crowd separation** (`crowdSeparation.rules.ts`, a spatial-grid solver on preallocated typed arrays).
- **XP gem tiers** (`xpGems.rules.ts`).

`waves.config.ts` becomes `enemies.config.ts`, which keeps only the archetype stats and `scaleEnemyStats(archetype, stageTimeMs, stage)`.

**Phaser**: the wave `SpawnDirector` is replaced by a `StageDirector`. It advances stage time, spawns the scheduled stream, fires timeline events and starts boss phases. A new `ArenaSystem` draws the wall and keeps the hero and the boss inside it. Starting a boss phase vanishes every regular enemy with no rewards. `EnemyPool` runs the separation pass each frame. Mini-bosses drop **small chests**, which become a new claim kind, `miniChest`, and replace the `elite` gear drop. `XpSystem` colours gems by tier and grants the XP directly when the gem pool is full. Pools are sized from one `ENEMY_CAP` constant: provisional 1,500, set in the Phase D stress test.

**Server**: the end report carries `stageTimeMs` and `bossesKilled`, and claims carry `stageTimeMs`. Every limit comes from the shared schedule and timeline (R7). Migration 0008 renames the wave columns and wipes runs and claims (data may be wiped).

**Pacing**: hero XP and the material budget are now per minute of stage time. Their constants are refit against a time-based frontier model (R9), so the per-hour anchors of features 012/013/014 hold within ±10%. A baseline fixture with today's per-hour values is recorded before any rule changes.

**HUD**: a full-width XP bar on top. The wave badge becomes a timer with boss warnings. New kill and gold counters. The result and resume screens show time and kills instead of waves.

## Decisions needed at the gate

These are plan defaults. The spec leaves them open or only names a range; each can be changed without re-planning.

1. **Dev run victory after a jump** (FR-014 vs FR-047): if a jump skips the 05:00 boss, a dev run can kill at most 2 bosses. Plan default:
   - The game declares victory whenever the 15:00 boss dies and reports the real `bossesKilled` (2).
   - The server's victory rule applies to non-dev runs. Dev runs skip it, like today's other dev-run limits (R7), so E2E victory tests still work.
   - A normal run cannot reach 15:00 without killing the 05:00 and 10:00 bosses.
2. **Spawn numbers and enemy mix** (FR-005, FR-008, R3), to be tuned in the Phase D play-test:
   - The stream starts at 1.2 enemies/s on stage 1 and rises to 3.6/s at 15:00. That is 2,160 regular enemies per full stage-1 run (today's average is 2.4/s).
   - Grunts only until 01:00, runners from 01:00, brutes from 03:00 and casters from 06:00.
   - Stage 1 now meets casters, which today never appear before stage 11. The archetype order is unchanged.
3. **Boss chest growth** (FR-045): boss k's chest rolls as today's wave-10k boss chest, so the three chests hold gear at 25 / 50 / 75%. Stages 1–20 used to have one boss chest per run and now have three. Gear per hour hardly moves, because kills give about 95% of the gear: on stage 1 that is about 24 kill items against 1.5 chest items per run. The spawn rate decides gear per hour, and the gear scarcity test reports it against the 013 information values (R9). Alternative: all three chests at the wave-10 values (25%).
4. **Hard bosses** (FR-015): hard bosses get HP ×2.0 and damage ×1.5 over normal. Tuned in play-test.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4 (Arcade); NestJS 11 + Drizzle ORM. No new dependency.

**Storage**: Postgres. Migration 0008:
- `player_states.highest_wave` → `best_stage_time_ms`.
- `run_claims.wave` → `stage_time_ms`.
- The claim kind check drops `elite` and adds `miniChest`.
- `runs` (and with them `run_claims`) are deleted, because data may be wiped.

**Testing**: Vitest (client + server with PGlite), Cypress E2E (390×844), plus a manual Phase D stress test and play-test on the user's phone.

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**:
- With `ENEMY_CAP` enemies alive and separation on, the game holds ≥ 55 fps on average (SC-004).
- Separation costs O(n × neighbours) per frame on a uniform grid, with no allocation.
- `N(t)` is closed form (O(1)), and the timeline is a precomputed array read through a cursor.
- The heartbeat snapshot holds at most 2,000 regular enemies.

**Constraints**:
- The server computes every limit from the same pure rules the game plays with (II, IX).
- Spawns skipped because the cap is full are never queued: server limits are maxima.
- Old snapshots are discarded (FR-042).
- No wave identifiers remain (FR-039; checked by a grep test, R13).

**Scale/Scope**: about 100 players.
- New pure modules: `stageClock.rules.ts`, `spawnSchedule.rules.ts`, `timeline.rules.ts`, `eventShapes.rules.ts`, `arena.rules.ts`, `crowd.config.ts`, `crowdSeparation.rules.ts`, `xpGems.rules.ts`. `waves.config.ts` is renamed to `enemies.config.ts`.
- Rewritten rules: `runLimits.ts`, `loot.rules.ts`, `materialDrops.rules.ts`/`.config.ts`, `gearRarity.rules.ts`/`.config.ts`, `heroes.config.ts`, `pacing.config.ts`, `stages.config.ts`, `combatBalance.rules.ts`.
- Phaser:
  - New: `StageDirector` (replaces `SpawnDirector`) and `ArenaSystem`.
  - Changed: `BossDirector`, `GearDropSystem`, `XpSystem`, `XpGem`, `EnemyPool`, `Enemy`, `Player` (arena clamp), `RunScene`, `buildHeartbeatSnapshot`, `hydrateRunLoot`, `spawnDebugGearDrop`, `buildRunRandomWiring`.
- Vue: `HudLayer`, `RunResultModal`, `StageCard`, `StageCarousel`, `ResumeRunModal`, `LevelUpModal` (flash delay), `useGameState`, `useRunSync`, `usePersistence`.
- Server: run DTOs, `end-caps.ts`, `claims.service.ts`, `runs.service.ts`, schema + migration, `player-state.service.ts`.
- Also: the E2E specs (`boss-resume`, `multi-device`, `hero-leveling`, `run-loot`), `cypress/support`, and `docs/vision.md`.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | New events are declared in `BridgeEventMap`: `run:stage-clock`, `run:run-counters`, `cmd:debug-jump-to-time`, `cmd:debug-spawn-crowd` and `cmd:debug-set-speed`. The DEV-only `DevControls.tsx` panel sends only bridge commands. `run:wave-changed` and `run:wave-break` are removed. The new `src/data` modules are pure (no Phaser, no Vue). | ✅ |
| II Server-owned state | The end report and claims are checked against limits computed from `src/data` rules and server wall time (R7). Mini-boss and boss chest contents are rolled on the server from the run seed. Hero XP and best stage time are granted by the server. | ✅ |
| III Test-first | Every new rule starts with failing unit tests. Wave tests are rewritten in the task that changes the behaviour, with the reason (FR-049). Today's per-hour values are pinned in a fixture before any rule changes (T002). | ✅ (see the cut-over note under Complexity Tracking) |
| IV Style | TSX `defineComponent`, emotion object styles at the bottom, `rem`, no `any`, named constants. | ✅ |
| V Mobile/perf | Separation uses typed arrays allocated once per run; `N(t)` is closed form; there is a timeline cursor; gem and projectile pools are sized from `ENEMY_CAP`; HUD events are throttled (≤ 10 Hz, only on change); the snapshot is capped. | ✅ |
| VI Simplicity | Wave code, the wave events, the `elite` claim kind, the break banner and `highestWave` are removed rather than kept. Each new module is one rule. `StageDirector` replaces `SpawnDirector` instead of wrapping it. Dev commands are gated by `import.meta.env.DEV`. | ✅ |
| VII Security | Claim and end-report validation is the same path with new fields. Refusals write review flags as today. Rate limits are unchanged. | ✅ |
| VIII Fair economy | Chest and material grants keep the ledger entries. The material budget per hour is unchanged (anchors pinned). | ✅ |
| IX Portable run logic | Clock, schedule, timeline, event shapes (`eventShapes.rules.ts`: ring, rush and swarm positions), separation, arena and gem tiers are pure in `src/data`. Phaser only places sprites at the positions they compute. Positions and directions come from the run's `spawn` stream (seeded). | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entry.

## Project Structure

### Documentation (this feature)

```text
specs/015-timed-stages/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── rules.md        # pure rule signatures (src/data)
│   ├── api.md          # end report, claims, player state, migration
│   └── bridge-ui.md    # bridge events, HUD, dev commands
└── tasks.md
```

### Source Code (repository root)

```text
src/data/
├── stages.config.ts          # stageLengthMs, bossTimesMs; waveCountForStage removed
├── stageClock.rules.ts       # NEW: phases, boss minutes, warning window, jump
├── enemies.config.ts         # RENAMED from waves.config.ts: archetype stats, scaleEnemyStats(time)
├── spawnSchedule.rules.ts    # NEW: N(t), compositionAt, stat/gold growth, hard density
├── timeline.rules.ts         # NEW: stageTimeline (rush/ring/swarm/miniBoss), counts by time
├── eventShapes.rules.ts      # NEW: ring/rush/swarm spawn positions (pure, seeded rng, out buffers)
├── arena.rules.ts            # NEW: arena centre clamp, circle clamp
├── crowd.config.ts           # NEW: ENEMY_CAP, SEPARATION_SPACING, masses, snapshot max
├── crowdSeparation.rules.ts  # NEW: grid build + separation/steering into typed arrays
├── xpGems.rules.ts           # NEW: gemTier(value)
├── runLimits.ts              # time-based limits
├── loot.rules.ts             # boss chest by boss index, rollMiniChestLoot, goldForKill(time)
├── gearRarity.rules.ts/.config.ts   # chestGearChance(bossIndex)
├── materialDrops.rules.ts/.config.ts # per-minute budget, scales from schedule
├── heroes.config.ts          # heroXpForRun(stageTimeMs, victory)
├── pacing.config.ts          # time-based frontier model constants (boss fight seconds)
└── combatBalance.rules.ts    # hits at stage time 0
src/types/api.ts, save.ts, stages.ts, events.ts
src/game/systems/StageDirector.ts (NEW, replaces SpawnDirector.ts), ArenaSystem.ts (NEW),
  BossDirector.ts, GearDropSystem.ts, XpSystem.ts
src/game/entities/Enemy.ts, XpGem.ts, Player.ts, Chest.ts, GearDrop.ts
src/game/pools/EnemyPool.ts
src/game/scenes/RunScene.ts
src/game/util/buildHeartbeatSnapshot.ts, hydrateRunLoot.ts, spawnDebugGearDrop.ts, buildRunRandomWiring.ts
src/game/PhaserBridge.ts
src/components/game/HudLayer.tsx, RunResultModal.tsx, LevelUpModal.tsx
src/components/meta/StageCard.tsx, StageCarousel.tsx, ResumeRunModal.tsx
src/composables/useGameState.ts, useRunSync.ts, usePersistence.ts
server/src/runs/dto/run.dto.ts, end-caps.ts, claims.service.ts, runs.service.ts
server/src/db/schema.ts + server/drizzle/0008_*.sql
server/src/player-core/player-state.service.ts
tests/unit/..., tests/unit/data/helpers/frontierModel.ts, tests/unit/data/fixtures/pacingBaseline.ts (NEW)
server/test/runEnd.spec.ts, runClaims.spec.ts, ...
cypress/e2e/boss-resume.cy.ts, multi-device.cy.ts, hero-leveling.cy.ts, run-loot.cy.ts; cypress/support/*
docs/vision.md
```

**Structure Decision**: the existing layout. Each rule gets its own pure module in `src/data`, and Phaser gets one new orchestrating system and one rendering system. `RunScene` keeps orchestration only (VI).

## Design notes

- Decisions R1–R14 are in [research.md](research.md). Types and the snapshot: [data-model.md](data-model.md). Rule signatures: [contracts/rules.md](contracts/rules.md). API and migration: [contracts/api.md](contracts/api.md). Bridge, HUD and dev commands: [contracts/bridge-ui.md](contracts/bridge-ui.md).
- **Order of work** (task phases):
  1. Setup: pin today's per-hour baseline values and the run-lengths model.
  2. New pure rules side by side with the wave rules: additive, green.
  3. Cut-over of the shared rules, types, server and Phaser to time (the wave rules are deleted). Green at the end of the phase.
  4. Crowd: separation and the cap.
  5. HUD, gems and screens.
  6. Resume and dev tools.
  7. E2E specs and docs.
  8. Phase D: the stress test (cap, snapshot max) and the play-test (spacing, spawn numbers) on the user's phone.
- **Server shared code**: `server/src/shared` is generated by `sync-shared.mjs` at build.
- **E2E risk**: a 15-minute stage is too long for E2E. Tests use `cmd:debug-jump-to-time`, snapshot seeding and `cmd:debug-trigger-victory`; none waits for real stage time.
- **Performance risk**: Arcade physics with 1,500–2,000 bodies, plus their overlaps with projectiles and the hero, is the main cost, not the separation pass. The stress test measures the whole frame. If the user's phone misses 55 fps at 1,000, the plan's fallback is to turn off Arcade bodies for enemies outside the camera view plus a margin. That would be its own task, added at Phase D.

## Complexity Tracking

No deviations.

**Cut-over note (Principle III)**: `RunClaim.wave`, `EndRunRequest.survivedWaves`, `MidRunSnapshot.currentWave` and `WaveDefinition` are shared by client, server and tests, so the full gate cannot pass between the Phase 3 tasks. Principle III still holds:
- Each Phase 3 task starts with its failing tests, and its own unit tests pass when it is finished.
- No Phase 3 task (T008–T020) is marked done (`[X]`) until T021's full gates pass. They are then marked done together.
- Phase 3 is one implementation batch sequence and one review unit.

Keeping both the wave and the time fields during a transition was rejected: it would mean dual code paths in every consumer and a second removal feature (VI).
