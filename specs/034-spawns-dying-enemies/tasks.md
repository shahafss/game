---

description: "Tasks for feature 034: spawns and dying enemies"
---

# Tasks: Spawns and dying enemies

**Input**: Design documents from `specs/034-spawns-dying-enemies/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/rules-and-pools.md, quickstart.md

**Tests**: Required (constitution III, test-first). Test tasks come before the code they cover.

**Organization**: Phase 3 = US1 (P1, deaths play to the end), Phase 4 = US2 (P2, spawns inside the map). The two stories
touch different files except `RunScene.ts` (US1 only) and are independent.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Add the corpse constants to `src/data/crowd.config.ts`, with a comment citing feature 034 research R2/R3: `CORPSE_CAP = 1_024` ("most death clips playing at once; at the cap the oldest ends early"), `CORPSE_POOL_INITIAL = 32` (built at scene create; growth uses `POOL_GROWTH_CHUNK`), `CORPSE_DEPTH = 5.9` ("just under live enemies at 6, above chests and ground pieces at 5"). Add the two pool constants to the existing "initial size between 1 and its capacity" check in `tests/unit/data/crowdPools.spec.ts`.

---

## Phase 2: Foundational

None: the stories share no prerequisite beyond T001.

---

## Phase 3: User Story 1 - Every death plays to the end (Priority: P1) 🎯 MVP

**Goal**: a killed enemy frees its slot at once (pool indices, `freeSlots()` and RNG draws identical to today) and its
1,000 ms death clip plays on a separate view-only corpse that no spawn can take (spec FR-005–FR-011; research R1–R3;
contract C3–C5).

**Independent Test**: unit tests show a kill frees the slot for the next `acquire()` (same index as today) while the
corpse plays at the death position until its clip completes; by hand, DEV "spawn 50" while killing crowds shows no body
jumping away mid-fall.

### Tests for User Story 1

- [X] T002 [P] [US1] Write `tests/unit/pools/CorpsePool.spec.ts` (new) against contract C5, using the Phaser sprite mocks the other pool specs use: `spawnFrom(enemy)` copies the enemy sprite's position, `scaleX/scaleY`, base tint (`null` → no tint; elite tint kept) and shows `HIT_FLASH_TINT` (exported from `Enemy.ts`) while the enemy's read-only `hitFlashRemainingMs` getter was above 0 at the kill, switching to the base tint when `update(deltaMs)` has counted it down; plays `ORC_TEXTURES.death` and is active and visible with depth `CORPSE_DEPTH`; release sets it inactive and invisible, clears the tint and resets the scale, and does not throw when `sprite.anims` is undefined (shutdown); is released only on an `animationcomplete` whose key is the death clip (another key does nothing); `countAlive()` follows; the pool starts with `CORPSE_POOL_INITIAL` items and grows by `POOL_GROWTH_CHUNK` up to `CORPSE_CAP`; at the cap `spawnFrom` restarts the corpse with the lowest serial (the oldest) at the new position and never fails; `clearAll()` releases every corpse; the `animationcomplete` handler is registered once per corpse at build time (registration count does not grow with kills).
- [X] T003 [P] [US1] Update `tests/unit/entities/Enemy.spec.ts` for contract C3: `die()` takes no callback, sets `alive = false`, clears freeze and knockback and attack flags, returns the shield arc, disables the body with velocity 0, stops the animation and hides the sprite (inactive, invisible); it does **not** reset `archetypeId`, `maxHp`, `xpValue`, `goldValue`, `isElite` or the sprite position; no `animationcomplete` listener is added; `isDying` no longer exists; a killed enemy re-used by `spawn()` behaves as a fresh enemy (replace every test that relied on `isDying`, the death clip or `deathCleanup`).
- [X] T004 [P] [US1] Update `tests/unit/pools/EnemyPool.spec.ts` and `tests/unit/systems/EnemyPoolVanish.spec.ts` for contract C4: after `die()` the next `acquire()` returns the same enemy (same index) as before this feature; `freeSlots()` counts it as free at once; `release`, `vanish` and `vanishAll` handle only alive enemies and ignore killed ones; `update()` and `resolveObstacles` skip killed enemies; one kill never causes a second release. Add the SC-003 case with a real `EnemyPool` and a real `CorpsePool` (Phaser mocks): a pool at capacity, kill k enemies (corpse started, then `die()`), `freeSlots()` is k, the next k `acquire()` calls return those same enemies, and k corpses are still alive at the death positions with their clip running. Remove `isDying` setups.
- [X] T005 [P] [US1] Update `tests/unit/game/enemyFreeze.spec.ts`, `tests/unit/game/runSceneObstacles.spec.ts` and `tests/unit/systems/obstacleAllocation.spec.ts` wherever they set or read `isDying` or call `die(cb)`, keeping each test's original intent. Give every bare-RunScene test harness that reaches the new `corpses` calls (`onEnemyKilled`, `update()`, `handleBossStart`, `cmd:debug-trigger-victory`) a `corpses` stub (`spawnFrom`, `update`, `clearAll`); at least `tests/unit/game/RunSceneCapture.spec.ts`, `runSceneDeath.spec.ts`, `runSceneStageLook.spec.ts`, `runSceneObstacles.spec.ts` and `debugCommandWiring.spec.ts` in `tests/unit/game/`; find the rest by running the suite.
- [X] T006 [US1] Add scene-level tests in `tests/unit/game/RunSceneCapture.spec.ts` (the harness that drives `onEnemyKilled` and `handleBossStart`): a kill calls `corpses.spawnFrom(enemy)` before `enemy.die()` and after the rewards, burst and `run:enemy-killed` in today's order (FR-008, SC-005); `handleBossStart` and `shutdown()` call `corpses.clearAll()` (`shutdown()` also when `create()` never ran, through `this.corpses?.clearAll()`); `corpses.update(effectiveDelta)` runs wherever `enemies.update` runs and nowhere else. In `tests/unit/game/debugCommandWiring.spec.ts` (the harness that calls `wireCommands()`), `cmd:debug-trigger-victory` calls `corpses.clearAll()` and releases only alive enemies.

### Implementation for User Story 1

- [X] T007 [US1] Create `src/game/pools/CorpsePool.ts` per contract C5 and data-model "Corpse": a `Corpse` class (plain `scene.add.sprite` with no physics body, depth `CORPSE_DEPTH`, `alive`, `serial`, `baseTint`, `flashRemainingMs`, one `animationcomplete` handler bound in the constructor that releases the corpse when the completed key is `ORC_TEXTURES.death`; start sets the sprite active and visible; release sets it inactive and invisible, clears the tint, resets the scale and guards `sprite.anims` as `Enemy.reset()` does) and `CorpsePool` over `ObjectPool<Corpse>` (`CORPSE_CAP`, initial `CORPSE_POOL_INITIAL`), with `spawnFrom`, `update`, `clearAll`, `countAlive`. The corpse's release is its `Poolable.reset()` (also called by `ObjectPool` at build time); `clearAll()` goes through `ObjectPool.releaseAll()`. At the cap, scan for the live corpse with the lowest serial and restart it. No allocation per call (Principle V). No animation time scaling of its own.
- [X] T008 [US1] Change `src/game/entities/Enemy.ts` per contract C3 / research R1: export `HIT_FLASH_TINT`, add the read-only getter `hitFlashRemainingMs` (returns `hitFlashTimer`); `die(): void` ends gameplay and hides the sprite without the clip, the callback, `reset()` or a listener; remove `isDying`, `deathCleanup` and their uses in `update`, `spawn` and `reset`.
- [X] T009 [US1] Simplify `src/game/pools/EnemyPool.ts` per contract C4: `release` without the dying branch, `vanish` and `vanishAll` without dying handling, the update loop and `resolveObstacles` (today `!enemy.alive || enemy.isDying`) over alive enemies only. `freeSlots()` and `acquire()` stay as they are.
- [X] T010 [US1] Wire corpses in `src/game/scenes/RunScene.ts`: build the `CorpsePool` in `create()` with the other pools; in `onEnemyKilled` call `this.corpses.spawnFrom(enemy)` then `enemy.die()` (drop the deferred release and its comment); call `this.corpses.update(effectiveDelta)` next to `this.enemies.update(...)`; call `this.corpses.clearAll()` in `handleBossStart` (next to `enemies.vanishAll()`), in the `cmd:debug-trigger-victory` handler (and use `enemy.alive` only in its loop) and in `shutdown()` as `this.corpses?.clearAll()` (next to `this.enemies?.releaseAll()`). Make T005's harness stubs and T006 pass.
- [X] T011 [US1] Run `npm run lint && npm run build && npm test` and `npm run typecheck:tests`; fix any remaining `isDying` / `die(cb)` reference anywhere in `src/` and `tests/`.

**Checkpoint**: US1 complete and testable on its own.

---

## Phase 4: User Story 2 - Enemies always appear inside the map (Priority: P2)

**Goal**: every enemy start position is inside `[WORLD_MIN_PX + 48, WORLD_MAX_PX − 48]`; draw order and counts, the rush
heading and every position that was already inside stay identical (spec FR-001–FR-004; research R4–R6; contract C1, C2,
C6).

**Independent Test**: the rule tests place the hero at each corner and edge midpoint and check every spawn kind lands in
the spawn area; golden values for the middle of the map are unchanged.

### Tests for User Story 2 (write and run against today's code first)

- [X] T012 [US2] Pin today's behaviour before any US2 code change. (a) In `tests/unit/data/eventShapes.spec.ts` add golden-value tests for `rushPositions` and `swarmPositions` with a fixed-seed rng and the hero/view in the middle of the map (outputs, heading, exactly 2 / 3 draws). (b) In `tests/unit/systems/StageDirector.spec.ts` add fixed-seed sequence tests with the hero at (0, 0) for stages 1 and 50, normal and hard: (1) the stream run up to the first boss minute (the first boss stops the clock), recording per spawn the stage time, archetype, group size, x and y; (2) every timeline event fired on its own with the existing `directorBefore(index)` pattern, recording its spawns. Store compact arrays (or a digest plus the first 200 records per run) in `tests/unit/systems/fixtures/stageDirectorSpawns034.json`, aiming at well under 200 KB, generated once from the current code (a one-off `UPDATE_FIXTURE` env switch; the committed test only compares). These tests must pass on the current code.
- [X] T013 [US2] Director border test, written before T017 and failing on today's code (reviewer C1): in `tests/unit/systems/StageDirector.spec.ts`, give `makeDirector` a hero-position option (today it hard-codes (0, 0)); with the hero 100 px from the border(s) at each corner and each edge midpoint (the push-out only leaves the map when the hero is between ~48 and ~268 px from a border) and the camera view centred on it, fire a stream spawn (single and a swarmer group, via `overrideArchetype`/`spawnDebugType` as needed), a mini-boss, rush, swarm and ring events and `spawnDebugType`, and assert every `enemy.spawn` x and y is in `[worldMin + 48, worldMax − 48]`. Confirm it fails today for rush, swarm and the 220 px push-out (at least one recorded pre-change push-out point must lie outside the margin).
- [X] T014 [P] [US2] Write `tests/unit/data/spawnPoints.spec.ts` (new) against contract C2: `edgeSpawnPoint` draws exactly 2 values; for the hero in the middle its result equals today's `StageDirector.pickEdgeSpawnPoint` for the same draws (copy the formula's expected numbers into the test); with the hero at each corner and each edge midpoint and each of the 4 edges, the point is inside `[min, max]` on both axes; a corner case with the hero 100 px from two borders where the 220 px push leaves the map ends on the margin even though it is closer than 220 px (clamp → push → clamp); `clampToSpawnArea` clamps; constants are 48 / 60 / 220.
- [X] T015 [P] [US2] Extend `tests/unit/data/eventShapes.spec.ts` for contract C1: with the view at each corner and edge of the map and every side draw, every rush and swarm point is in `[minCoordinate, maxCoordinate]`; the rush heading is the unit vector from `(clampToSpawnArea(middleX), clampToSpawnArea(middleY))` to the hero, and T012's heading goldens still compare exactly; draw counts unchanged.
- [X] T016 [P] [US2] Extend `tests/unit/systems/EnemyAbilitySystem.spec.ts`: a splitter killed at a point within 48 px of a border spawns copies inside the spawn area; one killed in the middle spawns copies at exactly today's offsets.

### Implementation for User Story 2

- [X] T017 [US2] Create `src/data/spawnPoints.rules.ts` per contract C2 (pure, no Phaser import, no allocation): `SPAWN_WORLD_PAD_PX = 48`, `SPAWN_VIEW_MARGIN_PX = 60`, `MIN_SPAWN_DIST_PX = 220`, `clampToSpawnArea`, and `edgeSpawnPoint(view, rng, heroX, heroY, minCoordinate, maxCoordinate, out)` = today's `pickEdgeSpawnPoint` body (view grown by 60, edge draw, position draw, clamp, push to 220 px with `length = max(1, dist)`) plus a final clamp.
- [X] T018 [US2] Change `rushPositions` and `swarmPositions` in `src/data/eventShapes.rules.ts` per contract C1: append `minCoordinate, maxCoordinate` as the last parameters; clamp each output point per axis; compute the rush heading from `clampToSpawnArea(middleX)`, `clampToSpawnArea(middleY)` using today's `middleAlong`/`fixed` numbers, never from `outX`/`outY`; replace the private `clamp` with `clampToSpawnArea`; update the doc comments. Update every existing call in `tests/unit/data/eventShapes.spec.ts` (including T012's golden tests) to pass the two new arguments, with the expected values left untouched.
- [X] T019 [US2] Update `src/game/systems/StageDirector.ts`: `pickEdgeSpawnPoint` delegates to `edgeSpawnPoint` with `this.worldMin + SPAWN_WORLD_PAD_PX` / `this.worldMax − SPAWN_WORLD_PAD_PX`; pass the same bounds to `rushPositions` and `swarmPositions`; the ring and swarmer-group clamps use the shared constant / `clampToSpawnArea`; remove the local `WORLD_PAD`, `VIEW_MARGIN`, `MIN_SPAWN_DIST`. T013 now passes.
- [X] T020 [US2] Clamp splitter copy positions in `src/game/systems/EnemyAbilitySystem.ts` with `clampToSpawnArea` and `WORLD_MIN_PX + SPAWN_WORLD_PAD_PX` / `WORLD_MAX_PX − SPAWN_WORLD_PAD_PX` from `src/data/world.config.ts` (contract C6).
- [X] T021 [US2] Run `npm run lint && npm run build && npm test` and `npm run verify:server` (the shared copy of `src/data` now contains the new rule file); T012's expected values and fixture pass unchanged.

**Checkpoint**: US1 and US2 complete.

---

## Phase 5: Polish & Cross-Cutting Concerns

- [X] T022 [P] Docs: in `docs/unity-rewrite/inventory/03-enemies.md` mark behaviours 31, 33, 35, 107, the edge case "Spawn points outside the world" and oddities #1 and #12 as changed by 034 (one short note each, the old text kept; note that a bomber killed mid-flash now falls in its base tint); in `docs/unity-rewrite/inventory/10-performance-limits.md` mark behaviour 28 and oddity #1 and add the corpse pool (cap 1,024, initial 32, chunk 32, oldest restarted) to the pools table; in `docs/unity-rewrite/inventory/12-changes-since-inventory.md` finalise the 034 entry (remove the "Status" line, match what was built: the edge spawn point now lives in the pure `spawnPoints.rules.ts`, the rush heading comes from the clamped line middle, and corpses freeze during the hero's death phase while the Unity plan lets them finish on real time); in `ARCHITECTURE.md` mention corpses on the `pools/` line.
- [X] T023 Final gates: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests`, `npm run typecheck:cypress`, then the Cypress regression from quickstart.md (`run-end-flow.cy.ts`, `run-loot.cy.ts`) with the API server on port 3000.
- [ ] T024 User's phone check (SC-004, quickstart "By hand" 1–7): crowded late-stage run keeps its frame rate; Start Battle and Return to Camp as fast as before; deaths finish; bodies pause with the run and freeze when the hero dies; spawns stay inside near corners.

---

## Dependencies & Execution Order

- T001 → US1 (T002–T011) and US2 (T012–T021); US1 and US2 are independent of each other.
- US1: T002–T005 [P] → T006 → T007 → T008 → T009 → T010 → T011.
- US2: T012 first (pins today's values on the current code) → T013 (fails today) → T014–T016 [P] → T017 → T018 → T019 → T020 → T021.
- Polish: T022 after both stories; T023 after T022; T024 last (user).

## Parallel Example

```text
US1 tests: T002 (CorpsePool.spec), T003 (Enemy.spec), T004 (EnemyPool specs), T005 (other specs)
US2 tests: T014 (spawnPoints.spec), T015 (eventShapes.spec), T016 (EnemyAbilitySystem.spec)
```

Batches run one at a time (coordinator rule); [P] marks independence inside a batch.

## Implementation Strategy

1. T001, then US1 (MVP: the visible glitch in busy fights), reviewed.
2. US2, reviewed.
3. Polish and gates; the user's phone check.
