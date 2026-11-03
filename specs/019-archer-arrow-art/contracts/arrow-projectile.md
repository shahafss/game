# Contract: arrow projectiles, their hitbox and the bow's start point (Phaser side)

## `ProjectileFireOptions` (`src/game/entities/Projectile.ts`)

```ts
export type ProjectileLook = "dot" | "arrow"

export interface ProjectileFireOptions {
  // … unchanged fields …
  /** "arrow": the effects atlas arrow, untinted, sized by ARROW_LENGTH_PX (feature 019). Default "dot". */
  look?: ProjectileLook
}
```

- `look: "arrow"` ignores `scale` and `tint`. `"dot"` (or omitted) behaves exactly as today.
- Users: `ProjectileAttack.release` and `SpecialSkillSystem.arrowStorm` pass `look: "arrow"` and
  no `tint`/`scale`; `CombatSystem.fireWeapon` is unchanged (dot).

## `Projectile`

```ts
export interface ArrowFrameSize {
  sourceWidth: number   // frame realWidth  (texture px of arrow/0)
  sourceHeight: number  // frame realHeight
  opaqueWidth: number   // frame cutWidth (trimmed)
  opaqueHeight: number  // frame cutHeight
}

class Projectile {
  constructor(scene: Phaser.Scene, arrowFrame: ArrowFrameSize)
  look: ProjectileLook
  dirX: number; dirY: number               // unit flight direction from the last fire
  hitHalfLength: number; hitHalfWidth: number // arrow hit rectangle, world px (0 for the dot)
}
```

`fire(opts)`, arrow look (data-model.md "Projectile" formulas):
1. If `look` differs: `setTexture(EFFECTS_ATLAS_KEY, ARROW_FRAME)`, `setOrigin(0.5, 0.5)`.
2. Scale `s`, rotation `atan2(dirY, dirX)`, `clearTint()`.
3. `hitHalfLength`, `hitHalfWidth`, then `r = ceil(sqrt(hitHalfLength² + hitHalfWidth²)) / s` and
   `body.setCircle(r, sourceWidth / 2 − r, sourceHeight / 2 − r)`.
4. Position, velocity, damage, crit, lifetime, pierce as today.

`fire(opts)`, dot look: if `look` differs: `setTexture(PROJECTILE_TEXTURE_KEY)`,
`body.setCircle(PROJECTILE_RADIUS, 0, 0)`; then today's code (scale default, tint);
`hitHalfLength = hitHalfWidth = 0`. `dirX/dirY` are stored for both looks.

No allocation, no object or texture creation in `fire`, `update` or `reset`.

## `ProjectilePool`

Reads `scene.textures.getFrame(EFFECTS_ATLAS_KEY, ARROW_FRAME)` once in its constructor and
passes one `ArrowFrameSize` object to every `Projectile` it creates.

## Narrow phase (`src/data/arrowHitbox.rules.ts`, pure)

```ts
export const arrowTouchesCircle = (
  arrowX: number, arrowY: number, dirX: number, dirY: number,
  halfLength: number, halfWidth: number,
  circleX: number, circleY: number, radius: number,
  contact: { x: number; y: number }
): boolean
```

`dx, dy = circle − arrow`; `along = dx·dirX + dy·dirY`; `across = −dx·dirY + dy·dirX`;
`clampedAlong = clamp(along, ±halfLength)`, `clampedAcross = clamp(across, ±halfWidth)`;
hit when `(along − clampedAlong)² + (across − clampedAcross)² ≤ radius²`. On a hit,
`contact = arrow + clampedAlong·dir + clampedAcross·(−dirY, dirX)`; on a miss `contact` is left
alone. No allocation.

## Bow arrow start point

- `src/types/heroArt.ts`: `WeaponArt.arrowStart?: { x: number; y: number }` (0–1, y down).
- `src/data/heroArt.config.ts`: `WEAPON_ART.bow.arrowStart = { x: 0.525, y: 0.438 }`.
- `HeroRig.writeArrowStart(out): boolean` → false when the held art has no `arrowStart` or no
  weapon is shown; otherwise `writeWeaponPoint(arrowStart.x, arrowStart.y, out)`.
- `Player.writeArrowStart(out): boolean` → `rig.writeArrowStart(out)`, then adds `container.x/y`.
- `ProjectileAttack.release(shot)`: keeps a member scratch point. If
  `player.writeArrowStart(point)` succeeds and the point is ≥ 1 px from the shot's target point:
  every arrow starts at the point; base angle = `atan2(target − point)`. Otherwise today's start
  (`hero + dir × 18`) and base angle from the hero. Spread, count and everything fixed at the
  attack are unchanged.
