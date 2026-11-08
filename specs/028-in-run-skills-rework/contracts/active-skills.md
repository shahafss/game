# Contract: Active skills, projectile seam, RunScene wiring, bridge events

## ActiveSkillSystem (`src/game/systems/ActiveSkillSystem.ts`, replaces `CombatSystem`)

```ts
export interface ActiveSkillRegistry {
  addSkill(skillId: ActiveSkillId): void        // level 1; builds the skill class and its pools once
  setSkillLevel(skillId: ActiveSkillId, level: number): void
  getActiveSkills(): ReadonlyMap<ActiveSkillId, number>
}

export interface ActiveSkillContext {
  scene: Phaser.Scene
  player: Player
  enemies: EnemyPool
  bosses: SkillBosses                // BossDirector
  projectiles: ProjectilePool
  random: Rng                        // the run's `combat` stream (crit rolls, pool fallback points)
  callbacks: SkillCallbacks          // onEnemyKilled, onBossKilled, onDamageDealt (027's type)
  getCooldownFactor: () => number    // the director's cached activeCooldownFactor (Focus); no allocation
}

export class ActiveSkillSystem implements ActiveSkillRegistry {
  constructor(ctx: ActiveSkillContext)
  update(deltaMs: number): void      // effectiveDelta, as CombatSystem today
  resolveProjectileHit(projectile: Projectile, target: Enemy | Boss, isBoss: boolean, blocked: boolean): boolean // true = release
  onProjectileExpired(projectile: Projectile): void
  onEnemyKilled(enemy: Enemy): void  // Venom Bloom
  clear(): void                      // releases every pooled sprite; run end and teardown
}
```

Rules:

- `update` never reads `player.attackSpeed` (FR-010). Each class's cooldown is
  `config[level].cooldownMs × getCooldownFactor()`.
- Every damage goes through `skillHitDamage(atk, multiplier, isCrit, critDmg)` with one
  `random() < player.critChance` per enemy or boss hit (FR-009).
- Bosses are hit like enemies; knockback only moves regular enemies (027's `SkillHits` rule). Golden Ward (revision 1) pushes nobody: its orbs and the Divine Halo only
  damage (data-model section 5, Revision 1). Revision 4 keeps this: no knockback, levels 1–4 are
  hitting sparks, and the Divine Halo's sparks hit on top of its band (data-model section 5, Revision 4).
- No allocation in `update`, `resolveProjectileHit`, `onProjectileExpired` or `onEnemyKilled`
  (members and scratch arrays only; Principle V).

## ActiveSkill classes (`src/game/systems/actives/*.ts`)

```ts
export interface ActiveSkill {
  readonly id: ActiveSkillId
  setLevel(level: number): void
  update(deltaMs: number, cooldownFactor: number, elapsedMs: number): void
  resolveHit?(projectile: Projectile, target: Enemy | Boss, isBoss: boolean, blocked: boolean): boolean
  onExpired?(projectile: Projectile): void
  onEnemyKilled?(enemy: Enemy): void
  clear(): void
}
```

`TwinFang`, `Fireball` (incl. Meteor Strike), `Shuriken` (incl. Storm Star splits), `ToxicPool`
(incl. Venom Bloom), `WindBoomerang` (incl. Typhoon, revision 2: its own fixed pool of typhoon
sprites hitting through `SkillHits.hitArea`, no projectiles), `GoldenWard`. Behaviour: research R5
(Revision 2 overrides in data-model.md §5); numbers: data-model.md section 5.

Revision 2 art (not projectile looks, drawn by their skills): `fireExplosion` (Fireball and Meteor Strike impacts), `typhoon` (Wind Boomerang level 5) and `toxicMega` (level-5 Toxic Pool and Venom Bloom pools). `shurikenMega` is the one new projectile look.

## Projectile seam

`Projectile.fire(opts)` keeps today's options and adds:

```ts
activeSkill?: ActiveSkill | null   // null/undefined = basic attack, today's path
damageMultiplier?: number          // active projectiles: damage is resolved per hit
mode?: "pierce" | "ricochet" | "explode" | "boomerang"   // default "pierce"
bounces?: number
look?: ... | "dagger" | "daggerMega" | "shuriken" | "shurikenMega" | "fireball" | "wind"
spinRadPerS?: number
returnTo?: { x: number; y: number }  // boomerang: a live reference to the hero position, read in update
```

`RunScene.onProjectileHitEnemy/Boss`: after the double-hit guard and the arrow narrow phase, the
shield test runs without releasing (split out of `blockWithShield`). A basic projectile keeps
today's path (block → spark and release). A projectile with `activeSkill !== null` goes to
`activeSkills.resolveProjectileHit(projectile, target, isBoss, blocked)`; its return value
decides the release. A blocked `explode` projectile explodes at the point (area damage ignores
shields, as 027's area hits do); other blocked active projectiles are released with the spark.

`ProjectilePool.update`: when `projectile.update(delta)` returns false and the projectile has an
`activeSkill`, the expired listener runs before the release.

## RunScene wiring

- `preload`: load `SKILLS_ATLAS_KEY` beside `EFFECTS_ATLAS_KEY` (same guard).
- `create`: `new ActiveSkillSystem({...})` where `CombatSystem` was built; the shadow texture
  for meteors is generated once here (or in the `Fireball` constructor with an `exists` guard).
- `LevelUpDirector` gets the registry, `stageXpScale(stageNumber, difficulty)`, a gold callback
  `onGoldGranted()` (RunScene: `this.runGold += goldForKill(FALLBACK_GOLD_BASE, stageNumber,
  stageTimeMs, goldBonus)`) and the pause reasons.
- `onEnemyKilled(enemy)`: also `this.activeSkills.onEnemyKilled(enemy)`.
- `onBossKilled(boss)`: after the loot chest, `this.skillChests.dropForBoss(bossIndex, x, y)`.
- `update`: `activeSkills.update(effectiveDelta)` where `combat.update` was; `skillChests.update()`
  after the gear drops.
- Run end, victory, death and `shutdown`: `activeSkills.clear()`, `skillChests.clear()`.

## Bridge events

| Event | Payload | Change |
|---|---|---|
| `run:levelup-offer` | `{ cards: SkillCard[] }` | shape unchanged; `SkillCard` gains `skillKind` |
| `cmd:select-levelup-card` | `{ cardKey }` | unchanged (fallback keys accepted) |
| `run:levelup-applied` | `{ cardKey }` | unchanged; also once per applied chest upgrade and for fallback picks |
| `run:weapons-changed` | `{ weapons: { weaponId, level, isMega }[] }` | lists the actives; `isMega` = level 5 |
| `run:skill-mega` | `{ weaponId }` | unchanged |
| `run:skill-chest-opened` | `{ upgrades: SkillCard[] }` | **new**: the 3 applied upgrades (or fallbacks), each at its new level |
| `cmd:close-skill-chest` | `{}` | **new**: closes the chest screen and clears pause reason `skillChest` |

Both new events are declared in `BridgeEventMap` (`src/types/events.ts`, Principle I). Vue
listeners have their cleanup in `onUnmounted`; the director unsubscribes in `destroy()`.
