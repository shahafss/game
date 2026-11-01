# Contract: hit sparks and the projectile hit flow (Phaser side)

## `HitSparkSystem` (`src/game/systems/HitSparkSystem.ts`)

```ts
export class HitSparkSystem {
  constructor(scene: Phaser.Scene)
  /** One blood splash at (x, y), spraying along (dirX, dirY). False when the pool is full. */
  play(x: number, y: number, dirX: number, dirY: number): boolean
  update(deltaMs: number): void
  clear(): void
}
```

- `constructor`: reads the source width of `BLOOD_FRAMES[0]` once; creates `SPARK_POOL_SIZE`
  sprites of `EFFECTS_ATLAS_KEY` / `BLOOD_FRAMES[0]` with origin (`SPARK_ORIGIN_X`,
  `SPARK_ORIGIN_Y`), depth `SPARK_DEPTH`, scale `SPARK_SIZE_PX / sourceWidth`, hidden and
  inactive. The only place that creates game objects.
- `play`: no free entry → false. Otherwise position, rotation
  `atan2(dirY, dirX) − SPARK_SPRAY_ANGLE_RAD`, frame `BLOOD_FRAMES[0]`, alpha 1, active, visible
  → true.
- `update(deltaMs)`: advances every playing entry; sets the frame only when the index changes;
  alpha falls linearly to 0 over the last frame; after `SPARK_FRAME_COUNT` frames the entry is
  hidden and freed (swap-remove). `deltaMs = 0` changes nothing. No allocation.
- `clear()`: hides and frees every entry.

## RunScene wiring

- Field `private hitSparks: HitSparkSystem | null = null`, always called as `this.hitSparks?.`.
- `create()`: built right after `LightningEffectSystem` (atlas loaded).
- `update`: `hitSparks?.update(effectiveDelta)` in the normal branch next to the lightning;
  `update(delta)` in `updateDying` and `updateVictoryCollect`.
- `clear()` wherever `lightning?.clear()` is called (`endRun` on every path except death,
  `shutdown()`).

## Projectile hit flow (`RunScene`)

The two overlap callbacks in `wireOverlaps` delegate to private methods (testable with probes):

```ts
private onProjectileHitEnemy(projectile: Projectile, enemy: Enemy, enemySprite: Phaser.Physics.Arcade.Sprite): void
private onProjectileHitBoss(projectile: Projectile, boss: Boss, bossSprite: Phaser.Physics.Arcade.Sprite): void
```

Order in each (enemy; the boss path has no shield step):

1. `alive` checks; `hitSprites.has(sprite)` → return (unchanged).
2. **Arrow narrow phase** (look `"arrow"` only): `arrowTouchesCircle(arrowBody.center.x,
   arrowBody.center.y, dirX, dirY, hitHalfLength, hitHalfWidth, body.center.x, body.center.y,
   body.halfWidth, this.hitContact)`, where `arrowBody` is the projectile sprite's Arcade body
   and `body` the enemy's/boss's. Never `projectile.sprite.x/y`: inside the overlap callback the
   sprite still holds the position from before this physics step (research R4). False → return
   (no damage, `hitSprites` untouched).
3. Shield block (enemy only, unchanged) → return.
4. `hitSprites.add`, damage, damage number, pierce/release, kill (unchanged order).
5. Arrow look only: `this.hitSparks?.play(hitContact.x, hitContact.y, dirX, dirY)`, with
   `dirX/dirY` copied into locals at step 2 (before step 4 may release the projectile). Its
   result is ignored.

`hitContact` is a member scratch point. Dot projectiles skip steps 2 and 5.
