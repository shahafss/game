# Contract: the sword's slash, its hit splashes and the wiring (Phaser side)

## Placement rule (`src/data/swordSlash.rules.ts`, pure)

```ts
export interface SlashPlacement { rotation: number; scaleX: number; scaleY: number }
export function writeSlashPlacement(
  aimX: number, aimY: number, facing: 1 | -1, range: number, arcDeg: number,
  sourceWidth: number, out: SlashPlacement
): void
```

Maths in data-model.md "Slash placement". Imports only the tuning values from
`src/data/effectArt.config.ts` (and the `Facing` type with `import type`). No allocation.

## `SwordSlashSystem` (`src/game/systems/SwordSlashSystem.ts`)

```ts
export class SwordSlashSystem implements SwordSlashEffects {
  constructor(scene: Phaser.Scene)
  /** One fire slash for a sword attack. False when the pool is full (skipped). */
  play(anchor: { readonly x: number; readonly y: number }, aimX: number, aimY: number,
       facing: Facing, range: number, arcDeg: number): boolean
  update(deltaMs: number): void
  clear(): void
}
```

- `constructor`: reads `realWidth` of `SLASH_FRAMES[0]` once; creates `SLASH_POOL_SIZE` sprites
  of `EFFECTS_ATLAS_KEY` / `SLASH_FRAMES[0]` with origin (`SLASH_ORIGIN_X`, `SLASH_ORIGIN_Y`),
  depth `SLASH_DEPTH`, hidden and inactive. The only place that creates game objects.
- `play`: no free entry → false. Otherwise: `writeSlashPlacement(…, sourceWidth, scratch)` →
  `setRotation`, `setScale(scaleX, scaleY)`; frame `SLASH_FRAMES[0]`; position = anchor's;
  anchor kept; `elapsedMs = −SWORD_SLASH_TIMING.windUpMs`; `frameIndex = −1`; active, **still
  hidden** → true.
- `update(deltaMs)`: `deltaMs ≤ 0` → nothing. For each playing entry (backwards, swap-remove):
  `elapsedMs += deltaMs`; ≥ `SLASH_FRAME_COUNT × 1000 / SLASH_FPS` → released; < 0 → stays
  hidden; otherwise position = anchor's, visible, frame `floor(elapsedMs × SLASH_FPS / 1000)`
  set only when it changes. No allocation.
- `clear()`: hides, deactivates and frees every entry; drops the anchors.

## Attack context (`src/game/systems/attacks/AttackStrategy.ts`)

```ts
export interface SwordSlashEffects {
  play(anchor: { readonly x: number; readonly y: number }, aimX: number, aimY: number,
       facing: Facing, range: number, arcDeg: number): boolean
}
export interface HitSplashEffects {
  play(x: number, y: number, dirX: number, dirY: number): boolean
}
// AttackContext and BasicAttackContext: slashes?: SwordSlashEffects; hitSparks?: HitSplashEffects
```

`BasicAttackSystem.update` copies both into the `AttackContext` it builds (as `lightning`).
`HitSparkSystem` already satisfies `HitSplashEffects` (no change to it).

## `MeleeCleave.execute` flow

Unchanged: origin, aim, crit roll, damage, the enemy loop (range, distance² < 1 rule, angle
gate, knockback, damage, damage number), the boss loop, `player.playAttack(aim.y)`, kill
callbacks after the loops.

Sword (`weaponType === "sword"`) only:

1. In the enemy loop, after a target's `applyDamage` and `onDamageDealt`:
   `ctx.hitSparks?.play(enemy.sprite.x, enemy.sprite.y, dirX, dirY)` with (dirX, dirY) the unit
   vector from the hero to the enemy (`dx × invLen`, `dy × invLen`), or the aim when
   distance² < 1. Same in the boss loop for each damaged boss. Results ignored.
2. Instead of the drawn wedge: `ctx.slashes?.play(player.container, aim.x, aim.y,
   player.getFacing(), stats.range, stats.arcDeg)`, at the place `playSweepVfx` is called today.
   Result ignored. No `scene.add.graphics`, no tween.

Fist (`"none"`): no splash, no slash; `playSweepVfx` keeps today's drawn arc (immediate, 220 ms,
`PUNCH_TINT`). The sword-only parts of `playSweepVfx` (`SWORD_TINT`, the wind-up delay and
`SWORD_SLASH_TIMING` import, `onStart`) are deleted.

## `Player` / `HeroRig`

```ts
HeroRig.getFacing(): Facing
Player.getFacing(): Facing // the rig's
```

## RunScene wiring

- Field `private swordSlashes: SwordSlashSystem | null = null`, always called as
  `this.swordSlashes?.`.
- `create()`: built right after `this.hitSparks` (atlas loaded).
- `new BasicAttackSystem(…, { …, slashes: this.swordSlashes ?? undefined, hitSparks:
  this.hitSparks ?? undefined })`.
- `update`: `swordSlashes?.update(effectiveDelta)` in the normal branch next to `hitSparks`;
  `update(delta)` in `updateDying` and `updateVictoryCollect`.
- `clear()` wherever `hitSparks?.clear()` is called (`endRun` on every path except a death with a
  Died clip, `shutdown()`).
