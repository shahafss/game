# Implementation Plan: Opening balance

**Branch**: `041-opening-balance` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md) | Plan APPROVED by the user 2026-12-02 after 2 review rounds (no round 3), including FR-006 (grunt and runner only) and FR-011 (7 to 13 s)

**Input**: Feature specification from `specs/041-opening-balance/spec.md`

## Summary

Retune the opening of every stage with numbers only: regular enemies die to one basic attack for the first 2:00, their
HP and damage then rise in five steps (2:00, 5:00, 7:30, 10:00, 12:30) instead of smoothly, enemies arrive at 0.7 a
second for the first 30 s and climb to 2 a second at 2:00 with the full-stage total unchanged, the run level curve
gives the first level-up at about 9 s (7 to 13 s over the stages) and level 6 or 7 by 2:00, and the first mini-boss comes at 3:00. The balance model
gains a crowd check (kills per second against arrivals). Everything is done in five pure rule modules under
`src/data/` that the game and the server already share; no Phaser system, Vue component, bridge event or server source
changes (research R1).

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX), Phaser 4, Vite, Vitest + happy-dom; NestJS server reading `src/data` through
`server/scripts/sync-shared.mjs`

**Storage**: none new. A run saved before this feature may be discarded (FR-021); saved enemies keep their saved
strength as today

**Testing**: Vitest for the rule modules and the balance model; `npm run verify:server`; the existing Cypress specs at
the end

**Target Platform**: web (mobile-first)

**Project Type**: game client (Vue + Phaser) with a NestJS server sharing `src/types` and `src/data`

**Performance Goals**: no change on the frame path: `scaleEnemyStats`, `spawnRateAt` and `scheduledSpawnsBy` stay
O(1) with no allocation (a lookup in a 6-row frozen table, a 3-segment closed form)

**Constraints**: constitution IX (pure, deterministic, shared rules); the game and the server must compute identical
counts; boss and mini-boss strength unchanged

**Scale/Scope**: 5 rule modules, about 14 test files, `docs/vision.md`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Bridge-only boundary | No bridge event changes. Edited modules are in `src/data/` and import only `@/types` and `@/data`. | Pass |
| II. Server-owned state | No player state changes. The server validates runs with the same synced rules (kill, gold, level limits follow the new schedule and curve). | Pass |
| III. Test-first | Every task starts with failing tests for the new numbers; each changed expectation in an existing test carries the reason (feature 041, research R-number). | Pass |
| IV. Strict TS & style | Frozen typed tables, no `any`, house style. | Pass |
| V. Mobile performance | Table lookup and closed forms only; no per-frame allocation; total enemies per stage unchanged, cap untouched. | Pass |
| VI. Simplicity | No new module or system: two step tables, three rate segments, one two-part level curve, one new start constant. `TIME_HP_DAMAGE_RISE` stays for bosses and elites only. | Pass |
| VII. Security | No server, auth or secrets change. | Pass |
| VIII. Fair economy | Full-stage kills unchanged, so kill gold and kill limits stay; 2 fewer mini-boss chests per run on stage 1 (research R5) is reported to the user at the gate; no currency rule changes. | Pass |
| IX. Portable run logic | All changes are pure functions of stage number, difficulty and stage time in `src/data/`. | Pass |

Post-design re-check (after Phase 1): unchanged, all pass. No Complexity Tracking entries.

## Design

Details and reasons are in [research.md](research.md); shapes in [data-model.md](data-model.md); function contracts
in [contracts/balance-rules.md](contracts/balance-rules.md).

1. **Strength steps** (`src/data/enemies.config.ts`, R2): `REGULAR_STRENGTH_STEPS`, a frozen table of
   `{ fromFraction, hp, damage }` rows; `regularStrengthAt(stageNumber, stageTimeMs)` returns the row. In
   `scaleEnemyStats`, regular archetypes use the row's factors; `boss` and `elite` keep
   `TIME_HP_DAMAGE_RISE ** fraction` for HP and damage. Speed, XP and gold are untouched.
2. **Arrival rate** (`src/data/spawnSchedule.rules.ts`, R3): `SPAWN_RATE_KNOTS` (fraction, rate) with the end rate
   derived from `FULL_STAGE_SPAWNS_STAGE_1 = 2160`; `spawnRateAt` interpolates; `scheduledSpawnsBy` integrates the
   segments in closed form. `BASE_SPAWN_RATE` and `SPAWN_RATE_GROWTH` are removed (no reader is left).
3. **First mini-boss** (`src/data/timeline.rules.ts`, R5): `FIRST_MINI_BOSS_MS = 180_000` replaces the
   two-thirds-of-an-interval start.
4. **Level curve** (`src/data/runLevel.rules.ts`, R4): `baseXpRequired` becomes the two-part curve.
5. **Balance model** (`src/data/combatBalance.rules.ts`, R6): `arrivalRate`, `killCapacity`, the crowd and step
   sections of `balanceReport`.
6. **Docs** (`docs/vision.md`, FR-020).

Order: 1 → 2 → 3 → 4 → 5 → pacing and limit tests → server and E2E verification → docs → play-test. Steps 1 to 4
touch different modules but share test files (`runLimits.spec.ts`, pacing specs), so they run one at a time.

Model choice for the implementer (project rule: logic that must match the server): Opus at xhigh for steps 1 to 4
(tasks T001 to T004); Sonnet for the rest.

## Project Structure

### Documentation (this feature)

```text
specs/041-opening-balance/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/balance-rules.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
src/data/
├── enemies.config.ts          # strength steps for regular enemies; boss and elite keep the smooth rise
├── spawnSchedule.rules.ts     # piecewise-linear arrival rate, closed-form count
├── timeline.rules.ts          # first mini-boss at 3:00
├── runLevel.rules.ts          # two-part level curve
└── combatBalance.rules.ts     # arrivalRate, killCapacity, report sections

tests/unit/data/
├── enemies.spec.ts, spawnSchedule.spec.ts, timeline.spec.ts, runLevel.rules.spec.ts
├── combatBalance.spec.ts      # one-hit, two-hit, crowd checks; report
├── runLimits.spec.ts, materialDrops.spec.ts, lootRules.spec.ts
└── gearScarcity.spec.ts, materialPacing.spec.ts, helpers/frontierModel.ts

tests/unit/systems/            # StageDirector.spec.ts, LevelUpDirector.spec.ts (fixed numbers only)
tests/unit/persistence/        # heartbeatSnapshot.spec.ts (fixed numbers only)
server/test/                   # only tests with fixed kill, level or mini-boss numbers
docs/vision.md
```

**Structure Decision**: no new files in `src/`; the feature edits five existing pure rule modules and their tests.

## Complexity Tracking

No violations.
