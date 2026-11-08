---

description: "Task list for feature 029: fast run start and return"
---

# Tasks: Fast Run Start and Return

**Input**: Design documents from `specs/029-fast-run-start/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R8), data-model.md, contracts/object-pool.md, contracts/return-to-camp.md, contracts/cors-preflight.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task writes or updates its tests first and sees them fail for the right reason. A test that encodes old behaviour (pools prewarmed to their caps, `freeSlots()` counted against the built size, `cmd:return-to-lobby` emitted synchronously on Return to Camp) is updated in the task that changes the behaviour, with the reason in the test ("feature 029: ...").

**Gates for every task**: `npm run lint && npm run build && npm test`, then `npm run typecheck:tests && npm run typecheck:cypress`, and `npm run verify:server` when the task touches `server/`, `src/data/` or `src/types/`. Run them one after another, each with a timeout; never start a watch-mode or dev-server command. No git changes; the user commits.

**No gameplay change** (FR-004): caps stay `ENEMY_POOL_CAPACITY` 3,000, `GEM_POOL_CAPACITY` 6,000, `PROJECTILE_POOL_CAPACITY` `max(1,024, ENEMY_CAP)`. Only when objects are built changes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story (US1–US4 in spec.md)
- **[USER]**: a step only the user does; the coordinator asks the user and records the answer

---

## Phase 1: Setup

- [X] T001 Baseline before any change: run the gate commands (including `npm run verify:server`) and record the test counts in the task report. Nothing to change.

---

## Phase 2: Foundational

None. The four stories touch separate files and need no shared groundwork.

---

## Phase 3: User Story 1 - Return to Camp is immediate (Priority: P1) 🎯 MVP

**Goal**: the lobby is drawn right after Return to Camp, and the scene teardown that follows is linear, not quadratic.

**Independent Test**: unit tests below; then on the Mac (quickstart §2) a full-pool idle scene stops in about 80 ms instead of about 430 ms, and the lobby shows before the stop.

- [X] T002 [P] [US1] Test first in `tests/unit/game/PhaserBridge.spec.ts`: with a mocked game whose `anims.removeAllListeners` and `scene.stop` record their call order, `endRun()` and `startRun(event)` both call `game.anims.removeAllListeners(Phaser.Animations.Events.REMOVE_ANIMATION)` before `game.scene.stop("RunScene")`, and `startRun` still calls `game.scene.start("RunScene", data)` after the stop with the same data as today (contracts/return-to-camp.md, research R1). Then add a private `stopRunScene()` helper in `src/game/PhaserBridge.ts` that does the listener drop then the stop, and use it in both `startRun` and `endRun`. Update the existing test at `tests/unit/game/PhaserBridge.spec.ts` (around line 73) whose mocked game has only `scene: { stop, start }`: add an `anims` stub so it does not throw. The helper's comment states why (each animated sprite's destroy removes its own listener from the game-wide animation manager, which is quadratic for thousands of sprites; the game never removes animations, so the event has no other users).
- [X] T003 [P] [US1] Test first in `tests/unit/components/RunResultModal.spec.ts` (fake `requestAnimationFrame`): tapping Return to Camp hides the modal and calls `runSession.endRun()` at once, emits `cmd:return-to-lobby` only after two animation frames, emits nothing if `inRun` is true again by then (a new run started), keeps at most one pending emit, and cancels a pending emit when the modal unmounts (contracts/return-to-camp.md, research R3). Update any existing test that expects the synchronous emit, with the reason "feature 029: the scene stops after the lobby is drawn". Then implement it in `src/components/game/RunResultModal.tsx`; keep the existing try/catch around the emit and the `onBeforeUnmount` cleanup.

**Checkpoint**: US1 is shippable on its own (lobby drawn first; teardown about 5× cheaper).

---

## Phase 4: User Story 2 - Start Battle is fast on every start (Priority: P1)

**Goal**: a run builds about 512 pool objects at the start instead of about 12,000, and pools grow in chunks of 32 up to the unchanged caps.

**Independent Test**: unit tests below; then on the Mac (quickstart §2) the idle scene after app load has about 1,300 display objects (was 12,815) and `scene.start("RunScene")` of the idle scene takes a few ms (was 125 ms).

- [X] T004 [P] [US2] Test first in `tests/unit/data/crowdPools.spec.ts`: new constants in `src/data/crowd.config.ts` with these exact values: `ENEMY_POOL_INITIAL = 128`, `GEM_POOL_INITIAL = 256`, `PROJECTILE_POOL_INITIAL = 128`, `POOL_GROWTH_CHUNK = 32`; each initial size is ≥ 1 and ≤ its capacity; the chunk is ≥ 1; the three capacities keep their current values (data-model.md). Then add the constants with a comment pointing to feature 029 research R2.
- [X] T005 [US2] Test first in `tests/unit/pools/ObjectPool.spec.ts`: `new ObjectPool(factory, capacity, label, { initialSize, growthChunk })` builds exactly `min(capacity, max(1, initialSize))` items (so a pool with capacity 0 builds none, as `tests/unit/game/hitListenerWiring.spec.ts` relies on); with no options it builds `capacity` items as today; `capacity` getter returns the cap; `acquire()` with no free item and `size < capacity` builds `max(1, min(growthChunk, capacity − size))` items through the factory, each set `alive = false` and `reset()` like prewarmed ones, and returns the first new item alive; at `size = capacity` with no free item it returns `null`; `all` is the same array instance before and after growth; `releaseAll()` and `countAlive()` work across grown items; the dev leak warning threshold and its message use the capacity, not the built size (today the message prints `this.items.length`) (contracts/object-pool.md). Then implement in `src/game/pools/ObjectPool.ts` (default `growthChunk` = `POOL_GROWTH_CHUNK`).
- [X] T006 [US2] Test first in `tests/unit/pools/EnemyPool.spec.ts` and `tests/unit/pools/ProjectilePool.spec.ts` (and the XpSystem/XpGemPool tests that construct gem pools, if any): each wrapper accepts an optional `initialSize` and passes it to ObjectPool; `EnemyPool.freeSlots()` returns `capacity − countAlive()`, tested with a pool built with `initialSize < capacity` (the existing `freeSlots` expectations in `tests/unit/systems/EnemyPoolVanish.spec.ts` build full pools and stay valid); the enemy half of `tests/unit/game/hitListenerWiring.spec.ts` may switch to the real pool with `initialSize: 1` (the BossDirector half keeps its mock); an enemy built by growth gets the current hit listener and the shield arcs and is in the physics group, like a prewarmed one; the crowd buffers stay sized to the capacity. Then implement in `src/game/pools/EnemyPool.ts`, `src/game/pools/ProjectilePool.ts`, `src/game/pools/XpGemPool.ts` and `src/game/systems/XpSystem.ts` (signatures in contracts/object-pool.md).
- [X] T007 [US2] Audit (research R2): find every loop over a pool's `all` (EnemyPool, ProjectilePool, XpGemPool via XpSystem) in `src/game/` that sets something up once on each item instead of doing per-frame work, and make sure items built later get the same setup (move it into the factory or into the pool so it applies to future items). Report each loop found and what was done. For any change, add a test that an item built by growth has that setup. If none is found besides the hit listener (already handled), say so in the report and change nothing. Also check and report: (1) draw order: grown sprites join the end of the display list, so objects at the same depth can swap order (for example projectiles at depth 8 against `EnemyBoltSystem`'s `BOLT_DEPTH` 8, `src/game/scenes/RunScene.ts` around lines 478–480); where the order is visible, give one of them a distinct depth so it no longer depends on creation order; (2) growth can now happen inside physics callbacks (an overlap that spawns gems or projectiles): confirm that adding a body to the world during a callback is safe in Phaser 4 arcade (the world iterates a copy or a set) and report the evidence.
- [X] T008 [US2] RunScene passes `ENEMY_POOL_INITIAL`, `PROJECTILE_POOL_INITIAL` and `GEM_POOL_INITIAL` to `EnemyPool`, `ProjectilePool` and `XpSystem` (capacities unchanged). No RunScene-level unit test: no harness runs `RunScene.create()` as far as the pools (`tests/unit/game/runSceneDeath.spec.ts` builds the scene with `Object.create`), and building one for about 30 systems is out of proportion. The behaviour is covered by T004 (constants), T005–T006 (pools honour `initialSize`) and T009 (idle scene object count about 1,300). Update any RunScene test that relied on pools being full at create time, with the reason. Change the three call sites in `src/game/scenes/RunScene.ts`. Update the RunScene header comment if it says pools are prewarmed to their caps.
- [X] T009 [US2] Mac check, done by the coordinator (quickstart §2, in-app browser, local dev server; the implementer has no browser): after app load, record the idle RunScene's `children.list.length`, and the time of `__bridge__.endRun()` followed by `__bridge__.game.scene.start("RunScene")`. Then play one run through the UI for at least two minutes (enough for pools to grow), surrender, Return to Camp, start again, and confirm nothing from the earlier run is left and enemies, gems and projectiles appear normally. Also: (a) FR-005/SC-003: record frame times (a temporary `requestAnimationFrame` recorder, not committed) on the same stage and difficulty here and on `dev` before this feature, covering a timeline event burst (stage 25 or later), a mass kill that drops many gems, and a resume from a snapshot with a large crowd; report the average frame rate, the longest frame and the number of frames over 25 ms. Pass: the average is no lower, and in each burst the longest frame is at most 8 ms above `dev`'s and the count over 25 ms is no higher. On a fail, do T015; (b) FR-010/SC-005: run ten `cmd:start-run` → `cmd:return-to-lobby` cycles through `__bridge__` and check that the scene's object count after each return and the JS heap (`performance.memory.usedJSHeapSize` after a forced wait) do not grow from cycle to cycle, and that start/stop times stay the same; (c) FR-006: record the time from page load to the lobby, before and after the change. Report the numbers. Do not commit any measuring code.

**Checkpoint**: US1 + US2 meet SC-001/SC-002 on the Mac's numbers; the iPhone confirms at T014.

---

## Phase 5: User Story 3 - Start Battle shows that it is working (Priority: P2)

**Goal**: the Start Battle button shows a loading state while the start request is on its way.

**Independent Test**: unit test below; with a slow network the button shows "STARTING…" and a spinner, and a second tap sends nothing.

- [X] T010 [P] [US3] Test first in `tests/unit/components/HomeView.spec.ts`: while `startRun` is pending, the button (`data-testid="start-battle"`) is disabled, has `aria-busy="true"`, shows the label "STARTING…" and a spinner element (`data-testid="start-battle-spinner"`); a second click does not call `startRun` again; when `startRun` resolves (success or failure, including `run-active`) the button returns to "START BATTLE", enabled when the stage is unlocked, and the existing error or dialog behaviour is unchanged (research R4). Then implement it in `src/components/meta/HomeView.tsx` using the existing `starting` ref: the button keeps its size, the spinner animates with `transform` only (`translateZ(0)`, constitution V), styles in emotion object notation at the bottom of the file.

---

## Phase 6: User Story 4 - Fewer repeated connection checks on production (Priority: P3)

**Goal**: browsers cache the CORS preflight for 10 minutes.

**Independent Test**: server test below; after deploy, quickstart §4.

- [X] T011 [P] [US4] Test first in `server/test/errors.spec.ts`, next to the existing CORS tests: a preflight from an allowed origin answers with `Access-Control-Max-Age: 600`; a preflight from an origin not in `ALLOWED_ORIGINS` still gets no `Access-Control-Allow-Origin` (do not assert that `Access-Control-Max-Age` is absent there: the `cors` package sends it to every preflight, which is harmless); the allowed headers are unchanged (contracts/cors-preflight.md). Then add `maxAge: 600` to `enableCors` in `server/src/configure-app.ts` with a comment (600 s is the most WebKit honours). Gate: `npm run verify:server`.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T012 Clean-up: remove comments or names that still say pools are prewarmed or pre-allocated to their caps (`src/game/pools/XpGemPool.ts`, `src/game/pools/EnemyPool.ts`, `src/game/pools/ProjectilePool.ts` header, `src/game/pools/ObjectPool.ts` header, `src/game/scenes/RunScene.ts`), and make sure no timing or measuring code from T009 is left anywhere in `src/` or `server/`.
- [X] T013 Full verification: `npm run lint && npm run build && npm test`, `npm run typecheck:tests`, `npm run typecheck:cypress`, `npm run verify:server`, then the E2E suite headless (`npm run test:e2e:ci` with the server set up as in README.md#e2e-tests, with timeouts). Report the counts and compare them with T001. If an E2E failure is one of the known CI-only flakes, say so and do not investigate it.
- [X] T014 [USER] iPhone profile (quickstart §3): the coordinator builds a production build with temporary timing marks, serves it to the iPhone with a local server and a collector, the user plays three runs (Start Battle → Surrender → Return to Camp), and the coordinator reports the numbers against SC-001 and SC-002, then removes the marks. The user also plays one longer run to a big crowd (stage 25 or later): the marks record the longest frame and frames over 25 ms during it (same pass rule as T009(a)), then the time from Return to Camp to the lobby being drawn, how long the teardown after it takes, and the next Start Battle. Then one pause-menu restart after a large crowd and one resume from a snapshot, both timed against SC-002. The user also says whether play feels any less smooth than before (SC-003). SC-005 (ten runs in a row) is covered by the Mac's T009(b); the phone does not repeat it. If the first start's first frame is still above 0.2 s, the coordinator reports it and proposes research R5's warm-up as a follow-up task (no warm-up code before that).
  - **Result 2026-11-08 (iPhone, local server, production build; marks removed):** Return to Camp: lobby drawn 52–71 ms (4 runs), scene stop 12–17 ms after it (SC-001 pass; was 2.5 s). Later starts: first frame drawn 186–310 ms after the tap, of which the server took 76–218 ms, so about 0.09–0.19 s of client work (SC-002 pass; was 1.1 s). Resume after closing the tab: 263 ms (server 46 ms). Cold start in a fresh tab: 345 ms (server 214 ms, first frame 25 ms); the very first start of the new build took 1,014 ms (server 249 ms, first frame 555 ms) and did not repeat, so R5's warm-up was not added (possible follow-up if it recurs). Frames: 60 fps mid-run; frames over 34 ms only at run start/end (pause, results). **Not measured, closed as is by the user:** the longest run was 31 s, so pools never grew past their initial sizes (growth cost and the large-crowd teardown were measured on the Mac only, T009), and no pause-menu restart was recorded.
- [ ] T015 [US2] Only if T009(a) or T014 fails its frame-time rule (research R2, fallback): keep free headroom ahead of demand. Test first in `tests/unit/pools/ObjectPool.spec.ts`: a new `topUp(headroom)` method builds at most one chunk when fewer than `headroom` items are free and `size < capacity`, and builds nothing otherwise; `acquire()` still grows on its own when needed (no limit per frame, so no spawn is ever dropped or delayed: FR-004). Then call `topUp` once per frame from RunScene's update for the enemy and gem pools, with the headroom as a constant in `src/data/crowd.config.ts` (start at two chunks), and re-run the failing measurement.
- [ ] T016 [USER] [US4] After the user merges and deploys (quickstart §4, SC-004): on https://gem-survivor.netlify.app/, two calls to the same endpoint and method within 10 minutes; only the first has an `OPTIONS` preflight, and its response carries `Access-Control-Max-Age: 600`.

---

## Dependencies & Execution Order

- T001 first.
- US1 (T002, T003) and US2 (T004–T009) are independent of each other; inside US2: T004 → T005 → T006 → T007 → T008 → T009.
- US3 (T010) and US4 (T011) are independent of everything else.
- T012 (clean-up) then T013 (full verification) after all story tasks; T014 after them (needs the user). T015 only if T009(a) or T014 fails its frame-time rule. T016 after the user merges and deploys.

### Parallel opportunities

- T002, T003, T004, T010 and T011 touch different files and can run in parallel.
- Within US2 the tasks share the pool files and run in order.

## Implementation Strategy

- **MVP**: US1 alone (T002–T003) already removes the visible 2.5 s freeze on Return to Camp.
- **Then** US2 for the start time, US3 for feedback during the server wait, US4 for production network time.
- Batches for the implementer (run one at a time): Batch A = T001–T003; Batch B = T004–T008; Batch C = T010–T011; Batch D = T012–T013. T009 is the coordinator's (after Batch B); T014 is the coordinator's and the user's; T015 (if needed) is its own batch; T016 is the user's.
