import { describe, it, expect, vi } from "vitest"
import { HitscanLightning } from "@/game/systems/attacks/HitscanLightning"
import { LightningEffectSystem } from "@/game/systems/LightningEffectSystem"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  PHONE_VIEW_AT_ORIGIN,
  setStubWorldView,
  WIDE_STUB_VIEW,
} from "tests/helpers/phaserStub"
import type { AttackContext, LightningEffects } from "@/game/systems/attacks/AttackStrategy"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { makeTestRng } from "../../../helpers/runRandomFixture"
import type { Rng } from "@/data/rng"
import { STAFF_SHAPES } from "@/data/basicAttackCards.config"

// Feature 040 T009: the chain length comes from the card level (`STAFF_SHAPES`), not from
// `stats.count` any more, so the chain tests below set `cardLevel` (level 2 = 2 hits, level 3 = 3
// hits) where they used to set `count`.
// Feature 040 Revision 1 (research R16): beams and halos pass the row's look as their last argument
// instead of a tint, explicitly "plain" below level 5, so the exact-argument checks end with
// "plain" where they used to end with an `undefined` tint.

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
      cardLevel: () => 1,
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
      cardLevel: () => 1,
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
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(ctx.scene, WIDE_STUB_VIEW)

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
    playHalo: vi.fn((..._args: unknown[]) => {
      calls.push("playHalo")
      return true
    }),
  })

  const makeContext = (options: {
    targets: ReturnType<typeof createTargetStub>[]
    level?: number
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
      stats,
      cardLevel: () => options.level ?? 1,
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
    expect(lightning.playBeam).toHaveBeenCalledWith(10, 20, 100, 40, undefined, "plain")
    expect(lightning.playHalo).toHaveBeenCalledTimes(1)
    expect(lightning.playHalo).toHaveBeenCalledWith(100, 40, "plain")
  })

  it("chains: the second beam starts at the first target, and every target gets a halo", () => {
    const lightning = makeLightning()
    const first = createTargetStub(100, 0)
    const second = createTargetStub(150, 30)
    const { ctx } = makeContext({ targets: [first, second], level: 2, lightning })

    new HitscanLightning().execute(ctx)

    expect(lightning.playBeam.mock.calls).toEqual([
      [0, 0, 100, 0, undefined, "plain"],
      [100, 0, 150, 30, undefined, "plain"],
    ])
    expect(lightning.playHalo.mock.calls).toEqual([
      [100, 0, "plain"],
      [150, 30, "plain"],
    ])
  })

  it("never creates Graphics or tweens", () => {
    const first = createTargetStub(100, 0)
    const second = createTargetStub(150, 30)
    const { ctx, scene } = makeContext({
      targets: [first, second],
      level: 2,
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
        level: 2,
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
    // Feature 043, research R7: targets are chosen only inside the visible view, and the camera
    // follows the hero, so the stub view (800 x 600) is centred on the hero here, not the origin
    setStubWorldView(ctx.scene, { left: 100, top: -300, right: 900, bottom: 300 })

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
      stats,
      cardLevel: () => 2,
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
    playHalo: vi.fn((..._args: unknown[]) => true),
  })

  const buildContext = (options: {
    targets: ReturnType<typeof createTargetStub>[]
    level?: number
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
      stats,
      cardLevel: () => options.level ?? 1,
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
    expect(effects.playBeam).toHaveBeenCalledWith(5, -30, 100, 0, player, "plain")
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
    expect(effects.playBeam).toHaveBeenCalledWith(400, 0, -100, 0, player, "plain")
  })

  it("starts chain hops at the previous target, not at the beam start", () => {
    const effects = lightning()
    const { ctx, player } = buildContext({
      targets: [createTargetStub(100, 0), createTargetStub(150, 30)],
      level: 2,
      beamStart: { x: 5, y: -30 },
      effects,
    })

    new HitscanLightning().execute(ctx)

    expect(effects.playBeam.mock.calls).toEqual([
      [5, -30, 100, 0, player, "plain"],
      [100, 0, 150, 30, undefined, "plain"],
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
    expect(effects.playBeam).toHaveBeenCalledWith(10, 20, 100, 0, undefined, "plain")
  })

  // Feature 018 T020 (user note 1): only the first beam follows the staff, and only when the
  // crystal position was found.
  it("anchors only the first beam to the player", () => {
    const effects = lightning()
    const { ctx, player } = buildContext({
      targets: [createTargetStub(100, 0), createTargetStub(150, 30), createTargetStub(200, 40)],
      level: 3,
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
      stats,
      cardLevel: () => 2,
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
    // Feature 040: plus the one-place array the next bolt's start target is written into
    const collectionNames = [
      "hitSet",
      "boltStartTargets",
      "killedEnemies",
      "killedBosses",
      "heroPosition",
      "beamStart",
    ]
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
    level: number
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
      stats,
      cardLevel: () => level,
      random,
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt,
    }
    return { ctx, onDamageDealt }
  }

  const strike = (random: Rng, targets: ReturnType<typeof createTargetStub>[], level = 1) => {
    const { ctx, onDamageDealt } = buildContext(random, targets, level)
    new HitscanLightning().execute(ctx)
    return { onDamageDealt }
  }

  it("a one-target attack crits at a draw of 0.49 and not at 0.51", () => {
    const hit = strike(scriptedRandom([0.49]).random, [createTargetStub(100, 0)])
    const miss = strike(scriptedRandom([0.51]).random, [createTargetStub(100, 0)])

    expect(hit.onDamageDealt).toHaveBeenCalledWith(100, 0, critDamage, true)
    expect(miss.onDamageDealt).toHaveBeenCalledWith(100, 0, normalDamage, false)
  })

  it("a chain of three hits draws three times and each hit follows its own draw", () => {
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

  // Feature 040 (contract "Attack behaviour", Mage): a crit roll per hit, across every bolt.
  it("a level-4 cast of two bolts draws once per hit, the second bolt included", () => {
    const targets = [
      createTargetStub(100, 0),
      createTargetStub(120, 0),
      createTargetStub(140, 0),
      createTargetStub(-100, 0),
      createTargetStub(-120, 0),
      createTargetStub(-140, 0),
    ]
    const { random, draws } = scriptedRandom([0.9, 0.9, 0.9, 0.1, 0.9, 0.1])

    const { onDamageDealt } = strike(random, targets, 4)

    expect(draws).toHaveLength(6)
    expect(onDamageDealt.mock.calls.map((call) => call[3])).toEqual([
      false,
      false,
      false,
      true,
      false,
      true,
    ])
    expect(targets[3].applyDamage).toHaveBeenCalledWith(critDamage)
  })

  it("draws nothing when no target is in range", () => {
    const { random, draws } = scriptedRandom([0.1])

    const { ctx, onDamageDealt } = buildContext(random, [createTargetStub(5000, 0)], 1)
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(ctx.scene, WIDE_STUB_VIEW)
    new HitscanLightning().execute(ctx)

    expect(draws).toHaveLength(0)
    expect(onDamageDealt).not.toHaveBeenCalled()
  })

  it("SC-004: 10,000 one-target attacks crit half the time within 1.5 points", () => {
    // One context and one strategy for all attacks; the target stays alive and in range
    const strategy = new HitscanLightning()
    const { ctx, onDamageDealt } = buildContext(
      makeTestRng("combat"),
      [createTargetStub(100, 0)],
      1
    )
    for (let attackIndex = 0; attackIndex < 10000; attackIndex++) strategy.execute(ctx)
    expect(onDamageDealt).toHaveBeenCalledTimes(10000)
    const crits = onDamageDealt.mock.calls.filter((call) => call[3] === true).length

    expect(Math.abs(crits / 10000 - 0.5)).toBeLessThanOrEqual(0.015)
  })
})

// Feature 040 T009 (spec FR-010 to FR-012, FR-024; contract "Attack behaviour", Mage; research R8):
// the card level picks a row of STAFF_SHAPES: bolts per cast and hits per bolt, one hit set for
// the whole cast, bounces to enemies only, extra bolts start at the nearest un-hit enemy or boss,
// and Void Storm's beams and halos are purple.
describe("HitscanLightning Chain Lightning levels (feature 040)", () => {
  type TargetStub = ReturnType<typeof createTargetStub>

  const stubLightning = () => ({
    playBeam: vi.fn((..._args: unknown[]) => true),
    playHalo: vi.fn((..._args: unknown[]) => true),
  })

  const buildContext = (options: {
    level: number
    enemies: TargetStub[]
    bosses?: TargetStub[]
    lightning?: LightningEffects
    beamStart?: { x: number; y: number }
  }) => {
    const scene = createSceneStub()
    const player = {
      ...createPlayerStub(),
      container: { x: 0, y: 0 },
      writeBeamStart: vi.fn((out: { x: number; y: number }) => {
        if (!options.beamStart) return false
        out.x = options.beamStart.x
        out.y = options.beamStart.y
        return true
      }),
    }
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(options.enemies) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      bosses: options.bosses ? { allBosses: options.bosses } : undefined,
      stats,
      cardLevel: () => options.level,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt: vi.fn(),
      lightning: options.lightning,
    }
    return { ctx, scene, player }
  }

  // A dense crowd: 6 × 5 enemies 20 px apart, all in range (500) and every one within the bounce
  // reach (0.7 × 500) of the others.
  const denseCrowd = (): TargetStub[] => {
    const crowd: TargetStub[] = []
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column < 6; column++) {
        crowd.push(createTargetStub(80 + column * 20, -40 + row * 20))
      }
    }
    return crowd
  }

  const hitsPerTarget = (targets: TargetStub[]): number[] =>
    targets.map((target) => target.applyDamage.mock.calls.length)

  const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)

  it("the shape rows give 1, 2, 3, 6 and 12 hits", () => {
    expect(STAFF_SHAPES.map((shape) => shape.bolts * shape.hitsPerBolt)).toEqual([1, 2, 3, 6, 12])
  })

  it.each([
    [1, 1],
    [2, 2],
    [3, 3],
    [4, 6],
    [5, 12],
  ])("level %i hits %i enemies of a dense crowd, none twice", (level, expectedHits) => {
    const crowd = denseCrowd()
    const { ctx } = buildContext({ level, enemies: crowd, lightning: stubLightning() })

    expect(new HitscanLightning().execute(ctx)).toBe(true)

    const hits = hitsPerTarget(crowd)
    expect(sum(hits)).toBe(expectedHits)
    expect(Math.max(...hits)).toBe(1)
    expect(ctx.onDamageDealt).toHaveBeenCalledTimes(expectedHits)
  })

  it("plays the attack animation once per cast, whatever the level", () => {
    const { ctx, player } = buildContext({ level: 5, enemies: denseCrowd() })

    new HitscanLightning().execute(ctx)

    expect(player.playAttack).toHaveBeenCalledTimes(1)
  })

  it("with 4 enemies at level 4, hits each of them once (4 hits) and stops", () => {
    const enemies = [
      createTargetStub(100, 0),
      createTargetStub(130, 0),
      createTargetStub(-100, 0),
      createTargetStub(-130, 0),
    ]
    const lightning = stubLightning()
    const { ctx } = buildContext({ level: 4, enemies, lightning })

    new HitscanLightning().execute(ctx)

    expect(hitsPerTarget(enemies)).toEqual([1, 1, 1, 1])
    expect(lightning.playBeam).toHaveBeenCalledTimes(4)
    expect(lightning.playHalo).toHaveBeenCalledTimes(4)
  })

  it("bounces from the last enemy hit to the nearest one not yet hit, within 70% of the range", () => {
    // 0.7 × 500 = 350: the enemy 340 px past the first is reached, the one 360 px past the second
    // is not (the bounce reach is strict, as today)
    const first = createTargetStub(100, 0)
    const second = createTargetStub(440, 0)
    const tooFar = createTargetStub(440, 360)
    const { ctx } = buildContext({ level: 3, enemies: [first, second, tooFar] })
    // Feature 043, research R7: targets are chosen only inside the visible view, so a desktop view
    // (1920 x 1080) holds all three and the bounce reach alone decides, as the test intends
    setStubWorldView(ctx.scene, { left: -960, top: -540, right: 960, bottom: 540 })

    new HitscanLightning().execute(ctx)

    expect(hitsPerTarget([first, second, tooFar])).toEqual([1, 1, 0])
  })

  it("a boss as the first target is hit, then the bolt bounces on to enemies", () => {
    const boss = createTargetStub(50, 0)
    const enemies = [createTargetStub(100, 0), createTargetStub(150, 0)]
    const { ctx } = buildContext({ level: 3, enemies, bosses: [boss] })

    new HitscanLightning().execute(ctx)

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(hitsPerTarget(enemies)).toEqual([1, 1])
  })

  it("never bounces to a boss, even the nearest one", () => {
    const nearEnemy = createTargetStub(50, 0)
    const boss = createTargetStub(80, 0)
    const farEnemy = createTargetStub(250, 0)
    const { ctx } = buildContext({ level: 5, enemies: [nearEnemy, farEnemy], bosses: [boss] })

    new HitscanLightning().execute(ctx)

    // Bolt 0 hits the near enemy and bounces past the boss to the far one; bolt 1 then starts at
    // the boss (the only un-hit target in range), and bolt 2 finds nothing
    expect(nearEnemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(farEnemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(ctx.onDamageDealt).toHaveBeenCalledTimes(3)
  })

  it("starts an extra bolt at the nearest un-hit enemy or boss in range, measured from the hero", () => {
    // Bolt 0: 50 → 60 → 70. Bolt 1: the boss (300 px) is nearer the hero than the enemy at -450;
    // nothing is within bounce reach of the boss, so bolt 1 ends there
    const close = [createTargetStub(50, 0), createTargetStub(60, 0), createTargetStub(70, 0)]
    const boss = createTargetStub(300, 0)
    const farEnemy = createTargetStub(-450, 0)
    const { ctx } = buildContext({ level: 4, enemies: [...close, farEnemy], bosses: [boss] })
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the enemy at -450 and the distance from the hero alone decides, as intended
    setStubWorldView(ctx.scene, WIDE_STUB_VIEW)

    new HitscanLightning().execute(ctx)

    expect(hitsPerTarget(close)).toEqual([1, 1, 1])
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(farEnemy.applyDamage).not.toHaveBeenCalled()
  })

  it("ends the cast when no un-hit target is left in range for the next bolt", () => {
    const inRange = createTargetStub(100, 0)
    const outOfRange = createTargetStub(900, 0)
    const lightning = stubLightning()
    const { ctx } = buildContext({ level: 5, enemies: [inRange, outOfRange], lightning })
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(ctx.scene, WIDE_STUB_VIEW)

    expect(new HitscanLightning().execute(ctx)).toBe(true)

    expect(inRange.applyDamage).toHaveBeenCalledTimes(1)
    expect(outOfRange.applyDamage).not.toHaveBeenCalled()
    expect(lightning.playBeam).toHaveBeenCalledTimes(1)
  })

  it("returns false with nothing in range at level 5 (feature 036)", () => {
    const { ctx, player } = buildContext({
      level: 5,
      enemies: [createTargetStub(900, 0)],
      bosses: [createTargetStub(0, 800)],
    })
    // Feature 043, research R7: targets are chosen only inside the visible view, so the stub view is
    // widened to hold the target and the range alone decides, as the test intends
    setStubWorldView(ctx.scene, WIDE_STUB_VIEW)

    expect(new HitscanLightning().execute(ctx)).toBe(false)
    expect(player.playAttack).not.toHaveBeenCalled()
  })

  // Feature 040 Revision 1 (FR-011a, research R15): every bolt's first beam follows the staff, not
  // only bolt 0's (the second bolt looked detached when the Mage moved), so bolt 1's first beam now
  // gets the player as its anchor too.
  it("starts every bolt's first beam at the staff crystal, and every one follows it", () => {
    const enemies = [
      createTargetStub(100, 0),
      createTargetStub(120, 0),
      createTargetStub(140, 0),
      createTargetStub(-100, 0),
      createTargetStub(-120, 0),
      createTargetStub(-140, 0),
    ]
    const lightning = stubLightning()
    const { ctx, player } = buildContext({
      level: 4,
      enemies,
      lightning,
      beamStart: { x: 5, y: -30 },
    })

    new HitscanLightning().execute(ctx)

    expect(lightning.playBeam.mock.calls).toEqual([
      [5, -30, 100, 0, player, "plain"],
      [100, 0, 120, 0, undefined, "plain"],
      [120, 0, 140, 0, undefined, "plain"],
      [5, -30, -100, 0, player, "plain"],
      [-100, 0, -120, 0, undefined, "plain"],
      [-120, 0, -140, 0, undefined, "plain"],
    ])
    // The crystal is looked up once per cast
    expect(player.writeBeamStart).toHaveBeenCalledTimes(1)
  })

  // Feature 040 Revision 1 (FR-011a, research R15): in a dense crowd every bolt completes its hits,
  // so the beams come in runs of `hitsPerBolt`: the first of each run is anchored, the hops are not.
  it.each([
    [4, 2, 3],
    [5, 3, 4],
  ])(
    "level %i: the first beam of each of the %i bolts gets the staff anchor, its %i - 1 hops do not",
    (level, bolts, hitsPerBolt) => {
      const lightning = stubLightning()
      const { ctx, player } = buildContext({
        level,
        enemies: denseCrowd(),
        lightning,
        beamStart: { x: 5, y: -30 },
      })

      new HitscanLightning().execute(ctx)

      const expectedAnchors: unknown[] = []
      for (let bolt = 0; bolt < bolts; bolt++) {
        for (let hit = 0; hit < hitsPerBolt; hit++) {
          expectedAnchors.push(hit === 0 ? player : undefined)
        }
      }
      const calls = lightning.playBeam.mock.calls
      expect(calls.map((call) => call[4])).toEqual(expectedAnchors)
      // Each anchored beam starts at the crystal; each hop starts at the previous target
      for (let index = 0; index < calls.length; index++) {
        const startsAtCrystal = calls[index][0] === 5 && calls[index][1] === -30
        expect(startsAtCrystal, `beam ${index}`).toBe(index % hitsPerBolt === 0)
      }
    }
  )

  it("level 5 without a crystal point anchors no beam", () => {
    const lightning = stubLightning()
    const { ctx } = buildContext({ level: 5, enemies: denseCrowd(), lightning })

    new HitscanLightning().execute(ctx)

    expect(lightning.playBeam).toHaveBeenCalledTimes(12)
    for (const call of lightning.playBeam.mock.calls) expect(call[4]).toBeUndefined()
  })

  it("starts every bolt at the hero when the staff has no crystal point", () => {
    const enemies = [createTargetStub(100, 0), createTargetStub(-100, 0)]
    const lightning = stubLightning()
    const { ctx } = buildContext({ level: 4, enemies, lightning })

    new HitscanLightning().execute(ctx)

    // Bounce reach 350 covers the 200 px between them, so bolt 0 takes both and bolt 1 has none
    expect(lightning.playBeam.mock.calls).toEqual([
      [0, 0, 100, 0, undefined, "plain"],
      [100, 0, -100, 0, undefined, "plain"],
    ])
  })

  // Feature 040 Revision 1 (research R16): every cast passes its row's look explicitly; levels 1-4
  // were checked for an undefined tint before.
  it.each([1, 2, 3, 4])("level %i passes the plain look to every beam and halo", (level) => {
    const lightning = stubLightning()
    const { ctx } = buildContext({ level, enemies: denseCrowd(), lightning })

    new HitscanLightning().execute(ctx)

    expect(lightning.playBeam.mock.calls.length).toBeGreaterThan(0)
    for (const call of lightning.playBeam.mock.calls) {
      expect(call).toHaveLength(6)
      expect(call[5]).toBe("plain")
    }
    for (const call of lightning.playHalo.mock.calls) {
      expect(call).toHaveLength(3)
      expect(call[2]).toBe("plain")
    }
  })

  // Feature 040 Revision 1 (FR-012a, research R16): Void Storm passes the "void" look (the dark void
  // frames, halos and shadows) instead of the purple tint.
  it("Void Storm (level 5) passes the void look to all 12 beams and 12 halos", () => {
    const lightning = stubLightning()
    const { ctx } = buildContext({ level: 5, enemies: denseCrowd(), lightning })

    new HitscanLightning().execute(ctx)

    expect(lightning.playBeam).toHaveBeenCalledTimes(12)
    expect(lightning.playHalo).toHaveBeenCalledTimes(12)
    for (const call of lightning.playBeam.mock.calls) expect(call[5]).toBe("void")
    for (const call of lightning.playHalo.mock.calls) expect(call[2]).toBe("void")
  })

  it("Void Storm passes the void look on an anchored first beam too", () => {
    const lightning = stubLightning()
    const { ctx, player } = buildContext({
      level: 5,
      enemies: denseCrowd(),
      lightning,
      beamStart: { x: 5, y: -30 },
    })

    new HitscanLightning().execute(ctx)

    const anchored = lightning.playBeam.mock.calls.filter((call) => call[4] === player)
    expect(anchored).toHaveLength(3)
    for (const call of anchored) expect(call[5]).toBe("void")
  })

  it("follows the card level read at each cast", () => {
    let level = 1
    const crowd = denseCrowd()
    const { ctx } = buildContext({ level: 1, enemies: crowd })
    const levelledCtx: AttackContext = { ...ctx, cardLevel: () => level }
    const strategy = new HitscanLightning()

    strategy.execute(levelledCtx)
    level = 3
    strategy.execute(levelledCtx)

    expect(sum(hitsPerTarget(crowd))).toBe(1 + 3)
  })

  it("FR-024: repeated level-5 casts make no scene calls and reuse the working array and hit set", () => {
    const CASTS = 200
    const crowd = denseCrowd()
    const lightning = stubLightning()
    const { ctx, scene } = buildContext({
      level: 5,
      enemies: crowd,
      lightning,
      beamStart: { x: 5, y: -30 },
    })
    const strategy = new HitscanLightning()
    const members = strategy as unknown as Record<string, unknown>
    const boltStartTargets = members.boltStartTargets
    const hitSet = members.hitSet
    expect(boltStartTargets, "boltStartTargets").toBeInstanceOf(Array)
    expect(hitSet, "hitSet").toBeInstanceOf(Set)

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

    for (let cast = 0; cast < CASTS; cast++) strategy.execute(ctx)

    expect(sceneCalls()).toEqual(before)
    // Only the effect seams were called: 12 beams and 12 halos per cast
    expect(lightning.playBeam).toHaveBeenCalledTimes(CASTS * 12)
    expect(lightning.playHalo).toHaveBeenCalledTimes(CASTS * 12)
    expect(members.boltStartTargets).toBe(boltStartTargets)
    expect(members.hitSet).toBe(hitSet)
  })
})

// Feature 043 T009 (FR-019, SC-007, research R7): the first bolt, every later bolt and every bounce
// choose only inside the camera's visible view; the range and the bounce reach are unchanged.
describe("HitscanLightning and the visible view (feature 043)", () => {
  const buildPhoneContext = (level: number, enemies: ReturnType<typeof createTargetStub>[]) => {
    const scene = createSceneStub()
    setStubWorldView(scene, PHONE_VIEW_AT_ORIGIN)
    const player = { ...createPlayerStub(), container: { x: 0, y: 0 } }
    const ctx: AttackContext = {
      scene: scene as unknown as Phaser.Scene,
      player: player as unknown as Player,
      enemies: createEnemyPoolStub(enemies) as unknown as EnemyPool,
      projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
      stats,
      cardLevel: () => level,
      random: makeTestRng("combat"),
      onEnemyKilled: vi.fn(),
      onBossKilled: vi.fn(),
      onDamageDealt: vi.fn(),
    }
    return ctx
  }

  it("does not strike an enemy 300 px to the side on a phone even though it is in range", () => {
    const offView = createTargetStub(300, 0)
    const ctx = buildPhoneContext(1, [offView])

    expect(new HitscanLightning().execute(ctx)).toBe(false)
    expect(offView.applyDamage).not.toHaveBeenCalled()
  })

  it("strikes it once it is 20 px inside the view", () => {
    const inView = createTargetStub(175, 0)
    const ctx = buildPhoneContext(1, [inView])

    expect(new HitscanLightning().execute(ctx)).toBe(true)
    expect(inView.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("passes over a nearer off-view enemy for the first bolt", () => {
    const nearOffView = createTargetStub(-210, 0)
    const inView = createTargetStub(0, 300)
    const ctx = buildPhoneContext(1, [nearOffView, inView])

    new HitscanLightning().execute(ctx)

    expect(nearOffView.applyDamage).not.toHaveBeenCalled()
    expect(inView.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("bounces only to an in-view enemy, not to a nearer one off the view (acceptance 3)", () => {
    // Both are within the bounce reach (0.7 x 500 = 350) of the first enemy hit
    const first = createTargetStub(0, 100)
    const offView = createTargetStub(230, 100)
    const inView = createTargetStub(0, -200)
    const ctx = buildPhoneContext(2, [first, offView, inView])

    new HitscanLightning().execute(ctx)

    expect(first.applyDamage).toHaveBeenCalledTimes(1)
    expect(offView.applyDamage).not.toHaveBeenCalled()
    expect(inView.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("starts no later bolt at an enemy off the view", () => {
    // The off-view enemy is in range of the hero (316 px) but beyond the bounce reach of the first
    // (500 px), so only a later bolt could choose it
    const first = createTargetStub(0, 300)
    const offView = createTargetStub(-300, -100)
    const ctx = buildPhoneContext(4, [first, offView])

    new HitscanLightning().execute(ctx)

    expect(first.applyDamage).toHaveBeenCalledTimes(1)
    expect(offView.applyDamage).not.toHaveBeenCalled()
  })
})
