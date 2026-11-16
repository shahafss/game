import { describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { Enemy } from "@/game/entities/Enemy"
import { STOP_DISTANCE } from "@/data/crowd.config"
import {
  createTouchWindowState,
  tickTouchWindow,
  TOUCH_HURT_COOLDOWN_MS,
} from "@/game/util/touchDamage"
import type { EnemyArchetype } from "@/data/enemies.config"
import type * as Phaser from "phaser"

// T038 (re-review): damage by distance. An enemy holding the keep-out ring never overlaps the hero's
// body, so the attack state hurts the hero too. Both paths (distance and body overlap) run the one
// RunScene.onEnemyContact, which shares the touch window, the hurt cooldown and the per-swing flag.

const TOUCH_DAMAGE = 5
const ATTACK_FRAME_INDEX = 4

interface ContactProbe {
  touchWindow: ReturnType<typeof createTouchWindowState>
  victoryCollector: { isCollecting: boolean }
  debugInvulnerable: boolean
  specialSkills: { isHeroShielded: boolean }
  playerHurtCooldownMs: number
  player: {
    takeDamage: ReturnType<typeof vi.fn>
    def: number
    container: { x: number; y: number }
  }
  emitHpNow: ReturnType<typeof vi.fn>
  hurtHero: (amount: number) => void
}

// Feature 016 T027 rewrite: every hit on the hero now goes through `RunScene.hurtHero` (the DEV
// combat numbers see the damage taken, after Defense; feature 036). Reason: these probes are plain
// objects, so they need that method; it is the real one, so the `player.takeDamage` expectations
// below still pin the same path.
const realHurtHero = (
  RunScene.prototype as unknown as { hurtHero: (this: ContactProbe, amount: number) => void }
).hurtHero

const makeProbe = (): ContactProbe => ({
  touchWindow: createTouchWindowState(),
  victoryCollector: { isCollecting: false },
  debugInvulnerable: false,
  specialSkills: { isHeroShielded: false },
  playerHurtCooldownMs: 0,
  player: { takeDamage: vi.fn(), def: 0, container: { x: 0, y: 0 } },
  emitHpNow: vi.fn(),
  hurtHero(amount: number) {
    realHurtHero.call(this, amount)
  },
})

const contact = (probe: ContactProbe, enemy: Enemy): void => {
  ;(
    RunScene.prototype as unknown as { onEnemyContact: (enemy: Enemy) => void }
  ).onEnemyContact.call(probe, enemy)
}

const makeEnemy = (startX: number, archetypeId: EnemyArchetype = "grunt") => {
  const body = {
    enable: false,
    setVelocity: vi.fn(),
    setCircle: vi.fn(),
    setAllowGravity: vi.fn(),
    setCollideWorldBounds: vi.fn(),
  }
  const handlers: Record<string, (...args: unknown[]) => void> = {}
  const sprite = {
    x: 0,
    y: 0,
    body,
    anims: {
      isPlaying: true,
      pause: vi.fn(),
      resume: vi.fn(),
      stop: vi.fn(),
      currentAnim: { key: "" },
    },
    on: vi.fn((name: string, handler: (...args: unknown[]) => void) => {
      handlers[name] = handler
    }),
    once: vi.fn(),
    off: vi.fn(),
    play: vi.fn(),
    setScale: vi.fn(),
    setDepth: vi.fn(),
    setActive: vi.fn(),
    setVisible: vi.fn(),
    setPosition: vi.fn(function (this: { x: number; y: number }, nx: number, ny: number) {
      this.x = nx
      this.y = ny
    }),
    setTint: vi.fn(),
    clearTint: vi.fn(),
    setAlpha: vi.fn(),
    setDataEnabled: vi.fn(),
    setData: vi.fn(),
  }
  const scene = { physics: { add: { sprite: vi.fn(() => sprite) } } }
  const enemy = new Enemy(scene as unknown as Phaser.Scene)
  enemy.spawn({
    archetypeId,
    x: startX,
    y: 0,
    hp: 100,
    damage: TOUCH_DAMAGE,
    moveSpeed: 80,
    xpValue: 1,
    goldValue: 1,
  })
  /** Puts the sprite on the axe frames of an attack animation. */
  const swingAxe = (): void => {
    sprite.anims.currentAnim = { key: "orc_attack_left" }
    handlers.animationupdate(null, { index: ATTACK_FRAME_INDEX })
  }
  return { enemy, swingAxe }
}

describe("distance-based damage (T038)", () => {
  it("a lone attacker at the stop distance hurts a still hero: touch and axe, at the normal rate", () => {
    const probe = makeProbe()
    const { enemy, swingAxe } = makeEnemy(STOP_DISTANCE)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    expect(enemy.isAttacking).toBe(true)
    swingAxe()

    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(2) // touch + axe
    expect(probe.playerHurtCooldownMs).toBeGreaterThan(0)

    // The axe lands once per swing; the touch window opens again after 400 ms.
    probe.playerHurtCooldownMs = 0
    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(2)
    tickTouchWindow(probe.touchWindow, TOUCH_HURT_COOLDOWN_MS)
    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(3)
    expect(probe.player.takeDamage).toHaveBeenLastCalledWith(TOUCH_DAMAGE)
  })

  it("a hero walking into an enemy outside the attack state is still hit on contact", () => {
    const probe = makeProbe()
    const { enemy } = makeEnemy(STOP_DISTANCE + 100)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    expect(enemy.isAttacking).toBe(false)

    contact(probe, enemy) // the body-overlap path
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(1)
    expect(probe.player.takeDamage).toHaveBeenCalledWith(TOUCH_DAMAGE)
  })

  it("does not hit twice in a frame when the enemy is both in range and overlapping", () => {
    const probe = makeProbe()
    const { enemy, swingAxe } = makeEnemy(STOP_DISTANCE)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    swingAxe()

    contact(probe, enemy) // distance path
    const afterFirst = probe.player.takeDamage.mock.calls.length
    contact(probe, enemy) // overlap path, same frame
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(afterFirst)
  })

  it("no damage while invulnerable (debug) or collecting the victory", () => {
    const probe = makeProbe()
    const { enemy } = makeEnemy(STOP_DISTANCE)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    probe.debugInvulnerable = true
    contact(probe, enemy)
    probe.debugInvulnerable = false
    probe.victoryCollector.isCollecting = true
    contact(probe, enemy)
    expect(probe.player.takeDamage).not.toHaveBeenCalled()
  })
})

// ─── Feature 016 T010 ────────────────────────────────────────────────────────

describe("non-melee types do no touch or swing damage (feature 016, FR-006)", () => {
  it("onEnemyContact ignores a shaman and a bomber, even on top of the hero", () => {
    const probe = makeProbe()
    for (const archetypeId of ["shaman", "bomber"] as const) {
      const { enemy, swingAxe } = makeEnemy(5, archetypeId)
      enemy.trackTarget(0, 0, 0, 0, 1 / 60)
      swingAxe()
      contact(probe, enemy)
    }
    expect(probe.player.takeDamage).not.toHaveBeenCalled()
  })

  it("still hurts the hero through a melee special type", () => {
    const probe = makeProbe()
    const { enemy } = makeEnemy(STOP_DISTANCE + 100, "shieldbearer")
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledWith(TOUCH_DAMAGE)
  })
})

interface RangedDamageProbe {
  debugInvulnerable: boolean
  specialSkills: { isHeroShielded: boolean }
  victoryCollector: { isCollecting: boolean }
  player: { takeDamage: ReturnType<typeof vi.fn>; def: number }
  emitHpNow: ReturnType<typeof vi.fn>
  hurtHero: (amount: number) => void
}

describe("bolt and blast damage on the hero (feature 016, plan review W4)", () => {
  const makeRangedProbe = (): RangedDamageProbe => ({
    debugInvulnerable: false,
    specialSkills: { isHeroShielded: false },
    victoryCollector: { isCollecting: false },
    player: { takeDamage: vi.fn(), def: 0 },
    emitHpNow: vi.fn(),
    // Feature 016 T027 rewrite: damageHeroRaw reaches the player through hurtHero (see makeProbe).
    hurtHero(amount: number) {
      realHurtHero.call(this as unknown as ContactProbe, amount)
    },
  })
  const damageHero = (probe: RangedDamageProbe, damage: number): void => {
    ;(
      RunScene.prototype as unknown as { damageHeroRaw: (damage: number) => void }
    ).damageHeroRaw.call(probe, damage)
  }

  // Feature 036 (FR-001): bolts and blasts now go through Defense too, so this test uses a
  // non-zero Defense and expects the damage after Defense (12 at Defense 27 is 9).
  it("passes the damage after Defense to the player, with no touch window or hurt cooldown", () => {
    const probe = makeRangedProbe()
    probe.player.def = 27
    damageHero(probe, 12)
    damageHero(probe, 12)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(2)
    expect(probe.player.takeDamage).toHaveBeenCalledWith(9)
    expect(probe.emitHpNow).toHaveBeenCalledTimes(2)
  })

  it("does nothing while invulnerable (debug) or collecting the victory", () => {
    const probe = makeRangedProbe()
    probe.debugInvulnerable = true
    damageHero(probe, 12)
    probe.debugInvulnerable = false
    probe.victoryCollector.isCollecting = true
    damageHero(probe, 12)
    expect(probe.player.takeDamage).not.toHaveBeenCalled()
  })
})

describe("shield block in the projectile overlap (feature 016, FR-007)", () => {
  interface ShieldProbe {
    abilities: { playBlockSpark: ReturnType<typeof vi.fn> }
    projectiles: { release: ReturnType<typeof vi.fn> }
  }
  const block = (probe: ShieldProbe, projectile: unknown, enemy: unknown): boolean =>
    (
      RunScene.prototype as unknown as {
        blockWithShield: (projectile: unknown, enemy: unknown) => boolean
      }
    ).blockWithShield.call(probe, projectile, enemy)
  const makeShieldProbe = (): ShieldProbe => ({
    abilities: { playBlockSpark: vi.fn() },
    projectiles: { release: vi.fn() },
  })
  const makeProjectile = (velocityX: number, velocityY: number) => ({
    sprite: { x: 30, y: 40, body: { velocity: { x: velocityX, y: velocityY } } },
    piercesRemaining: -1,
  })
  const makeShielded = (facingRad: number, behaviour = "shield") => ({
    traits: { behaviour },
    shieldFacingRad: facingRad,
  })

  it("blocks a projectile coming at the front arc, releases it even when piercing, and sparks", () => {
    const probe = makeShieldProbe()
    const projectile = makeProjectile(-300, 0)
    expect(block(probe, projectile, makeShielded(0))).toBe(true)
    expect(probe.projectiles.release).toHaveBeenCalledWith(projectile)
    expect(probe.abilities.playBlockSpark).toHaveBeenCalledWith(30, 40)
  })

  it("lets a projectile from behind or from the side through", () => {
    const probe = makeShieldProbe()
    expect(block(probe, makeProjectile(300, 0), makeShielded(0))).toBe(false)
    expect(block(probe, makeProjectile(0, 300), makeShielded(0))).toBe(false)
    expect(probe.projectiles.release).not.toHaveBeenCalled()
  })

  it("never blocks for a type without a shield", () => {
    const probe = makeShieldProbe()
    expect(block(probe, makeProjectile(-300, 0), makeShielded(0, "chase"))).toBe(false)
  })
})

describe("ability routing (feature 016)", () => {
  interface AbilityProbe {
    bolts: { fire: ReturnType<typeof vi.fn> }
    abilities: { onBlast: ReturnType<typeof vi.fn> }
    player: { container: { x: number; y: number } }
  }
  const route = (probe: AbilityProbe, enemy: unknown, ability: "shot" | "blast"): void => {
    ;(
      RunScene.prototype as unknown as {
        onEnemyAbility: (enemy: unknown, ability: "shot" | "blast") => void
      }
    ).onEnemyAbility.call(probe, enemy, ability)
  }

  it("routes a shot to a bolt aimed at the hero with the shaman's damage", () => {
    const probe: AbilityProbe = {
      bolts: { fire: vi.fn() },
      abilities: { onBlast: vi.fn() },
      player: { container: { x: 7, y: 9 } },
    }
    route(probe, { sprite: { x: 100, y: 120 }, damage: 14 }, "shot")
    expect(probe.bolts.fire).toHaveBeenCalledWith(100, 120, 7, 9, 14)
    expect(probe.abilities.onBlast).not.toHaveBeenCalled()
  })

  it("routes a blast to the ability system", () => {
    const probe: AbilityProbe = {
      bolts: { fire: vi.fn() },
      abilities: { onBlast: vi.fn() },
      player: { container: { x: 0, y: 0 } },
    }
    const bomber = { sprite: { x: 1, y: 2 }, damage: 30 }
    route(probe, bomber, "blast")
    expect(probe.abilities.onBlast).toHaveBeenCalledWith(bomber)
    expect(probe.bolts.fire).not.toHaveBeenCalled()
  })

  it("a skipped shot (pool full) is not an error", () => {
    const probe: AbilityProbe = {
      bolts: { fire: vi.fn(() => false) },
      abilities: { onBlast: vi.fn() },
      player: { container: { x: 0, y: 0 } },
    }
    expect(() => route(probe, { sprite: { x: 0, y: 0 }, damage: 1 }, "shot")).not.toThrow()
  })
})

// Feature 027 play-test round 2 (FR-015a): while the blink landing shield is up, no path that
// reaches hurtHero deals damage: enemy contact (touch and axe), boss contact, bolts and blasts.
describe("blink landing shield (FR-015a)", () => {
  const withShield = (probe: ContactProbe, shielded: boolean): ContactProbe => {
    probe.specialSkills.isHeroShielded = shielded
    return probe
  }

  it("enemy touch and axe deal no damage while shielded, and the hit windows are not spent", () => {
    const probe = withShield(makeProbe(), true)
    const { enemy, swingAxe } = makeEnemy(STOP_DISTANCE)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    swingAxe()

    contact(probe, enemy)
    expect(probe.player.takeDamage).not.toHaveBeenCalled()
    expect(probe.playerHurtCooldownMs).toBe(0)
    expect(enemy.hasDealtDamageThisCycle).toBe(false)

    probe.specialSkills.isHeroShielded = false
    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(2)
  })

  it("bolts and blasts (damageHeroRaw) deal no damage while shielded, and do once it is down", () => {
    const probe = withShield(makeProbe(), true)
    const raw = (
      RunScene.prototype as unknown as {
        damageHeroRaw: (this: ContactProbe, damage: number) => void
      }
    ).damageHeroRaw
    raw.call(probe, 7)
    expect(probe.player.takeDamage).not.toHaveBeenCalled()
    expect(probe.emitHpNow).not.toHaveBeenCalled()

    probe.specialSkills.isHeroShielded = false
    raw.call(probe, 7)
    expect(probe.player.takeDamage).toHaveBeenCalledWith(7)
  })

  it("boss contact deals no damage while shielded, and does once it is down", () => {
    const probe = withShield(makeProbe(), true)
    const boss = { alive: true, damage: 12 }
    const bossContact = (
      RunScene.prototype as unknown as {
        onBossContact: (this: ContactProbe, boss: unknown) => void
      }
    ).onBossContact
    bossContact.call(probe, boss)
    expect(probe.player.takeDamage).not.toHaveBeenCalled()
    expect(probe.emitHpNow).not.toHaveBeenCalled()

    probe.specialSkills.isHeroShielded = false
    bossContact.call(probe, boss)
    expect(probe.player.takeDamage).toHaveBeenCalledWith(12)
  })
})

// Feature 036 (FR-001-FR-005): every hit on the hero is reduced by Defense once, in hurtHero.
describe("Defense on every hit on the hero (feature 036)", () => {
  const HIT = 37
  const bossContact = (
    RunScene.prototype as unknown as {
      onBossContact: (this: ContactProbe, boss: unknown) => void
    }
  ).onBossContact
  const damageRaw = (
    RunScene.prototype as unknown as {
      damageHeroRaw: (this: ContactProbe, damage: number) => void
    }
  ).damageHeroRaw

  /** Runs one hit of each type against a probe whose hero has `def`; returns what it took. */
  const takenFromTouch = (def: number): ContactProbe => {
    const probe = makeProbe()
    probe.player.def = def
    const { enemy } = makeEnemy(STOP_DISTANCE + 100)
    enemy.damage = HIT
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    contact(probe, enemy)
    return probe
  }

  it("a touch hit of 37 costs 29 at Defense 27 and 37 at Defense 0", () => {
    expect(takenFromTouch(27).player.takeDamage).toHaveBeenCalledWith(29)
    expect(takenFromTouch(0).player.takeDamage).toHaveBeenCalledWith(37)
  })

  it("an axe swing of 37 costs 29 at Defense 27", () => {
    const probe = makeProbe()
    probe.player.def = 27
    const { enemy, swingAxe } = makeEnemy(STOP_DISTANCE)
    enemy.damage = HIT
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    swingAxe()
    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(2)
    expect(probe.player.takeDamage).toHaveBeenNthCalledWith(1, 29)
    expect(probe.player.takeDamage).toHaveBeenNthCalledWith(2, 29)
  })

  it("a boss touch of 37 costs 29 at Defense 27 and 37 at Defense 0", () => {
    const boss = { alive: true, damage: HIT }
    const withDefense = makeProbe()
    withDefense.player.def = 27
    bossContact.call(withDefense, boss)
    expect(withDefense.player.takeDamage).toHaveBeenCalledWith(29)
    const bare = makeProbe()
    bossContact.call(bare, boss)
    expect(bare.player.takeDamage).toHaveBeenCalledWith(37)
  })

  it("a bolt or blast of 37 costs 29 at Defense 27 and 37 at Defense 0", () => {
    const withDefense = makeProbe()
    withDefense.player.def = 27
    damageRaw.call(withDefense, HIT)
    expect(withDefense.player.takeDamage).toHaveBeenCalledWith(29)
    const bare = makeProbe()
    damageRaw.call(bare, HIT)
    expect(bare.player.takeDamage).toHaveBeenCalledWith(37)
  })

  it("a hit of 1 still costs 1 at Defense 192", () => {
    const probe = makeProbe()
    probe.player.def = 192
    damageRaw.call(probe, 1)
    expect(probe.player.takeDamage).toHaveBeenCalledWith(1)
  })

  it("blocked hits stay blocked at any Defense: shield, DEV invulnerable, victory collection", () => {
    const shielded = makeProbe()
    shielded.player.def = 27
    shielded.specialSkills.isHeroShielded = true
    damageRaw.call(shielded, HIT)
    bossContact.call(shielded, { alive: true, damage: HIT })
    expect(shielded.player.takeDamage).not.toHaveBeenCalled()

    const invulnerable = makeProbe()
    invulnerable.player.def = 27
    invulnerable.debugInvulnerable = true
    damageRaw.call(invulnerable, HIT)
    expect(invulnerable.player.takeDamage).not.toHaveBeenCalled()

    const collecting = makeProbe()
    collecting.player.def = 27
    collecting.victoryCollector.isCollecting = true
    damageRaw.call(collecting, HIT)
    expect(collecting.player.takeDamage).not.toHaveBeenCalled()
  })

  it("a closed touch window and a frozen enemy still deal nothing", () => {
    const probe = takenFromTouch(27)
    probe.player.takeDamage.mockClear()
    const { enemy } = makeEnemy(STOP_DISTANCE + 100)
    enemy.damage = HIT
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    contact(probe, enemy) // window already spent by the first hit on this probe
    expect(probe.player.takeDamage).not.toHaveBeenCalled()

    const frozenProbe = makeProbe()
    frozenProbe.player.def = 27
    const { enemy: frozen } = makeEnemy(STOP_DISTANCE + 100)
    frozen.damage = HIT
    frozen.freeze()
    contact(frozenProbe, frozen)
    expect(frozenProbe.player.takeDamage).not.toHaveBeenCalled()
  })
})
