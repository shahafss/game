# Contract: lightning effects and the staff tip (Phaser side)

## `LightningEffects` (declared in `src/game/systems/attacks/AttackStrategy.ts`)

```ts
export interface BeamAnchor {
  /** Writes the current start point into `out`; false (out untouched) when unavailable. */
  writeBeamStart(out: { x: number; y: number }): boolean
}

export interface LightningEffects {
  /**
   * Shows one beam from (x1, y1) to (x2, y2). False when skipped (pool full or too short). With an
   * anchor, the start follows it on every update while the beam plays; the end stays fixed.
   */
  playBeam(x1: number, y1: number, x2: number, y2: number, anchor?: BeamAnchor): boolean
  /** Shows one impact halo at (x, y). False when the pool is full. */
  playHalo(x: number, y: number): boolean
}
```

`AttackContext.lightning?: LightningEffects` and `BasicAttackContext.lightning?:
LightningEffects`; `BasicAttackSystem` forwards it. Absent → no visuals (damage unaffected).

## `LightningEffectSystem implements LightningEffects` (`src/game/systems/LightningEffectSystem.ts`)

- `constructor(scene)`: ensures texture `lightning_halo` (Graphics → `generateTexture`, once);
  creates `BEAM_POOL_SIZE` sprites of `EFFECTS_ATLAS_KEY` (origin 0.5, 0; depth `BEAM_DEPTH`) and
  `HALO_POOL_SIZE` images (depth `HALO_DEPTH`), all hidden and inactive. The only place that
  creates game objects or textures.
- `playBeam`: distance < `BEAM_MIN_LENGTH_PX` or no free beam → false. Otherwise position = start,
  `rotation = atan2(y2 − y1, x2 − x1) − π/2`, `scaleX = BEAM_WIDTH_PX / sourceWidth`,
  `scaleY = distance / sourceHeight` (source size of frame `lightning/0`, read once in the
  constructor), frame `lightning/0`, alpha 1, visible → true.
- Anchored beam (T020): the entry keeps the anchor by reference, the fixed end point and the last
  start. On each `update` (delta > 0) the start is re-read via `anchor.writeBeamStart` (the last
  start is kept when it returns false) and position, rotation and length are re-applied toward the
  fixed end. If the length falls below `BEAM_MIN_LENGTH_PX` the beam is hidden for that frame (not
  released, not flipped). Release and `clear()` drop the anchor. Chain-hop beams get no anchor.
- `playHalo`: no free halo → false; position, alpha 1, visible → true.
- `update(deltaMs)`: advances every playing entry; sets a beam's frame only when the index
  changes; beam alpha falls linearly to 0 over its last frame; halo alpha =
  `1 − Power2.Out(t) = (1 − t)^3` with `t = elapsed / HALO_DURATION_MS` (today's tween from 1 to 0
  with `Power2.Out`); finished entries are hidden and freed. `deltaMs = 0` changes
  nothing. No allocation.
- `clear()`: hides and frees every entry.
- Called by RunScene (always through `this.lightning?.`): built in `create()` (after the atlas is
  loaded), `update(effectiveDelta)` in the normal branch before `basicAttack.update`,
  `update(delta)` in the dying and victory-collect branches, `clear()` in `shutdown()` and in
  `endRun` on every path except death (a quit while paused would otherwise leave a frozen beam
  behind the result screen).

## Beam start point

- `src/types/heroArt.ts`: `WeaponArt` gets `beamStart?: { x: number; y: number }` (0–1, y down).
- `src/data/heroArt.config.ts`: `WEAPON_ART.staff.beamStart = { x: 0.604, y: 0.309 }` (sword and
  bow have none).
- `src/heroArt/frames.ts` (pure):
  ```ts
  weaponImagePointToParts(
    transform: { x: number; y: number; angle: number; scaleX: number; scaleY: number },
    art: Pick<WeaponArt, "handleX" | "handleY">,
    u: number, v: number,
    out: { x: number; y: number }
  ): void
  ```
  `localX = (u − handleX) × WEAPON_IMAGE_PX × scaleX`, `localY = (v − handleY) × WEAPON_IMAGE_PX ×
  scaleY`, rotated by `angle`, plus `(x, y)`.
- `HeroRig.writeBeamStart(out): boolean`: false when no weapon is shown or the held art has no
  `beamStart`; otherwise maps `beamStart` like `writeWeaponPoint`.
- `HeroRig.writeWeaponPoint(u, v, out): boolean`: false when no weapon is shown; otherwise uses
  the weapon sprite's current `x, y, rotation, scaleX, scaleY`, then writes the point relative to
  the Player container: `out.x = facing × partsX`, `out.y = partsY` (HeroRig does not keep the
  container).
- `Player.writeBeamStart(out): boolean` → `rig.writeBeamStart(out)`, then adds `container.x` /
  `container.y`.

## `HitscanLightning` (changed behaviour, unchanged rules)

Per bolt, in today's order: damage → `onDamageDealt` → `lightning.playBeam(from, target)` →
`lightning.playHalo(target)`. `from` is the beam start point (the staff's crystal) for the first bolt, which also passes `player` as the anchor (only when `writeBeamStart` succeeded) (hero position if
`writeBeamStart` returns false), then the previous target. Targeting and range use the hero's
position (`player.container.x/y`). No `scene.add.*`, no `scene.tweens.*`, no `new` per call.
