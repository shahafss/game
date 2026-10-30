# Implementation Plan: First Five Enemy Types and Combat Balance

**Branch**: `016-enemy-types-balance` (created by the user) | **Date**: 2026-10-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/016-enemy-types-balance/spec.md`

## Summary

Five enemy types with real behaviour join grunts, runners and brutes; the stat-only caster goes away. The types are Swarmer, Shaman, Bomber, Shieldbearer and Splitter (with its copy).

**Shared rules** (`src/data`, pure, read by the server):
- A type table with start stages, stats, traits (behaviour, melee or not, look) and mass (R1).
- `featuredTypes(s)`: at most 3 special types per stage by rotation, with entry minutes from 06:00 down to 02:00 (R4).
- `compositionAt(s, t)` adds the active featured types to the time bands.
- Pure behaviour helpers: ranged steering, the bomber state step, shield turn and block, split shares, swarmer offsets, and bolt stepping on typed arrays (R5–R9).
- Material weights and a gear-chance share, so a Splitter family drops what one Splitter would (R10).
- The server's limit functions are unchanged; a worst-case test proves they hold (R11).

**Phaser**:
- `Enemy` gains per-type state and a behaviour switch.
- `EnemyPool` reports ability events (shot, blast) through one listener.
- New `EnemyBoltSystem` (200 pooled bolts) and `EnemyAbilitySystem` (blasts, the split queue, copies).
- `StageDirector`: swarmer groups, a DEV feature override, and DEV spawn by type.
- `RunScene`:
  - the Shieldbearer block in the projectile overlap;
  - no touch or swing damage from shamans and bombers;
  - the Splitter reward rules;
  - wiring of the new systems.

**Balance**: `combatBalance.rules.ts` becomes a time-to-kill model with three reference heroes (base, band-geared, card build) (R3).
- The plan probe (R0) showed that both TTK targets could not hold on stage 1, and that the reference hero kills grunts several times faster than 2.5 s today.
- The user chose the band-geared target, with a +0 set as the reference (plan review round 1). Enemy HP gets a new per-stage rule: a growth per band plus one step per band entry, with a refit multiplier. The boss gets its own factor so fights stay near the pacing model's 45 s (R2).

**Dev tools**: spawn any type ×1/×10/×50, a feature override, and DEV STATS with TTK by type, kills/min, damage taken/min and bolts alive (R13).

**Resume**: the snapshot saves each enemy's new type and the copies' reward share. Old snapshots are discarded (R12).

## Decisions needed at the gate

These are plan defaults; each can change without re-planning. The user's answers from the Phase B probe and plan review round 1 are in the spec's Clarifications and are not repeated here:
- band-geared target;
- 80% win rate for the level model;
- bolt life 3.0 s;
- guaranteed first spawn;
- the +0 reference set;
- no swarmer one-hit target.

1. **Enemy HP rule and size of the change** (R0, R2):
   - Per-stage HP growth (1.0372) is replaced by a growth per band (about 1.02–1.03), plus an HP step at each band entry (stages 8, 15 and 30).
   - Regular HP becomes about ×3.6 (common band) to ×5.7 (epic band) of today's, so the +0-set reference hero takes 2.5 s.
   - On stage 1 a hero with only the common +0 weapon then takes about 5–6 s per grunt; the full common +0 set (about 0.2 h of drops) brings it to 2.5 s, and +8 roughly halves it.
   - The exact constants come from the fit task (T022).
2. **Kill rate against the stream** (R2, plan review C3): a single target every 2.5 s against 1.2–3.6 spawns/s leaves the crowd to area hits (sword arc, pierce, chain, cards). The pacing model assumes every scheduled enemy dies. If real kills fall short, materials, gear and kill gold per hour fall below the vision 4.4 figures. Plan default: measure kills/min against the schedule in Phase D (DEV STATS) and decide then; nothing in 016 changes the pacing model.
3. **Bosses and mini-bosses** (R2):
   - The boss gets `BOSS_HP_FACTOR`, fitted so the reference hero kills boss 1 in about 45 s (bound 45 s ± 50%), which keeps the pacing model's fight length.
   - The mini-boss keeps ×10 grunt HP, about 25–35 s; reported. **Superseded in Phase C (user, 2026-10-30, T034):** the mini-boss has 50% of the boss HP of the same stage and minute (`ELITE_BOSS_HP_SHARE`), about 12–13 s at 00:00 for the band-geared hero.
4. **Mix weights** (R4): swarmer 1.5 per draw (a group of 8–12, so about 13% of enemies), shaman 8, bomber 8, shieldbearer 6, splitter 6, against the base mix of 100.
5. **Material weights** (R10): swarmer 0.25; shaman, bomber, shieldbearer and splitter 3 (never above the brute's 3, so the material limits' best chance does not rise); a copy 1.
6. **Splitter parent counts as a kill** (R9): it gives nothing, but the kill counter counts it.
7. **A swarmer drawn inside an event is one swarmer**: only stream draws spawn a group (R4).
8. **Bolts and blasts** deal raw damage (like touch and swing) and skip the touch window and the hurt cooldown: each bolt or blast hits once. A boss minute clears bolts in flight (R6, R7).
9. **Reference card table** (R3, FR-025):
   - 03:00 Sharper Strikes 1, Critical Eye 1;
   - 06:00 Sharper Strikes 2, Critical Eye 1, Deadly Strikes 1, Rapid Fire 1;
   - 09:00 Sharper Strikes 3, Critical Eye 2, Deadly Strikes 2, Rapid Fire 1;
   - 12:00 Sharper Strikes 3, Critical Eye 3, Deadly Strikes 3, Rapid Fire 1, Prismatic Surge 1.
10. **An old snapshot discards the whole active-run record** (R12), including its pending claims, once after the update (data-wipe policy).

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4 (Arcade); NestJS 11 (server, untouched apart from the synced shared rules). No new dependency.

**Storage**: none new. No migration. The client resume snapshot changes shape (old ones are discarded).

**Testing**:
- Vitest for the pure rules and for systems with mocks (`tests/unit/data`, `tests/unit/systems`);
- the server tests through `npm run verify:server`;
- one Cypress spec for the dev tools;
- Phase D on the user's phone.

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: 3,000 enemies with every new type and 200 bolts at the 015 frame rate (FR-021, SC-006). No allocation per frame.

**Constraints**:
- Principles I, II and IX: every rule is pure in `src/data` and shared with the server.
- Server limits unchanged (FR-018).
- DEV tools gated (VI).

**Scale/Scope**: about 8 new or rewritten pure modules, 2 new Phaser systems, changes to `Enemy`, `EnemyPool`, `StageDirector`, `RunScene`, `GearDropSystem`, `DevControls`, `PerformanceOverlay`, `usePersistence`, and the balance, spawn, limit and material tests.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Bridge-only boundary | New dev commands and the dev-combat event are declared in `BridgeEventMap`. Vue reads them through the bridge only. `src/data` imports no Phaser and no test helper; the level helper stays in `tests/` and is passed in as a number | ✅ |
| II. Server-owned state | Rewards stay within the server's limits, which are computed from the same shared rules. No client state is trusted. The split rules keep the totals of one Splitter | ✅ |
| III. Test-first | Each rule task starts with a failing spec. The 014 hits-to-kill test is replaced in the same task as the model, with the reason (its targets are superseded by FR-024). The worst-case limit test is new | ✅ |
| IV. Strict TS & style | Unions instead of strings, no `any`, emotion object styles, `data-testid` | ✅ |
| V. Mobile performance | Bolts, blasts and the split queue are preallocated; the composition cache allocates nothing on a hit; behaviour state is plain fields; the Phase D phone check | ✅ (phone check in Phase D) |
| VI. Simplicity | Two focused systems; one trait table instead of subclasses; DEV code under `import.meta.env.DEV`; the caster and the hits model are removed, not left behind | ✅ |
| VII. Security | No server endpoint changes | ✅ |
| VIII. Fair economy | No currency path changes. Drops still come from server-checked claims | ✅ |
| IX. Portable run logic | Placement, groups, behaviour decisions, splits, bolt motion and block rules are pure functions. Phaser only renders and feeds input. Randomness comes only from the run's `spawn` stream | ✅ |

Post-design re-check: no violations; Complexity Tracking stays empty.

## Project Structure

### Documentation (this feature)

```text
specs/016-enemy-types-balance/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── rules.md
│   └── bridge-ui.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
src/data/
├── enemies.config.ts           # types, traits, stats, HP rule (R1, R2)
├── enemyTypes.config.ts        # NEW behaviour and placement constants
├── featuredTypes.rules.ts      # NEW featured set and entry minutes (R4)
├── spawnSchedule.rules.ts      # mix with featured types, swarmer group size, slotsPerDraw
├── enemyBehaviour.rules.ts     # NEW ranged steering, bomber, shield, split, offsets, gear share
├── enemyBolts.rules.ts         # NEW bolt buffers and stepping
├── crowd.config.ts             # masses (no caster)
├── materialDrops.config.ts     # weights (R10)
├── materialDrops.rules.ts      # slot-share weighting
└── combatBalance.rules.ts      # TTK model, reference heroes, card table (R3)
src/types/
├── save.ts                     # EnemySnapshot
└── events.ts                   # dev commands, run:dev-combat
src/game/
├── entities/Enemy.ts           # per-type state, behaviour switch, looks
├── pools/EnemyPool.ts          # ability listener, vanish(enemy)
├── systems/EnemyBoltSystem.ts      # NEW
├── systems/EnemyAbilitySystem.ts   # NEW blasts, split queue, copies
├── systems/DevCombatStats.ts       # NEW (DEV)
├── util/buildHeartbeatSnapshot.ts  # enemy types, copy shares, forcedEntryCount
├── systems/StageDirector.ts    # groups, override, spawn by type
├── systems/GearDropSystem.ts   # splitter and copy shares
└── scenes/RunScene.ts          # wiring, shield block, melee flag, splitter rewards, snapshot
src/components/game/
├── DevControls.tsx
├── DevCombatPanel.tsx          # NEW (DEV, mounted under import.meta.env.DEV &&)
└── PerformanceOverlay.tsx      # mounts DevCombatPanel
src/composables/usePersistence.ts   # archetype validation
tests/unit/data/                # featuredTypes, enemyBehaviour, enemyBolts, spawnSchedule, enemies, combatBalance, runLimits, materialDrops, ...
tests/unit/data/helpers/frontierModel.ts   # bandGearedLevel, FIRST_WIN_RATE; slot-share weighting
tests/unit/systems/             # EnemyBoltSystem, EnemyAbilitySystem, GearDropSystem, StageDirector
cypress/e2e/dev-enemy-types.cy.ts
docs/vision.md                  # 4.4, 4.4a
```

**Structure Decision**: the existing single client tree plus the independent `server/` project. The server gets the rules only through `sync-shared.mjs`, so it has no source change.

## Complexity Tracking

No violations.
