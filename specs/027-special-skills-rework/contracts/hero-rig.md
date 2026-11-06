# Contract: hero rig skill clips, weapon hide, lift, thrown bow and its glow

## HeroRig (`src/game/entities/player/HeroRig.ts`, CHANGED)

| Member | Behaviour |
|--------|-----------|
| `playSkillClip(first: SkillClip, then: SkillClip \| null): void` | Plays `first` from frame 0 over the locomotion clip. When a non-looping `first` reaches its end, it switches to `then` (from frame 0), or back to the locomotion/Idle clip when `then` is null. A looping clip keeps playing until `endSkillClip()`. Ignored while dying. If the rig file has no such clip (a stale build), it does nothing and warns once under `import.meta.env.DEV`. |
| `endSkillClip(): void` | Back to the locomotion/Idle clip that `setMovement` last chose. No-op without a skill clip. |
| `setMovement(vx, vy)` | Unchanged facing rule. While a skill clip plays, it records the locomotion choice but does not switch clips. |
| `playDied()` | Also ends any skill clip (Died wins). |
| `holdsArmStill()` | `false` for Died (as today) and for skill clips whose `SKILL_CLIP_HOLDS_WEAPON_ARM` is `false` (Throwing); otherwise `true`. |
| `setWeaponHidden(hidden: boolean): void` | While hidden, `writeWeapon` keeps the weapon sprite invisible, so its glow filter does not draw. `writeWeaponPoint` / `writeArrowStart` / `writeBeamStart` return false. |
| `setLift(px: number): void` | `parts.y = −px`. Only the drawn parts move; the Player container and its physics body do not. |

Clip clock: skill clips advance with the same `update(deltaMs)` as every clip, so they follow the
game speed and freeze on pause. Allocation-free.

## Player (`src/game/entities/Player.ts`, CHANGED)

| Member | Behaviour |
|--------|-----------|
| `playSkillClip(first, then)`, `endSkillClip()`, `setWeaponHidden(hidden)`, `setLift(px)` | Forward to the rig. |
| `writeWeaponLocalPoint(u, v, out): boolean` | Forwards `rig.writeWeaponPoint`: the weapon image point **relative to the Player container** (the Storm's release point). Named "Local" because its siblings `writeBeamStart` / `writeArrowStart` return world positions (plan review N5). |
| `readonly thrownWeapon: Phaser.GameObjects.Sprite \| null` | Archer only: built once in the constructor (texture `weaponTextureKey("bow")`, origin 0.5, scale `THROWN_BOW_HEIGHT_PX / WEAPON_IMAGE_PX`, hidden). It is added last to the Player container, outside the mirrored `parts`, so its x/y are offsets from the hero and it draws above him. `null` for the other heroes. |
| `destroy()` | Also destroys `thrownWeapon`. |

## HeroItemGlow (`src/game/entities/player/HeroItemGlow.ts`, CHANGED)

- `constructor(scene, weaponSprite, armorContainer, weaponBaseScale: () => number, extraWeapon?:
  { sprite: Phaser.GameObjects.Sprite; scale: number })`. The existing getter stays; `extraWeapon`
  is added after it.
- `apply(weaponLevel, armorLevel)`: when the weapon has a glow step, it also adds the same Glow
  filter and pulse tween to `extraWeapon.sprite`, with `glowScale = 1 / extraWeapon.scale`.
  This is called only on a loadout change (as today), never during a cast.
- `tearDown()` / `destroy()` remove the extra filter and tween too.
- Visible result: a +6 (or higher) bow shows the same outline on the hero and in flight (FR-020).

## Tests (Vitest, stubs)

- The rig switches to `JumpLoop` when `JumpStart` ends, and returns to locomotion on
  `endSkillClip`.
- A non-looping `Throwing` with `then: null` returns to locomotion by itself.
- `setMovement` does not override a skill clip; `playDied` does.
- The arm is not held still during `Throwing` and is held during the jumps.
- `setWeaponHidden(true)` keeps the weapon sprite invisible across updates, and
  `writeWeaponPoint` returns false.
- `setLift` moves `parts.y` only.
- The Player builds `thrownWeapon` for the Archer only. The glow is applied to both sprites for a
  +6 bow and to neither below +6.
