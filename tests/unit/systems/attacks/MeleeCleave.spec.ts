import { describe, it, expect, vi } from "vitest"
import { MeleeCleave } from "@/game/systems/attacks/MeleeCleave"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
} from "tests/helpers/phaserStub"
import type {
  AttackContext,
  HitSplashEffects,
  SwordSlashEffects,
} from "@/game/systems/attacks/AttackStrategy"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../../helpers/runRandomFixture"
import type { Rng } from "@/data/rng"
import { SwordSlashSystem } from "@/game/systems/SwordSlashSystem"
import { HitSparkSystem } from "@/game/systems/HitSparkSystem"

const createTargetStub = (x: number, y: number) => ({
  ...createEnemyStub(x, y),
  applyDamage: vi.fn(() => false),
})

type Target = ReturnType<typeof createTargetStub>

const swing = (aim: { x: number; y: number }, targets: Target[], weapon: "sword" | "none" = "sword") => {
  const player = {
    ...createPlayerStub(),
    getAimDirection: vi.fn(() => aim),
  }
  const scene = createSceneStub()
  const ctx: AttackContext = {
    scene: scene as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
    projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
    stats: { ...BASIC_ATTACK_CONFIG[weapon] },
    random: makeTestRng("combat"),
    onEnemyKilled: vi.fn(),
    onBossKilled: vi.fn(),
  }
  new MeleeCleave(weapon).execute(ctx)
  return { player }
}

describe("sword config (feature 014 Phase D)", () => {
  it("uses range 90 and arc 90", () => {
    expect(BASIC_ATTACK_CONFIG.sword.range).toBe(90)
    expect(BASIC_ATTACK_CONFIG.sword.arcDeg).toBe(90)
  })
  it("keeps the fist unchanged", () => {
    expect(BASIC_ATTACK_CONFIG.none.range).toBe(70)
    expect(BASIC_ATTACK_CONFIG.none.arcDeg).toBe(90)
  })
})

// Feature 036 T015 (FR-020): melee attacks always count as made, with or without a target.
describe("MeleeCleave execute return value (feature 036)", () => {
  const run = (weapon: "sword" | "none", targets: Target[]): boolean => {
    const player = { ...createPlayerStub(), getAimDirection: vi.fn(() => ({ x: 1, y: 0 })) }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG[weapon] },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    }
    return new MeleeCleave(weapon).execute(ctx)
  }

  it.each(["sword", "none"] as const)("returns true for the %s with a target in the wedge", (weapon) => {
    expect(run(weapon, [createTargetStub(40, 0)])).toBe(true)
  })

  it.each(["sword", "none"] as const)("returns true for the %s with no target", (weapon) => {
    expect(run(weapon, [])).toBe(true)
    expect(run(weapon, [createTargetStub(900, 0)])).toBe(true)
  })
})

describe("MeleeCleave knockback (feature 014 T021)", () => {
  it("pushes a sword-hit enemy away from the hero by the sword distance", () => {
    const hit = createTargetStub(60, 0)
    swing({ x: 1, y: 0 }, [hit])
    expect(hit.applyKnockback).toHaveBeenCalledWith(60, 0, 24)
  })
  it("does not push with the fist", () => {
    const hit = createTargetStub(50, 0)
    swing({ x: 1, y: 0 }, [hit], "none")
    expect(hit.applyDamage).toHaveBeenCalledTimes(1)
    expect(hit.applyKnockback).not.toHaveBeenCalled()
  })
  it("damages a boss in the wedge but never moves or pushes it", () => {
    const boss = {
      alive: true,
      sprite: { x: 60, y: 0 },
      applyDamage: vi.fn(() => false),
      applyKnockback: vi.fn(),
    }
    const player = { ...createPlayerStub(), getAimDirection: vi.fn(() => ({ x: 1, y: 0 })) }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([]) as unknown as EnemyPool,
      bosses: { allBosses: [boss] } as unknown as AttackContext["bosses"],
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    }
    new MeleeCleave("sword").execute(ctx)
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(boss.applyKnockback).not.toHaveBeenCalled()
    expect(boss.sprite).toEqual({ x: 60, y: 0 })
  })
  it("does not push an enemy outside the wedge", () => {
    const miss = createTargetStub(0, 60)
    swing({ x: 1, y: 0 }, [miss])
    expect(miss.applyKnockback).not.toHaveBeenCalled()
  })
})

describe("MeleeCleave aim", () => {
  it("after moving up, hits an enemy above and misses one to the side", () => {
    const above = createTargetStub(0, -60)
    const side = createTargetStub(60, 0)
    swing({ x: 0, y: -1 }, [above, side])
    expect(above.applyDamage).toHaveBeenCalledTimes(1)
    expect(side.applyDamage).not.toHaveBeenCalled()
  })

  it("after moving down-left, hits an enemy down-left and misses one to the right", () => {
    const aim = { x: -Math.SQRT1_2, y: Math.SQRT1_2 }
    const downLeft = createTargetStub(-50, 50)
    const right = createTargetStub(60, 0)
    swing(aim, [downLeft, right])
    expect(downLeft.applyDamage).toHaveBeenCalledTimes(1)
    expect(right.applyDamage).not.toHaveBeenCalled()
  })

  it("uses the stored direction when the hero has stopped (getAimDirection is the source)", () => {
    const left = createTargetStub(-60, 0)
    const { player } = swing({ x: -1, y: 0 }, [left])
    expect(player.getAimDirection).toHaveBeenCalled()
    expect(left.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("does not snap to 8 directions: a 20 degree aim hits 64 degrees but misses -30 degrees", () => {
    const at = (deg: number) => {
      const rad = (deg * Math.PI) / 180
      return createTargetStub(Math.cos(rad) * 60, Math.sin(rad) * 60)
    }
    const rad = (20 * Math.PI) / 180
    const hit = at(64)
    const miss = at(-30)
    swing({ x: Math.cos(rad), y: Math.sin(rad) }, [hit, miss])
    expect(hit.applyDamage).toHaveBeenCalledTimes(1)
    expect(miss.applyDamage).not.toHaveBeenCalled()
  })

  it("misses an enemy at 100 px and hits one at 80 px in front", () => {
    const tooFar = createTargetStub(100, 0)
    const inRange = createTargetStub(80, 0)
    swing({ x: 1, y: 0 }, [tooFar, inRange])
    expect(tooFar.applyDamage).not.toHaveBeenCalled()
    expect(inRange.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("the fist follows the aim too", () => {
    const above = createTargetStub(0, -50)
    const side = createTargetStub(50, 0)
    swing({ x: 0, y: -1 }, [above, side], "none")
    expect(above.applyDamage).toHaveBeenCalledTimes(1)
    expect(side.applyDamage).not.toHaveBeenCalled()
  })

  it("passes the aim to the swing animation", () => {
    const { player } = swing({ x: 0, y: -1 }, [])
    expect(player.playAttack).toHaveBeenCalledWith(-1)
  })
})

// Feature 017 T054 (research R19.10): the fist's drawn arc shows at once and lasts 220 ms. The
// sword's arc is gone (feature 023): its slash is the pooled fire slash, tested below.
describe("MeleeCleave slash effect timing (T054)", () => {
  const sweepTween = (weapon: "none") => {
    const player = { ...createPlayerStub(), getAimDirection: vi.fn(() => ({ x: 1, y: 0 })) }
    const scene = createSceneStub({ holdTweens: true })
    const graphics = {
      fillStyle: vi.fn().mockReturnThis(),
      slice: vi.fn().mockReturnThis(),
      fillPath: vi.fn().mockReturnThis(),
      lineStyle: vi.fn().mockReturnThis(),
      beginPath: vi.fn().mockReturnThis(),
      arc: vi.fn().mockReturnThis(),
      strokePath: vi.fn().mockReturnThis(),
      setDepth: vi.fn().mockReturnThis(),
      setPosition: vi.fn().mockReturnThis(),
      destroy: vi.fn(),
    }
    scene.add.graphics.mockReturnValue(graphics)
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([]) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG[weapon] },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    }
    new MeleeCleave(weapon).execute(ctx)
    return { tween: scene.tweens.__held[0] as Record<string, unknown>, graphics }
  }

  it("keeps the fist's effect as it was: at once, 220 ms", () => {
    const { tween } = sweepTween("none")
    expect(tween.delay ?? 0).toBe(0)
    expect(tween.duration).toBe(220)
  })
})

// Feature 023 T009 (contracts/sword-slash.md "MeleeCleave.execute flow" step 2): the sword's
// drawn arc is replaced by the pooled fire slash (this replaces the sword case of T054, reason
// "feature 023: the sword's drawn arc is replaced by the pooled fire slash"). The slash is played
// through the attack context; MeleeCleave creates no graphics and no tween for the sword.
describe("MeleeCleave sword fire slash (feature 023)", () => {
  const makeSlashes = (result = true) => ({ play: vi.fn<SwordSlashEffects["play"]>(() => result) })
  type SlashesStub = ReturnType<typeof makeSlashes>

  const attack = (
    weapon: "sword" | "none",
    options: {
      aim?: { x: number; y: number }
      facing?: 1 | -1
      critChance?: number
      critRollChance?: number
      range?: number
      slashes?: SlashesStub | null
      targets?: Target[]
    } = {}
  ) => {
    const aim = options.aim ?? { x: 1, y: 0 }
    const player = {
      ...createPlayerStub({
        critChance: options.critChance ?? 0,
        critRollChance: options.critRollChance,
      }),
      getAimDirection: vi.fn(() => aim),
      getFacing: vi.fn((): 1 | -1 => options.facing ?? 1),
    }
    const scene = createSceneStub({ holdTweens: true })
    const slashes = options.slashes === null ? undefined : (options.slashes ?? makeSlashes())
    const stats = { ...BASIC_ATTACK_CONFIG[weapon] }
    if (options.range !== undefined) stats.range = options.range
    const onDamageDealt = vi.fn()
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(options.targets ?? []) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt,
      slashes,
    }
    new MeleeCleave(weapon).execute(ctx)
    return { player, scene, slashes, stats, onDamageDealt, ctx }
  }

  it("plays the slash once with the hero, the aim, the facing, the range and the arc", () => {
    const { player, slashes, stats } = attack("sword", { aim: { x: 0, y: -1 }, facing: -1 })

    expect(slashes?.play).toHaveBeenCalledTimes(1)
    expect(slashes?.play).toHaveBeenCalledWith(
      player.container,
      0,
      -1,
      -1,
      stats.range,
      stats.arcDeg
    )
    // The stub's container, sprite and world position are all { x: 0, y: 0 }: deep equality alone
    // would also pass for the sprite or a fresh object, so the anchor is checked by identity.
    expect(slashes?.play.mock.calls[0][0]).toBe(player.container)
  })

  it("passes a raised reach through unchanged", () => {
    const { player, slashes, stats } = attack("sword", { range: 117 })

    expect(stats.range).toBe(117)
    expect(slashes?.play).toHaveBeenCalledWith(player.container, 1, 0, 1, 117, stats.arcDeg)
    expect(slashes?.play.mock.calls[0][0]).toBe(player.container)
  })

  it("passes both facings through", () => {
    for (const facing of [1, -1] as const) {
      const { slashes } = attack("sword", { facing })
      expect(slashes?.play.mock.calls[0][3]).toBe(facing)
    }
  })

  it("creates no drawn arc and no tween for the sword", () => {
    const { scene } = attack("sword")

    expect(scene.add.graphics).not.toHaveBeenCalled()
    expect(scene.tweens.add).not.toHaveBeenCalled()
  })

  it("plays the same slash for a crit and a normal attack", () => {
    const normal = attack("sword", { critChance: 0 })
    // Feature 036: the roll chance forces the crit; critChance alone is capped at 50%
    const crit = attack("sword", { critChance: 1, critRollChance: 1 })

    expect(crit.slashes?.play.mock.calls).toEqual(normal.slashes?.play.mock.calls)
  })

  it("changes no damage, knockback, number or kill when the pool is full or absent", () => {
    const outcome = (slashes: SlashesStub | null) => {
      const hit = createTargetStub(60, 0)
      const killed = createTargetStub(50, 10)
      killed.applyDamage.mockReturnValue(true)
      const { onDamageDealt, player, ctx } = attack("sword", { slashes, targets: [hit, killed] })
      return {
        damage: hit.applyDamage.mock.calls,
        killedDamage: killed.applyDamage.mock.calls,
        knockback: hit.applyKnockback?.mock.calls,
        numbers: onDamageDealt.mock.calls,
        playAttack: player.playAttack.mock.calls,
        // The kills, by where the killed enemy stood (the stubs differ between runs)
        kills: vi.mocked(ctx.onEnemyKilled).mock.calls.map(([enemy]) => (enemy as unknown as Target).sprite),
      }
    }

    const played = outcome(makeSlashes())
    expect(outcome(makeSlashes(false))).toEqual(played)
    expect(outcome(null)).toEqual(played)
    expect(played.damage).toHaveLength(1)
    expect(played.knockback).toHaveLength(1)
    expect(played.numbers).toHaveLength(2)
    expect(played.playAttack).toEqual([[0]])
    // FR-012: the kill of the one enemy the hit defeated is reported in every outcome
    expect(played.kills).toEqual([{ x: 50, y: 10 }])
  })

  it("never plays the slash for the fist", () => {
    const { slashes, scene } = attack("none")

    expect(slashes?.play).not.toHaveBeenCalled()
    // The fist keeps its drawn arc and tween.
    expect(scene.add.graphics).toHaveBeenCalledTimes(1)
    expect(scene.tweens.add).toHaveBeenCalledTimes(1)
  })
})

// Feature 023 T012 (contracts/sword-slash.md "MeleeCleave.execute flow" step 1; research R6): one
// blood splash per enemy or boss the sword damages, spraying away from the hero, after the damage.
describe("MeleeCleave sword hit splashes (feature 023)", () => {
  const makeSplashes = (result = true) => ({ play: vi.fn<HitSplashEffects["play"]>(() => result) })
  type SplashesStub = ReturnType<typeof makeSplashes>
  const makeBoss = (x: number, y: number) => ({
    alive: true,
    sprite: { x, y },
    applyDamage: vi.fn(() => false),
    applyKnockback: vi.fn(),
  })
  type BossStub = ReturnType<typeof makeBoss>

  const attack = (
    weapon: "sword" | "none",
    options: {
      aim?: { x: number; y: number }
      hitSparks?: SplashesStub | null
      targets?: Target[]
      bosses?: BossStub[]
    } = {}
  ) => {
    const aim = options.aim ?? { x: 1, y: 0 }
    const player = {
      ...createPlayerStub(),
      getAimDirection: vi.fn(() => aim),
    }
    const hitSparks = options.hitSparks === null ? undefined : (options.hitSparks ?? makeSplashes())
    const onDamageDealt = vi.fn()
    const ctx: AttackContext = {
      scene: createSceneStub({ holdTweens: true }) as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(options.targets ?? []) as unknown as EnemyPool,
      bosses: options.bosses ? ({ allBosses: options.bosses } as unknown as AttackContext["bosses"]) : undefined,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG[weapon] },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt,
      hitSparks,
    }
    new MeleeCleave(weapon).execute(ctx)
    return { hitSparks, onDamageDealt, ctx }
  }

  it("plays one splash per enemy hit, at the enemy, along the unit vector from the hero", () => {
    const near = createTargetStub(60, 0)
    const diagonal = createTargetStub(40, 30)
    const { hitSparks } = attack("sword", { targets: [near, diagonal] })

    expect(hitSparks?.play).toHaveBeenCalledTimes(2)
    expect(hitSparks?.play.mock.calls[0]).toEqual([60, 0, 1, 0])
    const [x, y, dirX, dirY] = hitSparks?.play.mock.calls[1] ?? []
    // (40, 30) is 50 px away on a 3-4-5 bearing; a 45 degree bearing sits exactly on the wedge edge
    // (arc 90), where rounding decides the hit.
    expect([x, y]).toEqual([40, 30])
    expect(dirX).toBeCloseTo(0.8, 10)
    expect(dirY).toBeCloseTo(0.6, 10)
  })

  it("plays each splash after that enemy's damage", () => {
    const near = createTargetStub(60, 0)
    const diagonal = createTargetStub(40, 30)
    const { hitSparks } = attack("sword", { targets: [near, diagonal] })

    const order = hitSparks?.play.mock.invocationCallOrder ?? []
    expect(near.applyDamage.mock.invocationCallOrder[0]).toBeLessThan(order[0])
    expect(diagonal.applyDamage.mock.invocationCallOrder[0]).toBeLessThan(order[1])
  })

  it("plays a splash for a boss it damages, the same way", () => {
    const boss = makeBoss(60, 0)
    const { hitSparks } = attack("sword", { bosses: [boss] })

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(hitSparks?.play).toHaveBeenCalledTimes(1)
    expect(hitSparks?.play).toHaveBeenCalledWith(60, 0, 1, 0)
    expect(boss.applyDamage.mock.invocationCallOrder[0]).toBeLessThan(
      hitSparks?.play.mock.invocationCallOrder[0] ?? 0
    )
  })

  it("sprays along the aim when the enemy stands on the hero", () => {
    const onHero = createTargetStub(0, 0)
    const { hitSparks } = attack("sword", { aim: { x: 0, y: -1 }, targets: [onHero] })

    expect(onHero.applyDamage).toHaveBeenCalledTimes(1)
    expect(hitSparks?.play).toHaveBeenCalledWith(0, 0, 0, -1)
  })

  it("plays a splash for a boss on the hero along the aim", () => {
    const boss = makeBoss(0, 0)
    const { hitSparks } = attack("sword", { aim: { x: 0, y: 1 }, bosses: [boss] })

    expect(hitSparks?.play).toHaveBeenCalledWith(0, 0, 0, 1)
  })

  it("plays none for enemies outside the wedge or the range, or when nothing is hit", () => {
    const side = createTargetStub(0, 60)
    const far = createTargetStub(200, 0)
    const dead = createTargetStub(60, 0)
    dead.alive = false
    const bossOutside = makeBoss(300, 0)
    const { hitSparks } = attack("sword", { targets: [side, far, dead], bosses: [bossOutside] })
    const empty = attack("sword")

    expect(hitSparks?.play).not.toHaveBeenCalled()
    expect(empty.hitSparks?.play).not.toHaveBeenCalled()
  })

  it("plays none for the fist", () => {
    const hit = createTargetStub(50, 0)
    const { hitSparks } = attack("none", { targets: [hit], bosses: [makeBoss(40, 0)] })

    expect(hit.applyDamage).toHaveBeenCalledTimes(1)
    expect(hitSparks?.play).not.toHaveBeenCalled()
  })

  it("changes no damage, knockback, number or kill when the pool is full or absent", () => {
    const outcome = (hitSparks: SplashesStub | null) => {
      const hit = createTargetStub(60, 0)
      const killed = createTargetStub(50, 10)
      killed.applyDamage.mockReturnValue(true)
      const boss = makeBoss(30, 0)
      const { onDamageDealt, ctx } = attack("sword", {
        hitSparks,
        targets: [hit, killed],
        bosses: [boss],
      })
      return {
        damage: hit.applyDamage.mock.calls,
        killedDamage: killed.applyDamage.mock.calls,
        knockback: hit.applyKnockback?.mock.calls,
        bossDamage: boss.applyDamage.mock.calls,
        numbers: onDamageDealt.mock.calls,
        kills: vi.mocked(ctx.onEnemyKilled).mock.calls.map(([enemy]) => (enemy as unknown as Target).sprite),
      }
    }

    const played = outcome(makeSplashes())
    expect(outcome(makeSplashes(false))).toEqual(played)
    expect(outcome(null)).toEqual(played)
    expect(played.numbers).toHaveLength(3)
    expect(played.knockback).toHaveLength(1)
    expect(played.kills).toEqual([{ x: 50, y: 10 }])
  })
})

// Feature 023 T013 (spec FR-011, SC-005): the sword's whole path, with the real slash pool and the
// real splash pool, creates no game object, texture, tween or timer once the pools are built.
describe("MeleeCleave sword allocation guard (feature 023)", () => {
  type CallCounter = { mock: { calls: unknown[] } }

  const countCreationCalls = (scene: ReturnType<typeof createSceneStub>): number => {
    const groups: Array<Record<string, unknown>> = [
      scene.add,
      scene.make,
      scene.textures,
      scene.tweens,
      scene.time,
    ]
    let total = 0
    for (const group of groups) {
      for (const member of Object.values(group)) {
        const counter = member as Partial<CallCounter>
        if (counter.mock) total += counter.mock.calls.length
      }
    }
    return total
  }

  it("creates nothing in 1,000 sword attacks that hit 3 enemies, with both pools updated between", () => {
    const scene = createSceneStub()
    const slashes = new SwordSlashSystem(scene as unknown as Phaser.Scene)
    const hitSparks = new HitSparkSystem(scene as unknown as Phaser.Scene)
    const targets = [createTargetStub(60, 0), createTargetStub(50, 20), createTargetStub(45, -20)]
    const player = {
      ...createPlayerStub(),
      getAimDirection: vi.fn(() => ({ x: 1, y: 0 })),
    }
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      slashes,
      hitSparks,
    }
    const strategy = new MeleeCleave("sword")
    const creationCallsBefore = countCreationCalls(scene)
    // The counter does see the pools' own construction
    expect(creationCallsBefore).toBeGreaterThan(0)

    for (let attackIndex = 0; attackIndex < 1000; attackIndex++) {
      strategy.execute(ctx)
      slashes.update(16)
      hitSparks.update(16)
    }

    for (const target of targets) expect(target.applyDamage).toHaveBeenCalledTimes(1000)
    expect(countCreationCalls(scene)).toBe(creationCallsBefore)
  })
})

// Feature 036 T008 (FR-011, FR-025, SC-009): one crit roll per target, at the capped chance.
describe("MeleeCleave crit rolls (feature 036)", () => {
  const BASE_ATK = 10
  const CRIT_DMG = 3
  const MULT = BASIC_ATTACK_CONFIG.sword.damageMultiplier

  const scriptedRandom = (values: number[]) => {
    let next = 0
    const draws: number[] = []
    const random: Rng = () => {
      const value = values[next++] ?? 0.99
      draws.push(value)
      return value
    }
    return { random, draws }
  }

  const swingWith = (
    random: Rng,
    targets: Target[],
    bosses: { alive: boolean; sprite: { x: number; y: number }; applyDamage: ReturnType<typeof vi.fn> }[] = []
  ) => {
    const player = {
      // critChance is high on purpose: only the capped roll chance may decide a crit
      ...createPlayerStub({ atk: BASE_ATK, critChance: 1, critDmg: CRIT_DMG, critRollChance: 0.5 }),
      getAimDirection: vi.fn(() => ({ x: 1, y: 0 })),
    }
    const onDamageDealt = vi.fn()
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      bosses: { allBosses: bosses } as unknown as AttackContext["bosses"],
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      random,
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt,
    }
    new MeleeCleave("sword").execute(ctx)
    return { onDamageDealt }
  }

  const normalDamage = Math.max(1, Math.round(BASE_ATK * MULT))
  const critDamage = Math.max(1, Math.round(BASE_ATK * MULT * CRIT_DMG))

  it("a one-target swing crits at a draw of 0.49 and not at 0.51", () => {
    const hit = swingWith(scriptedRandom([0.49]).random, [createTargetStub(40, 0)])
    const miss = swingWith(scriptedRandom([0.51]).random, [createTargetStub(40, 0)])

    expect(hit.onDamageDealt).toHaveBeenCalledWith(40, 0, critDamage, true)
    expect(miss.onDamageDealt).toHaveBeenCalledWith(40, 0, normalDamage, false)
  })

  it("draws once per target in hit order (enemies, then bosses) and each hit follows its own draw", () => {
    const enemies = [createTargetStub(40, 0), createTargetStub(50, 5), createTargetStub(60, -5)]
    const boss = { alive: true, sprite: { x: 70, y: 0 }, applyDamage: vi.fn(() => false) }
    const { random, draws } = scriptedRandom([0.1, 0.9, 0.1, 0.9])

    const { onDamageDealt } = swingWith(random, enemies, [boss])

    expect(draws).toHaveLength(4)
    expect(onDamageDealt.mock.calls).toEqual([
      [40, 0, critDamage, true],
      [50, 5, normalDamage, false],
      [60, -5, critDamage, true],
      [70, 0, normalDamage, false],
    ])
    expect(enemies[0].applyDamage).toHaveBeenCalledWith(critDamage)
    expect(enemies[1].applyDamage).toHaveBeenCalledWith(normalDamage)
    expect(boss.applyDamage).toHaveBeenCalledWith(normalDamage)
  })

  it("draws nothing for a target outside the range or the arc", () => {
    const { random, draws } = scriptedRandom([0.1])

    swingWith(random, [createTargetStub(500, 0), createTargetStub(-40, 0)])

    expect(draws).toHaveLength(0)
  })

  // T007–T010 review carry-over: the enemy on top of the hero (no bearing) gets its own roll too.
  it("rolls an enemy on top of the hero on its own: draws 0.1 then 0.9 give a crit, then a normal hit", () => {
    const onTop = createTargetStub(0, 0)
    const inArc = createTargetStub(40, 0)
    const { random, draws } = scriptedRandom([0.1, 0.9])

    const { onDamageDealt } = swingWith(random, [onTop, inArc])

    expect(draws).toHaveLength(2)
    expect(onDamageDealt.mock.calls).toEqual([
      [0, 0, critDamage, true],
      [40, 0, normalDamage, false],
    ])
    expect(onTop.applyDamage).toHaveBeenCalledWith(critDamage)
    expect(inArc.applyDamage).toHaveBeenCalledWith(normalDamage)
  })

  // T007–T010 review carry-over: the fire-slash `attack()` helper above forwards an unset roll
  // chance as `undefined`; the stub keeps its capped default then, instead of losing it.
  it("createPlayerStub keeps the capped roll chance when an override is undefined", () => {
    expect(createPlayerStub({ critChance: 0.67, critRollChance: undefined }).critRollChance).toBe(0.5)
    expect(createPlayerStub({ critChance: 0.3, critRollChance: undefined }).critRollChance).toBe(0.3)
    expect(createPlayerStub({ critChance: 0.67, critRollChance: 0.2 }).critRollChance).toBe(0.2)
    expect(createPlayerStub({ atk: undefined }).atk).toBe(10)
  })

  it("SC-009: 1,000 swings over 10 enemies crit half the hits, and 90% of swings mix crits and normal hits", () => {
    const random = makeTestRng("combat")
    let hits = 0
    let crits = 0
    let mixedSwings = 0
    for (let swingIndex = 0; swingIndex < 1000; swingIndex++) {
      const targets = Array.from({ length: 10 }, (_, index) => createTargetStub(30 + index * 4, 0))
      const { onDamageDealt } = swingWith(random, targets)
      let swingCrits = 0
      for (const call of onDamageDealt.mock.calls) {
        hits++
        if (call[3] === true) swingCrits++
      }
      crits += swingCrits
      if (swingCrits > 0 && swingCrits < 10) mixedSwings++
    }

    expect(hits).toBe(10000)
    expect(Math.abs(crits / hits - 0.5)).toBeLessThanOrEqual(0.015)
    expect(mixedSwings).toBeGreaterThanOrEqual(900)
  })
})
