# Implementation Plan: Run Loot & Stage Flow Fixes

**Branch**: `005-run-loot-fixes` | **Date**: 2026-10-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/005-run-loot-fixes/spec.md`

## Summary

Make run loot reload-safe and visible, and close the locked-stage hole:

- Chests are saved and restored with the run; a chest opening mid-save is restored closed.
- Every mid-run grant travels in one new bridge event, `run:loot-collected`, together with a fresh
  run snapshot, so the reward and the saved run are always written together (no loss, no
  duplicates on reload).
- One `RunLootLedger` records the whole run's items, chest gold and diamonds, is saved in
  `MidRunSnapshot.collectedLoot`, and feeds the pause screen, the resume screen and the result
  screen (issue 5 folded in).
- Gear drops within the hero's existing Pickup Radius stat are magnetized to the hero; chests open
  in place within that radius and spill their items around them.
- Victory runs a short collect phase (`VictoryCollector`): chests open, all gear flies to the
  hero, then the run ends (≤ 3 s).
- The home screen's START button follows the stage shown in the carousel and is disabled on a
  locked stage.
- Pending saves are written immediately when the page is hidden or closed (FR-025).
- Resuming a run puts the hero back at the saved position (FR-026).

Design decisions and alternatives: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript (strict), Vue 3 TSX, Phaser 4

**Primary Dependencies**: Vue 3, `@emotion/css`, Phaser 4 (Arcade Physics), Vite — no new dependency

**Storage**: Capacitor Preferences with `localStorage` fallback via `usePersistence` (whole-state, debounced single write)

**Testing**: Vitest + happy-dom (`tests/unit/**`, Phaser scene stubs in `tests/helpers/phaserStub`), Cypress at 390×844 (`cypress/e2e/**`)

**Target Platform**: Mobile web / Capacitor (portrait), desktop browser for development

**Project Type**: Single-project web game (Vue meta UI + Phaser gameplay)

**Performance Goals**: 60 fps on mid-range phones; new per-frame loops (gear magnet, chest proximity, victory pull) allocation-free

**Constraints**: Bridge-only boundary; backward-compatible save (no version bump); offline

**Scale/Scope**: ≤ 60 pooled gear drops, a handful of chests, ~20 items per run list

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Bridge-Only Boundary | New `run:loot-collected` and dev commands are declared in `BridgeEventMap`. Vue reads collected items from `activeRun` (owned by Vue), not from Phaser. `RunItemsList` lives in `src/components/game/` and is imported by a meta component (allowed). `RunLootLedger` and `loot.config.ts` import no Vue. | PASS |
| II. State Ownership & Save Integrity | All persistent writes stay in `useGameplaySync` → `useGameState`. `MidRunSnapshot.collectedLoot` is optional with a `normalizeSave` default; chest entries already exist in the union. Round-trip tests for old and new saves. Grant + snapshot written in one save (R1) removes a duplication/loss path. | PASS |
| III. Test-First | Each task group starts with failing tests: ledger, snapshot, normalization, sync atomicity, loot handler guard, magnet/spill, chest proximity, victory collector, UI lists, locked-stage guard. `RunScene` has no unit harness, so its logic is pulled into tested helpers (research R11) and each story's Cypress spec is written and seen failing **before** the `RunScene`/component wiring task. Rewritten `meta:loot-granted` tests carry the stated reason (event replaced). Dev E2E commands (T005) are test infrastructure, exercised by every Cypress task; the foundational ledger wiring has its own failing Cypress regression test (T006, issue 5) before T007. | PASS |
| IV. Strict TS & House Style | No `any`; TSX `defineComponent` + render function; Emotion object styles at file bottom; `import type`. | PASS |
| V. Mobile-First Performance | Magnet/proximity loops mirror `XpSystem.update` (index loops, squared distances, no allocations); drops and chests drop their arcade bodies; tweens reused from existing entities. | PASS |
| VI. Simplicity & Small Systems | New logic lives in focused units (`RunLootLedger`, `VictoryCollector`, `GearDropSystem.update`); tuning in `src/data/loot.config.ts`; dead `meta:chest-opened`, `meta:loot-granted`, per-system `runLoot`, and the drop/chest physics groups are removed. Dev commands gated by `import.meta.env.DEV`. | PASS |

Post-design re-check: PASS — no violations, Complexity Tracking empty.

## Project Structure

### Documentation (this feature)

```text
specs/005-run-loot-fixes/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── bridge-and-save.md
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── types/
│   ├── save.ts                    # + RunLootSnapshot, MidRunSnapshot.collectedLoot, normalizeSave default
│   └── events.ts                  # + run:loot-collected, dev cmds; − meta:loot-granted, meta:chest-opened
├── data/
│   └── loot.config.ts             # NEW: magnet / spill / victory tuning
├── game/
│   ├── scenes/RunScene.ts         # ledger wiring, hydrate chests + ledger, endRun totals, victory → collector,
│   │                              #   remove drop/chest overlaps, pause guard, dev commands
│   ├── systems/
│   │   ├── RunLootLedger.ts       # NEW (pure)
│   │   ├── VictoryCollector.ts    # NEW
│   │   ├── GearDropSystem.ts      # update(): magnet; spawnSpilled(); collect via ledger + run:loot-collected
│   │   └── BossDirector.ts        # proximity open, spill (pool-full items granted directly), snapshot includes opening chests
│   ├── entities/
│   │   ├── GearDrop.ts            # plain sprite; spilling / grounded / pulled states
│   │   └── Chest.ts               # plain sprite
│   └── util/
│       ├── buildHeartbeatSnapshot.ts   # + chests, + collectedLoot, spill landing points
│       ├── buildRunRewards.ts          # NEW: run:ended rewards from the ledger
│       ├── hydrateRunLoot.ts           # NEW: moved from RunScene.hydrateLoot, + chest branch
│       ├── resolveResumePosition.ts    # NEW: saved hero position, clamped
│       └── createLootCollectedHandler.ts  # NEW: record → snapshot → emit, run-live guard
├── composables/
│   ├── useGameplaySync.ts         # run:loot-collected → grantLoot + setActiveRun (one tick)
│   └── useGameState.ts            # + installSaveOnHide (flush on pagehide / hidden)
├── App.tsx                        # installs installSaveOnHide
└── components/
    ├── game/
    │   ├── RunItemsList.tsx       # NEW shared list
    │   └── PauseOverlay.tsx       # + Items Collected section
    └── meta/
        ├── ResumeRunModal.tsx     # + items list
        ├── StageCarousel.tsx      # + onViewedStageChange prop
        └── HomeView.tsx           # viewedStageId guard

tests/unit/
├── systems/     RunLootLedger, VictoryCollector, GearDropSystem, BossDirector .spec.ts   (new)
├── util/        buildRunRewards, hydrateRunLoot .spec.ts   (new)
├── persistence/ heartbeatSnapshot.spec.ts, saveSchema.spec.ts   (extended)
├── composables/ useGameplaySync.spec.ts (extended / rewritten loot tests), saveOnHide.spec.ts (new)
└── components/  RunItemsList, PauseOverlay, StageCarousel, HomeView .spec.ts (new); ResumeRunModal.spec.ts (extended)

cypress/e2e/
├── run-loot.cy.ts       # NEW: chest reload, magnet, pause/resume lists, victory collect
└── stage-lock.cy.ts     # NEW: locked stage START guard
```

**Structure Decision**: Existing single-project layout. Gameplay changes stay in `src/game/systems`
and entities with `RunScene` only orchestrating; Vue changes are local to the four affected
components plus one shared list component.

## Implementation phases (input for /speckit-tasks)

1. **Foundation** — save types + normalization, `loot.config.ts`, `RunLootLedger`, bridge event
   changes, `useGameplaySync` handler, heartbeat builder (chests, `collectedLoot`), `endRun`
   rewards from the ledger, dev-only E2E commands.
2. **US1 Chest persistence** — snapshot of alive chests (incl. opening), `hydrateRunLoot` chest branch.
3. **US4 Locked stage** — `StageCarousel` prop, `HomeView` guard (independent).
4. **US5 Magnet + spill** (before US2, which builds on it) — gear magnet loop, plain-sprite drops,
   chest proximity open + spill, overlaps removed.
5. **US2 Victory collect** — `VictoryCollector`, RunScene wiring, pause guard.
6. **US3 Lists** — `RunItemsList`, pause/resume sections, whole-run result E2E.
7. **Polish** — docs/comments (`ARCHITECTURE.md`, `XpSystem` header), full gate.

Each story phase ends with its own Cypress spec section.

## Complexity Tracking

No constitution violations.
