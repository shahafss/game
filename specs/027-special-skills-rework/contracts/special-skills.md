# Contract: SpecialSkillSystem, skill classes, area hits and RunScene wiring

> **Play-test 2026-11-05 (T027, T029)**, superseding the tables below where they differ:
> - **VoidBlink**: no dome image and no core sprite. The charge is the cyan circle
>   (`BLINK_CIRCLE_TINT`, ring `BLINK_CIRCLE_RING_TINT`) and the bolts. The departure flash keeps
>   the old purple through `BLINK_DEPARTURE_TINT`.
> - **ArrowStorm**: takes a `SkillHits` (the Archer's `SpecialSkillSystem` builds one). Fixed
>   50 px orbit. During the orbit, each update hits the enemies and bosses within
>   `STORM_BOW_HIT_RADIUS_PX` of the bow at `STORM_BOW_DAMAGE_MULT` × atk, no knockback, at most
>   once per target per turn.
> - **AreaHit**: optional `hitEnemies` / `hitBosses` sets. A target already in a set is skipped;
>   a target that is hit is added. The caller owns and clears the sets.

## SpecialSkillSystem (`src/game/systems/SpecialSkillSystem.ts`, CHANGED)

```ts
interface SkillCallbacks {
  onEnemyKilled: (enemy: Enemy) => void
  onBossKilled: (boss: Boss) => void
  onDamageDealt: (x: number, y: number, amount: number, isCrit: boolean) => void
}
interface SkillBosses {
  readonly allBosses: readonly Boss[]
}

constructor(
  scene: Phaser.Scene,
  player: Player,
  enemies: EnemyPool,
  bosses: SkillBosses,            // NEW (BossDirector)
  projectiles: ProjectilePool,
  callbacks: SkillCallbacks,      // CHANGED (2 new callbacks)
  random: Rng,                    // the run's skills stream: auto-blink target + crit rolls
  skillCooldownReduction = 0
)
```

Builds only the hero's own skill class (`TitansCleave` for warrior, `ArrowStorm` for archer,
`VoidBlink` for mage). All of its pools are built there, inside `RunScene.create`.

| Member | Behaviour |
|--------|-----------|
| `wireCommand()` | Unchanged rules: rejected when disabled, the scene is not active, the Blink is aiming, or the cooldown is running or held (FR-028). The Mage's cooldown is held until the blink fires, as today. Calls the skill's `start()`. |
| `update(deltaMs)` | `deltaMs` = `simDelta` (play time, not slowed). Advances the cooldown (unchanged). Then `voidBlink.update(deltaMs)` (charge on the raw delta, landing on `deltaMs × timeScale`), or `cleave/storm.update(deltaMs × timeScale)`. Keeps today's enemy/projectile velocity scaling during targeting. Allocation-free. |
| `timeScale` | Unchanged: 0.2 during targeting, else 1. |
| `isAimingBlink`, `blinkAimDownTime` | Unchanged. |
| `isWeaponOut` (NEW) | True while the Storm's bow is out of the Archer's hands (release → return). RunScene uses it to suppress basic attacks. |
| `setObstacles`, `setCooldownReduction`, `emitCooldownNow`, `disable` | Unchanged. |
| `clear()` (NEW) | Clears the active skill: no damage, arrow or art after it (FR-026). Safe to call more than once. |
| `destroy()` | `clear()`, then destroys the skill's pools. Called from `RunScene.shutdown()`. |

## Skill classes (`src/game/systems/skills/`, NEW)

Common shape:

```ts
interface SkillRunner {
  start(): void            // a cast; never creates game objects, tweens, timers or textures
  update(deltaMs: number): void
  clear(): void            // back to idle, everything hidden, nothing pending
  destroy(): void          // clear() + destroy pooled objects (drawn textures stay, see below)
}
```

- **`TitansCleave`**: `start()` begins the jump (`player.playSkillClip("JumpStart", "JumpLoop")`).
  `update` writes `player.setLift(cleaveJumpHeight(t))` and the shadow. At `t ≥ CLEAVE_JUMP_MS`
  (once): lift 0, `endSkillClip()`, shadow hidden, `cameras.main.shake(...)`, the cracks, dust
  ring and spikes start, and then, **last**, `hitArea` at the hero's position at that frame
  (radius 220, ×12, knockback 500). A final-boss kill inside it may call `clear()`
  synchronously, which hides the art just started (research R10, data-model §5).
- **`ArrowStorm`**: `start()` plays `Throwing`. `update` follows research R9: release, fly-out,
  orbit with `stormArrowsDue` firing (each arrow: `projectiles.acquire()` or skip; `fire(options)`
  with one member `ProjectileFireOptions` scratch object refilled per arrow (no literal per
  arrow): `{ x, y, dirX, dirY, speed: STORM_ARROW_SPEED, damage, crit, rangeMs: STORM_RANGE_MS,
  look: "arrow", piercesRemaining: STORM_PIERCE }`, `crit = random() < critChance` per arrow),
  then the return. The release point is `player.writeWeaponLocalPoint(0.5, 0.5, out)`, or the hero's
  centre (offset 0, 0) when it returns false (no weapon equipped). It exposes `isWeaponOut`.
- **`VoidBlink`**: owns today's targeting code (`enterTargeting`, pointer `once`, `autoBlink`,
  `executeBlink`, obstacle push-out, `tearDown`), unchanged in behaviour. The circle, dome, core,
  departure flash and landing come from pools. The charge bolts come from its own
  `new LightningEffectSystem(scene, { beams: BLINK_BOLT_POOL_SIZE, halos: 0 })`, stepped in
  `update` with the raw delta. Each bolt is anchored to a VoidBlink member `BeamAnchor` that
  writes `player.container.x/y`, never to the `Player` (its anchor is the staff crystal). The blast calls `hitArea` (radius 200, ×10, no knockback) at the
  pushed-out landing point. It exposes `isAiming`, `aimDownTime`, `targetingTimeScale`.

Drawn textures (the Cleave's shadow ellipse and dust ring) are generated once under fixed keys,
with the `textures.exists` guard that `ensureHaloTexture` uses. So a scene restart reuses them,
and `destroy()` does not remove them (round 2 N3).

## Area hit (`src/game/systems/skills/skillHits.ts`, NEW)

```ts
interface AreaHit {
  centreX: number
  centreY: number
  radius: number
  multiplier: number
  knockback: number        // 0 = none; applies to regular enemies only (FR-004)
}
class SkillHits {
  constructor(player: Player, enemies: EnemyPool, bosses: SkillBosses, callbacks: SkillCallbacks, random: Rng)
  hitArea(hit: AreaHit): void
}
```

- Enemies first, then bosses. Alive targets with their sprite centre inside the radius
  (`isInsideRadius`) are hit.
- Per target: `crit = random() < player.critChance` and
  `damage = skillHitDamage(player.atk, multiplier, crit, player.critDmg)`. Then `applyDamage`,
  `onDamageDealt(sprite.x, sprite.y, damage, crit)`, and the push for enemies only.
- Kills are collected into member arrays and passed to `onEnemyKilled` / `onBossKilled` after
  both loops (FR-005). The whole damage number shows even on overkill, as today.
- Shields do not block it (area hit, as today).
- `hit` is a member scratch object filled by the caller (no allocation).

## LightningEffectSystem (CHANGED)

`constructor(scene, pools?: { beams: number; halos: number })`. Defaults are `BEAM_POOL_SIZE` and
`HALO_POOL_SIZE` (the scene's instance is unchanged). With `halos: 0`, `playHalo` returns false.

## DamageNumberSystem (CHANGED)

`POOL_SIZE = 100`. `spawn(x, y, amount, isCrit)` no longer creates a tween; it skips when no label
is free (FR-008). The new `update(deltaMs)` steps every label in use (data-model §5). `reset()`
and `destroy()` keep their meaning. The look is the same as today (colours, sizes, rise 44 px,
720/800 ms, crit pop 2 → 1.2).

## BasicAttackSystem (CHANGED)

`BasicAttackContext.isSuppressed?: () => boolean`. While it returns true, `update` adds the delta
to the cooldown, capped at one attack's worth, and returns without attacking. On the first update
where it turns true, it calls `cancelPending()` (a bow shot queued just before the release does
not fire). Otherwise
unchanged.

## RunScene wiring (CHANGED)

| Where | Change |
|-------|--------|
| `create` | `new SpecialSkillSystem(this, player, enemies, bossDir, projectiles, { onEnemyKilled: (enemy) => this.onEnemyKilled(enemy), onBossKilled: (boss) => this.onBossKilled(boss), onDamageDealt: (x, y, amount, isCrit) => this.damageNumbers.spawn(x, y, amount, isCrit) }, streams.skills)`. Arrow wrappers, never an unbound method (as the `BasicAttackSystem` context does). The `BasicAttackSystem` context gets `isSuppressed: () => this.specialSkills.isWeaponOut`. |
| `update` | `specialSkills.update(simDelta)` stays where it is. `damageNumbers.update(delta)` is added (the raw frame delta, the clock the label tweens use today). |
| `updateDying`, `updateVictoryCollect` | `damageNumbers.update(delta)` added, so labels in flight finish. |
| `handleVictory` | `specialSkills.destroy()` → `specialSkills.clear()`. |
| `endRun` | After `specialSkills.disable()`: `specialSkills.clear()` for every ending (the `died` branch's `destroy()` becomes this `clear()`, before `playDied`). |
| `shutdown` | `specialSkills.destroy()` (unchanged call). |

## Errors and edge rules

- No free projectile → that arrow is skipped; the rest fire (spec Edge Cases).
- No free damage label → that number is skipped; the damage still lands.
- Pause → nothing is updated; every timeline resumes from the same point.
- The run ended during a jump, orbit or targeting → `clear()`: no damage, no arrows, nothing on
  screen.
- A boss that enters or leaves the arena mid-cast is hit only if it is inside the radius at the
  frame the damage lands.
