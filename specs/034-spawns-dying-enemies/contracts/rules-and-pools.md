# Contract: spawn rules and the corpse pool (034)

Internal interfaces only. No bridge event, server endpoint or saved field changes.

## C1 — `src/data/eventShapes.rules.ts`

```ts
rushPositions(count, heroX, heroY, view, rng, outX, outY, heading, minCoordinate, maxCoordinate): void
swarmPositions(count, view, rng, outX, outY, minCoordinate, maxCoordinate): void
```

- Draws: rush exactly 2 (side, shift), swarm exactly 3 (side, shift, rotation), in that order, whatever `count`.
- Every `outX[i]`, `outY[i]` is in `[minCoordinate, maxCoordinate]`; a point already inside equals today's value.
- `heading` is the unit vector from `(clampToSpawnArea(middleX), clampToSpawnArea(middleY))` to the hero, where
  `middleX/middleY` are today's numbers from `middleAlong` and `fixed` (never read back from `outX`/`outY`); `(0, 1)` at
  zero length; bit for bit today's when nothing was clamped.
- The module's private `clamp` is replaced by `clampToSpawnArea` (C2).
- No allocation.

## C2 — `src/data/spawnPoints.rules.ts` (new)

```ts
export const SPAWN_WORLD_PAD_PX = 48
export const SPAWN_VIEW_MARGIN_PX = 60
export const MIN_SPAWN_DIST_PX = 220
clampToSpawnArea(value, minCoordinate, maxCoordinate): number
edgeSpawnPoint(view, rng, heroX, heroY, minCoordinate, maxCoordinate, out: { x: number; y: number }): void
```

- `edgeSpawnPoint` draws exactly 2 values (edge = `floor(r × 4)`, then the position along it), clamps, pushes the point
  to 220 px from the hero when closer (`length = max(1, dist)`), then clamps again.
- For any input where today's result is inside `[min, max]`, the result equals today's bit for bit.
- Pure: no Phaser import, no allocation.

## C3 — `Enemy`

- `hitFlashRemainingMs` (read-only getter) and an exported `HIT_FLASH_TINT` for the corpse pool.
- `die(): void` — `alive = false`; freeze, knockback and attack flags cleared; shield arc returned; body disabled with
  velocity 0; animation stopped; sprite hidden and inactive. Fields used for rewards are not reset.
- `isDying` and `deathCleanup` no longer exist.

## C4 — `EnemyPool`

- `release(enemy)`, `vanish(enemy)`, `vanishAll()`, `update()` deal only with `alive` enemies.
- `freeSlots()` and `acquire()` unchanged.

## C5 — `CorpsePool` (new, `src/game/pools/CorpsePool.ts`)

```ts
constructor(scene: Phaser.Scene, capacity = CORPSE_CAP, initialSize = CORPSE_POOL_INITIAL)
spawnFrom(enemy: Enemy): void   // never fails; at the cap restarts the oldest corpse
update(deltaMs: number): void   // hit-flash countdown only
clearAll(): void
countAlive(): number            // tests and DEV
```

- Built in `RunScene.create()` with the other pools; `spawnFrom` is called in `onEnemyKilled` before `enemy.die()`;
  `update` next to `enemies.update`; `clearAll` in `handleBossStart`, DEV trigger victory and `shutdown()`
  (`this.corpses?.clearAll()`).
- A corpse sprite is active and visible while it plays; release guards `sprite.anims` (it can run during shutdown).
- Allocation-free between growth steps; the `animationcomplete` handler is bound once per corpse at build time.

## C6 — `EnemyAbilitySystem`

- Splitter copy position = `clampToSpawnArea(deathX + offset.x, …)`, same for y, with
  `WORLD_MIN_PX + SPAWN_WORLD_PAD_PX` and `WORLD_MAX_PX − SPAWN_WORLD_PAD_PX`.
