# Research: Spawns and dying enemies (034)

All decisions below come from the approved spec, `docs/unity-rewrite/architecture.md` (D24, section 4.6) and the
current code. No open questions remain.

## R1 — How a killed enemy frees its slot

- **Decision**: `Enemy.die()` (no callback any more) ends the enemy's gameplay life and hides its sprite in the same
  call: `alive = false`, freeze and knockback cleared, attack flags off, shield arc returned, body disabled with
  velocity 0, sprite hidden and inactive, animation stopped. It does **not** call `reset()`: fields such as
  `archetypeId`, `maxHp`, `xpValue`, `isElite` and the sprite position stay as they were at the kill, exactly as a dying
  enemy's do today, so any code that reads the enemy after `onEnemyKilled` in the same frame sees the same values.
  `spawn()` already re-initialises every field when the slot is taken again (today's "dying enemy re-acquired" path
  proves this). A killed enemy that is never reused is not reset at all (`ObjectPool.releaseAll()` skips items with
  `alive === false`, and the dying flush in `vanishAll` goes away); this is harmless because `die()` already hid the
  sprite, turned the body off and returned the shield arc, and the scene destroys the sprite at shutdown.
- **Why it keeps the spawn sequence**: today `ObjectPool.acquire()` returns the first item with `alive === false`, and a
  dying enemy is already `alive === false`; `freeSlots()` counts it as free. With R1 the same items have the same
  `alive` flag at the same moments, so `acquire()` returns the same index, the pool grows at the same moments, and
  `freeSlots()` returns the same counts. Spawns, drops near the cap, and every RNG draw are unchanged (FR-004, FR-005,
  SC-002).
- **`isDying` goes away.** No gameplay code reads it except the pool's special cases (`EnemyPool.release`, `vanish`,
  `vanishAll`, the update loop) and the DEV "trigger victory" loop; all simplify to the `alive` flag. The per-death
  `animationcomplete` once-listener and `deathCleanup` go too, which removes the stale-listener double release
  (inventory 03 #1, second half).
- **Alternatives rejected**:
  - Hold the slot until the clip ends: changes which spawns are dropped near the cap and the index order (rejected in
    D24, user-confirmed).
  - Call `reset()` inside `die()`: same slot timing, but a same-frame reader after `onEnemyKilled` would see `grunt`
    and zeroed stats. Not worth auditing every caller for.
  - Defer the release to the end of the frame: a spawn in the same frame would take a different index or grow the pool,
    which changes the crowd's pool order.

## R2 — Corpses: a separate, view-only pool

- **Decision**: new `CorpsePool` (`src/game/pools/CorpsePool.ts`) of plain Phaser sprites (`scene.add.sprite`, no
  physics body, not in the enemy group) wrapped in an `ObjectPool<Corpse>`. `RunScene.onEnemyKilled` calls
  `corpses.spawnFrom(enemy)` right before `enemy.die()`. `spawnFrom` copies the look: position, `scaleX/scaleY`
  (includes the type look scale and the elite ×1.5), the base tint (`enemy.baseTint`, includes the elite tint) and the
  remaining hit flash (`enemy.hitFlashTimer`, shown with the hit-flash tint, then the base tint), and plays
  `ORC_TEXTURES.death` from frame 0.
- **End of the clip**: each corpse registers one `animationcomplete` handler on its sprite when it is built (bound once,
  no allocation per kill); the handler releases the corpse when the completed key is the death clip. This follows the
  same animation clock as today's dying enemies (nothing in `src/game` scales sprite animations today, neither the
  blink nor DEV speed; corpses MUST NOT get their own scaling), so pauses and the hero's death phase (global
  animation manager paused) act on corpses exactly as on dying enemies today (FR-011).
- **Reading the flash**: `Enemy` gets a read-only getter `hitFlashRemainingMs` (over the private `hitFlashTimer`), and
  `HIT_FLASH_TINT` is exported from `Enemy.ts`.
- **Hit flash**: `CorpsePool.update(deltaMs)` counts down each live corpse's flash and puts the base tint back. It is
  called right next to `enemies.update(effectiveDelta, …)` in the main loop, so it runs exactly when the dying enemies'
  `update` ran before.
- **Depth**: `CORPSE_DEPTH = 5.9`, just under live enemies (6) and above chests and ground pieces (5). Today a dying
  enemy shares depth 6 with live enemies and is drawn in pool order; drawing corpses under the living keeps live
  enemies readable. Not a gameplay change.
- **Removal**: `clearAll()` releases every corpse at a boss start (`handleBossStart`, next to `enemies.vanishAll()`),
  in the DEV trigger-victory path, and in `shutdown()` (next to `enemies?.releaseAll()`, as `this.corpses?.clearAll()`
  because `create()` may not have run). A run end without teardown leaves them frozen, as dying enemies are today.
- **Pool hooks**: a corpse's release is its `Poolable.reset()` (which `ObjectPool` also calls at build time);
  `clearAll()` goes through `ObjectPool.releaseAll()` to keep its teardown try/catch.
- **Active and visible**: a corpse sprite is set active and visible at start (an inactive sprite's clip does not advance)
  and inactive, invisible, tint cleared and scale reset at release; the release guards `sprite.anims` as `Enemy.reset()`
  does, because it can run during scene shutdown.
- **Known look difference**: a bomber killed while its priming flash is on keeps the flash tint through its death today;
  its corpse shows the base tint (plus the hit flash). Harmless; recorded in the 03 inventory note.
- **Hero's death phase**: corpses freeze with the scene, as dying enemies do today. The Unity plan (architecture 4.1,
  "Dying") lets corpses finish on real time; the browser keeps today's freeze (planner default for reviewer question 2)
  and the changes log records the difference.
- **Alternatives rejected**: keeping the Enemy sprite as the corpse and swapping in a fresh sprite on re-acquire (two
  sprites per enemy slot = up to 6,000 sprites built, against feature 029); particles (no sprite-sheet clip).

## R3 — Corpse cap and growth (Principle V)

- **Decision**: `CORPSE_CAP = 1_024` and `CORPSE_POOL_INITIAL = 32` in `src/data/crowd.config.ts`; growth uses the
  existing `POOL_GROWTH_CHUNK` (32). When `acquire()` returns null (cap reached), `CorpsePool` takes the live corpse with
  the lowest spawn serial (the oldest) and restarts it as the new corpse. That scan is O(cap) and only happens at the cap.
- **Why 1,024**: a corpse lives 1 s, so the cap is only reached by more than 1,024 kills within one second. Today the
  most dying enemies at once is bounded by the 3,000 enemy objects; a separate pool can add sprites on top of the live
  enemies, so the cap also bounds that extra render cost on phones. The Unity plan uses 4,096 for its batched renderer;
  the cap only changes what is seen in extreme bursts (oldest corpse ends early), never gameplay.
- **Run start cost**: 32 sprites at scene create, well within feature 029's budget; growth happens in 32-sprite steps
  during play, as for the other pools.

## R4 — Spawn clamp: rush and swarm

- **Decision**: `rushPositions` and `swarmPositions` (`src/data/eventShapes.rules.ts`) get `minCoordinate` and
  `maxCoordinate` parameters (the caller passes `worldMin + 48` and `worldMax − 48`, as for the ring) and clamp each
  output point per axis. Draw counts (rush 2, swarm 3), the line spacing, the sunflower pattern and the order of points
  are unchanged.
- **Rush heading**: computed from `clampToSpawnArea(middleX)`, `clampToSpawnArea(middleY)`, where `middleX/middleY` are
  today's numbers from `middleAlong` and `fixed` (never from the `outX`/`outY` buffers), i.e. the middle of the line **after** the clamp (reviewer W3, planner default for its
  question 1). When nothing was clamped this is today's heading bit for bit (FR-004). Near a border the line charges at
  the hero from where it stands: with the unclamped middle, a hero inside the 48 px band (the hero can stand at
  `worldMin + 13`) would see a top-side rush that starts below him charge away for the 4 s charge. Zero length → `(0, 1)`
  as today.
- **One clamp helper**: `eventShapes.rules.ts` drops its private `clamp` and imports `clampToSpawnArea` from
  `spawnPoints.rules.ts` (R5).
- **Server copy**: `src/data` is copied into `server/src/shared/data` by `sync-shared` before every server script; the
  server does not call these shape functions (architecture 13: no server change for #13). `npm run verify:server` is
  still run because the copy is type-checked there.

## R5 — Spawn clamp: edge spawn point (stream, mini-boss, DEV spawns)

- **Decision**: move `StageDirector.pickEdgeSpawnPoint` into a pure rule `edgeSpawnPoint(view, rng, heroX, heroY,
  minCoordinate, maxCoordinate, out)` in a new `src/data/spawnPoints.rules.ts` (Principle IX: Phaser-bound logic is
  moved out when a feature touches it), with `SPAWN_VIEW_MARGIN_PX = 60`, `SPAWN_WORLD_PAD_PX = 48` and
  `MIN_SPAWN_DIST_PX = 220`. Order: two draws (edge, then the position along it) → clamp → 220 px push-out (unchanged
  formula, `length = max(1, dist)`) → **clamp again**.
- **Why clamp → push → clamp** (not push → clamp): a point that is inside the margin after today's push stays bit for bit
  the same (FR-004); only a point the push sent outside is moved, and the margin always wins (FR-003).
- `StageDirector` keeps a thin call to the rule; `WORLD_PAD`, `MIN_SPAWN_DIST` and `VIEW_MARGIN` move to the rule file.

## R6 — Spawn clamp: swarmer groups, ring, splitter copies

- **Swarmer groups** already clamp each member to the margin (03 behaviour 36); they now use the shared
  `clampToSpawnArea` helper from `spawnPoints.rules.ts`. The group centre comes from `edgeSpawnPoint`, already clamped.
- **Ring** already clamps to the inset bounds; unchanged.
- **Splitter copies** (`EnemyAbilitySystem.update`): death point + `SPLITTER_COPY_OFFSETS[index]`, clamped with
  `clampToSpawnArea` using `WORLD_MIN_PX`/`WORLD_MAX_PX` from `src/data/world.config.ts`. A copy position that was inside
  is unchanged.
- **Restored enemies** (resume) keep their saved positions; they were spawned inside. Out of scope.

## R7 — Tests

- **Pure rules (test-first)**: `tests/unit/data/eventShapes.spec.ts` and a new
  `tests/unit/data/spawnPoints.spec.ts`: (a) for a fixed seed and the hero in the middle of the map, outputs and
  draw counts equal the pre-change values (golden values captured from the current code before the change); (b) with the
  hero at each corner and each edge midpoint and every side draw, every point is inside `[min, max]` on both axes;
  (c) the rush heading comes from the clamped middle and equals today's exactly when nothing was clamped; (d) clamp → push → clamp order (a corner case where the push leaves the map
  ends on the margin, closer than 220 px).
- **Spawn sequence**: the StageDirector harness (`tests/unit/systems/StageDirector.spec.ts`) runs a fixed seed with the
  hero at (0, 0) for stages 1 and 50, normal and hard, up to the first boss minute (stage 1 normal has ~480 stream
  spawns by 5:00, hard ~1,200; the first boss stops the clock, so "2,000" is replaced by "everything before the first
  boss"), plus the full timeline. The record (time, archetype, group size, x, y per spawn) is stored as a JSON fixture in
  `tests/unit/systems/fixtures/stageDirectorSpawns034.json`, captured from the current code before any US2 change
  (SC-002).
- **Director at the borders**: the same harness with the hero and camera view at each corner and edge midpoint fires
  stream (single and swarmer group), mini-boss, rush, swarm, ring and `spawnDebugType`, and asserts every `enemy.spawn`
  position is in `[worldMin + 48, worldMax − 48]`. It fails on today's code for rush, swarm and the push-out, so it
  proves the StageDirector wiring (reviewer C1).
- **Corpses**: `tests/unit/pools/CorpsePool.spec.ts` with the project's Phaser sprite mocks: copies look and position;
  release on the death clip's `animationcomplete` only; cap reached → oldest restarted; `clearAll`; no allocation path
  per kill beyond pool growth (handler bound once).
- **Kill path**: `Enemy.spec`, `EnemyPool.spec`, `EnemyPoolVanish.spec`, `enemyFreeze.spec`, `runSceneObstacles.spec`,
  `obstacleAllocation.spec` are updated from `isDying` to the new behaviour; a new test shows a slot freed by a kill is
  taken by the next `acquire()` while the corpse keeps playing at the death position (SC-003), and that one kill releases
  exactly once.
- **E2E**: no new Cypress spec (a death clip's frames cannot be read through the DOM). The existing run specs are run as
  a regression check.
- **Phone**: SC-004 is the user's phone check at the end (late stage, crowded), as in feature 029.
