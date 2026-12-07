import { afterEach, describe, it, expect, vi } from "vitest"
import { BasicAttackSystem } from "@/game/systems/BasicAttackSystem"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
  createEnemyStub,
  createWeaponInfo,
} from "tests/helpers/phaserStub"
import type { WeaponType } from "@/types/item"
import { WEAPON_TYPES } from "@/types/item"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type {
  AttackStrategy,
  HitSplashEffects,
  LightningEffects,
  SwordSlashEffects,
  VolleyTrailEffects,
} from "@/game/systems/attacks/AttackStrategy"
import { makeTestRng } from "../../helpers/runRandomFixture"
import type { Rng } from "@/data/rng"
import { BOW_KICK_TIMING } from "@/data/heroArt.config"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeSystem = (
  weaponType: WeaponType = "bow",
  playerOverrides = {},
  enemies = [createEnemyStub(200, 0)],
  lightning?: LightningEffects,
  slashes?: SwordSlashEffects,
  hitSparks?: HitSplashEffects,
  isSuppressed?: () => boolean,
  random: Rng = makeTestRng("combat"),
  cardLevel?: () => number,
  volleyTrails?: VolleyTrailEffects
) => {
  const scene = createSceneStub()
  const player = {
    ...createPlayerStub(playerOverrides),
    def: 0,
    moveSpeed: 200,
    maxHp: 100,
    pickupRadius: 80,
  }
  const enemyPool = createEnemyPoolStub(enemies)
  const projectilePool = createProjectilePoolStub()
  const onEnemyKilled = vi.fn()
  const onBossKilled = vi.fn()
  const onDamageDealt = vi.fn()

  const system = new BasicAttackSystem(createWeaponInfo(weaponType), {
    scene: scene as unknown as Phaser.Scene,
    player: player as unknown as Player,
    enemies: enemyPool as unknown as EnemyPool,
    projectiles: projectilePool as unknown as ProjectilePool,
    random,
    onEnemyKilled,
    onBossKilled,
    onDamageDealt,
    lightning,
    slashes,
    hitSparks,
    isSuppressed,
    cardLevel,
    volleyTrails,
  })

  return { system, scene, player, enemyPool, projectilePool, onEnemyKilled, onBossKilled }
}

// feature 017: T056 re-check, R19.11 (T059): the bow's arrows leave when its kick peaks
// (BOW_KICK_TIMING.releaseMs after the attack), so the cooldown tests let the release timer run
// before they count projectiles. The cooldown itself (the fire rate) is unchanged.
const releaseArrows = (scene: ReturnType<typeof createSceneStub>): void => {
  scene.time.__tick(BOW_KICK_TIMING.releaseMs)
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("BasicAttackSystem — cooldown", () => {
  it("does not fire before the cooldown elapses", () => {
    const { system, scene, projectilePool } = makeSystem("bow")
    system.update(500) // half of 1000ms cooldown
    releaseArrows(scene)
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("fires exactly when the cooldown elapses", () => {
    const { system, scene, projectilePool } = makeSystem("bow")
    system.update(1000) // exactly one cooldown window
    releaseArrows(scene)
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("scales effective cooldown by player.attackSpeed", () => {
    // attackSpeed = 2 means effective cooldown = 1000 / 2 = 500ms
    const { system, scene, projectilePool } = makeSystem("bow", { attackSpeed: 2 })
    system.update(500) // only 500ms but should fire because effective = 500ms
    releaseArrows(scene)
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("fires multiple times when delta exceeds two cooldown windows", () => {
    const { system, scene, projectilePool } = makeSystem("bow")
    system.update(2000) // two full windows, but carry-over is capped to one effective
    releaseArrows(scene)
    // Fires once, then carry-over is capped — so exactly 1, not 2
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("reset() clears the accumulated cooldown", () => {
    const { system, scene, projectilePool } = makeSystem("bow")
    system.update(900) // nearly charged
    system.reset()
    system.update(200) // would have fired if not reset
    releaseArrows(scene)
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })
})

// Feature 027 T015 (FR-021; research R12): while the Arrow Storm's bow is out, the seam
// `isSuppressed` stops every basic attack and lets the cooldown fill to one attack's worth.
describe("BasicAttackSystem — suppression (feature 027)", () => {
  const withSuppression = (initial: boolean) => {
    const state = { suppressed: initial }
    const subject = makeSystem(
      "bow",
      {},
      [createEnemyStub(200, 0)],
      undefined,
      undefined,
      undefined,
      () => state.suppressed
    )
    return { ...subject, state }
  }

  it("starts no attack while suppressed, however long it lasts", () => {
    const { system, scene, projectilePool, player } = withSuppression(true)
    system.update(1000)
    system.update(5000)
    releaseArrows(scene)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
    expect(player.playAttack).not.toHaveBeenCalled()
  })

  it("fills the cooldown only up to one attack's worth, so one attack follows at once, not a burst", () => {
    const { system, scene, projectilePool, state } = withSuppression(true)
    system.update(10_000)
    state.suppressed = false
    system.update(16)
    releaseArrows(scene)
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)

    system.update(16)
    releaseArrows(scene)
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("attacks on the first update after the suppression ends when the cooldown is full", () => {
    const { system, scene, projectilePool, state } = withSuppression(true)
    system.update(1000)
    state.suppressed = false
    system.update(0)
    releaseArrows(scene)

    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("does not charge more than the suppressed time when it is short", () => {
    const { system, scene, projectilePool, state } = withSuppression(true)
    system.update(300)
    state.suppressed = false
    system.update(300)
    releaseArrows(scene)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  // Plan review W3: a shot queued by the bow strategy (its ~80 ms release) just before the
  // suppression starts must not fire while the bow is out.
  it("cancels a bow shot queued just before the suppression starts", () => {
    const { system, scene, projectilePool, player, state } = withSuppression(false)
    system.update(1000)
    // The attack started and its shot waits for the release: only then is the test worth anything.
    expect(player.playAttack).toHaveBeenCalledTimes(1)
    state.suppressed = true
    system.update(16)
    releaseArrows(scene)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("changes nothing without the seam", () => {
    const { system, scene, projectilePool } = makeSystem("bow")
    system.update(1000)
    releaseArrows(scene)

    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })
})

describe("BasicAttackSystem — strategy selection", () => {
  it.each([
    ["bow", "bow"] as const,
    ["staff", "staff"] as const,
    ["sword", "sword"] as const,
    ["none", "none"] as const,
  ])(
    "weaponType %s is reported correctly by getWeaponType()",
    (input: WeaponType, expected: WeaponType) => {
      const { system } = makeSystem(input)
      expect(system.getWeaponType()).toBe(expected)
    }
  )
})

// Feature 018 T009: the staff's lightning visuals reach the strategy through the attack context.
describe("BasicAttackSystem — lightning effects", () => {
  const executedContext = (lightning: LightningEffects | undefined) => {
    const { system } = makeSystem("staff", {}, [createEnemyStub(100, 0)], lightning)
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)
    system.update(1000)
    expect(execute).toHaveBeenCalledTimes(1)
    return execute.mock.calls[0][0]
  }

  it("hands the same lightning object to the strategy", () => {
    const lightning: LightningEffects = {
      playBeam: vi.fn(() => true),
      playHalo: vi.fn(() => true),
    }

    expect(executedContext(lightning).lightning).toBe(lightning)
  })

  it("leaves it absent when none was given", () => {
    expect(executedContext(undefined).lightning).toBeUndefined()
  })
})

// Feature 023 T009: the sword's fire slash and the blood splash reach the strategy through the
// attack context, as the lightning does.
describe("BasicAttackSystem — sword slash and hit splash effects", () => {
  const executedContext = (slashes?: SwordSlashEffects, hitSparks?: HitSplashEffects) => {
    const { system } = makeSystem(
      "sword",
      {},
      [createEnemyStub(100, 0)],
      undefined,
      slashes,
      hitSparks
    )
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)
    system.update(1000)
    expect(execute).toHaveBeenCalledTimes(1)
    return execute.mock.calls[0][0]
  }

  it("hands the same slash and splash objects to the strategy", () => {
    const slashes: SwordSlashEffects = { play: vi.fn(() => true) }
    const hitSparks: HitSplashEffects = { play: vi.fn(() => true) }

    const context = executedContext(slashes, hitSparks)

    expect(context.slashes).toBe(slashes)
    expect(context.hitSparks).toBe(hitSparks)
  })

  it("leaves them absent when none were given", () => {
    const context = executedContext(undefined, undefined)

    expect(context.slashes).toBeUndefined()
    expect(context.hitSparks).toBeUndefined()
  })
})

// Feature 040 Revision 1 T020 (research R17): the Hunter's Volley glow and trail reach the bow
// strategy through the attack context, as the lightning and the slashes do.
describe("BasicAttackSystem — volley trails", () => {
  const executedContext = (volleyTrails?: VolleyTrailEffects) => {
    const { system } = makeSystem(
      "bow",
      {},
      [createEnemyStub(100, 0)],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      volleyTrails
    )
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)
    system.update(1000)
    expect(execute).toHaveBeenCalledTimes(1)
    return execute.mock.calls[0][0]
  }

  it("hands the same volley trails object to the strategy", () => {
    const volleyTrails: VolleyTrailEffects = { attach: vi.fn(() => true) }

    expect(executedContext(volleyTrails).volleyTrails).toBe(volleyTrails)
  })

  it("leaves it absent when none was given", () => {
    expect(executedContext(undefined).volleyTrails).toBeUndefined()
  })
})

describe("BasicAttackSystem — no-target guard", () => {
  it("does not call onEnemyKilled when enemy pool is empty", () => {
    const { system, onEnemyKilled } = makeSystem("bow", {}, [])
    system.update(2000)
    expect(onEnemyKilled).not.toHaveBeenCalled()
  })

  it("does not call acquire when no enemies are alive", () => {
    const deadEnemy = createEnemyStub(100, 0, false)
    const { system, projectilePool } = makeSystem("bow", {}, [deadEnemy])
    system.update(2000)
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })
})

describe("BasicAttackSystem — all WeaponTypes have strategies", () => {
  it.each(WEAPON_TYPES)("weaponType '%s' constructs without throwing", (wt: WeaponType) => {
    expect(() => makeSystem(wt)).not.toThrow()
  })
})

// feature 017: T056 re-check, R19.11 (T059 review C1): when combat ends (victory, death) a queued
// bow release must not fire, and the system must not start new attacks.
describe("BasicAttackSystem — cancelPending and disable (T059 review C1)", () => {
  it("cancelPending drops a bow shot that was queued and leaves the cooldown alone", () => {
    const { system, scene, projectilePool } = makeSystem("bow")
    system.update(1000) // the attack: the release is queued

    system.cancelPending()
    releaseArrows(scene)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("disable cancels the queued shot and stops all later attacks", () => {
    const { system, scene, player, projectilePool } = makeSystem("bow")
    system.update(1000)
    // feature 017: death review (W2): count what the first attack did, to see nothing follows it
    const attacksBefore = player.playAttack.mock.calls.length
    const timersBefore =
      scene.time.addEvent.mock.calls.length + scene.time.delayedCall.mock.calls.length

    system.disable()
    releaseArrows(scene)
    system.update(5000)
    releaseArrows(scene)

    expect(attacksBefore).toBe(1)
    expect(player.playAttack).toHaveBeenCalledTimes(attacksBefore)
    expect(scene.time.addEvent.mock.calls.length + scene.time.delayedCall.mock.calls.length).toBe(
      timersBefore
    )
    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("disable also stops a release that the strategy could not cancel (the second guard)", () => {
    const { system, scene, projectilePool } = makeSystem("bow")
    // Capture the context the strategy gets: the release callback reads `isDisabled` from it
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute")
    system.update(1000)
    const attackCtx = execute.mock.calls[0][0]
    // forget the timer, as if it were not in the strategy's places
    scene.time.__timers.forEach((timer) => timer.remove.mockImplementation(() => undefined))

    expect(attackCtx.isDisabled?.()).toBe(false)
    system.disable()
    expect(attackCtx.isDisabled?.()).toBe(true)
    releaseArrows(scene)

    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it.each(["sword", "staff", "none"] as const)(
    "cancelPending and disable are safe on a %s (no deferred shot)",
    (weaponType) => {
      const { system } = makeSystem(weaponType)
      expect(() => {
        system.cancelPending()
        system.disable()
      }).not.toThrow()
    }
  )
})

// ─── No hero-weapon bonus (feature 031, US3) ─────────────────────────────────

describe("BasicAttackSystem — no hero-weapon bonus (feature 031)", () => {
  const pairs: ReadonlyArray<readonly [string, WeaponType]> = [
    ["warrior", "sword"],
    ["archer", "bow"],
    ["mage", "staff"],
    ["warrior", "bow"],
  ]

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(pairs)("keeps the plain weapon stats for %s with a %s", (heroId, weaponType) => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined)
    const system = new BasicAttackSystem(
      createWeaponInfo(weaponType, { cooldown: 777, range: 123 }),
      {
        scene: createSceneStub() as unknown as Phaser.Scene,
        player: createPlayerStub({ heroId }) as unknown as Player,
        enemies: createEnemyPoolStub([]) as unknown as EnemyPool,
        projectiles: createProjectilePoolStub() as unknown as ProjectilePool,
        random: makeTestRng("combat"),
        onEnemyKilled: vi.fn(),
        onBossKilled: vi.fn(),
      }
    )
    const stats = (system as unknown as { stats: BasicAttackStats }).stats
    const base = BASIC_ATTACK_CONFIG[weaponType]

    // Feature 040 T011: `piercing` and `count` were removed from the stats (the card level gives
    // them now), so the plain stats are checked through the fields that remain.
    expect(stats.damageMultiplier).toBe(base.damageMultiplier)
    expect(stats.arcDeg).toBe(base.arcDeg)
    expect(stats.knockback).toBe(base.knockback)
    expect(stats.range).toBe(123)
    expect(stats.cooldownMs).toBe(777)
    expect(logSpy).not.toHaveBeenCalled()
  })
})

// ─── Bow and staff wait ready (feature 036 T016; FR-017 to FR-020, SC-006, SC-007) ───────────────

// The staff resolves its bolt through applyDamage, which the plain enemy stub lacks.
const createTargetStub = (x: number, y: number) => ({
  ...createEnemyStub(x, y),
  applyDamage: vi.fn(() => false),
})

const FRAME_MS = 16

describe("BasicAttackSystem — bow and staff wait ready (feature 036)", () => {
  const idleFor = (system: BasicAttackSystem, totalMs: number): void => {
    for (let elapsed = 0; elapsed < totalMs; elapsed += FRAME_MS) system.update(FRAME_MS)
  }

  it("the bow attacks on the first update after an enemy appears, once, with no random draw", () => {
    const random = vi.fn(() => 0.5)
    const enemies: ReturnType<typeof createEnemyStub>[] = []
    const { system, scene, player, projectilePool } = makeSystem(
      "bow",
      {},
      enemies,
      undefined,
      undefined,
      undefined,
      undefined,
      random
    )

    idleFor(system, 5000)
    expect(player.playAttack).not.toHaveBeenCalled()
    expect(random).not.toHaveBeenCalled()

    enemies.push(createEnemyStub(200, 0))
    system.update(FRAME_MS)
    releaseArrows(scene)

    expect(player.playAttack).toHaveBeenCalledTimes(1)
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
    expect(random).not.toHaveBeenCalled()

    // No burst: the next frames wait for the next cooldown
    system.update(FRAME_MS)
    system.update(FRAME_MS)
    releaseArrows(scene)
    expect(player.playAttack).toHaveBeenCalledTimes(1)
    expect(projectilePool.acquire).toHaveBeenCalledTimes(1)
  })

  it("the staff attacks on the first update after an enemy appears, once, with one draw for its bolt", () => {
    const random = vi.fn(() => 0.5)
    const enemies: ReturnType<typeof createTargetStub>[] = []
    const { system, player } = makeSystem(
      "staff",
      {},
      enemies,
      undefined,
      undefined,
      undefined,
      undefined,
      random
    )

    idleFor(system, 5000)
    expect(player.playAttack).not.toHaveBeenCalled()
    expect(random).not.toHaveBeenCalled()

    const target = createTargetStub(200, 0)
    enemies.push(target)
    system.update(FRAME_MS)

    expect(player.playAttack).toHaveBeenCalledTimes(1)
    expect(target.applyDamage).toHaveBeenCalledTimes(1)
    expect(random).toHaveBeenCalledTimes(1)

    system.update(FRAME_MS)
    system.update(FRAME_MS)
    expect(player.playAttack).toHaveBeenCalledTimes(1)
    expect(random).toHaveBeenCalledTimes(1)
  })

  it("a bow that attacked and then loses its target waits again, holding one attack", () => {
    const enemies = [createEnemyStub(200, 0)]
    const { system, scene, player, projectilePool } = makeSystem("bow", {}, enemies)
    system.update(1000)
    expect(player.playAttack).toHaveBeenCalledTimes(1)

    enemies[0].alive = false
    idleFor(system, 4000)
    releaseArrows(scene)
    expect(player.playAttack).toHaveBeenCalledTimes(1)

    enemies[0].alive = true
    system.update(FRAME_MS)
    system.update(FRAME_MS)
    releaseArrows(scene)
    expect(player.playAttack).toHaveBeenCalledTimes(2)
    expect(projectilePool.acquire).toHaveBeenCalledTimes(2)
  })

  // SC-007: the attacks over 60 s with an enemy always in range equal what today's loop gives.
  const oldLoopAttackCount = (effectiveMs: number, totalMs: number): number => {
    let accMs = 0
    let attacks = 0
    for (let elapsed = 0; elapsed < totalMs; elapsed += FRAME_MS) {
      accMs += FRAME_MS
      if (accMs < effectiveMs) continue
      accMs -= effectiveMs
      if (accMs > effectiveMs) accMs = effectiveMs
      attacks++
    }
    return attacks
  }

  it.each([
    ["bow", 1],
    ["bow", 2.3],
    ["staff", 1],
    ["staff", 1.7],
  ] as const)(
    "a %s with attack speed %s and an enemy always in range attacks as often as before over 60 s",
    (weapon, attackSpeed) => {
      const { system, player } = makeSystem(weapon, { attackSpeed }, [createTargetStub(200, 0)])
      const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
      const realExecute = strategy.execute.bind(strategy)
      const execute = vi.spyOn(strategy, "execute").mockImplementation((ctx) => realExecute(ctx))

      idleFor(system, 60_000)

      const effectiveMs = createWeaponInfo(weapon).cooldown / attackSpeed
      const expected = oldLoopAttackCount(effectiveMs, 60_000)
      expect(expected).toBeGreaterThan(30)
      expect(execute).toHaveBeenCalledTimes(expected)
      expect(player.playAttack).toHaveBeenCalledTimes(expected)
    }
  )

  it("a sword (always attacks) keeps today's timing, with or without a target", () => {
    const { system } = makeSystem("sword", {}, [])
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)

    idleFor(system, 60_000)

    expect(execute).toHaveBeenCalledTimes(oldLoopAttackCount(1000, 60_000))
  })

  it("hands the strategy the same context object on every call", () => {
    const { system } = makeSystem("sword")
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)

    idleFor(system, 5000)

    expect(execute.mock.calls.length).toBeGreaterThan(2)
    const first = execute.mock.calls[0][0]
    for (const call of execute.mock.calls) expect(call[0]).toBe(first)
  })

  it("while suppressed the strategy is not called and the accumulator stays capped (FR-020)", () => {
    const state = { suppressed: true }
    const { system } = makeSystem(
      "bow",
      {},
      [createEnemyStub(200, 0)],
      undefined,
      undefined,
      undefined,
      () => state.suppressed
    )
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)
    const cancelPending = vi.spyOn(strategy, "cancelPending")

    system.update(3000)
    system.update(3000)
    expect(execute).not.toHaveBeenCalled()
    expect((system as unknown as { cooldownAccMs: number }).cooldownAccMs).toBe(1000)
    // Only the first suppressed update cancels the queued shots
    expect(cancelPending).toHaveBeenCalledTimes(1)

    state.suppressed = false
    system.update(0)
    system.update(FRAME_MS)
    expect(execute).toHaveBeenCalledTimes(1)
  })
})

// Feature 040 T007 (research R7; contracts/basic-attack-rules.md): the basic-attack card's level
// reaches the strategies through the built-once attack context. The getter is read on every call,
// clamped to 1..5, and the fists always see level 1.
describe("BasicAttackSystem — card level on the attack context (feature 040)", () => {
  /** The context the strategy got on its first attack, with the card level given by `cardLevel`. */
  const executedContext = (weapon: WeaponType, cardLevel?: () => number) => {
    const { system } = makeSystem(
      weapon,
      {},
      [createEnemyStub(100, 0)],
      undefined,
      undefined,
      undefined,
      undefined,
      makeTestRng("combat"),
      cardLevel
    )
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)
    system.update(1000)
    expect(execute).toHaveBeenCalledTimes(1)
    return execute.mock.calls[0][0]
  }

  it.each(["bow", "staff", "sword"] as const)(
    "a %s reports the level the getter gives",
    (weapon) => {
      for (const level of [1, 2, 3, 4, 5]) {
        expect(executedContext(weapon, () => level).cardLevel()).toBe(level)
      }
    }
  )

  it("reads the getter on every call (the level rises during the run)", () => {
    const state = { level: 1 }
    const context = executedContext("staff", () => state.level)
    expect(context.cardLevel()).toBe(1)
    state.level = 4
    expect(context.cardLevel()).toBe(4)
  })

  it.each([
    [0, 1],
    [-3, 1],
    [7, 5],
    [Number.NaN, 1],
    [Number.POSITIVE_INFINITY, 1],
  ])("clamps a getter value of %s to %s", (given, expected) => {
    expect(executedContext("bow", () => given).cardLevel()).toBe(expected)
  })

  it("reports 1 when no getter was given", () => {
    expect(executedContext("sword").cardLevel()).toBe(1)
  })

  it("reports 1 for the fists, whatever the getter says", () => {
    const getter = vi.fn(() => 4)
    expect(executedContext("none", getter).cardLevel()).toBe(1)
  })

  it("keeps the same cardLevel function across attacks (no allocation per update)", () => {
    const { system } = makeSystem(
      "sword",
      {},
      [createEnemyStub(100, 0)],
      undefined,
      undefined,
      undefined,
      undefined,
      makeTestRng("combat"),
      () => 3
    )
    const strategy = (system as unknown as { strategy: AttackStrategy }).strategy
    const execute = vi.spyOn(strategy, "execute").mockImplementation(() => true)
    for (let attack = 0; attack < 3; attack++) system.update(1000)

    expect(execute).toHaveBeenCalledTimes(3)
    const first = execute.mock.calls[0][0].cardLevel
    expect(first).toBeTypeOf("function")
    for (const call of execute.mock.calls) expect(call[0].cardLevel).toBe(first)
  })
})
