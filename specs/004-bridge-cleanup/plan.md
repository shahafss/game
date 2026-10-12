# Implementation Plan: Phaser → Vue Boundary Cleanup

**Branch**: `004-bridge-cleanup` | **Date**: 2026-10-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/004-bridge-cleanup/spec.md`

## Summary

Remove every import from `src/game/` into Vue code and give persistent progress one write path.
Pure helpers move to `src/data/` (`createItem` → new `itemFactory.ts`, `computePassiveBonus` →
`passiveSkills.config.ts`, new `heroXpForRun` in `heroes.config.ts`); the unused
`SkillTreeSystem` is deleted. Hero data reaches Phaser through a new `cmd:sync-loadout` event
whose latest payload `PhaserBridge` caches for `RunScene.create()`. A new long-lived Vue module,
`useGameplaySync`, installed once in `App`, pushes the loadout and applies every run-caused write:
`meta:loot-granted` → `grantLoot`, `run:heartbeat` → `setActiveRun`, `run:ended` → clear the
saved run, highest wave, kill gold (new `killGold` field), hero XP, passive points and stage
unlocks, and publishes a `RunResult` that `RunResultModal` now only displays. Surrender from the resume dialog also goes through it (`applySurrender`), so every run-outcome write lives in one module. This removes the
"Level up!" ordering dependency. An ESLint `no-restricted-imports` guard (tested through the
ESLint API) blocks regressions in both directions and keeps `src/data/`+`src/types/` pure, and Constitution I's legacy-debt list is
removed (v1.1.0). Save format unchanged. See [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), TSX via `@vitejs/plugin-vue-jsx`

**Primary Dependencies**: Vue 3.5, Phaser 4.0, `@emotion/css`, Vite 8, ESLint 10 flat config +
`typescript-eslint`. No new dependencies.

**Storage**: Capacitor Preferences / `localStorage` fallback. No save shape or `SAVE_VERSION` change.

**Testing**: Vitest 4 + happy-dom + `@vue/test-utils` (`tests/unit/**/*.spec.ts`; `tests/setup.ts`
calls `phaserBridge.clear()` between tests); Cypress 15 (`cypress/e2e/*.cy.ts`, 390×844).

**Target Platform**: Mobile-first web (portrait); later Capacitor iOS/Android.

**Project Type**: Single-page game client (Vue lobby + Phaser gameplay), no backend.

**Performance Goals**: No hot-path change. `useGameplaySync` is an app-lifetime subscriber, so
`toSnapshot()` (incl. `computeCharacterStats`) now also runs on lobby state changes, where today
no one is subscribed once a run's scene stops. It is a small per-change copy, not per-frame;
Phaser work per event is unchanged.

**Constraints**: Bridge-only boundary (I); one write path for persistent progress (I rationale,
II); offline; backward-compatible saves.

**Scale/Scope**:
- Source changed: `src/types/events.ts`, `src/game/PhaserBridge.ts`, `src/game/scenes/RunScene.ts`,
  `src/game/systems/{LootSystem,GearDropSystem}.ts` (+ comments in `BossDirector.ts`),
  `src/data/{heroes.config,passiveSkills.config}.ts`, `src/composables/{useGameState,useCharacterStats}.ts`,
  `src/components/game/RunResultModal.tsx`, `src/components/meta/ResumeRunModal.tsx`,
  `src/App.tsx`, `eslint.config.js`.
- Source new: `src/data/itemFactory.ts`, `src/composables/useGameplaySync.ts`.
- Source deleted: `src/game/systems/SkillTreeSystem.ts` (unused).
- Tests: new `tests/unit/composables/useGameplaySync.spec.ts`, `tests/unit/data/itemFactory.spec.ts`,
  `tests/unit/game/PhaserBridge.spec.ts` (loadout cache), `tests/unit/ci/boundaryGuard.spec.ts`;
  updated `RunResultModal.spec.ts`, `useCharacterStats.spec.ts` (import path),
  `heroLevels.spec.ts` (`heroXpForRun`); new lock `tests/unit/components/ResumeRunModal.spec.ts`
  (+ `data-testid="resume-run-surrender"`); Cypress `run-end-flow.cy.ts` gains gold/XP
  exactly-once assertions and a resumed-run case; `hero-leveling.cy.ts` gains two loadout cases
  and a comment update.
- Docs: `.specify/memory/constitution.md` (via `/speckit-constitution`), `ARCHITECTURE.md`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passing.*

| Principle | Status | How this plan complies |
| --- | --- | --- |
| I. Bridge-Only Boundary | Pass (this feature removes the debt) | After the change `src/game/` imports only `src/game/`, `src/data/`, `src/types/`, the pure style tokens `src/styles/tokens` (used by `Player.ts`; no Vue or Phaser dependency, allowed by I) and packages. New event `cmd:sync-loadout` (Vue → Phaser) and the new `run:ended.killGold` field are declared in `BridgeEventMap`. Vue still imports only `PhaserBridge` from `src/game/`. Enforced by lint (R9). Legacy-debt list removed (R10). |
| II. State Ownership & Save Integrity | Pass | All persistent writes now go through `useGameState` called from Vue only (`useGameplaySync`, incl. `applySurrender` called by `ResumeRunModal`); Phaser reports outcomes through events, exactly as II describes. No `SaveFileV1`/`MidRunSnapshot` change. Write timing is preserved (loot and heartbeat mid-run; outcome at run end) so tab-close safety is unchanged (R7). |
| III. Test-First | Pass | Each behaviour task starts with a failing test: helper moves (`itemFactory`, `computePassiveBonus` at new path, `heroXpForRun`), loadout cache, `useGameplaySync` (loadout push, loot, heartbeat, run-end application incl. exactly-once, kill gold, level-up result), modal display-only, guard both directions. `RunResultModal.spec.ts` changes because it encoded the old ordering ("emulates RunScene.endRun(): XP awarded first"); reason stated in the task. E2E safety net plus one strengthened assertion. |
| IV. Strict TS & House Style | Pass | Typed payloads, no `any`, `import type`, English comments, TSX rules unchanged. |
| V. Mobile-First Performance | Pass | No hot-path change. Every new `bridge.on`/`subscribe` has a cleanup: RunScene's `cmd:sync-loadout` listener in `unsubs` (cleared in `shutdown()`); `useGameplaySync` disposer called in `App` `onUnmounted`. `installGameplaySync` is idempotent. |
| VI. Simplicity & Small Systems | Pass | One new composable and one new data module, each with a stated need; no generic sticky-event mechanism (R4); dead `SkillTreeSystem` deleted; duplicated XP formula unified; RunResultModal loses its write logic. |

## Project Structure

### Documentation (this feature)

```text
specs/004-bridge-cleanup/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1–R10
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1: validation guide
├── contracts/
│   └── bridge-and-sync.md   # events, PhaserBridge cache, useGameplaySync, modal, guard
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── App.tsx                          # installs useGameplaySync once
├── types/events.ts                  # HeroLoadout, cmd:sync-loadout, run:ended.killGold
├── data/
│   ├── itemFactory.ts               # NEW: createItem (moved)
│   ├── passiveSkills.config.ts      # + computePassiveBonus (moved)
│   └── heroes.config.ts             # + heroXpForRun
├── composables/
│   ├── useGameplaySync.ts           # NEW: loadout push + all run-caused writes + RunResult
│   ├── useGameState.ts              # imports createItem from data
│   └── useCharacterStats.ts         # imports computePassiveBonus from data
├── components/
│   ├── game/RunResultModal.tsx      # display-only, reads lastRunResult
│   └── meta/ResumeRunModal.tsx      # Surrender calls applySurrender
└── game/
    ├── PhaserBridge.ts              # getLoadout() cache
    ├── scenes/RunScene.ts           # no useGameState; emits only
    └── systems/
        ├── LootSystem.ts            # createItem from data
        ├── GearDropSystem.ts        # createItem from data
        └── SkillTreeSystem.ts       # DELETED (unused)
eslint.config.js                     # no-restricted-imports boundary blocks
tests/unit/
├── ci/boundaryGuard.spec.ts         # NEW
├── composables/useGameplaySync.spec.ts  # NEW
├── data/itemFactory.spec.ts         # NEW
├── game/PhaserBridge.spec.ts        # NEW
└── components/RunResultModal.spec.ts    # updated
cypress/e2e/run-end-flow.cy.ts       # + persisted gold/XP equal the run's rewards
```

**Structure Decision**: existing single-project layout; shared pure code in `src/data/` as the
constitution names it; no new top-level folders.

## Implementation order (for tasks)

1. **Foundation**: helper moves (`itemFactory`, `computePassiveBonus`), `SkillTreeSystem`
   deletion, `heroXpForRun`, bridge types. `npm run lint` must stay green at every task boundary, so both lint blocks
   land together after US3 removes RunScene's last `useGameState` import.
2. **US1 + US2 (P1)**: `useGameplaySync` (loot, heartbeat, run-end application, RunResult),
   `RunResultModal` display-only, `run:ended.killGold`, RunScene write removal, `ResumeRunModal`
   formula, Cypress gold/XP assertion.
3. **US3 (P2)**: `cmd:sync-loadout`, bridge cache, RunScene reads.
4. **US4 (P2)**: both lint blocks and the guard spec
   covering both directions and the shared modules via the ESLint API (virtual file paths, so it is independent of the
   real files).
5. **Polish**: constitution amendment, `ARCHITECTURE.md`, stale comments (`GearDropSystem`,
   `useGameState.grantLoot`, `BossDirector`, `hero-leveling.cy.ts`), full verification + E2E.

## Complexity Tracking

No constitution violations. Note: `RunScene` keeps a `null`-loadout fallback in `create()`
(research R4) that the app never hits; it exists so the scene cannot crash if booted without the
Vue sync (e.g. a future test harness). Kept because it is three lines and prevents a hard crash.
