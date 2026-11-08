# Implementation Plan: Fast Run Start and Return

**Branch**: `029-fast-run-start` (from `dev`, after 028 was merged) | **Date**: 2026-11-08 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/029-fast-run-start/spec.md`

## Summary

Start Battle and Return to Camp freeze the game on the iPhone (Return 2.5 s, first start 4.4 s,
later starts 1.1 s) because every run builds about 12,000 pooled objects and every stop destroys
them, and Phaser's teardown of animated sprites grows with the square of their number. The fix
has four small parts:

1. **Drop the global animation listeners before a stop** (research R1): one call before every
   `scene.stop("RunScene")` turns the quadratic teardown linear (Mac 430 → 79 ms).
2. **Pools start small and grow in chunks up to the unchanged caps** (R2): about 512 pool
   objects at the start of a run instead of 12,000; a run tears down only what it used.
3. **Return to Camp draws the lobby before stopping the scene** (R3): the lobby appears in
   0.05–0.16 s; the remaining teardown runs after it is on screen.
4. **Start Battle loading state** (R4) and **CORS preflight caching** on the server (R6).

RunScene keeps its stop/start life cycle, so every run still begins from a freshly created scene
(no change to the "fresh boot" contract).

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node 22

**Primary Dependencies**: Phaser 4.0.0 (arcade physics, WebGL), Vue 3 TSX, @emotion/css; server NestJS

**Storage**: none touched

**Testing**: Vitest (`tests/unit/**`), Cypress E2E (unchanged flows must stay green), server Vitest + supertest

**Target Platform**: mobile browsers first (reference: the user's iPhone, iOS 26.6, WebKit); desktop browsers

**Project Type**: web game (Vue lobby + Phaser run) with a separate NestJS server

**Performance Goals**: Return to Camp → lobby drawn ≤ 0.5 s; Start Battle → first fight frame ≤ 0.5 s of client work; no new mid-run stutter (a pool growth chunk costs about 1–2.5 ms on the iPhone)

**Constraints**: caps unchanged (3,000 / 6,000 / 3,000); no gameplay change; every run starts clean; no new dependency

**Scale/Scope**: ~8 source files (ObjectPool, three pool wrappers, XpSystem, RunScene call sites, PhaserBridge, RunResultModal, HomeView, crowd.config, server configure-app) and their tests

## Constitution Check

*GATE: checked before research and again after design.*

| Principle | Status | Notes |
|---|---|---|
| I. Bridge-Only Boundary | ✅ | No new events or payloads. Vue keeps emitting `cmd:return-to-lobby` (later, after the lobby is drawn). PhaserBridge owns the listener drop. No cross imports. |
| II. Server-Owned Player State | ✅ | No player-state change. The start request and its handling are unchanged. |
| III. Test-First | ✅ | Each change starts with a failing unit test (tasks.md). The quadratic teardown has a regression test at the bridge level (listeners dropped before stop). Server change passes `verify:server`. |
| IV. Strict TypeScript & House Style | ✅ | Spinner and loading state in TSX with emotion object styles at the bottom of HomeView. |
| V. Mobile-First Performance | ✅ | Pool growth uses the bounded-growth exception added in constitution 2.2.0 (2026-11-08): pools grow toward the unchanged caps in chunks of `POOL_GROWTH_CHUNK` (32); caps, initial sizes and chunk are constants in `src/data/crowd.config.ts`. Growth happens only when a pool's peak grows (at most `cap ÷ 32` times per pool per run, 1–2.5 ms each on the iPhone); frames between growth steps and a pool at its cap allocate nothing. Spinner animates with `transform` only. |
| VI. Simplicity | ✅ | No new abstraction: two optional constructor options on the existing ObjectPool. No warm-up code until the phone shows it is needed (R5). |
| VII. Security | ✅ | CORS origins/headers unchanged; only `maxAge` added. |
| VIII / IX | ✅ | Not affected. |

Post-design re-check: unchanged (design adds no events, no dependencies, no state).

## Project Structure

### Documentation (this feature)

```text
specs/029-fast-run-start/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R8: measurements and decisions
├── data-model.md        # pool sizing constants and pool state
├── quickstart.md        # validation steps (tests, Mac check, iPhone profile, production)
├── contracts/
│   ├── object-pool.md       # ObjectPool growth API
│   ├── return-to-camp.md    # Return order + RunScene stop helper
│   └── cors-preflight.md    # Access-Control-Max-Age
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (files this feature touches)

```text
src/data/crowd.config.ts                 # + ENEMY/GEM/PROJECTILE_POOL_INITIAL, POOL_GROWTH_CHUNK
src/game/pools/ObjectPool.ts             # initialSize + growthChunk options, capacity getter, grow in acquire()
src/game/pools/EnemyPool.ts              # initialSize pass-through; freeSlots() = capacity − alive
src/game/pools/ProjectilePool.ts         # initialSize pass-through
src/game/pools/XpGemPool.ts              # initialSize pass-through
src/game/systems/XpSystem.ts             # initialSize pass-through
src/game/scenes/RunScene.ts              # passes the *_POOL_INITIAL constants (3 call sites)
src/game/PhaserBridge.ts                 # private stopRunScene(): drop REMOVE_ANIMATION listeners, then stop
src/components/game/RunResultModal.tsx   # deferred cmd:return-to-lobby after the lobby is drawn, guarded
src/components/meta/HomeView.tsx         # Start Battle loading state (spinner + "STARTING…")
server/src/configure-app.ts              # enableCors maxAge: 600

tests/unit/pools/ObjectPool.spec.ts      # growth, cap, array identity, defaults
tests/unit/pools/EnemyPool.spec.ts       # freeSlots against capacity; factory setup reaches grown items
tests/unit/pools/ProjectilePool.spec.ts  # initial size
tests/unit/data/crowdPools.spec.ts       # initial sizes within caps (extended)
tests/unit/game/PhaserBridge.spec.ts     # listener drop before every stop
tests/unit/components/RunResultModal.spec.ts  # deferred emit, guard, cancel on unmount
tests/unit/components/HomeView.spec.ts   # loading state while starting
server/test/errors.spec.ts               # Access-Control-Max-Age on preflight (next to the existing CORS tests)
```

**Structure Decision**: existing web-game layout (Vue `src/components`, Phaser `src/game`, shared
tuning `src/data`, separate `server/`). No new folders.

## Design Notes

- **Order of work**: the listener drop (R1) and pool growth (R2) are independent and both reduce
  teardown; the deferred return (R3) needs neither. The loading state (R4) and CORS (R6) are
  independent. Tasks follow the spec's story order (P1 Return, P1 Start, P2 loading state, P3
  CORS).
- **Things to re-check during implementation** (R2): every loop over a pool's `all` that sets up
  items once (not per-frame work) must also reach items built later; move such setup into the
  factory. Known today: the enemy hit listener (already in the factory).
- **Resume** restores up to 2,000 enemies and 500 gems at the start of a resumed run: the pools
  grow to that size during the restore (Mac about 20 ms, iPhone about 0.1 s), still inside SC-002.
- **Restart from the pause menu**: `cmd:start-run` stops and starts the scene in one call, so the old run's teardown is on the start path (R3's deferral does not apply). After a small or typical crowd that is a few ms; after a run that filled every pool, about 12,800 objects × 37 µs ≈ 0.45 s plus about 30 ms to build and the first frame on the iPhone, which is around the SC-002 target. T014 measures it.
- **Other return paths**: `returnToLobby` in `src/composables/useRunSync.ts` (deferred report, failed restart) still stops the scene at once. It gets R1's speed-up but not R3's deferral; accepted, as these paths are rare.
- **Several growth chunks in one frame**: a timeline event spawns its whole count in one loop and a mass kill drops many gems, so one frame can build several chunks (150 enemies about 5 ms, 200 gems about 15 ms on the iPhone). Growth is not capped per frame (that would drop or delay spawns, FR-004). T009(a) and T014 measure the longest frame and frames over 25 ms against `dev`; T015 (headroom top-up) is the prepared fallback.
- **What is measured where**: research R8. The iPhone profile is the user's at Phase D; the
  temporary marks are not committed.

## Complexity Tracking

No violations. Pool growth during a run was a Principle V conflict (analyze finding C1); the user
resolved it on 2026-11-08 by amending the constitution (2.1.0 → 2.2.0) with a bounded-growth
exception, which this design follows.
