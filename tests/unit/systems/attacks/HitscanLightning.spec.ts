import { describe, it, expect, vi } from "vitest"
import { HitscanLightning } from "@/game/systems/attacks/HitscanLightning"
import { LightningEffectSystem } from "@/game/systems/LightningEffectSystem"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
} from "tests/helpers/phaserStub"
import type { AttackContext, LightningEffects } from "@/game/systems/attacks/AttackStrategy"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../../helpers/runRandomFixture"
import type { Rng } from "@/data/rng"

// The stubs are not Enemy instances, so the strategy routes them as bosses.
// These tests assert applyDamage and onDamageDealt only, not kill routing.
const createTargetStub = (x: number, y: number) => ({
  ...createEnemyStub(x, y),
  applyDamage: vi.fn(() => false),
})

const stats: BasicAttackStats = {
  cooldownMs: 1000,
  damageMultiplier: 1,
  range: 500,
  count: 1,
  piercing: 0,
  arcDeg: 0,
  knockback: 0,
}

describe("HitscanLightning", () => {
  it("strikes the closer target first, not a farther boss", () => {
    const closeEnemy = createTargetStub(100, 0)
    const farBoss = createTargetStub(300, 0)
    const onDamageDealt = vi.fn()
    // feature 018: targeting reads the container, so it is set to the same point
    const player = {
      ...createPlayerStub(),
      container: { x: 0, y: 0 },
      getWorldPosition: vi.fn(() => ({ x: 0, y: 0 })),
    }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([closeEnemy]) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      bosses: { allBosses: [farBoss] },
      stats,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt,
    }

    new HitscanLightning().execute(ctx)

    expect(closeEnemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(farBoss.applyDamage).not.toHaveBeenCalled()
    expect(onDamageDealt.mock.calls[0][0]).toBe(100)
    expect(onDamageDealt.mock.calls[0][1]).toBe(0)
  })
})

// Feature 036 T015 (FR-017, R7): the staff reports whether it attacked.
describe("HitscanLightning execute return value (feature 036)", () => {
  const makeContext = (targets: ReturnType<typeof createTargetStub>[], random: Rng) => {
    const player = { ...createPlayerStub(), container: { x: 0, y: 0 } }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats,
      random,
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt: vi.fn(),
    }
    return { ctx, player }
  }

  it("returns false, with no random draw and no animation, when no target is in range", () => {
    const random = vi.fn(() => 0.5)
    const { ctx, player } = makeContext([createTargetStub(900, 0)], random)

    expect(new HitscanLightning().execute(ctx)).toBe(false)

    expect(random).not.toHaveBeenCalled()
    expect(player.playAttack).not.toHaveBeenCalled()
    expect(ctx.onDamageDealt).not.toHaveBeenCalled()
  })

  it("returns true after a bolt", () => {
    const { ctx, player } = makeContext([createTargetStub(100, 0)], makeTestRng("combat"))

    expect(new HitscanLightning().execute(ctx)).toBe(true)
    expect(player.playAttack).toHaveBeenCalledTimes(1)
  })
})

// Feature 018 T010 (contracts/lightning-effects.md "HitscanLightning"): the bolts are shown by the
// lightning effects; the attack itself creates no Graphics and no tweens, and its rules are
// unchanged.
describe("HitscanLightning visuals", () => {
  const makeLightning = (calls: string[] = []) => ({
    playBeam: vi.fn((..._args: unknown[]) => {
      calls.push("playBeam")
      return true
    }),
    playHalo: vi.fn((..._args: number[]) => {
      calls.push("playHalo")
      return true
    }),
  })

  const makeContext = (options: {
    targets: ReturnType<typeof createTargetStub>[]
    count?: number
    lightning?: LightningEffects
    heroAt?: { x: number; y: number }
    onDamageDealt?: AttackContext["onDamageDealt"]
  }) => {
    const scene = createSceneStub()
    const heroAt = options.heroAt ?? { x: 0, y: 0 }
    const player = {
      ...createPlayerStub(),
      container: { x: heroAt.x, y: heroAt.y },
      // Targeting must not read this any more
      getWorldPosition: vi.fn(() => ({ x: 9999, y: 9999 })),
    }
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(options.targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...stats, count: options.count ?? 1 },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt: options.onDamageDealt,
      lightning: options.lightning,
    }
    return { ctx, scene, player }
  }

  it("shows one beam from the hero to the target and one halo at the target", () => {
    const lightning = makeLightning()
    const target = createTargetStub(100, 40)
    const { ctx } = makeContext({ targets: [target], heroAt: { x: 10, y: 20 }, lightning })

    new HitscanLightning().execute(ctx)

    expect(lightning.playBeam).toHaveBeenCalledTimes(1)
    expect(lightning.playBeam).toHaveBeenCalledWith(10, 20, 100, 40, undefined)
    expect(lightning.playHalo).toHaveBeenCalledTimes(1)
    expect(lightning.playHalo).toHaveBeenCalledWith(100, 40)
  })

  it("chains: the second beam starts at the first target, and every target gets a halo", () => {
    const lightning = makeLightning()
    const first = createTargetStub(100, 0)
    const second = createTargetStub(150, 30)
    const { ctx } = makeContext({ targets: [first, second], count: 2, lightning })

    new HitscanLightning().execute(ctx)

    expect(lightning.playBeam.mock.calls).toEqual([
      [0, 0, 100, 0, undefined],
      [100, 0, 150, 30, undefined],
    ])
    expect(lightning.playHalo.mock.calls).toEqual([
      [100, 0],
      [150, 30],
    ])
  })

  it("never creates Graphics or tweens", () => {
    const first = createTargetStub(100, 0)
    const second = createTargetStub(150, 30)
    const { ctx, scene } = makeContext({
      targets: [first, second],
      count: 2,
      lightning: makeLightning(),
    })

    new HitscanLightning().execute(ctx)

    expect(scene.add.graphics).not.toHaveBeenCalled()
    expect(scene.tweens.add).not.toHaveBeenCalled()
    expect(scene.add.sprite).not.toHaveBeenCalled()
  })

  it("applies damage the same way when the effects skip their visuals", () => {
    const run = (lightning: LightningEffects | undefined) => {
      const first = createTargetStub(100, 0)
      // The first target dies, so the kill callbacks have something to compare
      first.applyDamage.mockReturnValue(true)
      const second = createTargetStub(150, 30)
      const onDamageDealt = vi.fn()
      const { ctx } = makeContext({
        targets: [first, second],
        count: 2,
        lightning,
        onDamageDealt,
      })
      new HitscanLightning().execute(ctx)
      return {
        first: first.applyDamage.mock.calls,
        second: second.applyDamage.mock.calls,
        dealt: onDamageDealt.mock.calls,
        killedBosses: (ctx.onBossKilled as ReturnType<typeof vi.fn>).mock.calls,
        killedEnemies: (ctx.onEnemyKilled as ReturnType<typeof vi.fn>).mock.calls,
        firstTarget: first,
      }
    }
    const refusing: LightningEffects = {
      playBeam: vi.fn(() => false),
      playHalo: vi.fn(() => false),
    }

    const withVisuals = run(makeLightning())
    const skipped = run(refusing)
    const without = run(undefined)

    expect(withVisuals.first).toHaveLength(1)
    expect(withVisuals.second).toHaveLength(1)
    // The kill callback ran once, with the first target
    expect(withVisuals.killedBosses).toHaveLength(1)
    expect(withVisuals.killedBosses[0][0]).toBe(withVisuals.firstTarget)
    for (const other of [skipped, without]) {
      expect(other.first).toEqual(withVisuals.first)
      expect(other.second).toEqual(withVisuals.second)
      expect(other.dealt).toEqual(withVisuals.dealt)
      expect(other.killedBosses).toHaveLength(1)
      expect(other.killedBosses[0][0]).toBe(other.firstTarget)
      expect(other.killedEnemies).toEqual(withVisuals.killedEnemies)
    }
  })

  it("does not throw without lightning effects", () => {
    const { ctx } = makeContext({ targets: [createTargetStub(100, 0)] })

    expect(() => new HitscanLightning().execute(ctx)).not.toThrow()
  })

  it("targets from the container position, not from getWorldPosition", () => {
    const lightning = makeLightning()
    const nearHero = createTargetStub(510, 0)
    const farFromHero = createTargetStub(100, 0)
    const { ctx, player } = makeContext({
      targets: [farFromHero, nearHero],
      heroAt: { x: 500, y: 0 },
      lightning,
    })

    new HitscanLightning().execute(ctx)

    expect(nearHero.applyDamage).toHaveBeenCalledTimes(1)
    expect(farFromHero.applyDamage).not.toHaveBeenCalled()
    expect(player.getWorldPosition).not.toHaveBeenCalled()
  })

  it("calls damage, damage numbers, beam and halo in that order for each bolt", () => {
    const calls: string[] = []
    const lightning = makeLightning(calls)
    const first = createTargetStub(100, 0)
    first.applyDamage.mockImplementation(() => {
      calls.push("applyDamage")
      return false
    })
    const onDamageDealt = vi.fn(() => {
      calls.push("onDamageDealt")
    })
    const { ctx } = makeContext({ targets: [first], lightning, onDamageDealt })

    new HitscanLightning().execute(ctx)

    expect(calls).toEqual(["applyDamage", "onDamageDealt", "playBeam", "playHalo"])
  })
})

// Feature 018 T010 follow-up: the per-attack state is reused between calls (no allocation), so a
// second attack on the same strategy must start clean.
describe("HitscanLightning reused state", () => {
  it("clears the hit set and the kill lists between attacks on the same instance", () => {
    const first = createTargetStub(100, 0)
    const second = createTargetStub(150, 30)
    // Dies on the first attack only
    first.applyDamage.mockReturnValueOnce(true)
    const onBossKilled = vi.fn()
    const lightning = { playBeam: vi.fn(() => true), playHalo: vi.fn(() => true) }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: createPlayerStub() as unknown as Player,
      enemies: createEnemyPoolStub([first, second]) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...stats, count: 2 },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled,
      lightning,
    }
    const strategy = new HitscanLightning()

    strategy.execute(ctx)
    strategy.execute(ctx)

    // The kill is reported once in total: the kill list was emptied before the second attack
    expect(onBossKilled).toHaveBeenCalledTimes(1)
    expect(onBossKilled).toHaveBeenCalledWith(first)
    // The two-bolt chain of the second attack hit the first attack's targets again: the hit set
    // was emptied, so the second target is not excluded as already hit
    expect(first.applyDamage).toHaveBeenCalledTimes(2)
    expect(second.applyDamage).toHaveBeenCalledTimes(2)
    expect(lightning.playBeam).toHaveBeenCalledTimes(4)
  })
})

// Feature 018 T014 (spec FR-007, FR-009): the first beam leaves from the staff's crystal; targeting
// and range still use the hero's position, and chain hops start at the previous target.
describe("HitscanLightning beam start point", () => {
  const lightning = () => ({
    playBeam: vi.fn((..._args: unknown[]) => true),
    playHalo: vi.fn((..._args: number[]) => true),
  })

  const buildContext = (options: {
    targets: ReturnType<typeof createTargetStub>[]
    count?: number
    heroAt?: { x: number; y: number }
    beamStart: { x: number; y: number } | null
    effects: ReturnType<typeof lightning> | undefined
  }) => {
    const heroAt = options.heroAt ?? { x: 0, y: 0 }
    const player = {
      ...createPlayerStub(),
      container: { x: heroAt.x, y: heroAt.y },
      writeBeamStart: vi.fn((out: { x: number; y: number }) => {
        if (options.beamStart === null) return false
        out.x = options.beamStart.x
        out.y = options.beamStart.y
        return true
      }),
    }
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(options.targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...stats, count: options.count ?? 1 },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      lightning: options.effects,
    }
    return { ctx, player }
  }

  it("starts the first beam at the player's beam start point", () => {
    const effects = lightning()
    const { ctx, player } = buildContext({
      targets: [createTargetStub(100, 0)],
      heroAt: { x: 10, y: 20 },
      beamStart: { x: 5, y: -30 },
      effects,
    })

    new HitscanLightning().execute(ctx)

    expect(effects.playBeam).toHaveBeenCalledTimes(1)
    expect(effects.playBeam).toHaveBeenCalledWith(5, -30, 100, 0, player)
  })

  it("still targets from the hero position, not from the beam start", () => {
    const effects = lightning()
    // The tip is at x 400: the target at 380 is nearer the tip but 380 px from the hero; the
    // target at -100 is the nearest to the hero
    const nearHero = createTargetStub(-100, 0)
    const nearTip = createTargetStub(380, 0)
    const { ctx, player } = buildContext({
      targets: [nearTip, nearHero],
      beamStart: { x: 400, y: 0 },
      effects,
    })

    new HitscanLightning().execute(ctx)

    expect(nearHero.applyDamage).toHaveBeenCalledTimes(1)
    expect(nearTip.applyDamage).not.toHaveBeenCalled()
    expect(effects.playBeam).toHaveBeenCalledWith(400, 0, -100, 0, player)
  })

  it("starts chain hops at the previous target, not at the beam start", () => {
    const effects = lightning()
    const { ctx, player } = buildContext({
      targets: [createTargetStub(100, 0), createTargetStub(150, 30)],
      count: 2,
      beamStart: { x: 5, y: -30 },
      effects,
    })

    new HitscanLightning().execute(ctx)

    expect(effects.playBeam.mock.calls).toEqual([
      [5, -30, 100, 0, player],
      [100, 0, 150, 30, undefined],
    ])
  })

  it("starts the first beam at the hero position when there is no beam start", () => {
    const effects = lightning()
    const { ctx, player } = buildContext({
      targets: [createTargetStub(100, 0)],
      heroAt: { x: 10, y: 20 },
      beamStart: null,
      effects,
    })

    new HitscanLightning().execute(ctx)

    expect(player.writeBeamStart).toHaveBeenCalledTimes(1)
    expect(effects.playBeam).toHaveBeenCalledWith(10, 20, 100, 0, undefined)
  })

  // Feature 018 T020 (user note 1): only the first beam follows the staff, and only when the
  // crystal position was found.
  it("anchors only the first beam to the player", () => {
    const effects = lightning()
    const { ctx, player } = buildContext({
      targets: [createTargetStub(100, 0), createTargetStub(150, 30), createTargetStub(200, 40)],
      count: 3,
      beamStart: { x: 5, y: -30 },
      effects,
    })

    new HitscanLightning().execute(ctx)

    const anchors = effects.playBeam.mock.calls.map((call) => call[4])
    expect(anchors).toEqual([player, undefined, undefined])
  })

  it("does not anchor a beam that starts at the hero position", () => {
    const effects = lightning()
    const { ctx } = buildContext({
      targets: [createTargetStub(100, 0)],
      beamStart: null,
      effects,
    })

    new HitscanLightning().execute(ctx)

    expect(effects.playBeam.mock.calls[0][4]).toBeUndefined()
  })

  it("does not ask for the beam start without lightning effects", () => {
    const { ctx, player } = buildContext({
      targets: [createTargetStub(100, 0)],
      beamStart: { x: 5, y: -30 },
      effects: undefined,
    })

    new HitscanLightning().execute(ctx)

    expect(player.writeBeamStart).not.toHaveBeenCalled()
  })
})

// Feature 018 T015 (spec FR-013, SC-004): the whole attack path allocates nothing once the effect
// system is built. A real LightningEffectSystem runs on the scene stub; any later call that creates
// a game object, a texture or a tween shows up in the spied factories.
describe("HitscanLightning allocation guard", () => {
  const ATTACKS = 1000
  const FRAME_MS = 16

  // Every factory that creates a game object, a texture or a tween (queries are not creation)
  const creationCounts = (scene: ReturnType<typeof createSceneStub>): number[] => {
    const counts: number[] = []
    for (const factory of [scene.add, scene.make]) {
      for (const create of Object.values(factory)) {
        counts.push((create as ReturnType<typeof vi.fn>).mock.calls.length)
      }
    }
    counts.push(scene.tweens.add.mock.calls.length)
    for (const [name, member] of Object.entries(scene.textures)) {
      // exists and getFrame only read; anything else on the manager would create a texture
      if (name === "exists" || name === "getFrame") continue
      counts.push((member as ReturnType<typeof vi.fn>).mock.calls.length)
    }
    return counts
  }

  it("creates no objects, textures or tweens in 1,000 attacks and keeps its working collections", () => {
    const scene = createSceneStub()
    const effects = new LightningEffectSystem(scene as unknown as Phaser.Scene)
    // Right after construction, before any attack: a visual made lazily on the first attack counts
    const countsBefore = creationCounts(scene)
    const playBeam = vi.spyOn(effects, "playBeam")
    const first = createTargetStub(100, 0)
    const second = createTargetStub(150, 30)
    const player = {
      ...createPlayerStub(),
      container: { x: 0, y: 0 },
      writeBeamStart: vi.fn((out: { x: number; y: number }) => {
        out.x = 5
        out.y = -30
        return true
      }),
    }
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub([first, second]) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...stats, count: 2 },
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt: vi.fn(),
      lightning: effects,
    }
    const strategy = new HitscanLightning()

    type Members = Record<string, unknown>
    const strategyMembers = strategy as unknown as Members
    const effectMembers = effects as unknown as { beams: object[]; halos: object[] } & Members
    const collectionNames = ["hitSet", "killedEnemies", "killedBosses", "heroPosition", "beamStart"]
    const collectionsBefore = collectionNames.map((name) => strategyMembers[name])
    const beamsArray = effectMembers.beams
    const halosArray = effectMembers.halos
    // A renamed field would read as undefined on both sides, so it must be found first
    collectionNames.forEach((name, index) => {
      expect(collectionsBefore[index], name).toBeDefined()
    })
    expect(beamsArray, "beams").toBeDefined()
    expect(halosArray, "halos").toBeDefined()
    const beamEntries = new Set(beamsArray)
    const haloEntries = new Set(halosArray)

    for (let attack = 0; attack < ATTACKS; attack++) {
      strategy.execute(ctx)
      effects.update(FRAME_MS)
    }

    expect(creationCounts(scene)).toEqual(countsBefore)
    // The path really ran: beams were played (and the full pool refused the rest)
    expect(playBeam.mock.results.some((result) => result.value === true)).toBe(true)
    expect(first.applyDamage).toHaveBeenCalledTimes(ATTACKS)
    // The same collection objects, and the pools hold the same entries (only reordered)
    collectionNames.forEach((name, index) => {
      expect(strategyMembers[name], name).toBe(collectionsBefore[index])
    })
    expect(effectMembers.beams).toBe(beamsArray)
    expect(effectMembers.halos).toBe(halosArray)
    expect(beamsArray).toHaveLength(beamEntries.size)
    expect(haloEntries.size).toBe(halosArray.length)
    for (const entry of beamsArray) expect(beamEntries.has(entry)).toBe(true)
    for (const entry of halosArray) expect(haloEntries.has(entry)).toBe(true)
  })
})

// Feature 036 T008 (FR-011, FR-025, SC-004): one crit roll per bolt, at the capped chance.
describe("HitscanLightning crit rolls (feature 036)", () => {
  const BASE_ATK = 10
  const CRIT_DMG = 3
  const normalDamage = BASE_ATK
  const critDamage = BASE_ATK * CRIT_DMG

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

  const buildContext = (
    random: Rng,
    targets: ReturnType<typeof createTargetStub>[],
    count: number
  ) => {
    const player = {
      // critChance is high on purpose: only the capped roll chance may decide a crit
      ...createPlayerStub({ atk: BASE_ATK, critChance: 1, critDmg: CRIT_DMG, critRollChance: 0.5 }),
      container: { x: 0, y: 0 },
    }
    const onDamageDealt = vi.fn()
    const ctx: AttackContext = {
      scene: createSceneStub() as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(targets) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats: { ...stats, count },
      random,
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt,
    }
    return { ctx, onDamageDealt }
  }

  const strike = (random: Rng, targets: ReturnType<typeof createTargetStub>[], count = 1) => {
    const { ctx, onDamageDealt } = buildContext(random, targets, count)
    new HitscanLightning().execute(ctx)
    return { onDamageDealt }
  }

  it("a one-target attack crits at a draw of 0.49 and not at 0.51", () => {
    const hit = strike(scriptedRandom([0.49]).random, [createTargetStub(100, 0)])
    const miss = strike(scriptedRandom([0.51]).random, [createTargetStub(100, 0)])

    expect(hit.onDamageDealt).toHaveBeenCalledWith(100, 0, critDamage, true)
    expect(miss.onDamageDealt).toHaveBeenCalledWith(100, 0, normalDamage, false)
  })

  it("a chain of three bolts draws three times and each bolt follows its own draw", () => {
    const targets = [createTargetStub(100, 0), createTargetStub(150, 0), createTargetStub(200, 0)]
    const { random, draws } = scriptedRandom([0.1, 0.9, 0.1])

    const { onDamageDealt } = strike(random, targets, 3)

    expect(draws).toHaveLength(3)
    expect(onDamageDealt.mock.calls).toEqual([
      [100, 0, critDamage, true],
      [150, 0, normalDamage, false],
      [200, 0, critDamage, true],
    ])
    expect(targets[1].applyDamage).toHaveBeenCalledWith(normalDamage)
  })

  it("draws nothing when no target is in range", () => {
    const { random, draws } = scriptedRandom([0.1])

    const { onDamageDealt } = strike(random, [createTargetStub(5000, 0)])

    expect(draws).toHaveLength(0)
    expect(onDamageDealt).not.toHaveBeenCalled()
  })

  it("SC-004: 10,000 one-target attacks crit half the time within 1.5 points", () => {
    // One context and one strategy for all attacks; the target stays alive and in range
    const strategy = new HitscanLightning()
    const { ctx, onDamageDealt } = buildContext(makeTestRng("combat"), [createTargetStub(100, 0)], 1)
    for (let attackIndex = 0; attackIndex < 10000; attackIndex++) strategy.execute(ctx)
    expect(onDamageDealt).toHaveBeenCalledTimes(10000)
    const crits = onDamageDealt.mock.calls.filter((call) => call[3] === true).length

    expect(Math.abs(crits / 10000 - 0.5)).toBeLessThanOrEqual(0.015)
  })
})
