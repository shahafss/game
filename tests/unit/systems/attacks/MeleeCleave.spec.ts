import { describe, it, expect, vi } from "vitest"
import { MeleeCleave } from "@/game/systems/attacks/MeleeCleave"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  aimWriter,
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
import { SWORD_SHAPES, TRINITY_SLASHES, swordSlashPoolSizes } from "@/data/basicAttackCards.config"
import { INFERNO_EMBER_TEXTURE_KEY } from "@/game/effects/infernoSlashTextures"

const createTargetStub = (x: number, y: number) => ({
  ...createEnemyStub(x, y),
  applyDamage: vi.fn(() => false),
})

type Target = ReturnType<typeof createTargetStub>

// Feature 040 Revision 1 (FR-017b, research R18): a sword hit on a regular enemy pushes only when
// its push roll (the draw after that hit's crit roll) is below the Cleave row's chance. With the
// stub's crit roll chance of 0, a stream of 0s never crits and always pushes, and a stream of 0.99s
// never crits and never pushes.
const alwaysPush: Rng = () => 0
const neverPush: Rng = () => 0.99

/** A stream that returns `values` in order, then `fallback`, and records every draw. */
const recordedRandom = (values: readonly number[], fallback = 0.99) => {
  let next = 0
  const draws: number[] = []
  const random: Rng = () => {
    const value = values[next++] ?? fallback
    draws.push(value)
    return value
  }
  return { random, draws }
}

const swing = (
  aim: { x: number; y: number },
  targets: Target[],
  weapon: "sword" | "none" = "sword",
  random: Rng = makeTestRng("combat")
) => {
  const player = {
    ...createPlayerStub(),
    writeAimDirection: aimWriter(aim),
  }
  const scene = createSceneStub()
  const ctx: AttackContext = {
    scene: scene as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
    projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
    stats: { ...BASIC_ATTACK_CONFIG[weapon] },
    cardLevel: () => 1,
    random,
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
    const player = { ...createPlayerStub(), writeAimDirection: aimWriter({ x: 1, y: 0 }) }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG[weapon] },
      cardLevel: () => 1,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
    }
    return new MeleeCleave(weapon).execute(ctx)
  }

  it.each(["sword", "none"] as const)(
    "returns true for the %s with a target in the wedge",
    (weapon) => {
      expect(run(weapon, [createTargetStub(40, 0)])).toBe(true)
    }
  )

  it.each(["sword", "none"] as const)("returns true for the %s with no target", (weapon) => {
    expect(run(weapon, [])).toBe(true)
    expect(run(weapon, [createTargetStub(900, 0)])).toBe(true)
  })
})

describe("MeleeCleave knockback (feature 014 T021)", () => {
  // Feature 040 Revision 1 (FR-017b): a sword hit pushes only when its push roll passes (was every
  // sword hit), so the push roll is forced to pass here; the distance is still the sword's 24 px.
  it("pushes a sword-hit enemy away from the hero by the sword distance when its push roll passes", () => {
    const hit = createTargetStub(60, 0)
    swing({ x: 1, y: 0 }, [hit], "sword", alwaysPush)
    expect(hit.applyKnockback).toHaveBeenCalledWith(60, 0, 24)
  })
  it("does not push a sword-hit enemy when its push roll fails (feature 040 Revision 1)", () => {
    const hit = createTargetStub(60, 0)
    swing({ x: 1, y: 0 }, [hit], "sword", neverPush)
    expect(hit.applyDamage).toHaveBeenCalledTimes(1)
    expect(hit.applyKnockback).not.toHaveBeenCalled()
  })
  it("does not push with the fist", () => {
    const hit = createTargetStub(50, 0)
    swing({ x: 1, y: 0 }, [hit], "none")
    expect(hit.applyDamage).toHaveBeenCalledTimes(1)
    expect(hit.applyKnockback).not.toHaveBeenCalled()
  })
  // Feature 040 Revision 1 (research R18): the fists roll no push, so they draw only the crit roll,
  // and never push even when every draw is 0.
  it("the fist draws only its crit roll per hit and never pushes", () => {
    const first = createTargetStub(40, 0)
    const second = createTargetStub(50, 10)
    const { random, draws } = recordedRandom([], 0)
    swing({ x: 1, y: 0 }, [first, second], "none", random)
    expect(draws).toHaveLength(2)
    expect(first.applyKnockback).not.toHaveBeenCalled()
    expect(second.applyKnockback).not.toHaveBeenCalled()
  })
  // Feature 040 Revision 1 (research R18): the push roll is drawn right after the crit roll on every
  // enemy hit, also when that hit kills, so the second enemy's rolls do not shift.
  it("draws crit then push for each enemy, also when the first hit kills it", () => {
    const first = createTargetStub(40, 0)
    first.applyDamage.mockReturnValue(true)
    const second = createTargetStub(50, 10)
    // first: crit fails (0.99), push passes (0.1); second: crit fails (0.99), push fails (0.99)
    const { random, draws } = recordedRandom([0.99, 0.1, 0.99, 0.99])
    swing({ x: 1, y: 0 }, [first, second], "sword", random)
    expect(draws).toEqual([0.99, 0.1, 0.99, 0.99])
    expect(first.applyDamage).toHaveBeenCalledTimes(1)
    expect(first.applyKnockback).toHaveBeenCalledWith(40, 0, 24)
    expect(second.applyDamage).toHaveBeenCalledTimes(1)
    expect(second.applyKnockback).not.toHaveBeenCalled()
  })
  it("damages a boss in the wedge but never moves or pushes it", () => {
    const boss = {
      alive: true,
      sprite: { x: 60, y: 0 },
      applyDamage: vi.fn(() => false),
      applyKnockback: vi.fn(),
    }
    const player = { ...createPlayerStub(), writeAimDirection: aimWriter({ x: 1, y: 0 }) }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([]) as unknown as EnemyPool,
      bosses: { allBosses: [boss] } as unknown as AttackContext["bosses"],
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      cardLevel: () => 1,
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

  // Feature 040 T012: the hero writes its aim into the strategy's own object (was getAimDirection,
  // which made a new object per swing).
  it("uses the stored direction when the hero has stopped (writeAimDirection is the source)", () => {
    const left = createTargetStub(-60, 0)
    const { player } = swing({ x: -1, y: 0 }, [left])
    expect(player.writeAimDirection).toHaveBeenCalled()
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
    const player = { ...createPlayerStub(), writeAimDirection: aimWriter({ x: 1, y: 0 }) }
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
      cardLevel: () => 1,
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
      random?: Rng
    } = {}
  ) => {
    const aim = options.aim ?? { x: 1, y: 0 }
    const player = {
      ...createPlayerStub({
        critChance: options.critChance ?? 0,
        critRollChance: options.critRollChance,
      }),
      writeAimDirection: aimWriter(aim),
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
      cardLevel: () => 1,
      random: options.random ?? makeTestRng("combat"),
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
    // Feature 040 Revision 2 (FR-019a, research R20): every slash also gets its Cleave row's look;
    // without the card (level 1) that is today's plain fire slash.
    expect(slashes?.play).toHaveBeenCalledWith(
      player.container,
      0,
      -1,
      -1,
      stats.range,
      stats.arcDeg,
      "plain"
    )
    // The stub's container, sprite and world position are all { x: 0, y: 0 }: deep equality alone
    // would also pass for the sprite or a fresh object, so the anchor is checked by identity.
    expect(slashes?.play.mock.calls[0][0]).toBe(player.container)
  })

  it("passes a raised reach through unchanged", () => {
    const { player, slashes, stats } = attack("sword", { range: 117 })

    expect(stats.range).toBe(117)
    // Feature 040 Revision 2: the row's look is passed too (level 1: plain)
    expect(slashes?.play).toHaveBeenCalledWith(
      player.container,
      1,
      0,
      1,
      117,
      stats.arcDeg,
      "plain"
    )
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
      // Feature 040 Revision 1 (FR-017b): a sword hit pushes by chance now (was every hit), so the
      // push rolls are forced to pass and the one push checked below is certain.
      const { onDamageDealt, player, ctx } = attack("sword", {
        slashes,
        targets: [hit, killed],
        random: alwaysPush,
      })
      return {
        damage: hit.applyDamage.mock.calls,
        killedDamage: killed.applyDamage.mock.calls,
        knockback: hit.applyKnockback?.mock.calls,
        numbers: onDamageDealt.mock.calls,
        playAttack: player.playAttack.mock.calls,
        // The kills, by where the killed enemy stood (the stubs differ between runs)
        kills: vi
          .mocked(ctx.onEnemyKilled)
          .mock.calls.map(([enemy]) => (enemy as unknown as Target).sprite),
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
      random?: Rng
    } = {}
  ) => {
    const aim = options.aim ?? { x: 1, y: 0 }
    const player = {
      ...createPlayerStub(),
      writeAimDirection: aimWriter(aim),
    }
    const hitSparks = options.hitSparks === null ? undefined : (options.hitSparks ?? makeSplashes())
    const onDamageDealt = vi.fn()
    const ctx: AttackContext = {
      scene: createSceneStub({ holdTweens: true }) as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(options.targets ?? []) as unknown as EnemyPool,
      bosses: options.bosses
        ? ({ allBosses: options.bosses } as unknown as AttackContext["bosses"])
        : undefined,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG[weapon] },
      cardLevel: () => 1,
      random: options.random ?? makeTestRng("combat"),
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
      // Feature 040 Revision 1 (FR-017b): a sword hit pushes by chance now (was every hit), so the
      // push rolls are forced to pass and the one push checked below is certain.
      const { onDamageDealt, ctx } = attack("sword", {
        hitSparks,
        targets: [hit, killed],
        bosses: [boss],
        random: alwaysPush,
      })
      return {
        damage: hit.applyDamage.mock.calls,
        killedDamage: killed.applyDamage.mock.calls,
        knockback: hit.applyKnockback?.mock.calls,
        bossDamage: boss.applyDamage.mock.calls,
        numbers: onDamageDealt.mock.calls,
        kills: vi
          .mocked(ctx.onEnemyKilled)
          .mock.calls.map(([enemy]) => (enemy as unknown as Target).sprite),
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
      writeAimDirection: aimWriter({ x: 1, y: 0 }),
    }
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      cardLevel: () => 1,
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
    bosses: {
      alive: boolean
      sprite: { x: number; y: number }
      applyDamage: ReturnType<typeof vi.fn>
    }[] = []
  ) => {
    const player = {
      // critChance is high on purpose: only the capped roll chance may decide a crit
      ...createPlayerStub({ atk: BASE_ATK, critChance: 1, critDmg: CRIT_DMG, critRollChance: 0.5 }),
      writeAimDirection: aimWriter({ x: 1, y: 0 }),
    }
    const onDamageDealt = vi.fn()
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      bosses: { allBosses: bosses } as unknown as AttackContext["bosses"],
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      cardLevel: () => 1,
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

  // Feature 040 Revision 1 (FR-017b, research R18): each regular-enemy hit now draws twice, its crit
  // roll then its push roll (was one draw per target); a boss still draws only its crit roll. The
  // draws are picked so that swapping an enemy's two rolls would change its crit or its push.
  it("draws crit then push per enemy and crit only per boss, in hit order (enemies, then bosses)", () => {
    const enemies = [createTargetStub(40, 0), createTargetStub(50, 5), createTargetStub(60, -5)]
    const boss = { alive: true, sprite: { x: 70, y: 0 }, applyDamage: vi.fn(() => false) }
    // Enemy 0: no crit, pushed. Enemy 1: crit, not pushed. Enemy 2: crit, pushed (0.29 < 0.30).
    // Boss: no crit, and no push roll.
    const { random, draws } = scriptedRandom([0.9, 0.1, 0.1, 0.9, 0.4, 0.29, 0.9])

    const { onDamageDealt } = swingWith(random, enemies, [boss])

    expect(draws).toEqual([0.9, 0.1, 0.1, 0.9, 0.4, 0.29, 0.9])
    expect(onDamageDealt.mock.calls).toEqual([
      [40, 0, normalDamage, false],
      [50, 5, critDamage, true],
      [60, -5, critDamage, true],
      [70, 0, normalDamage, false],
    ])
    expect(enemies[0].applyDamage).toHaveBeenCalledWith(normalDamage)
    expect(enemies[1].applyDamage).toHaveBeenCalledWith(critDamage)
    expect(enemies[2].applyDamage).toHaveBeenCalledWith(critDamage)
    expect(boss.applyDamage).toHaveBeenCalledWith(normalDamage)
    expect(enemies[0].applyKnockback).toHaveBeenCalledWith(40, 0, 24)
    expect(enemies[1].applyKnockback).not.toHaveBeenCalled()
    expect(enemies[2].applyKnockback).toHaveBeenCalledWith(60, -5, 24)
  })

  it("draws nothing for a target outside the range or the arc", () => {
    const { random, draws } = scriptedRandom([0.1])

    swingWith(random, [createTargetStub(500, 0), createTargetStub(-40, 0)])

    expect(draws).toHaveLength(0)
  })

  // T007–T010 review carry-over: the enemy on top of the hero (no bearing) gets its own roll too.
  // Feature 040 Revision 1 (research R18): each enemy hit draws its crit roll, then its push roll
  // (was one draw per enemy), so the crit draws are the 1st and the 3rd.
  it("rolls an enemy on top of the hero on its own: crit draws 0.1 then 0.9 give a crit, then a normal hit", () => {
    const onTop = createTargetStub(0, 0)
    const inArc = createTargetStub(40, 0)
    const { random, draws } = scriptedRandom([0.1, 0.9, 0.9, 0.9])

    const { onDamageDealt } = swingWith(random, [onTop, inArc])

    expect(draws).toHaveLength(4)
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
    expect(createPlayerStub({ critChance: 0.67, critRollChance: undefined }).critRollChance).toBe(
      0.5
    )
    expect(createPlayerStub({ critChance: 0.3, critRollChance: undefined }).critRollChance).toBe(
      0.3
    )
    expect(createPlayerStub({ critChance: 0.67, critRollChance: 0.2 }).critRollChance).toBe(0.2)
    expect(createPlayerStub({ atk: undefined }).atk).toBe(10)
  })

  // Feature 040 Revision 1: the stream now also carries one push roll after every enemy's crit roll;
  // the crit share is unchanged.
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

// Feature 040 T012 (spec FR-017 to FR-019, FR-024, US3; contract "Attack behaviour", Warrior;
// research R10): the Cleave card's level picks a row of SWORD_SHAPES: the arc, the reach (sword
// range × reachScale), a back slash, the push-back, and the Mega's full circle. Each target is
// tested once, so no target is hit twice per swing; bosses are hit but never pushed. The fists
// ignore the card.
// Feature 040 Revision 1 (FR-017a, FR-017b, research R18): the Warrior was unbeatable at levels 4
// and 5, so the reach is at most x1.15 at every level (was x1.35 at level 4 and x1.5 at level 5),
// the push is always the sword's 24 px (was 36 and 48 px) and it happens only when the enemy's push
// roll is below the row's chance, 30% to 50% (was every hit). The tests that check every hit's push
// force the push rolls to pass.
// Feature 040 Revision 2 (FR-001a, research R19): the Mega is renamed "Trinity Slash" (was
// "Whirlwind"; WHIRLWIND_SLASHES is now TRINITY_SLASHES). Its behaviour is unchanged.
describe("MeleeCleave Cleave levels (feature 040)", () => {
  const RING_RADIUS = 80
  const RING_STEP_DEG = 30
  const RING_SIZE = 12

  const makeBoss = (x: number, y: number) => ({
    alive: true,
    sprite: { x, y },
    applyDamage: vi.fn(() => false),
    applyKnockback: vi.fn(),
  })
  type BossStub = ReturnType<typeof makeBoss>

  const makeSlashes = () => ({ play: vi.fn<SwordSlashEffects["play"]>(() => true) })
  const makeSplashes = () => ({ play: vi.fn<HitSplashEffects["play"]>(() => true) })

  const buildContext = (options: {
    level: number
    weapon?: "sword" | "none"
    aim?: { x: number; y: number }
    facing?: 1 | -1
    enemies?: Target[]
    bosses?: BossStub[]
    hero?: { x: number; y: number }
    random?: Rng
  }) => {
    const aim = options.aim ?? { x: 1, y: 0 }
    const hero = options.hero ?? { x: 0, y: 0 }
    const player = {
      ...createPlayerStub(),
      container: { x: hero.x, y: hero.y },
      getWorldPosition: vi.fn(() => ({ x: hero.x, y: hero.y })),
      writeAimDirection: aimWriter(aim),
      getFacing: vi.fn((): 1 | -1 => options.facing ?? 1),
    }
    const scene = createSceneStub({ holdTweens: true })
    const slashes = makeSlashes()
    const hitSparks = makeSplashes()
    const weapon = options.weapon ?? "sword"
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(options.enemies ?? []) as unknown as EnemyPool,
      bosses: { allBosses: options.bosses ?? [] } as unknown as AttackContext["bosses"],
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG[weapon] },
      cardLevel: () => options.level,
      random: options.random ?? makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt: vi.fn(),
      slashes,
      hitSparks,
    }
    return { ctx, scene, player, slashes, hitSparks }
  }

  const cleave = (options: Parameters<typeof buildContext>[0]) => {
    const built = buildContext(options)
    new MeleeCleave(options.weapon ?? "sword").execute(built.ctx)
    return built
  }

  const ringPoint = (index: number) => {
    const angleRad = (index * RING_STEP_DEG * Math.PI) / 180
    return { x: Math.cos(angleRad) * RING_RADIUS, y: Math.sin(angleRad) * RING_RADIUS }
  }

  // 12 enemies at 30 degree steps, 80 px from the hero: inside every level's reach. Index 0 is
  // straight ahead of an aim of (1, 0), index 6 straight behind.
  const enemyRing = (): Target[] =>
    Array.from({ length: RING_SIZE }, (_, index) => {
      const point = ringPoint(index)
      return createTargetStub(point.x, point.y)
    })

  const bossRing = (): BossStub[] =>
    Array.from({ length: RING_SIZE }, (_, index) => {
      const point = ringPoint(index)
      return makeBoss(point.x, point.y)
    })

  const hitCounts = (targets: { applyDamage: ReturnType<typeof vi.fn> }[]): number[] =>
    targets.map((target) => target.applyDamage.mock.calls.length)

  // 1 for every ring index the swing must hit, 0 for the others
  const expectedRingHits = (hitIndexes: number[]): number[] =>
    Array.from({ length: RING_SIZE }, (_, index) => (hitIndexes.includes(index) ? 1 : 0))

  // Front 90 degrees: 0, ±30. Front 130 degrees: 0, ±30, ±60. Back 130 degrees: 180, 180 ±30,
  // 180 ±60. Trinity Slash: all. Revision 1: the push distance is 24 px at every level (was 36 px
  // at level 4 and 48 px at level 5).
  const RING_HITS_BY_LEVEL: ReadonlyArray<[number, number[], number]> = [
    [1, [0, 1, 11], 24],
    [2, [0, 1, 2, 10, 11], 24],
    [3, [0, 1, 2, 4, 5, 6, 7, 8, 10, 11], 24],
    [4, [0, 1, 2, 4, 5, 6, 7, 8, 10, 11], 24],
    [5, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 24],
  ]

  // The push chance of each level (research R18), for the push roll tests below
  const PUSH_CHANCE_BY_LEVEL: ReadonlyArray<[number, number]> = [
    [1, 0.3],
    [2, 0.35],
    [3, 0.4],
    [4, 0.45],
    [5, 0.5],
  ]

  it("the shape rows give today's swing at level 1 and the FR-017a / FR-017b numbers above it", () => {
    expect(SWORD_SHAPES.map((shape) => shape.arcDeg)).toEqual([90, 130, 130, 130, 360])
    expect(SWORD_SHAPES.map((shape) => shape.reachScale)).toEqual([1, 1.15, 1.15, 1.15, 1.15])
    expect(SWORD_SHAPES.map((shape) => shape.backSlash)).toEqual([false, false, true, true, false])
    expect(SWORD_SHAPES.map((shape) => shape.pushChance)).toEqual(
      PUSH_CHANCE_BY_LEVEL.map(([, chance]) => chance)
    )
  })

  it.each(RING_HITS_BY_LEVEL)(
    "level %i hits ring indexes %j of 12 enemies, each once, and pushes them %i px when every push roll passes",
    (level, hitIndexes, push) => {
      const ring = enemyRing()
      cleave({ level, enemies: ring, random: alwaysPush })

      expect(hitCounts(ring)).toEqual(expectedRingHits(hitIndexes))
      ring.forEach((enemy, index) => {
        if (hitIndexes.includes(index)) {
          expect(enemy.applyKnockback).toHaveBeenCalledTimes(1)
          expect(enemy.applyKnockback).toHaveBeenCalledWith(enemy.sprite.x, enemy.sprite.y, push)
        } else {
          expect(enemy.applyKnockback).not.toHaveBeenCalled()
        }
      })
    }
  )

  it.each(RING_HITS_BY_LEVEL)(
    "level %i hits the same ring indexes %j of 12 enemies when every push roll fails, and pushes none",
    (level, hitIndexes) => {
      const ring = enemyRing()
      cleave({ level, enemies: ring, random: neverPush })

      expect(hitCounts(ring)).toEqual(expectedRingHits(hitIndexes))
      for (const enemy of ring) expect(enemy.applyKnockback).not.toHaveBeenCalled()
    }
  )

  it.each(RING_HITS_BY_LEVEL)(
    "level %i hits the same ring indexes %j of 12 bosses, each once, and pushes none",
    (level, hitIndexes) => {
      const ring = bossRing()
      const positionsBefore = ring.map((boss) => ({ ...boss.sprite }))
      // Every push roll would pass: a boss must still never be pushed
      cleave({ level, bosses: ring, random: alwaysPush })

      expect(hitCounts(ring)).toEqual(expectedRingHits(hitIndexes))
      for (const boss of ring) expect(boss.applyKnockback).not.toHaveBeenCalled()
      expect(ring.map((boss) => boss.sprite)).toEqual(positionsBefore)
    }
  )

  // Every other case has the hero at (0, 0): here the hero and the ring both move by (500, 300), so
  // a hit test that forgot to subtract the hero's position would hit the wrong targets.
  it.each(RING_HITS_BY_LEVEL)(
    "with the hero at (500, 300), level %i hits the same ring indexes %j, pushing away from the hero by %i px",
    (level, hitIndexes, push) => {
      const hero = { x: 500, y: 300 }
      const ring = enemyRing().map((enemy) => {
        enemy.sprite.x += hero.x
        enemy.sprite.y += hero.y
        return enemy
      })
      const bosses = bossRing().map((boss) => {
        boss.sprite.x += hero.x
        boss.sprite.y += hero.y
        return boss
      })
      const onHero = createTargetStub(hero.x, hero.y)
      const { hitSparks } = cleave({
        level,
        hero,
        enemies: [...ring, onHero],
        bosses,
        random: alwaysPush,
      })

      expect(hitCounts(ring)).toEqual(expectedRingHits(hitIndexes))
      expect(hitCounts(bosses)).toEqual(expectedRingHits(hitIndexes))
      expect(onHero.applyDamage).toHaveBeenCalledTimes(1)
      for (const index of hitIndexes) {
        const point = ringPoint(index)
        const [dx, dy, distance] = ring[index].applyKnockback?.mock.calls[0] ?? []
        expect(dx).toBeCloseTo(point.x, 10)
        expect(dy).toBeCloseTo(point.y, 10)
        expect(distance).toBe(push)
      }
      // The splash of the enemy straight ahead sprays away from the hero, along +x
      const ahead = hitSparks.play.mock.calls.find(
        ([x, y]) => x === ring[0].sprite.x && y === ring[0].sprite.y
      )
      expect(ahead?.[2]).toBeCloseTo(1, 10)
      expect(ahead?.[3]).toBeCloseTo(0, 10)
    }
  )

  it("the back slash is opposite the aim: aim up at level 3 hits above and below, not the sides", () => {
    const above = createTargetStub(0, -60)
    const below = createTargetStub(0, 60)
    const left = createTargetStub(-60, 0)
    const right = createTargetStub(60, 0)
    cleave({ level: 3, aim: { x: 0, y: -1 }, enemies: [above, below, left, right] })

    expect(hitCounts([above, below, left, right])).toEqual([1, 1, 0, 0])
  })

  // Sword range 90: reach 90 at level 1 and 103.5 at levels 2 to 5. Revision 1 (FR-017a): the
  // reach stays x1.15 at levels 4 and 5 (was 121.5 and 135), so 104 px is never reached.
  it.each([
    [1, [0, 0]],
    [2, [1, 0]],
    [3, [1, 0]],
    [4, [1, 0]],
    [5, [1, 0]],
  ])("level %i hits enemies straight ahead at 100 and 104 px: %j", (level, expected) => {
    const ahead = [createTargetStub(100, 0), createTargetStub(104, 0)]
    cleave({ level, enemies: ahead })

    expect(hitCounts(ahead)).toEqual(expected)
  })

  it.each([3, 4, 5])(
    "level %i damages a boss behind the hero once and never pushes it",
    (level) => {
      const boss = makeBoss(-60, 0)
      cleave({ level, bosses: [boss] })

      expect(boss.applyDamage).toHaveBeenCalledTimes(1)
      expect(boss.applyKnockback).not.toHaveBeenCalled()
      expect(boss.sprite).toEqual({ x: -60, y: 0 })
    }
  )

  it.each([1, 2, 3, 4, 5])("level %i always hits a target on top of the hero", (level) => {
    const exactlyOnHero = createTargetStub(0, 0)
    const underOnePx = createTargetStub(0.5, -0.3)
    const bossOnHero = makeBoss(0.2, 0.4)
    // Aim away from the slight offsets: only the on-top rule can hit them.
    cleave({
      level,
      aim: { x: 0, y: 1 },
      enemies: [exactlyOnHero, underOnePx],
      bosses: [bossOnHero],
    })

    expect(hitCounts([exactlyOnHero, underOnePx, bossOnHero])).toEqual([1, 1, 1])
  })

  it.each([
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 2],
    [5, TRINITY_SLASHES],
  ])("level %i plays %i fire slashes per swing", (level, plays) => {
    const { slashes } = cleave({ level })

    expect(slashes.play).toHaveBeenCalledTimes(plays)
  })

  // Revision 1 (FR-017a): level 4's reach is 103.5 like level 3's (was 121.5)
  it.each([
    [1, 90, 90],
    [2, 103.5, 130],
    [4, 103.5, 130],
  ])(
    "level %i plays the front slash at the aim and facing with reach %d and arc %i",
    (level, reach, arc) => {
      const { slashes, player } = cleave({ level, aim: { x: 0, y: -1 }, facing: -1 })

      const [anchor, aimX, aimY, facing, range, arcDeg] = slashes.play.mock.calls[0]
      expect(anchor).toBe(player.container)
      expect([aimX, aimY, facing, arcDeg]).toEqual([0, -1, -1, arc])
      expect(range).toBeCloseTo(reach, 10)
    }
  )

  // Revision 1 (FR-017a): level 4's back slash has level 3's reach, 103.5 (was 121.5)
  it.each([
    [3, 103.5],
    [4, 103.5],
  ])(
    "level %i adds the back slash: aim negated, facing flipped, same reach %d and arc",
    (level, reach) => {
      for (const facing of [1, -1] as const) {
        const aim = { x: 0.6, y: -0.8 }
        const { slashes, player } = cleave({ level, aim, facing })

        expect(slashes.play).toHaveBeenCalledTimes(2)
        const [anchor, aimX, aimY, backFacing, range, arcDeg] = slashes.play.mock.calls[1]
        expect(anchor).toBe(player.container)
        expect(aimX).toBeCloseTo(-0.6, 10)
        expect(aimY).toBeCloseTo(0.8, 10)
        expect(backFacing).toBe(-facing)
        expect(range).toBeCloseTo(reach, 10)
        expect(arcDeg).toBe(130)
        // The front slash is unchanged (feature 040 Revision 2: with the row's plain look)
        expect(slashes.play.mock.calls[0].slice(1)).toEqual([
          0.6,
          -0.8,
          facing,
          range,
          130,
          "plain",
        ])
      }
    }
  )

  // Revision 1 (FR-017a, research R18): the slash art is unchanged, only fitted to the smaller
  // Trinity Slash reach, 103.5 (was 135).
  it("Trinity Slash plays 3 slashes of 120 degrees at the aim, +120 and +240, at reach 103.5 with the hero's facing", () => {
    const aimAngle = (20 * Math.PI) / 180
    const { slashes, player } = cleave({
      level: 5,
      aim: { x: Math.cos(aimAngle), y: Math.sin(aimAngle) },
      facing: -1,
    })

    expect(slashes.play).toHaveBeenCalledTimes(3)
    const calls = slashes.play.mock.calls
    calls.forEach(([anchor, aimX, aimY, facing, range, arcDeg], slashIndex) => {
      expect(anchor).toBe(player.container)
      expect(facing).toBe(-1)
      expect(range).toBeCloseTo(103.5, 10)
      expect(arcDeg).toBe(120)
      // The slash's aim is a unit vector turned by slashIndex × 120 degrees from the hero's aim
      expect(Math.hypot(aimX, aimY)).toBeCloseTo(1, 10)
      const expectedAngle = aimAngle + (slashIndex * 2 * Math.PI) / 3
      expect(aimX).toBeCloseTo(Math.cos(expectedAngle), 10)
      expect(aimY).toBeCloseTo(Math.sin(expectedAngle), 10)
    })
  })

  // Feature 040 Revision 2 (FR-019a, research R20): every slash of a swing (front, back and the
  // three of Trinity Slash) is played with the row's look; only level 5 is "inferno".
  it.each([
    [1, "plain"],
    [2, "plain"],
    [3, "plain"],
    [4, "plain"],
    [5, "inferno"],
  ] as const)("level %i passes the %s look on every slash", (level, look) => {
    for (const facing of [1, -1] as const) {
      const { slashes } = cleave({ level, aim: { x: 0.6, y: -0.8 }, facing })

      expect(slashes.play.mock.calls.length).toBeGreaterThan(0)
      for (const call of slashes.play.mock.calls) expect(call[6]).toBe(look)
    }
    expect(SWORD_SHAPES[level - 1].look).toBe(look)
  })

  it("plays one blood splash per target hit, also behind the hero", () => {
    const ring = enemyRing()
    const { hitSparks } = cleave({ level: 3, enemies: ring })

    expect(hitSparks.play).toHaveBeenCalledTimes(10)
    // The enemy straight behind sprays away from the hero
    const behind = hitSparks.play.mock.calls.find(
      ([x, y]) => x === ring[6].sprite.x && y === ring[6].sprite.y
    )
    expect(behind?.[2]).toBeCloseTo(-1, 10)
    expect(behind?.[3]).toBeCloseTo(0, 10)
  })

  it("reports each kill once after the swing", () => {
    const ring = enemyRing()
    for (const enemy of ring) enemy.applyDamage.mockReturnValue(true)
    const boss = makeBoss(-50, 0)
    boss.applyDamage.mockReturnValue(true)
    const { ctx } = cleave({ level: 5, enemies: ring, bosses: [boss] })

    expect(ctx.onEnemyKilled).toHaveBeenCalledTimes(RING_SIZE)
    expect(new Set(vi.mocked(ctx.onEnemyKilled).mock.calls.map(([enemy]) => enemy)).size).toBe(
      RING_SIZE
    )
    expect(ctx.onBossKilled).toHaveBeenCalledTimes(1)
    expect(vi.mocked(ctx.onBossKilled).mock.calls[0][0]).toBe(boss)
  })

  // Revision 1 (FR-017b, research R18): one push roll per regular-enemy hit, drawn right after that
  // hit's crit roll; the enemy is pushed only when the roll is below the row's chance.
  it.each(PUSH_CHANCE_BY_LEVEL)(
    "level %i pushes a hit enemy 24 px exactly when its push roll is below %d",
    (level, chance) => {
      const pushedBy = (pushRoll: number): boolean => {
        const enemy = createTargetStub(60, 0)
        // The first draw is the crit roll (no crit), the second the push roll
        cleave({ level, enemies: [enemy], random: recordedRandom([0.99, pushRoll]).random })
        expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
        const pushes = enemy.applyKnockback?.mock.calls ?? []
        if (pushes.length > 0) expect(pushes).toEqual([[60, 0, 24]])
        return pushes.length > 0
      }

      expect(pushedBy(0)).toBe(true)
      expect(pushedBy(chance - 0.01)).toBe(true)
      expect(pushedBy(chance)).toBe(false)
      expect(pushedBy(chance + 0.01)).toBe(false)
    }
  )

  it("the plain sword without the card (level 1) pushes at 30%: a push roll of 0.29 pushes, 0.31 does not", () => {
    const pushed = createTargetStub(60, 0)
    const kept = createTargetStub(50, 10)
    // Draws: pushed's crit roll and push roll, then kept's
    const { random, draws } = recordedRandom([0.99, 0.29, 0.99, 0.31])
    cleave({ level: 1, enemies: [pushed, kept], random })

    expect(draws).toHaveLength(4)
    expect(hitCounts([pushed, kept])).toEqual([1, 1])
    expect(pushed.applyKnockback).toHaveBeenCalledWith(60, 0, 24)
    expect(kept.applyKnockback).not.toHaveBeenCalled()
  })

  it("Trinity Slash keeps the seeded draw order: crit then push per enemy, the crit only per boss", () => {
    const ahead = createTargetStub(60, 0)
    const behind = createTargetStub(-60, 0)
    const boss = makeBoss(0, 60)
    // ahead: crit roll 0.99, push roll 0.1 (pushed). behind: crit roll 0.1, push roll 0.99 (kept).
    // Swapped rolls would push behind instead of ahead; a push roll for the boss would be a 6th draw.
    const { random, draws } = recordedRandom([0.99, 0.1, 0.1, 0.99, 0.1])
    cleave({ level: 5, enemies: [ahead, behind], bosses: [boss], random })

    expect(draws).toEqual([0.99, 0.1, 0.1, 0.99, 0.1])
    expect(hitCounts([ahead, behind, boss])).toEqual([1, 1, 1])
    expect(ahead.applyKnockback).toHaveBeenCalledWith(60, 0, 24)
    expect(behind.applyKnockback).not.toHaveBeenCalled()
    expect(boss.applyKnockback).not.toHaveBeenCalled()
  })

  it.each([1, 3, 5])(
    "level %i draws twice per enemy hit and once per boss hit, and never pushes a boss",
    (level) => {
      const enemies = enemyRing()
      const bosses = bossRing()
      // Every draw is 0: every push roll would pass
      const { random, draws } = recordedRandom([], 0)
      cleave({ level, enemies, bosses, random })

      const enemyHits = hitCounts(enemies).reduce((total, count) => total + count, 0)
      const bossHits = hitCounts(bosses).reduce((total, count) => total + count, 0)
      expect(enemyHits).toBeGreaterThan(0)
      expect(bossHits).toBe(enemyHits)
      expect(draws).toHaveLength(2 * enemyHits + bossHits)
      for (const boss of bosses) expect(boss.applyKnockback).not.toHaveBeenCalled()
    }
  )

  it.each(PUSH_CHANCE_BY_LEVEL)(
    "level %i: over 1,000 swings on the seeded combat stream about %d of the enemy hits are pushed",
    (level, chance) => {
      const SWINGS = 1000
      const targets = [createTargetStub(40, 0), createTargetStub(60, 10), createTargetStub(80, -10)]
      const { ctx } = buildContext({ level, enemies: targets, random: makeTestRng("combat") })
      const strategy = new MeleeCleave("sword")

      for (let swingIndex = 0; swingIndex < SWINGS; swingIndex++) strategy.execute(ctx)

      const hits = targets.reduce(
        (total, target) => total + target.applyDamage.mock.calls.length,
        0
      )
      const pushes = targets.reduce(
        (total, target) => total + (target.applyKnockback?.mock.calls.length ?? 0),
        0
      )
      expect(hits).toBe(SWINGS * targets.length)
      expect(Math.abs(pushes / hits - chance)).toBeLessThanOrEqual(0.03)
    }
  )

  // Revision 1 (research R18): the fists roll no push, so every push roll passing changes nothing
  it("the fists ignore the card: level 5 still hits only their own 90 degree arc at 70 px, with no slash and no push", () => {
    const ring = enemyRing().map((enemy) => {
      // Pull the ring inside the fists' range (70 px)
      enemy.sprite.x *= 0.75
      enemy.sprite.y *= 0.75
      return enemy
    })
    const { slashes } = cleave({ level: 5, weapon: "none", enemies: ring, random: alwaysPush })

    expect(hitCounts(ring)).toEqual(expectedRingHits([0, 1, 11]))
    for (const enemy of ring) expect(enemy.applyKnockback).not.toHaveBeenCalled()
    expect(slashes.play).not.toHaveBeenCalled()
  })

  it("FR-024: repeated Trinity Slash swings make no scene calls besides the slashes and reuse the kill lists", () => {
    const SWINGS = 200
    const ring = enemyRing()
    ring[0].applyDamage.mockReturnValue(true)
    const boss = makeBoss(-40, 20)
    boss.applyDamage.mockReturnValue(true)
    const { ctx, scene, slashes, hitSparks } = buildContext({
      level: 5,
      enemies: ring,
      bosses: [boss],
    })
    const strategy = new MeleeCleave("sword")
    const members = strategy as unknown as Record<string, unknown>
    const killedEnemies = members.killedEnemies
    const killedBosses = members.killedBosses
    const aim = members.aim
    expect(killedEnemies, "killedEnemies").toBeInstanceOf(Array)
    expect(killedBosses, "killedBosses").toBeInstanceOf(Array)
    expect(aim, "aim").toBeInstanceOf(Object)

    // Every mock under add, make, physics.add, time and tweens, plus texture creation
    const mocksOf = (group: object) =>
      Object.values(group).filter((member) => vi.isMockFunction(member))
    const sceneCalls = () =>
      [
        ...mocksOf(scene.add),
        ...mocksOf(scene.make),
        ...mocksOf(scene.physics.add),
        ...mocksOf(scene.time),
        ...mocksOf(scene.tweens),
        scene.textures.createCanvas,
      ].map((mock) => mock.mock.calls.length)
    const before = sceneCalls()

    for (let swingIndex = 0; swingIndex < SWINGS; swingIndex++) strategy.execute(ctx)

    expect(sceneCalls()).toEqual(before)
    expect(slashes.play).toHaveBeenCalledTimes(SWINGS * TRINITY_SLASHES)
    expect(hitSparks.play).toHaveBeenCalledTimes(SWINGS * (RING_SIZE + 1))
    // The kill lists are cleared every swing: one kill of each per swing, not a growing list
    expect(ctx.onEnemyKilled).toHaveBeenCalledTimes(SWINGS)
    expect(ctx.onBossKilled).toHaveBeenCalledTimes(SWINGS)
    expect(members.killedEnemies).toBe(killedEnemies)
    expect(members.killedBosses).toBe(killedBosses)
    // The hero writes its aim into the strategy's one aim object on every swing
    const aimWrites = vi.mocked(ctx.player.writeAimDirection).mock.calls
    expect(aimWrites).toHaveLength(SWINGS)
    for (const [out] of aimWrites) expect(out).toBe(aim)
    expect(members.aim).toBe(aim)
  })

  // Feature 040 Revision 2 (research R20): the real slash system of a Cleave run, with its ember and
  // shadow pools, so the swings show the inferno look and still create nothing.
  it("FR-024: 1,000 Trinity Slash swings with the real slash and splash pools create nothing", () => {
    const scene = createSceneStub()
    const slashes = new SwordSlashSystem(
      scene as unknown as Phaser.Scene,
      swordSlashPoolSizes("cleave")
    )
    const emberImages = scene.add.image.mock.calls.filter(
      (call) => call[2] === INFERNO_EMBER_TEXTURE_KEY
    )
    expect(emberImages).toHaveLength(swordSlashPoolSizes("cleave").embers)
    const hitSparks = new HitSparkSystem(scene as unknown as Phaser.Scene)
    const ring = enemyRing()
    const player = { ...createPlayerStub(), writeAimDirection: aimWriter({ x: 1, y: 0 }) }
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(ring) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...BASIC_ATTACK_CONFIG.sword },
      cardLevel: () => 5,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      slashes,
      hitSparks,
    }
    const strategy = new MeleeCleave("sword")
    const creationCalls = () =>
      [scene.add, scene.make, scene.textures, scene.tweens, scene.time]
        .flatMap((group) => Object.values(group))
        .filter((member) => vi.isMockFunction(member))
        .reduce((total, mock) => total + mock.mock.calls.length, 0)
    const before = creationCalls()

    for (let swingIndex = 0; swingIndex < 1000; swingIndex++) {
      strategy.execute(ctx)
      slashes.update(16)
      hitSparks.update(16)
    }

    for (const enemy of ring) expect(enemy.applyDamage).toHaveBeenCalledTimes(1000)
    expect(creationCalls()).toBe(before)
    // The swings did show embers (the inferno look was played, not skipped)
    const shownEmbers = scene.add.image.mock.results.filter(
      (result, index) =>
        scene.add.image.mock.calls[index][2] === INFERNO_EMBER_TEXTURE_KEY &&
        (result.value as { setVisible: ReturnType<typeof vi.fn> }).setVisible.mock.calls.some(
          ([visible]) => visible === true
        )
    )
    expect(shownEmbers.length).toBeGreaterThan(0)
  })
})
