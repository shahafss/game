# Contract: Obstacles in the run (`src/game`, `scripts/stage-art`)

## Build (`scripts/stage-art`)

- `StageLookBuild.obstacles: StagePieceSource[]` (new). `buildProps` packs `props` and `obstacles`
  into the one `props-atlas` page (frame name = piece key); nothing else in the build changes
  (budget, 2048 px page, four files, exit code 2 over budget).
- Meadow: `props` = `greenery_1`–`greenery_10`, `decor_5`–`decor_7`; `obstacles` = `stones_2`–
  `stones_7`, `decor_10`, `tree_13`–`tree_15` with scales so each trimmed height ≤ 32 (research
  R10).
- `checkStageInputs` also checks the obstacle files.
- `src/assets/stages/SOURCES.md`: obstacle rows (role, file, scale) and the 32 px rule.
- Tests: `buildConfig.spec.ts` (allowed lists for props and obstacles, keys unique across both,
  scales > 0); `stageAssetsBudget.spec.ts` (frames = props ∪ obstacles keys, every `ObstaclePiece`
  frame exists, obstacle heights ≤ `OBSTACLE_MAX_HEIGHT_PX`, every `shape` inside its frame, total
  ≤ 524,288).

## `StageObstacles` (`src/game/systems/StageObstacles.ts`, new)

```ts
class StageObstacles implements ArenaObstacleLink {
  constructor(scene: Phaser.Scene, look: ResolvedStageLook, art: LookArt,
              layout: readonly ObstaclePlacement[])
  readonly field: ObstacleField
  update(deltaMs: number): void          // steps fades; allocation-free
  closeArena(cx: number, cy: number, radius: number, instant: boolean): void
  openArena(): boolean                    // true when obstacles came back
  destroy(): void                         // idempotent
}
```

- Constructor: `createObstacleField(layout, art.obstacles)`; the `stage_obstacle_shadow` canvas
  texture (once per game, soft ellipse, white, transparent edge); per placement a shadow image
  (depth `OBSTACLE_SHADOW_DEPTH`, tint `OBSTACLE_SHADOW_COLOR`, alpha `OBSTACLE_SHADOW_ALPHA`,
  display size from the shape) and a piece image (props atlas frame, origin 0.5, `flipX`, tint
  `mulColor(art.propTint, tier.tint)`, depth `OBSTACLE_DEPTH`). Nothing is created afterwards.
- `closeArena`: `setArenaState(field, true, …)`; the obstacles that changed fade to alpha 0 over
  `OBSTACLE_FADE_MS` (`instant`: at once) and are hidden at 0. `openArena`: `setArenaState(field,
  false, …)`; those obstacles are shown and fade back to 1. A shadow fades with its piece (its
  alpha = piece alpha × `OBSTACLE_SHADOW_ALPHA`).
- `setShapeOutlines(visible: boolean)`, DEV only: draws every active blocking shape as an outline
  on one `Graphics` (created when first turned on), for tuning shapes by eye with the user. Turned on
  by the new `cmd:debug-obstacle-outlines` event (`{ visible: boolean }`, `src/types/events.ts`), a
  toggle button in `src/components/game/DevControls.tsx` (DEV panel only, Principle VI); RunScene's
  handler is registered only under `import.meta.env.DEV` and removed in `shutdown` like the other
  `cmd:debug-*` handlers.

## `StageLookSystem` (changed)

- Art path: `const obstacleLayout = buildObstacleLayout(stageNumber, lookId, art)`; props use
  `buildPropLayout(stageNumber, lookId, art, obstacleLayout, frameSizes)` (frame sizes read
  from the props texture's frames); when the layout is not empty a
  `StageObstacles` is built.
- New members: `readonly obstacles: ObstacleField | null` (null on the fallback path and with no
  obstacles), `readonly arenaLink: ArenaObstacleLink | null`. `update` also steps
  `StageObstacles.update`; `destroy` destroys it.

## `ArenaSystem` (changed)

```ts
interface ArenaObstacleLink {
  closeArena(cx: number, cy: number, radius: number, instant: boolean): void
  openArena(): boolean
}
setObstacleLink(link: ArenaObstacleLink | null, onObstaclesReturned: () => void): void
```

`close` → `link.closeArena(centre, radius, false)`; `restore` → `(…, true)`; `open` → when it was
closed, `link.openArena()` and, if true, `onObstaclesReturned()`. No link: unchanged behaviour.

## Movement

- `Player.move(vector, deltaMs, worldMin, worldMax, obstacles: ObstacleField | null = null)`: after
  the world clamp, on every call, `resolveMove(obstacles, previousX, previousY, x, y, BODY_RADIUS, scratch)` (previous = the
  container position at the start of `move`) and write the container position when moved. All three callers pass `this.stageLook?.obstacles ??
  null`.
- `SpecialSkillSystem` (blink): `setObstacles(field | null)`; the clamped target goes through
  `pushOutOfObstacles` with the hero radius before the teleport, blast and arrival effect.
- `EnemyPool.resolveObstacles(field: ObstacleField): void`: for each alive (not dying) enemy,
  `resolveMove(field, enemy.resolvedX, enemy.resolvedY, x, y, enemy.bodyRadius, scratch)`; when moved,
  `sprite.setPosition`; then `resolvedX/resolvedY` = the final position. `Enemy` gains
  `resolvedX`, `resolvedY`, set to the spawn position in `spawn`.
- REVERTED 2026-11-02 (T024; projectiles are not blocked): `ProjectilePool.resolveObstacles(field, onImpact: (x, y, dirX, dirY) => void): void`: for each
  alive projectile, `firstObstacleHit(lastX, lastY, x, y, hitRadius)`; hit → `onImpact` at the
  entry point and release; else `lastX/lastY = x/y`. `Projectile` gains `lastX`, `lastY` (set in
  `fire` to `opts.obstacleFromX/obstacleFromY` when given, else the fire position; hero-fired
  shots in `ProjectileAttack`, `CombatSystem` and `SpecialSkillSystem` pass the hero's container
  position) and `obstacleHitRadius` (dot radius × scale, or the arrow's `hitHalfWidth`; capped at
  `HERO_BODY_RADIUS` for hero-fired shots given `obstacleFromX/Y`, so a large orb fired by a hero
  flush against a rock does not start inside it — Phase C review fix).
- `RunScene.create()` (art path with obstacles): one `POST_UPDATE` listener
  `resolveObstaclesAfterStep` running `enemies.resolveObstacles` (since 2026-11-02 enemies only, with the hero position for steering)
  when the run is active (not waiting, not ended, not dying); removed in `shutdown` through
  `unsubs`. Its body is a private method so tests reach it with a prototype probe.

## Hits — REMOVED 2026-11-02 (FR-008 reversed; T024 removes all of it from the code)

- `RunScene.onProjectileHitEnemy` / `onProjectileHitBoss`: first `firstObstacleHit(projectile.lastX,
  lastY, the projectile's own body centre (post-step inside the callback), obstacleHitRadius)` —
  never the enemy's centre, which could clip a rock corner the enemy hugs; a hit releases the projectile with the impact effect, no damage,
  no hit spark, no damage number.
- `AttackContext.obstacles?: ObstacleField | null` (new). `HitscanLightning`: for each beam,
  `firstObstacleHit(testX, testY, targetX, targetY, 0)` with `test` = the hero's container position
  for the first beam and the previous target for a hop (the beam is still drawn from the crystal); a hit plays the beam to the entry point and
  the impact effect there, deals no damage, adds nothing to the killed lists, and ends the chain.
  `player.playAttack()` still plays.
- `EnemyBoltSystem`: `setObstacles(field | null)`; passes it to `stepBolts`; plays the impact effect
  for every slot with `impact = 1` and clears it.
- Impact effect: `HitSparkSystem.play(x, y, dirX, dirY, tint?)` (a tint plays in `TintModes.FILL`, none resets to `MULTIPLY`); the obstacle impact passes
  `OBSTACLE_IMPACT_TINT` and the reversed flight direction. RunScene owns one
  `playObstacleImpact(x, y, dirX, dirY)` used by all three paths (no effect when `hitSparks` is
  null).

## Enemy steering (added 2026-11-02, research R14)

- `EnemyPool.resolveObstacles(field, heroX, heroY)`: for each alive, non-dying enemy, `resolveMove`
  as before; when it moved, `enemy.steerSide = steerAroundObstacles(field, enemy.resolvedX, enemy.resolvedY, resolved.x,
  resolved.y, sprite.x, sprite.y, enemy.bodyRadius, heroX, heroY, enemy.steerSide, scratch)` and the final
  point is written to the sprite and `resolvedX/resolvedY`; when it did not move, or the final point touches nothing, `steerSide = 0`.
  RunScene's POST_UPDATE pass passes the hero's container position. No allocation.
- `ProjectilePool.resolveObstacles` is removed; the POST_UPDATE pass resolves enemies only.

## Drops

`XpSystem`, `BossDirector`, `GearDropSystem`: `setObstacles(field | null)`; their spawn functions
resolve the spawn point with `resolveDropPoint` before placing the drop (after any scatter offset);
`GearDropSystem.spawnSpilled` resolves `landingX/landingY` before `startSpill`, and its
`resolveObstacles()` skips drops in the `spilling` state.
`RunScene.pushLootOutOfObstacles()` (the arena's `onObstaclesReturned`) moves every alive gem,
unopened chest and gear drop with `resolveDropPoint` (each system gets a
`resolveObstacles()` method that does it for its own pool).

## Resume

The hero's resume position is resolved by the first `Player.move` (the camera `centerOn` uses the
resolved position: `beginRun()`'s resume branch resolves it once with `pushOutOfObstacles` before
  `setPosition`/`centerOn`).
Restored enemies are resolved by the first `POST_UPDATE` pass; hydrated loot by the spawn functions.
A fight resumed through `arena.restore` deactivates the arena's obstacles with no fade.

## Wiring order in `create()`

`setupStageLook()` runs before the systems that take the field; after they exist and **before
`create()` calls `beginRun()`** (which restores a resumed fight through `arena.restore` and builds
`BasicAttackSystem`), RunScene calls
each `setObstacles(this.stageLook?.obstacles ?? null)`, `arena.setObstacleLink(this.stageLook
?.arenaLink ?? null, …)` and adds the listener (only when the field is not null). `shutdown` sets
them all back to null. Cold boot and looks without obstacles: field null, nothing added (FR-020).

## Checks (Vitest, Phaser stub)

- `tests/unit/systems/StageObstacles.spec.ts`: one shadow + one piece image per placement at the
  right depths, tint and flip; close fades only overlapping ones and stops their blocking at once;
  `instant`; open restores and returns true; `update` allocates nothing (no `scene.add` after the
  constructor); destroy idempotent.
- `tests/unit/systems/StageLookSystem.spec.ts` (extended): meadow builds obstacles and passes them
  to the prop layout; fallback, cold boot and a look with `obstacleCount` 0 → `obstacles` null.
- `tests/unit/systems/ArenaSystem.spec.ts` (extended): link calls and `onObstaclesReturned`.
- `tests/unit/game/playerObstacles.spec.ts` (new): moving into a rock stops at it; at 45° slides;
  standing still inside after a teleport is pushed out; null field = today.
- `tests/unit/pools/EnemyPool.spec.ts` (extended), the enemy resolve pass (`ProjectilePool.spec.ts` removed 2026-11-02); `tests/unit/systems/EnemyBoltSystem.spec.ts`, `XpSystem.spec.ts`, `BossDirector.spec.ts`, `GearDropSystem.spec.ts`, `SpecialSkillSystem.spec.ts`, `HitSparkSystem.spec.ts` (extended).
- `tests/unit/game/debugCommandWiring.spec.ts` (extended): the outline toggle reaches `StageObstacles`.
- `tests/unit/systems/obstacleNoBlocking.spec.ts` (new 2026-11-02, SC-008): shots, bolts and the
  lightning behave the same with and without a field (the blocking cases were removed).
- `tests/unit/game/runSceneObstacles.spec.ts` (new): listener added/removed; the pass touches no projectile; arena return moves loot; null field path unchanged.
