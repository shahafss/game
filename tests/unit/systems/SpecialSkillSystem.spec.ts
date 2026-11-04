import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { SpecialSkillSystem } from "@/game/systems/SpecialSkillSystem"
import { phaserBridge } from "@/game/PhaserBridge"
import { getHeroConfig } from "@/data/heroes.config"
import { effectiveSkillCooldownMs } from "@/data/itemOptions.rules"
import type { EnemyStub } from "tests/helpers/phaserStub"
import {
  createSceneStub,
  createPlayerStub,
  createEnemyPoolStub,
  createProjectilePoolStub,
} from "tests/helpers/phaserStub"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { Rng } from "@/data/rng"
import {
  createObstacleField,
  isInsideObstacle,
  pushOutOfObstacles,
} from "@/data/obstacleCollision.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { makeTestRng } from "../../helpers/runRandomFixture"

// The warrior gets a distinct cooldown so the tests prove where the length comes from.
// A file-level vi.mock of the hero config cannot work here: tests/setup.ts imports
// PhaserBridge (and with it SpecialSkillSystem and the hero config) before this file's mocks
// register, so the already-cached module would win. The config entry is patched and restored.
const WARRIOR_COOLDOWN_MS = 3000
const MAGE_COOLDOWN_MS = 5000

const warriorSkillConfig = getHeroConfig("warrior")?.specialSkill
const originalWarriorCooldownMs = warriorSkillConfig?.cooldownMs

beforeEach(() => {
  if (warriorSkillConfig) warriorSkillConfig.cooldownMs = WARRIOR_COOLDOWN_MS
})

afterEach(() => {
  if (warriorSkillConfig && originalWarriorCooldownMs !== undefined) {
    warriorSkillConfig.cooldownMs = originalWarriorCooldownMs
  }
  // vitest.config.ts has no restoreMocks: undo spies and fake timers explicitly.
  vi.restoreAllMocks()
  vi.useRealTimers()
})

// ─── Helpers ──────────────────────────────────────────────────────────────────

type SpyFn = ReturnType<typeof vi.fn>

/** An enemy stub with the physics body and damage hook the Void Blink code touches. */
interface BlinkEnemyStub extends EnemyStub {
  sprite: { x: number; y: number; body: { velocity: { x: number; y: number }; setVelocity: SpyFn } }
  applyDamage: SpyFn
}

/** The visible world area around the player: a 390x844 phone view centred on (0, 0). */
const WORLD_VIEW = { left: -195, right: 195, top: -422, bottom: 422 }

const makeSystem = (
  heroId = "warrior",
  enemies: BlinkEnemyStub[] = [],
  random: Rng = makeTestRng("skills"),
  skillCooldownReduction = 0
) => {
  const sceneBase = createSceneStub()
  // Every graphics object the system creates; the Void Blink aura is the first one after
  // activation. setScale is a spy so the aura shrink can be asserted.
  const graphicsStubs: Array<{ setScale: SpyFn }> = []
  const scene = {
    ...sceneBase,
    add: {
      ...sceneBase.add,
      graphics: vi.fn(() => {
        const baseGraphics = (sceneBase.add.graphics as () => object)()
        const graphicsStub = { ...baseGraphics, setScale: vi.fn().mockReturnThis() }
        graphicsStubs.push(graphicsStub)
        return graphicsStub
      }),
    },
    cameras: { main: { ...sceneBase.cameras.main, worldView: { ...WORLD_VIEW } } },
    // tearDownBlink stops and removes the aura tween; VFX tweens complete immediately.
    tweens: {
      add: vi.fn((config?: { onComplete?: () => void }) => {
        config?.onComplete?.()
        return { stop: vi.fn(), remove: vi.fn() }
      }),
    },
    // Arrow Storm schedules its volleys here; run them immediately.
    time: {
      ...sceneBase.time,
      delayedCall: vi.fn((_delayMs: number, callback: () => void) => callback()),
    },
    input: { once: vi.fn(), off: vi.fn() },
  }
  const player = {
    ...createPlayerStub({ heroId }),
    container: {
      x: 0,
      y: 0,
      setPosition: vi.fn(),
      body: { setVelocity: vi.fn() },
    },
  }
  const enemyPool = createEnemyPoolStub(enemies)
  const projectilePool = { ...createProjectilePoolStub(), pool: { all: [] } }
  const onEnemyKilled = vi.fn()

  const system = new SpecialSkillSystem(
    scene as unknown as Phaser.Scene,
    player as unknown as Player,
    enemyPool as unknown as EnemyPool,
    projectilePool as unknown as ProjectilePool,
    { onEnemyKilled },
    random,
    skillCooldownReduction
  )
  system.wireCommand()
  const cooldownSpy = spyOnBridge("run:special-cooldown")

  const useSkill = (): void => phaserBridge.emit("cmd:use-special-skill", {})

  return { system, scene, player, projectilePool, cooldownSpy, useSkill, graphicsStubs }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("SpecialSkillSystem cooldown", () => {
  // Feature 011 T013 (research R4). The warrior's cooldown is patched to 3,000 ms above.
  it("shortens the cooldown by skillCooldownReduction and reports it", () => {
    const { useSkill, cooldownSpy } = makeSystem("warrior", [], makeTestRng("skills"), 0.25)
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: effectiveSkillCooldownMs(WARRIOR_COOLDOWN_MS, 0.25),
      cooldownMs: 2250,
    })
  })

  it("takes the reduction after construction too, while the skill is ready", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    system.setCooldownReduction(0.25)
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledWith({ remainingMs: 2250, cooldownMs: 2250 })
  })

  it("(a) emits the full cooldown on activation, using the hero's configured length", () => {
    const { useSkill, cooldownSpy } = makeSystem("warrior")
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(b) rejects a second command before any update and emits nothing", () => {
    const { useSkill, cooldownSpy, scene } = makeSystem("warrior")
    useSkill()
    const graphicsCallsAfterFirst = scene.add.graphics.mock.calls.length
    cooldownSpy.mockClear()

    useSkill()

    expect(cooldownSpy).not.toHaveBeenCalled()
    expect(scene.add.graphics.mock.calls.length).toBe(graphicsCallsAfterFirst)
  })

  it("(c) throttles progress events to one per 100 ms of cooldown progress", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    useSkill()
    cooldownSpy.mockClear()

    system.update(50)
    system.update(50)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS - 100,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(d) emits remainingMs 0 exactly once, then accepts the next command", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    useSkill()
    cooldownSpy.mockClear()

    system.update(WARRIOR_COOLDOWN_MS)
    system.update(16)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: 0,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })

    cooldownSpy.mockClear()
    useSkill()
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(e) holds the Mage cooldown during Void Blink targeting, then counts after the blink", () => {
    const { system, scene, useSkill, cooldownSpy } = makeSystem("mage")
    useSkill()
    expect(scene.input.once).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: MAGE_COOLDOWN_MS,
      cooldownMs: MAGE_COOLDOWN_MS,
    })
    cooldownSpy.mockClear()

    // FR-020: targeting is capped at 2 s (specs/001-rebaseline-bugfixes). The previous
    // update(10_000) would now trigger the automatic blink, so stay below the limit to keep
    // proving that a second command is rejected while targeting is open.
    system.update(1500)
    expect(cooldownSpy).not.toHaveBeenCalled()

    // A second command while targeting is open is rejected.
    useSkill()
    expect(cooldownSpy).not.toHaveBeenCalled()
    expect(scene.input.once).toHaveBeenCalledTimes(1)

    // The player taps a destination: the blink fires and the hold is released.
    const pointerHandler = scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
    }) => void
    pointerHandler({ worldX: 10, worldY: 20 })
    system.update(100)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    const payload = cooldownSpy.mock.calls[0][0]
    expect(payload.cooldownMs).toBe(MAGE_COOLDOWN_MS)
    expect(payload.remainingMs).toBeLessThan(MAGE_COOLDOWN_MS)
    expect(payload.remainingMs).toBe(MAGE_COOLDOWN_MS - 100)
  })

  it("releases the Mage hold when the system is destroyed during Void Blink targeting", () => {
    const { system, scene, useSkill, cooldownSpy } = makeSystem("mage")
    useSkill()
    expect(scene.input.once).toHaveBeenCalledTimes(1)
    cooldownSpy.mockClear()

    // Targeting is still open: the hold freezes the cooldown, so nothing is emitted.
    system.update(100)
    expect(cooldownSpy).not.toHaveBeenCalled()

    // destroy() reaches tearDownBlink(), which must release the hold.
    system.destroy()
    system.update(100)

    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    const payload = cooldownSpy.mock.calls[0][0]
    expect(payload.cooldownMs).toBe(MAGE_COOLDOWN_MS)
    expect(payload.remainingMs).toBeLessThan(MAGE_COOLDOWN_MS)
  })

  it("(f) disable() makes later commands emit nothing", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    system.disable()
    useSkill()
    expect(cooldownSpy).not.toHaveBeenCalled()
  })

  it("(g) emitCooldownNow() emits the current state without changing it", () => {
    const { system, useSkill, cooldownSpy } = makeSystem("warrior")
    system.emitCooldownNow()
    expect(cooldownSpy).toHaveBeenLastCalledWith({
      remainingMs: 0,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })

    useSkill()
    system.update(1000)
    cooldownSpy.mockClear()
    system.emitCooldownNow()
    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: WARRIOR_COOLDOWN_MS - 1000,
      cooldownMs: WARRIOR_COOLDOWN_MS,
    })
  })

  it("(h) takes the hero from player.heroId, not from the meta state", () => {
    const { useSkill, projectilePool, cooldownSpy } = makeSystem("archer")
    useSkill()
    expect(projectilePool.acquire).toHaveBeenCalled()
    expect(cooldownSpy).toHaveBeenCalledWith({ remainingMs: 5000, cooldownMs: 5000 })
  })

  it("does not fire queued Arrow Storm volleys once the system is disabled", () => {
    const { system, scene, useSkill, projectilePool } = makeSystem("archer")
    const queuedVolleys: Array<() => void> = []
    scene.time.delayedCall.mockImplementation((_delayMs: number, callback: () => void) => {
      queuedVolleys.push(callback)
    })
    useSkill()
    expect(queuedVolleys.length).toBeGreaterThan(0)
    projectilePool.acquire.mockClear()

    system.disable()
    queuedVolleys.forEach((volley) => volley())

    expect(projectilePool.acquire).not.toHaveBeenCalled()
  })

  it("rejects commands while the scene is not active", () => {
    const { scene, useSkill, cooldownSpy } = makeSystem("warrior")
    scene.scene.isActive.mockReturnValue(false)
    useSkill()
    expect(cooldownSpy).not.toHaveBeenCalled()
  })
})

// feature 019 T013 (spec US3, FR-002, FR-007): Arrow Storm's rings are the bow's arrows, drawn
// untinted and pointing outward, from the hero's position at the cast (reason for dropping the
// green dot's tint: "feature 019: arrow look"). Count, speed, damage, range and pierce are as before.
describe("Arrow Storm arrows (feature 019)", () => {
  const VOLLEYS = 3
  const ARROWS_PER_VOLLEY = 12

  const castStorm = () => {
    const subject = makeSystem("archer")
    Object.assign(subject.player.container, { x: 30, y: -5 })
    subject.useSkill()
    const projectile = subject.projectilePool.acquire.mock.results[0].value as {
      fire: SpyFn
    }
    const shots = projectile.fire.mock.calls.map(
      (call) => call[0] as Record<string, number | boolean | string | undefined>
    )
    return { ...subject, shots }
  }

  it("fires 12 arrows per volley, three volleys", () => {
    const { shots } = castStorm()

    expect(shots).toHaveLength(VOLLEYS * ARROWS_PER_VOLLEY)
  })

  it("fires every storm projectile with the arrow look and no tint", () => {
    const { shots } = castStorm()

    for (const shot of shots) {
      expect(shot.look).toBe("arrow")
      expect("tint" in shot).toBe(false)
    }
  })

  it("starts every arrow at the hero's position at the cast", () => {
    const { shots } = castStorm()

    for (const shot of shots) {
      expect(shot.x).toBe(30)
      expect(shot.y).toBe(-5)
    }
  })

  it("points the rings outward as before: angleOffset + i / 12 x 2 pi, odd volleys offset by half a step", () => {
    const { shots } = castStorm()

    shots.forEach((shot, index) => {
      const volley = Math.floor(index / ARROWS_PER_VOLLEY)
      const arrow = index % ARROWS_PER_VOLLEY
      const angleOffset = volley % 2 === 1 ? Math.PI / ARROWS_PER_VOLLEY : 0
      const angle = angleOffset + (arrow / ARROWS_PER_VOLLEY) * Math.PI * 2
      expect(shot.dirX).toBeCloseTo(Math.cos(angle), 9)
      expect(shot.dirY).toBeCloseTo(Math.sin(angle), 9)
    })
  })

  it("keeps the storm's speed, damage, range, pierce and non-crit", () => {
    const { shots, player } = castStorm()

    for (const shot of shots) {
      expect(shot.speed).toBe(480)
      expect(shot.damage).toBe(Math.round(player.atk * 0.55))
      expect(shot.rangeMs).toBe(1600)
      expect(shot.piercesRemaining).toBe(2)
      expect(shot.crit).toBe(false)
    }
  })
})

describe("Void Blink time limit", () => {
  const getPointerHandler = (scene: ReturnType<typeof makeSystem>["scene"]) =>
    scene.input.once.mock.calls[0][1] as (pointer: { worldX: number; worldY: number }) => void

  it("(a) does not blink before 2000 ms of play time have passed", () => {
    const { system, scene, player, useSkill, cooldownSpy } = makeSystem("mage")
    useSkill()
    cooldownSpy.mockClear()

    system.update(1000)
    system.update(999)

    expect(player.container.setPosition).not.toHaveBeenCalled()
    expect(cooldownSpy).not.toHaveBeenCalled()
    expect(scene.input.off).not.toHaveBeenCalled()
    // The cooldown is still held at its full length.
    system.emitCooldownNow()
    expect(cooldownSpy).toHaveBeenCalledWith({
      remainingMs: MAGE_COOLDOWN_MS,
      cooldownMs: MAGE_COOLDOWN_MS,
    })
  })

  it("(b) auto-blinks at 2000 ms, at least 200 px away and inside the view, then counts down", () => {
    const { system, scene, player, useSkill, cooldownSpy } = makeSystem("mage", [], () => 0.9)
    useSkill()
    const pointerHandler = getPointerHandler(scene)
    system.update(1000)
    system.update(999)
    expect(player.container.setPosition).not.toHaveBeenCalled()

    system.update(1)

    expect(player.container.setPosition).toHaveBeenCalledTimes(1)
    const [targetX, targetY] = player.container.setPosition.mock.calls[0] as [number, number]
    expect(Math.hypot(targetX - 0, targetY - 0)).toBeGreaterThanOrEqual(200)
    expect(targetX).toBeGreaterThanOrEqual(WORLD_VIEW.left)
    expect(targetX).toBeLessThanOrEqual(WORLD_VIEW.right)
    expect(targetY).toBeGreaterThanOrEqual(WORLD_VIEW.top)
    expect(targetY).toBeLessThanOrEqual(WORLD_VIEW.bottom)
    expect(scene.input.off).toHaveBeenCalledWith("pointerdown", pointerHandler)

    cooldownSpy.mockClear()
    system.update(100)
    expect(cooldownSpy).toHaveBeenCalledTimes(1)
    expect(cooldownSpy.mock.calls[0][0].remainingMs).toBeLessThan(MAGE_COOLDOWN_MS)
  })

  it("(c) a tap before the limit blinks to the tapped point and cancels the auto-blink", () => {
    const { system, scene, player, useSkill } = makeSystem("mage")
    useSkill()

    system.update(1000)
    getPointerHandler(scene)({ worldX: 10, worldY: 20 })
    expect(player.container.setPosition).toHaveBeenCalledTimes(1)
    expect(player.container.setPosition).toHaveBeenCalledWith(10, 20)

    system.update(5000)
    expect(player.container.setPosition).toHaveBeenCalledTimes(1)
  })

  it("(d) shrinks the aura steadily from 1 to 0.25 over the targeting window", () => {
    const { system, useSkill, graphicsStubs } = makeSystem("mage")
    // The aura is the first graphics object created by the activation.
    const auraIndex = graphicsStubs.length
    useSkill()
    const aura = graphicsStubs[auraIndex]

    system.update(1000)
    expect(aura.setScale.mock.calls[aura.setScale.mock.calls.length - 1][0]).toBeCloseTo(0.625)

    system.update(999)
    expect(aura.setScale.mock.calls[aura.setScale.mock.calls.length - 1][0]).toBeCloseTo(0.250375)

    for (const [scale] of aura.setScale.mock.calls as number[][]) {
      expect(scale).toBeGreaterThanOrEqual(0.25)
    }
  })

  it("(e) counts update deltas only, not wall-clock time", () => {
    vi.useFakeTimers()
    const { system, player, useSkill } = makeSystem("mage")
    useSkill()

    system.update(1500)
    vi.setSystemTime(Date.now() + 10_000)
    system.update(499)

    expect(player.container.setPosition).not.toHaveBeenCalled()
  })

  it("(f) the auto-blink blast lands at the auto-target point", () => {
    // Candidate 1 is the middle of the top edge of the allowed area: (0, -398).
    const draws = [0.5, 0]
    const random: Rng = () => draws.shift() ?? 0
    const enemy: BlinkEnemyStub = {
      alive: true,
      hp: 50,
      takeDamage: vi.fn(() => false),
      sprite: { x: 0, y: -398, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
      applyDamage: vi.fn(() => false),
    }
    const { system, useSkill } = makeSystem("mage", [enemy], random)
    useSkill()

    system.update(1999)
    expect(enemy.applyDamage).not.toHaveBeenCalled()
    system.update(1)

    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
  })
})

// Feature 025 T021 (research R10): the ground tooltip must ignore the press that aims the Blink.
describe("Void Blink aim state for the ground tooltip (feature 025)", () => {
  const getPointerHandler = (scene: ReturnType<typeof makeSystem>["scene"]) =>
    scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
      downTime: number
    }) => void

  it("isAimingBlink is true only while the Blink is aiming", () => {
    const { system, useSkill } = makeSystem("mage")
    expect(system.isAimingBlink).toBe(false)
    useSkill()
    expect(system.isAimingBlink).toBe(true)
    system.update(2000)
    expect(system.isAimingBlink).toBe(false)
  })

  it("blinkAimDownTime is the downTime of the press that aimed the last Blink", () => {
    const { system, scene, useSkill } = makeSystem("mage")
    expect(system.blinkAimDownTime).toBe(-1)
    useSkill()
    getPointerHandler(scene)({ worldX: 10, worldY: 20, downTime: 4321 })
    expect(system.isAimingBlink).toBe(false)
    expect(system.blinkAimDownTime).toBe(4321)
  })

  it("keeps blinkAimDownTime unchanged by an auto-blink", () => {
    const { system, useSkill } = makeSystem("mage")
    useSkill()
    system.update(2000)
    expect(system.blinkAimDownTime).toBe(-1)
  })
})

// feature 017: death review (C1). The Mage can die while Void Blink targeting is open. The scene
// then keeps running for the Died clip, so a tap in that window must not teleport the falling hero
// or run the blast (FR-029: the world stops, damage included): no kills, no loot after run:ended.
describe("Void Blink after the combat ended (feature 017: death review)", () => {
  const getPointerHandler = (scene: ReturnType<typeof makeSystem>["scene"]) =>
    scene.input.once.mock.calls[0][1] as (pointer: { worldX: number; worldY: number }) => void

  const makeEnemyInBlast = (): BlinkEnemyStub => ({
    alive: true,
    hp: 5,
    takeDamage: vi.fn(() => true),
    sprite: { x: 10, y: 20, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
    applyDamage: vi.fn(() => true),
  })

  it("a tap after disable() deals no damage, kills nobody and does not move the hero", () => {
    const enemy = makeEnemyInBlast()
    const { system, scene, player, useSkill } = makeSystem("mage", [enemy])
    const onEnemyKilled = (system as unknown as { callbacks: { onEnemyKilled: SpyFn } }).callbacks
      .onEnemyKilled
    useSkill()
    const pointerHandler = getPointerHandler(scene)

    system.disable()
    pointerHandler({ worldX: 10, worldY: 20 })

    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(onEnemyKilled).not.toHaveBeenCalled()
    expect(player.container.setPosition).not.toHaveBeenCalled()
  })

  it("a tap after disable() still tears the targeting down (time scale back to 1, aura gone)", () => {
    const { system, scene, useSkill, graphicsStubs } = makeSystem("mage")
    const auraIndex = graphicsStubs.length
    useSkill()
    const pointerHandler = getPointerHandler(scene)
    const aura = graphicsStubs[auraIndex] as unknown as { destroy: SpyFn }
    system.timeScale = 0.2

    system.disable()
    pointerHandler({ worldX: 10, worldY: 20 })

    expect(system.timeScale).toBe(1)
    expect(aura.destroy).toHaveBeenCalledTimes(1)
    expect(scene.input.off).toHaveBeenCalledWith("pointerdown", pointerHandler)
  })

  it("the automatic blink after disable() does nothing either", () => {
    const enemy = makeEnemyInBlast()
    const { system, player, useSkill } = makeSystem("mage", [enemy], () => 0.9)
    useSkill()

    system.disable()
    system.update(2000)

    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(player.container.setPosition).not.toHaveBeenCalled()
  })

  it("destroy() removes the pointer handler and the aura, and restores the time scale", () => {
    const { system, scene, useSkill, graphicsStubs } = makeSystem("mage")
    const auraIndex = graphicsStubs.length
    useSkill()
    const pointerHandler = getPointerHandler(scene)
    const aura = graphicsStubs[auraIndex] as unknown as { destroy: SpyFn }
    system.timeScale = 0.2

    system.disable()
    system.destroy()

    expect(scene.input.off).toHaveBeenCalledWith("pointerdown", pointerHandler)
    expect(aura.destroy).toHaveBeenCalledTimes(1)
    expect(system.timeScale).toBe(1)
  })

  it("destroy() is safe to call again (the scene calls it in shutdown too)", () => {
    const { system, useSkill } = makeSystem("mage")
    useSkill()

    system.destroy()

    expect(() => system.destroy()).not.toThrow()
  })
})

// Feature 021 T009 (FR-005, US3 scenario 4; contracts/obstacles-in-run.md "Movement"): the blink's
// target goes through pushOutOfObstacles with the hero radius before the teleport, the blast and
// the arrival effect.
describe("Void Blink with obstacles (feature 021)", () => {
  const getPointerHandler = (scene: ReturnType<typeof makeSystem>["scene"]) =>
    scene.input.once.mock.calls[0][1] as (pointer: { worldX: number; worldY: number }) => void

  const rockField = () =>
    createObstacleField(
      [{ x: 0, y: 0, pieceIndex: 0, flipX: false }],
      [
        {
          frame: "rock",
          weight: 1,
          shape: { offsetX: 0, offsetY: 0, halfWidth: 20, halfHeight: 15, cornerRadius: 4 },
        },
      ]
    )

  it("lands outside the rock and centres the blast on the landing point", () => {
    const field = rockField()
    const landing = { x: 0, y: 0 }
    expect(pushOutOfObstacles(field, 0, 0, HERO_BODY_RADIUS, landing)).toBe(true)
    // In the blast of the landing point (199 px), but outside the blast of the tapped point.
    const enemy: BlinkEnemyStub = {
      alive: true,
      hp: 50,
      takeDamage: vi.fn(() => false),
      sprite: {
        x: landing.x + 199,
        y: landing.y,
        body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() },
      },
      applyDamage: vi.fn(() => false),
    }
    const { system, scene, player, useSkill, graphicsStubs } = makeSystem("mage", [enemy])
    system.setObstacles(field)
    useSkill()

    getPointerHandler(scene)({ worldX: 0, worldY: 0 })

    // The arrival effect (its two graphics are the last ones created) is centred on the landing
    // point too.
    const arrivalStubs = graphicsStubs.slice(-2) as unknown as Array<{ setPosition: SpyFn }>
    expect(arrivalStubs).toHaveLength(2)
    for (const arrival of arrivalStubs) {
      const [arrivalX, arrivalY] = arrival.setPosition.mock.calls[0] as [number, number]
      expect(arrivalX).toBeCloseTo(landing.x, 6)
      expect(arrivalY).toBeCloseTo(landing.y, 6)
    }
    expect(player.container.setPosition).toHaveBeenCalledTimes(1)
    const [landedX, landedY] = player.container.setPosition.mock.calls[0] as [number, number]
    expect(landedX).toBeCloseTo(landing.x, 6)
    expect(landedY).toBeCloseTo(landing.y, 6)
    expect(isInsideObstacle(field, landedX, landedY, HERO_BODY_RADIUS)).toBe(false)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("blinks to the tapped point when the field is null", () => {
    const { system, scene, player, useSkill } = makeSystem("mage")
    system.setObstacles(rockField())
    system.setObstacles(null)
    useSkill()

    getPointerHandler(scene)({ worldX: 0, worldY: 0 })

    expect(player.container.setPosition).toHaveBeenCalledWith(0, 0)
  })
})
