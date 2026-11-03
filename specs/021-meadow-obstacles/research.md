# Research: Stage Art, Slice B — Blocking Obstacles on the Sunlit Meadow (feature 021)

All Technical Context unknowns are resolved below. Facts were checked against the code on
2026-11-02 (`src/game/systems/StageLookSystem.ts`, `src/data/stageLayout.rules.ts`,
`src/data/stageLooks.config.ts`, `scripts/stage-art/`, `src/game/pools/EnemyPool.ts`,
`src/game/entities/{Player,Enemy,Projectile}.ts`, `src/game/systems/{ArenaSystem,StageDirector,
EnemyBoltSystem,HitSparkSystem,SpecialSkillSystem,XpSystem,GearDropSystem,BossDirector}.ts`,
`src/game/systems/attacks/HitscanLightning.ts`, Phaser 4.0.0 Arcade in `node_modules/phaser`) and
the Summer pack in `~/Downloads/craftpix-901235-2d-rpg-summer-tileset/PNG`.

## R1. Blocking shape: a rounded rectangle per piece

- **Decision**: each obstacle piece has one blocking shape in data: an axis-aligned rounded
  rectangle relative to the frame centre (`offsetX`, `offsetY`, `halfWidth`, `halfHeight`,
  `cornerRadius`, drawn px). `cornerRadius = halfWidth = halfHeight` is a circle (round boulders),
  a small corner radius is a box (barrel, stumps), a wide one with a large radius is a pill (the
  rock pile). The shape covers the piece's outline on the ground (the lower part of the 3/4
  picture, without the soft shadow, FR-003); values are set by eye per piece. A flipped placement
  mirrors `offsetX`. Actors and projectiles are circles.
- **Rationale**: circle-vs-rounded-rectangle is exact and cheap: the closest point on the inner
  rectangle (`halfWidth − cornerRadius`, `halfHeight − cornerRadius`) is two clamps, and the
  blocking distance is `cornerRadius + actorRadius`. Push-out along that normal keeps the
  tangential part of a move, which is the slide of FR-005. One shape kind covers every piece in
  the list (round boulders, a wide rock pile, a box-like barrel and stumps).
- **Alternatives**: circles only (rejected: the rock pile is about 2:1 wide, a circle either
  blocks empty grass or lets actors into the pile); ellipses (rejected: nearest point on an
  ellipse is iterative); polygons (rejected: more data and code than the pieces need).

## R2. Seeded obstacle layout (FR-004, FR-013, FR-015, FR-016, FR-017)

- **Decision**: `buildObstacleLayout(stageNumber, lookId, art)` in the new pure
  `src/data/obstacleLayout.rules.ts`. Seed `deriveSeed(LAYOUT_BASE_SEED,
  \`obstacles:${lookId}:${stageNumber}\`)` (`src/data/rng.ts`, as the props). A jittered grid like
  the props: the field minus `OBSTACLE_FIELD_MARGIN_PX` is cut into `columns × columns` cells
  (`columns = ceil(sqrt(count × OBSTACLE_CELL_SPARE))`), the cells are shuffled, and cells are taken
  in shuffled order; each placement is its cell centre plus a seeded jitter (`OBSTACLE_JITTER_SHARE`
  of the cell), a piece by weight and a seeded `flipX`. A candidate is rejected (the next shuffled
  cell is tried; the draws stay in a fixed order) when its blocking shape:
  - lies closer than `OBSTACLE_MIN_GAP_PX` to the field edge, or
  - comes closer than `art.startClearRadiusPx` to the hero's start point (0, 0), or
  - comes closer than `OBSTACLE_MIN_GAP_PX` to an obstacle already placed.
  The result has exactly `art.obstacleCount` placements; a unit test checks that for every meadow
  stage (1, 6, 11, …, 46), and the function throws if the grid runs out of cells (a data error).
  Nothing about the layout is saved (FR-015).
- **Gap**: `OBSTACLE_MIN_GAP_PX` ≥ the diameter of the largest regular enemy's body plus a margin
  (splitter: `(CROWD_RADIUS_PX − 2) × 1.3 ≈ 23.4` px radius → 47 px; start value 96, by eye). The
  gap holds between any two shapes and between a shape and the field edge, so no pocket can close
  (FR-016) and every part of the field outside obstacles stays reachable (FR-004). A unit test
  checks the gap against the radii derived from `enemies.config.ts` and `crowd.config.ts`, so a
  later bigger enemy breaks the test instead of the terrain. Small groups (FR-016 "allowed") are
  not built in this slice: single pieces with jitter already give the varied look, and groups can
  be added later inside the same gap rule.
- **Alternatives**: Poisson-disc sampling (rejected: more code, same guarantees as the rejection
  over a shuffled grid); hand-placed layouts per stage (rejected: FR-015 wants a rule, ten
  hand-placed fields are tuning work for no gain).

## R3. Collision field and lookup (FR-005, FR-006, FR-007, FR-022)

- **Decision**: the new pure `src/data/obstacleCollision.rules.ts` builds an `ObstacleField` once
  per stage from the layout: typed arrays with each obstacle's world shape (centre, inner half
  sizes, corner radius) and an `active` flag, plus a static uniform grid over the field
  (`OBSTACLE_GRID_CELL_PX` = 128, 24 × 24 cells) stored as compressed lists (`cellStart:
  Int32Array`, `cellItems: Int16Array`). Each obstacle is listed in every cell its bounds touch,
  grown by `OBSTACLE_QUERY_MARGIN_PX` (≥ the largest collider radius that queries the field: the
  elite body, ~35 px; checked by a test). A point query reads one cell: an actor far from every
  obstacle costs one array read whatever the obstacle count (FR-022).
  - `pushOutOfObstacles(field, x, y, radius, out)`: for each active obstacle in the cell, if the
    circle overlaps the rounded rectangle it is moved along the normal to just outside it (a
    centre inside the inner rectangle leaves by the nearest side). Two passes at most; the gap
    rule means a point is never wedged between two shapes. Writes into `out`, returns true when
    moved. No allocation.
  - `firstObstacleHit(field, x0, y0, x1, y1, radius, out)`: the first active obstacle a moving
    circle (radius 0 for the lightning) meets along a segment, walking the grid cells the segment
    crosses (Amanatides–Woo) and testing each obstacle once (a per-field stamp array). The test is
    exact: the segment against the rectangle grown by `radius` in each axis (two slabs) and against
    the four corner circles. Writes the entry point and returns true on a hit.
  - `setArenaState(field, closed, cx, cy, radius)`: deactivates every obstacle whose shape overlaps
    the arena circle (closed) or reactivates them (open); returns how many changed.
- **Rationale**: pure typed-array code (Principle IX) that the server can run; the static grid is
  built once (Principle V) and is much coarser than the crowd grid because obstacles are few and
  static. `firstObstacleHit` serves arrows, skill projectiles, bolts and the lightning with one
  rule (FR-008, SC-008).
- **Alternatives**: Arcade static bodies (rejected: Phaser-bound, not portable (FR-007), static
  bodies × 3,000 dynamic bodies cost a collider pass, and Arcade has no rounded shapes); a loop
  over all obstacles per actor (rejected: FR-022).

## R4. Where actors are resolved, and when (FR-005, FR-006, FR-013)

- **Arcade order (checked in Phaser 4.0.0)**: `ArcadePhysics` steps the world on the scene's
  `UPDATE` event and writes body movement back into the game objects on `POST_UPDATE`
  (`Body.postUpdate`: `gameObject.x += dx`); next frame `Body.preUpdate` re-reads the game object's
  position (`updateFromGameObject`). Scene events run `UPDATE` → `scene.update()` →
  `POST_UPDATE` → render. The plugin subscribes at scene start, so a `POST_UPDATE` listener that
  `RunScene.create()` adds runs after the physics write-back and before the render.
- **Decision (enemies)**: `RunScene` adds one `POST_UPDATE` listener (removed in `shutdown`) that
  calls `EnemyPool.resolveObstacles(field)`: for each alive enemy, `resolveMove` (see "No
  tunnelling" below) from its last resolved position with its `bodyRadius` and, when moved, writes
  the sprite position. This is the single place for every
  enemy movement source (chase, crowd push, knockback slide, rush charge, spawn, split copy,
  resume restore, debug crowd): whatever moved the enemy this frame, it is outside every obstacle
  when drawn, and the body starts the next step from there. Pushing out along the normal keeps the
  tangential part of the motion, so enemies slide around obstacles and keep chasing (FR-006);
  enemies that stall behind one are accepted. Spawns need no own rule: a spawn during
  `scene.update()` is resolved by the same pass before its first draw (FR-013).
- **Decision (hero)**: `Player.move(vector, deltaMs, worldMin, worldMax, obstacles)` resolves the
  container position with `resolveMove(from the position before the move, …, HERO_BODY_RADIUS, …)`
  after the world clamp, on
  every call (also when not moving), so a blink landing, a resume position or an obstacle coming
  back after the arena never leaves the hero inside (FR-005, US3 scenario 4). Blink
  (`SpecialSkillSystem.executeVoidBlink`) resolves its target point first, so the blast and the
  arrival effect are centred where the hero lands.
- **No tunnelling** (edge case "never … on the far side"): a push-out leaves by the nearest side,
  so a step longer than a shape's half thickness plus the actor radius could exit on the far side.
  Normal steps are short (fastest walker 160 px/s, sword knockback 200 px/s), but Phaser only caps
  the frame delta at 200 ms (`fps.min` 5), so a hitch can make a 30–40 px step. The resolve rule is
  therefore `resolveMove(field, fromX, fromY, toX, toY, radius, out)`: a step longer than
  `OBSTACLE_MIN_HALF_THICKNESS_PX` is cut into equal sub-steps of at most that length, each pushed
  out with `pushOutOfObstacles` from where the previous one ended, so an angled move keeps sliding
  even at a steady low frame rate (Phase C review fix; the first design stopped long steps at the
  swept entry point, which froze the slide below ~22 fps). `from` is the position after the previous resolve: the hero's container
  position before `move`, and for enemies new fields `Enemy.resolvedX/resolvedY` set at `spawn`
  (and restore) and after each resolve. A spawn inside a rock starts inside, and the push-out moves it out. Short steps (all normal frames) cost only the
  push-out's cell read. Every shape has `min(halfWidth, halfHeight) ≥ OBSTACLE_MIN_HALF_THICKNESS_PX`
  (10) so the short-step case cannot cross a centre.
- **Shield arc**: `Enemy.update` places the shieldbearer's arc before the pass; on a frame where
  the pass moves the enemy the arc is a few px off for that frame. Accepted (visual, one frame).
- **Bosses**: not resolved. A boss only lives while the arena is closed, inside the circle, where
  every overlapping obstacle is inactive (R6); `BossDirector.spawnBoss` places it inside the circle.
- **Alternatives**: a velocity rule before `setVelocity` like `keepOutsideHero` (rejected as the
  only rule: knockback and the crowd push move sprites outside it; kept unnecessary since the
  post-step push-out already slides); resolving in `EnemyPool.update` (rejected: the physics step
  of that frame is written after it, so an enemy could be drawn up to one step inside).

## R5. Projectiles, bolts and the lightning (FR-008, SC-008) — SUPERSEDED 2026-11-02

> Superseded by the T020 play-test: obstacles block no projectile or attack (spec FR-008). The
> text below records the removed design; T024 removes it from the code.

- **Projectiles** (`Projectile`, Arcade bodies: bow arrows, skill dots, Arrow Storm, Arcane Orb):
  a projectile keeps `lastX`/`lastY` (set at `fire`, updated by every obstacle check). Two checks,
  both `firstObstacleHit(last → current, hitRadius)`:
  1. `ProjectilePool.resolveObstacles(field, onImpact)` in the same `POST_UPDATE` pass: a hit
     releases the projectile and plays the impact effect at the entry point;
  2. `RunScene.onProjectileHitEnemy` / `onProjectileHitBoss` (Arcade overlap callbacks, which run
     during the step, before the pass): first the same test from `last` to the body centre; a hit
     releases the projectile with the impact effect and deals no damage. This closes the case of
     an arrow that crosses a rock and touches an enemy right behind it in the same step.
  Hero-fired shots start their obstacle test at the hero's ground position (the container), not
  the drawn bow or staff point: `fire` takes an optional `obstacleFromX/obstacleFromY` (the hero
  position) that seeds `lastX/lastY`. The weapon point sits up to ~20 px off the body and could lie
  inside a rock the hero stands against, which would block every shot whatever its aim.
  For the same reason a hero-fired shot's hit radius is capped at `HERO_BODY_RADIUS` (the Lv4
  Arcane Orb's 14.5 px would otherwise start inside a rock the hero is flush against; Phase C fix).
  A piercing arrow (and the Arcane Orb) stops too: "every projectile" (FR-008). The hit radius is
  the dot's radius; for the arrow, its hit half width: the test runs to the arrow's centre, so its
  front half (up to 18 px) is drawn over the rock in the stopping frame; accepted (the obstacle is
  under every projectile anyway).
- **Enemy bolts**: `stepBolts` (pure, `enemyBolts.rules.ts`) takes an optional field; after moving
  a bolt it tests the step segment and, on a hit, kills the bolt and stores the entry point in the
  new `impactX`/`impactY` arrays with `impact[slot] = 1`. `EnemyBoltSystem.update` plays the impact
  effect for those slots and clears the flags. Allocation-free.
- **Lightning** (`HitscanLightning`): `AttackContext` gains `obstacles: ObstacleField | null`.
  Auto-aim is unchanged (FR-008). For every beam the segment to the target is tested with radius 0, from the hero's
  container position for the first beam (not the staff crystal, see above) and from the previous
  target for a chain hop; on a hit the beam is played to the entry
  point, the impact effect plays there, the target takes no damage and the chain ends. Chain hops
  are therefore also blocked, which follows "hit nothing behind it".
- **Not blocked**: the sword swing, area skills, the bomber's blast, the blink blast, gems and
  chests pulled by the magnet or the victory collect (not projectiles).
- **Impact effect**: `HitSparkSystem.play` gains an optional tint; the obstacle impact plays the
  existing splash frames in `Phaser.TintModes.FILL` with `OBSTACLE_IMPACT_TINT` (a multiply tint
  would keep the red blood colour; fill keeps only the shape and alpha), and untinted plays reset to
  `MULTIPLY` with the tint cleared, (stone dust), facing back along the
  shot. No new art, no new pool. When the effects atlas is missing (`hitSparks` null) there is
  no effect, as for today's arrow hits. If the tinted splash does not read as dust in the play test,
  the fallback is a tiny code-drawn puff pool in `StageObstacles` (by-eye decision with the user).

## R14. Enemy steering around obstacles (FR-006, SC-009) — added 2026-11-02

- **Problem**: `resolveMove` keeps only the tangential part of a blocked step, so an enemy that
  meets an obstacle head-on (its chase direction along the contact normal) keeps no motion and
  stops behind it for as long as the hero stays on the far side.
- **Decision**: after `resolveMove` moved an enemy, `steerAroundObstacles` gives back the part of
  the step the obstacle took away as motion along the obstacle's edge:
  1. Find the obstacle the resolved point touches (the nearest active shape within `cornerRadius +
     radius + 1` px of it, from the point's grid cell) and the contact normal `n` (from the
     closest point of its inner rectangle to the resolved point).
  2. `lost` = length of (`to` − resolved). If `lost` is below 0.01 px (nothing blocked), nothing
     to do.
  3. Tangent `t = (−n.y, n.x)`. Side: keep `side` when it is ±1 (the enemy keeps going the way it
     chose while it stays in contact, no jitter). Otherwise pick the sign of `t · (target −
     obstacle centre)` (the side nearer the hero); when that is within ±1 px (hero straight behind
     the centre), the sign of `t · (resolved − obstacle centre)` (the enemy's own offset: the
     shorter way round); when that is also 0, +1.
  4. Move along the edge as in step 6 (a sub-stepped `resolveMove`, so no tunnelling into a
     neighbour). Return the side used.
  5. (Phase C review fix) A kept side is dropped and re-picked when the hero is clearly on the
     other side: `side × (t · (target − centre)) < −(inner half-extent along t + 8 px)`. This
     prevents a freeze on wide faces where the slide towards the hero and the steer away from it
     cancel, without flipping back and forth near the centre line.
  6. Step budget, revised (Phase C review round 2): in contact, the enemy does NOT keep the
     slide `resolveMove` gave it; it moves from the step's start along the edge by the full step
     length (`|to − from|`) towards `side`: `resolveMove(from → from + t × side × step)`. The slide
     towards the hero can no longer cancel the steer (the round-1 budget `step − slide` froze an
     enemy where slide = step/2), and the move is never longer than the chase step. When `side`
     agrees with the slide this equals today's slide plus the lost part. The rule takes
     `fromX/fromY`, so the pool and the tests share it.
  `EnemyPool` stores the side per enemy (`Enemy.steerSide`, reset to 0 at spawn and whenever
  `resolveMove` reports no contact). The step stays ≤ the original step length, so no tunnelling
  (R4) and no speed-up.
- **Cost**: runs only for enemies in contact (moved by `resolveMove`): one extra cell read and one
  push-out. No allocation (outputs into the caller's `out`).
- **Accepted**: a dense crowd may still queue around an obstacle (enemies push each other); the
  boss is not resolved (R4) and does not steer.
- **Rejected**: pathfinding / flow fields (cost and scope at 3,000 enemies); letting stuck enemies
  pass through (user chose steering).
- **SC-009 limit**: a lone enemy at its base speed starting 60 px behind an obstacle's centre (on
  the far side from the hero, hero 300 px beyond the centre on the same line) reaches within
  `bodyRadius + 20` px of the hero in at most 2 × (straight distance / speed) + 1 s of simulated
  60 fps frames, for every obstacle piece of the stage-1 layout, using the same chase step as
  `Enemy.update` (straight at the hero) followed by `resolveMove` + `steerAroundObstacles`.

## R6. The arena (FR-012)

- **Decision**: `ArenaSystem` gets an optional `ArenaObstacleLink` (`closeArena(cx, cy, radius,
  instant)`, `openArena()`), implemented by `StageObstacles`. `close` calls it with `instant =
  false`, `restore` (resume into a fight) with `instant = true`, `open` calls `openArena`.
  `closeArena` deactivates the overlapping obstacles at once (`setArenaState`) and starts their
  fade-out; `openArena` reactivates them at once and starts the fade-in, and returns whether any
  came back. On a return `RunScene` moves every alive XP gem, unopened chest and gear drop out of
  the obstacles (`resolveDropPoint`, R7); the enemies are moved by the `POST_UPDATE` pass before the next
  draw, the hero by the next `Player.move` one frame later (harmless: a returning obstacle starts at
  alpha 0). Fades are stepped in `StageObstacles.update(delta)` (alpha
  towards 0 or 1 over `OBSTACLE_FADE_MS`, no tweens), so they freeze with the game. The circle test
  uses the arena's full radius.
- **Rationale**: the boss fight stays on open ground as today; blocking changes at once so the
  fight never starts with an invisible wall, while the art fades so the change reads.
- **Alternatives**: keep obstacles in the arena (rejected: Clarification Q3); move the arena to
  open ground (rejected: Q3).

## R7. Drops (FR-014)

- **Decision**: `resolveDropPoint(field, x, y, out)` (pure, in `obstacleCollision.rules.ts`) is
  `pushOutOfObstacles` with `DROP_CLEARANCE_PX` (≥ the largest drop's half size, so its picture
  does not sit on the rock; start 16). `XpSystem.spawnGem`, `BossDirector` (`dropMiniChest`,
  `dropChest`, `spawnChest`) and `GearDropSystem` (its spawn sites, after the scatter offset) call
  it through a `setObstacles(field | null)` member. A drop pushed to just outside a shape is
  reachable because `DROP_CLEARANCE_PX` ≥ `HERO_BODY_RADIUS`: the hero's centre may stand on any
  point that far from a shape, so it can walk onto the drop (checked by a test). Hydrated loot on resume goes
  through the same spawn functions. Gems flying to the hero are not checked (they fly over).

## R8. Drawing and the stronger shadow (FR-009, FR-010, FR-011)

- **Decision**: a new `StageObstacles` (`src/game/systems/StageObstacles.ts`), built by
  `StageLookSystem` on the art path when the look has obstacles. Per obstacle one `Image` of its
  frame from the look's props atlas (origin 0.5, `flipX`, tint `mulColor(art.propTint,
  tier.tint)`, depth `OBSTACLE_DEPTH` = −70) and one shadow `Image` on a soft ellipse texture drawn
  once on a canvas (`stage_obstacle_shadow`, like the vignette), at the shape's centre, sized from
  the shape (`OBSTACLE_SHADOW_WIDTH_SHARE`, `OBSTACLE_SHADOW_HEIGHT_SHARE`), tinted
  `OBSTACLE_SHADOW_COLOR` at `OBSTACLE_SHADOW_ALPHA`, depth `OBSTACLE_SHADOW_DEPTH` = −75. Depths:
  ground −100 < props −90 < edge −80 < shadow −75 < obstacle −70 < gems/gear 4 < chests 5 <
  enemies 6 < … — under every actor, drop, projectile, effect, number and the arena wall (7),
  over the ground, the edge and the props (FR-009). Everything is created in the constructor.
- **Why images and not the props' GPU layer**: the obstacles are few (start 32), and the arena
  must fade a handful of them, which `SpriteGPULayer` members do not support cheaply (each fade step
  would be an `editMember` upload). 64 static images next to 3,000 enemy sprites are a negligible
  cost; the iPhone 11 check (SC-005) confirms it.
- **Props**: the pack's faint baked shadows stay; the obstacles' shadow is clearly stronger (FR-010).
  The walk-over set loses `stones_2`–`stones_7` and `tree_13`–`tree_15` and keeps greenery
  (plants, mushrooms) and `decor_5`–`decor_7` (mud puddles).

## R9. Props avoid obstacles (FR-018)

- **Decision**: `buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes)` takes the
  stage's obstacle placements and the atlas frame sizes (read by the caller from the texture, so the
  rule stays pure). The grid gets spare cells (`columns = ceil(sqrt(count × PROP_CELL_SPARE))`,
  `PROP_CELL_SPARE` = 2: 10 × 10 cells for 50 props), and a candidate whose frame box grown by `PROP_OBSTACLE_CLEARANCE_PX` overlaps an obstacle's
  frame box is skipped (the
  next shuffled cell is used). The count stays exactly 50 on every meadow stage (unit test). The
  layout of each stage changes (allowed by FR-018); `stageLayout.spec.ts` keeps its rules (bounds,
  determinism, stage 1 ≠ 6, spacing from the new cell size) and gains the clearance check.
- **Alternatives**: nudging a clashing prop (rejected: breaks the spacing and margin rules).

## R10. Art build (FR-019)

- **Decision**: `StageLookBuild` gains `obstacles: StagePieceSource[]`; the build packs props and
  obstacles into the same `props-atlas` page (one download, one texture; frame names stay the pack
  file names, which are unique because the stones and stumps leave the prop list). Start scales so
  the trimmed height is at most `OBSTACLE_MAX_HEIGHT_PX` = 32: `stones_2` 0.21, `stones_3` 0.5,
  `stones_4` 0.23, `stones_5` 0.37, `stones_6` 0.34, `stones_7` 0.42, `decor_10` 0.26, `tree_13`
  0.4, `tree_14` 0.35, `tree_15` 0.33 (by eye). Budget (512 KB per look) and the 2048 px page rule
  are unchanged and already enforced; today's total is ~23 KB. `buildConfig.spec.ts` pins the
  allowed lists: props only `greenery_*` and `decor_5`–`decor_7`; obstacles only `stones_2`–
  `stones_7`, `decor_10`, `tree_13`–`tree_15`. `stageAssetsBudget.spec.ts` checks every obstacle
  frame's height ≤ 32 and every `ObstaclePiece.shape` inside its frame. `SOURCES.md` lists the
  obstacle rows.

## R11. Looks without art, failed loads, restarts (FR-020)

- **Decision**: `StageLookSystem.obstacles` is the field or `null` (fallback, cold boot, a look
  without obstacles, missing textures). Every consumer takes `ObstacleField | null` and does
  nothing on `null`, so themes 2–5 run exactly as today. `StageLookSystem.destroy()` destroys the
  obstacle images; the field is plain data dropped with the system; `RunScene.shutdown` removes the
  `POST_UPDATE` listener and clears the consumers' fields (`setObstacles(null)`).

## R12. Performance (FR-021, FR-022, SC-005)

- **Decision**: per frame the new work is one cell read per alive enemy (3,000) plus a rounded
  rectangle test for the few enemies in an obstacle's cell, one segment walk per alive projectile
  and bolt (a step crosses one or two 128 px cells), and the fade step of at most a few images. No
  allocation: all outputs go into scratch objects or typed arrays. The DEV timings panel gains no
  new row; the device check compares the frame rate with the slice A build (quickstart).

## R13. Test-first (Principle III)

Each task starts with a failing Vitest spec: the layout and collision rules (pure, including the
10,000-step walker simulation of SC-002 and the projectile/lightning cases of SC-008), the build
config and shipped assets, `StageObstacles` with the Phaser stub, the pool passes, `Player.move`,
`HitscanLightning`, `stepBolts`, `ArenaSystem` with a fake link, and the RunScene wiring with
prototype probes as in `tests/unit/game/runSceneStageLook.spec.ts`. Tasks touching `src/data` or
`src/types` also run `npm run verify:server`.
