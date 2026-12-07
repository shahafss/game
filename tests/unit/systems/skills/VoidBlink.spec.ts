import { describe, it, expect, vi, afterEach } from "vitest"
import { makeSystem, MAGE_COOLDOWN_MS, WORLD_VIEW } from "tests/helpers/specialSkillHarness"
import type { BlinkEnemyStub, BlinkProjectileStub, SpyFn } from "tests/helpers/specialSkillHarness"
import type { Rng } from "@/data/rng"
import { blinkCirclePulseAlpha, blinkCircleScale, skillHitDamage } from "@/data/specialSkills.rules"
import {
  BLINK_AURA_RADIUS,
  BLINK_BLAST_RADIUS,
  BLINK_BOLT_OUTSIDE_PX,
  BLINK_CIRCLE_DEPTH,
  CLEAVE_SHADOW_DEPTH,
  CRACK_DEPTH,
  BLINK_CIRCLE_TINT,
  BLINK_DEPARTURE_MS,
  BLINK_LANDING_DEPTH,
  BLINK_LANDING_EFFECT,
  BLINK_LANDING_FPS,
  BLINK_SHIELD_ALPHA,
  BLINK_SHIELD_DEPTH,
  BLINK_SHIELD_EFFECT,
  BLINK_SHIELD_FADE_MS,
  BLINK_SHIELD_FPS,
  BLINK_SHIELD_MS,
  BLINK_SHIELD_ORIGIN_Y,
  BLINK_SHIELD_WIDTH_PX,
  BLINK_TARGETING_LIMIT_MS,
  BLINK_TIME_SCALE,
  WORLD_CLAMP,
} from "@/data/specialSkills.config"
import type { createSpriteStub } from "tests/helpers/phaserStub"
import {
  createObstacleField,
  isInsideObstacle,
  pushOutOfObstacles,
} from "@/data/obstacleCollision.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { OBSTACLE_DEPTH, OBSTACLE_SHADOW_DEPTH, PROP_DEPTH } from "@/data/stageLooks.config"
import { BEAM_DEPTH, HALO_DEPTH, SLASH_DEPTH } from "@/data/effectArt.config"

// Feature 027 T004: the Void Blink cases that moved out of SpecialSkillSystem.spec.ts, assertions
// unchanged: the 2 s limit, the auto-blink, the aim state, the death/disable cases and obstacles.

type SpriteStub = ReturnType<typeof createSpriteStub>

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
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
    // Feature 027: the circle (the aura) is the first graphics object, drawn once at construction.
    const aura = graphicsStubs[0]
    useSkill()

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
      spawnCount: 1,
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
    spawnCount: 1,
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

  it("a tap after disable() still tears the targeting down (time scale back to 1, aura hidden)", () => {
    const { system, scene, useSkill, graphicsStubs } = makeSystem("mage")
    // Feature 027: the circle is built once and hidden at teardown, not destroyed per cast.
    const aura = graphicsStubs[0]
    useSkill()
    expect(aura.visible).toBe(true)
    const pointerHandler = getPointerHandler(scene)
    system.timeScale = 0.2

    system.disable()
    pointerHandler({ worldX: 10, worldY: 20 })

    expect(system.timeScale).toBe(1)
    expect(aura.visible).toBe(false)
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

  it("destroy() removes the pointer handler, hides and frees the aura, and restores the time scale", () => {
    const { system, scene, useSkill, graphicsStubs } = makeSystem("mage")
    const aura = graphicsStubs[0]
    useSkill()
    const pointerHandler = getPointerHandler(scene)
    system.timeScale = 0.2

    system.disable()
    system.destroy()

    expect(scene.input.off).toHaveBeenCalledWith("pointerdown", pointerHandler)
    expect(aura.visible).toBe(false)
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
      spawnCount: 1,
      hp: 50,
      takeDamage: vi.fn(() => false),
      sprite: {
        x: landing.x + 199,
        y: landing.y,
        body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() },
      },
      applyDamage: vi.fn(() => false),
    }
    const { system, scene, player, useSkill } = makeSystem("mage", [enemy])
    system.setObstacles(field)
    useSkill()

    getPointerHandler(scene)({ worldX: 0, worldY: 0 })

    // The landing art (feature 027: the pooled landing sprite) is centred on the landing point too.
    const landingSprite = scene.add.sprite.mock.results[0].value as { x: number; y: number }
    expect(landingSprite.x).toBeCloseTo(landing.x, 6)
    expect(landingSprite.y).toBeCloseTo(landing.y, 6)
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

// Feature 027 T006 (US1 AS2): the blast is a 10x area hit of 200 px around the landing point, with
// a crit per target and no push, on bosses too.
describe("Void Blink blast damage (feature 027)", () => {
  const makeTarget = (x: number, y: number, hp = 1000): BlinkEnemyStub => ({
    alive: true,
    spawnCount: 1,
    hp,
    takeDamage: vi.fn(() => false),
    sprite: { x, y, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
    applyDamage: vi.fn(() => false),
  })
  const tap = (subject: ReturnType<typeof makeSystem>, worldX: number, worldY: number) => {
    const handler = subject.scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
    }) => void
    handler({ worldX, worldY })
  }

  it("hits every enemy and boss within 200 px of the landing for 10x atk, with no push", () => {
    const enemyInside = makeTarget(100 + 199, 100)
    const enemyOutside = makeTarget(100 + 201, 100)
    const boss = makeTarget(100, 100 - 150)
    // random() = 0.99 never crits at critChance 0.5.
    const subject = makeSystem("mage", [enemyInside, enemyOutside], () => 0.99, 0, [boss])
    Object.assign(subject.player, { atk: 80, critChance: 0.5, critRollChance: 0.5, critDmg: 2 })
    subject.useSkill()

    tap(subject, 100, 100)

    const expected = skillHitDamage(80, 10, false, 2)
    expect(expected).toBe(800)
    expect(enemyInside.applyDamage).toHaveBeenCalledWith(expected)
    expect(boss.applyDamage).toHaveBeenCalledWith(expected)
    expect(enemyOutside.applyDamage).not.toHaveBeenCalled()
    expect(enemyInside.sprite.body.setVelocity).not.toHaveBeenCalled()
    expect(boss.sprite.body.setVelocity).not.toHaveBeenCalled()
    expect(subject.onDamageDealt).toHaveBeenCalledTimes(2)
  })

  it("rolls a crit per target and shows the crit on its number", () => {
    const first = makeTarget(0, 10)
    const second = makeTarget(0, 20)
    const rolls = [0.1, 0.9]
    const subject = makeSystem("mage", [first, second], () => rolls.shift() ?? 0.99)
    Object.assign(subject.player, { atk: 80, critChance: 0.5, critRollChance: 0.5, critDmg: 2 })
    subject.useSkill()

    tap(subject, 0, 0)

    expect(first.applyDamage).toHaveBeenCalledWith(skillHitDamage(80, 10, true, 2))
    expect(second.applyDamage).toHaveBeenCalledWith(skillHitDamage(80, 10, false, 2))
    expect(subject.onDamageDealt).toHaveBeenNthCalledWith(1, 0, 10, 1600, true)
    expect(subject.onDamageDealt).toHaveBeenNthCalledWith(2, 0, 20, 800, false)
  })

  it("routes a killed enemy and a killed boss to their callbacks", () => {
    const enemy = makeTarget(0, 10)
    enemy.applyDamage.mockReturnValue(true)
    const boss = makeTarget(0, 20)
    boss.applyDamage.mockReturnValue(true)
    const subject = makeSystem("mage", [enemy], () => 0.99, 0, [boss])
    subject.useSkill()

    tap(subject, 0, 0)

    expect(subject.onEnemyKilled).toHaveBeenCalledWith(enemy)
    expect(subject.onBossKilled).toHaveBeenCalledWith(boss)
  })
})

// Feature 027 T013 (FR-009 – FR-014, SC-004; research R4, R11): the charge art. The objects are built
// once with the skill (circle graphics, landing sprite, six charge beams) and stepped in update on
// the raw delta. The dome image and the core sprite were removed at the play-test, 2026-11-05
// (FR-011, FR-012). Build order in the stubs: sprites are the landing sprite, then the six beams;
// graphics are the circle, then the departure flash.
describe("Void Blink charge art (feature 027)", () => {
  const SOURCE_HEIGHT = 429

  const build = (random: Rng = () => 0.9) => {
    const subject = makeSystem("mage", [], random)
    const { scene, graphicsStubs } = subject
    const sprites = scene.add.sprite.mock.results.map((result) => result.value as SpriteStub)
    return {
      ...subject,
      circle: graphicsStubs[0],
      beams: sprites.slice(1, -1), // the shield sprite is last
    }
  }
  const visibleBeams = (beams: SpriteStub[]) => beams.filter((beam) => beam.visible)

  it("draws the circle once at construction in the cyan tint and shows it at activation", () => {
    const { circle, useSkill } = build()

    expect(circle.depth).toBe(BLINK_CIRCLE_DEPTH)
    expect(BLINK_CIRCLE_TINT).toBe(0x3fe0ff)
    expect(circle.visible).toBe(false)
    expect(circle.lineStyle.mock.calls.some((call) => call[1] === BLINK_CIRCLE_TINT)).toBe(true)
    const drawCalls = circle.strokeCircle.mock.calls.length
    expect(drawCalls).toBeGreaterThan(0)

    useSkill()

    expect(circle.visible).toBe(true)
    expect(circle.strokeCircle.mock.calls.length).toBe(drawCalls)
  })

  it("creates no Graphics, game object or tween at activation (the old aura tween is gone: the pulse is computed from the raw time, so it follows the raw clock and a pause)", () => {
    const { scene, useSkill, system } = build()
    const addCallCounts = (): number[] =>
      Object.values(scene.add).map((add) => (add as SpyFn).mock.calls.length)
    const before = addCallCounts()

    useSkill()
    system.update(500)

    expect(addCallCounts()).toEqual(before)
    expect(scene.tweens.add).not.toHaveBeenCalled()
  })

  it("pulses the circle's alpha and shrinks its scale by the raw targeting time, under depth 13", () => {
    const { circle, beams, useSkill, system } = build()
    useSkill()

    system.update(480)

    expect(circle.alpha).toBeCloseTo(blinkCirclePulseAlpha(480), 6)
    expect(circle.scaleX).toBeCloseTo(blinkCircleScale(480 / BLINK_TARGETING_LIMIT_MS), 6)
    expect(circle.x).toBe(0)
    // The circle is drawn above the bolts.
    for (const beam of beams) expect(beam.depth).toBe(12)
    expect(circle.depth).toBeGreaterThan(beams[0].depth)
  })

  it("keeps the circle on the Mage as he drifts", () => {
    const { circle, player, useSkill, system } = build()
    useSkill()

    player.container.x = 30
    player.container.y = -12
    system.update(16)

    expect(circle.x).toBe(30)
    expect(circle.y).toBe(-12)
  })

  it("builds no dome image and no core sprite (removed at the play-test, FR-011, FR-012)", () => {
    const { scene, useSkill, system } = build()

    useSkill()
    system.update(1000)

    expect(scene.add.image).not.toHaveBeenCalled()
    // Only the landing sprite, the six charge beams and the shield (round 2) are sprites.
    expect(scene.add.sprite).toHaveBeenCalledTimes(8)
  })

  // Feature 040 Revision 1 (research R16): the Void Blink keeps today's cyan bolts. Its lightning
  // instance has no Void Storm shadow pools (0 + 0), so it builds no shadow image and no void
  // texture, and its bolts never switch to the void frames.
  it("keeps the plain look: no void shadows, no void textures, atlas frames only", () => {
    const { scene, beams, useSkill, system } = build(() => 0.25)

    useSkill()
    system.update(500)

    expect(scene.add.image).not.toHaveBeenCalled()
    expect(scene.textures.createCanvas).not.toHaveBeenCalled()
    expect(visibleBeams(beams).length).toBeGreaterThan(0)
    for (const beam of beams) expect(beam.setTexture).not.toHaveBeenCalled()
  })

  it("starts a bolt every 110 ms of raw time, ending 40 px outside the circle's radius", () => {
    const { beams, useSkill, system } = build(() => 0.25)
    useSkill()

    system.update(109)
    expect(visibleBeams(beams)).toHaveLength(0)
    system.update(1)

    const shown = visibleBeams(beams)
    expect(shown).toHaveLength(1)
    const bolt = shown[0]
    expect(bolt.x).toBe(0)
    expect(bolt.y).toBe(0)
    const radius = BLINK_AURA_RADIUS * blinkCircleScale(110 / BLINK_TARGETING_LIMIT_MS)
    expect(bolt.scaleY * SOURCE_HEIGHT).toBeCloseTo(radius + BLINK_BOLT_OUTSIDE_PX, 4)

    system.update(110)
    expect(visibleBeams(beams)).toHaveLength(2)
  })

  it("lets a bolt follow the Mage's container, not the staff crystal (member anchor)", () => {
    const { beams, player, useSkill, system } = build()
    // The Player's own writeBeamStart is the staff crystal; the Blink must not call it.
    const crystal = vi.fn(() => false)
    Object.assign(player, { writeBeamStart: crystal })
    useSkill()
    system.update(110)

    player.container.x = 40
    player.container.y = 25
    system.update(10)

    const bolt = visibleBeams(beams)[0]
    expect(bolt.x).toBe(40)
    expect(bolt.y).toBe(25)
    expect(crystal).not.toHaveBeenCalled()
  })

  it("advances the charge by the raw delta while the world is slowed to 0.2x (FR-014)", () => {
    const { circle, system, useSkill } = build()
    useSkill()
    expect(system.timeScale).toBe(BLINK_TIME_SCALE)

    system.update(1000)

    expect(circle.scaleX).toBeCloseTo(blinkCircleScale(0.5), 6)
  })

  // A pause stops the scene's update, and the Blink counts its own time in update(): it must
  // schedule nothing on the scene clock, or a timer would run on through the pause.
  it("schedules no scene timer during a Blink cast", () => {
    const { scene, system, useSkill } = build()

    useSkill()
    system.update(700)
    system.update(1400)

    expect(scene.time.delayedCall).not.toHaveBeenCalled()
  })
})

// Feature 027 T014 (FR-015, FR-026, FR-027; US2 AS6, AS7; research R11): the departure flash, the
// landing blast and the teardown, all from pooled objects.
describe("Void Blink departure, landing and teardown (feature 027)", () => {
  const SOURCE_WIDTH = 77
  const FRAME_MS = 1000 / BLINK_LANDING_FPS

  const build = () => {
    const subject = makeSystem("mage", [], () => 0.9)
    const sprites = subject.scene.add.sprite.mock.results.map(
      (result) => result.value as SpriteStub
    )
    return {
      ...subject,
      circle: subject.graphicsStubs[0],
      departure: subject.graphicsStubs[1],
      landing: sprites[0],
      // The shield sprite is built last (play-test round 2)
      shield: sprites[sprites.length - 1],
      beams: sprites.slice(1, -1),
    }
  }
  const tap = (subject: ReturnType<typeof build>, worldX: number, worldY: number): void => {
    const handler = subject.scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
      downTime: number
    }) => void
    handler({ worldX, worldY, downTime: 1 })
  }
  const expectChargeHidden = (subject: ReturnType<typeof build>): void => {
    expect(subject.circle.visible).toBe(false)
    for (const beam of subject.beams) expect(beam.visible).toBe(false)
  }

  it("hides every charge sprite and bolt on a tap", () => {
    const subject = build()
    subject.useSkill()
    subject.system.update(330)
    expect(subject.beams.some((beam) => beam.visible)).toBe(true)

    tap(subject, 100, 100)

    expectChargeHidden(subject)
  })

  it("hides every charge sprite and bolt on the auto-blink", () => {
    const subject = build()
    subject.useSkill()
    subject.system.update(1900)

    subject.system.update(100)

    expectChargeHidden(subject)
  })

  it("plays the departure flash 260 ms at the old position, scale 1 to 1.6 and alpha 1 to 0", () => {
    const subject = build()
    subject.player.container.x = 10
    subject.player.container.y = 20
    subject.useSkill()
    const { departure } = subject
    expect(departure.visible).toBe(false)
    expect(departure.strokeCircle.mock.calls.length).toBeGreaterThan(0)

    tap(subject, 100, 100)

    expect(departure.visible).toBe(true)
    expect(departure.x).toBe(10)
    expect(departure.y).toBe(20)
    expect(departure.scaleX).toBe(1)
    expect(departure.alpha).toBe(1)

    // Power2.Out, as the old tween: 1 - (1 - t)^3, so t = 0.5 gives 0.875.
    subject.system.update(BLINK_DEPARTURE_MS / 2)
    expect(departure.scaleX).toBeCloseTo(1 + 0.6 * 0.875, 6)
    expect(departure.alpha).toBeCloseTo(1 - 0.875, 6)

    subject.system.update(BLINK_DEPARTURE_MS / 2)
    expect(departure.visible).toBe(false)
  })

  it("plays the landing frames forward at 24 fps at the landing point, 400 px wide, then hides", () => {
    const subject = build()
    subject.useSkill()
    const { landing } = subject

    expect(landing.visible).toBe(false)
    expect(landing.depth).toBe(BLINK_LANDING_DEPTH)

    tap(subject, 100, 150)

    expect(landing.visible).toBe(true)
    expect(landing.x).toBe(100)
    expect(landing.y).toBe(150)
    expect(landing.frameName).toBe(`${BLINK_LANDING_EFFECT}/0`)
    expect(landing.scaleX * SOURCE_WIDTH).toBeCloseTo(2 * BLINK_BLAST_RADIUS, 6)

    subject.system.update(FRAME_MS * 3 + 1)
    expect(landing.frameName).toBe(`${BLINK_LANDING_EFFECT}/3`)
    expect(landing.visible).toBe(true)

    subject.system.update(FRAME_MS * 7)
    expect(landing.visible).toBe(false)
  })

  it("centres the landing art on the pushed-out landing point (tap clamped to the world)", () => {
    const subject = build()
    subject.useSkill()

    tap(subject, 5_000, -5_000)

    expect(subject.landing.x).toBe(WORLD_CLAMP)
    expect(subject.landing.y).toBe(-WORLD_CLAMP)
  })

  it("clear() during targeting hides everything and releases the hold and the time scale", () => {
    const subject = build()
    subject.useSkill()
    subject.system.update(500)
    expect(subject.system.timeScale).toBe(BLINK_TIME_SCALE)

    subject.system.clear()

    expectChargeHidden(subject)
    expect(subject.system.timeScale).toBe(1)
    expect(subject.system.isAimingBlink).toBe(false)
    subject.cooldownSpy.mockClear()
    subject.system.update(100)
    expect(subject.cooldownSpy).toHaveBeenCalledTimes(1)
    expect(subject.cooldownSpy.mock.calls[0][0].remainingMs).toBeLessThan(MAGE_COOLDOWN_MS)
  })

  it("clear() during the landing hides the landing art and the departure flash", () => {
    const subject = build()
    subject.useSkill()
    tap(subject, 100, 100)
    expect(subject.landing.visible).toBe(true)

    subject.system.clear()

    expect(subject.landing.visible).toBe(false)
    expect(subject.departure.visible).toBe(false)
    expect(subject.system.timeScale).toBe(1)
  })

  it("creates no game object and no tween per blink", () => {
    const subject = build()
    const addCallCounts = (): number[] =>
      Object.values(subject.scene.add).map((add) => (add as SpyFn).mock.calls.length)
    const before = addCallCounts()

    subject.useSkill()
    tap(subject, 100, 100)
    subject.system.update(1000)

    expect(addCallCounts()).toEqual(before)
    expect(subject.scene.tweens.add).not.toHaveBeenCalled()
  })

  it("starts the landing art before the blast, so a final-boss kill that clears the skill leaves nothing visible (plan review W1)", () => {
    const boss = {
      alive: true,
      sprite: { x: 100, y: 100, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
      applyDamage: vi.fn(() => true),
    }
    const subject = makeSystem("mage", [], () => 0.9, 0, [boss])
    const sprites = subject.scene.add.sprite.mock.results.map(
      (result) => result.value as SpriteStub
    )
    subject.onBossKilled.mockImplementation(() => subject.system.clear())
    subject.useSkill()

    const handler = subject.scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
      downTime: number
    }) => void
    handler({ worldX: 100, worldY: 100, downTime: 1 })

    expect(subject.onBossKilled).toHaveBeenCalledTimes(1)
    expect(sprites[1].visible).toBe(false)
    expect(subject.graphicsStubs[1].visible).toBe(false)
    expect(subject.system.timeScale).toBe(1)
    // The shield starts before the blast too, so the same clear() ends it
    expect(subject.system.isHeroShielded).toBe(false)
    expect(sprites[sprites.length - 1].visible).toBe(false)
  })
})

// Feature 027 play-test round 2 (FR-015a): the landing shield.
describe("Void Blink landing shield (FR-015a)", () => {
  const FRAME_MS = 1000 / BLINK_SHIELD_FPS
  const SOURCE_WIDTH = 77

  const build = (random: Rng = () => 0.9) => {
    const subject = makeSystem("mage", [], random)
    const sprites = subject.scene.add.sprite.mock.results.map(
      (result) => result.value as SpriteStub
    )
    return { ...subject, shield: sprites[sprites.length - 1] }
  }
  const tap = (subject: ReturnType<typeof build>, worldX = 100, worldY = 100): void => {
    const call = subject.scene.input.once.mock.calls.at(-1)
    if (!call) throw new Error("no pointer handler registered")
    const handler = call[1] as (pointer: {
      worldX: number
      worldY: number
      downTime: number
    }) => void
    handler({ worldX, worldY, downTime: 1 })
  }

  it("draws the landing shield on the ground layer, under the hero, enemies and every effect", () => {
    expect(BLINK_SHIELD_DEPTH).toBe(-73)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(OBSTACLE_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(CRACK_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(CLEAVE_SHADOW_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(BLINK_LANDING_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(BLINK_CIRCLE_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(BEAM_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(HALO_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeLessThan(SLASH_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeGreaterThan(OBSTACLE_SHADOW_DEPTH)
    expect(BLINK_SHIELD_DEPTH).toBeGreaterThan(PROP_DEPTH)
  })

  it("is built hidden at construction and nobody is shielded before a blink", () => {
    const subject = build()
    expect(subject.shield.visible).toBe(false)
    expect(subject.shield.depth).toBe(BLINK_SHIELD_DEPTH)
    expect(subject.shield.originY).toBe(BLINK_SHIELD_ORIGIN_Y)
    expect(subject.shield.frameName).toBe(`${BLINK_SHIELD_EFFECT}/0`)
    expect(subject.system.isHeroShielded).toBe(false)
  })

  it("a tap blink shields the Mage for BLINK_SHIELD_MS of game delta, and not after", () => {
    const subject = build()
    subject.useSkill()
    expect(subject.system.isHeroShielded).toBe(false) // aiming is not shielded
    tap(subject)

    expect(subject.system.isHeroShielded).toBe(true)
    subject.system.update(BLINK_SHIELD_MS - 1)
    expect(subject.system.isHeroShielded).toBe(true)
    subject.system.update(1)
    expect(subject.system.isHeroShielded).toBe(false)
    expect(subject.shield.visible).toBe(false)
  })

  it("an automatic blink shields him too", () => {
    const subject = build()
    subject.useSkill()
    subject.system.update(BLINK_TARGETING_LIMIT_MS)
    expect(subject.player.container.setPosition).toHaveBeenCalledTimes(1)

    expect(subject.system.isHeroShielded).toBe(true)
    subject.system.update(BLINK_SHIELD_MS)
    expect(subject.system.isHeroShielded).toBe(false)
  })

  it("does not count down while no time passes (a pause sends no delta)", () => {
    const subject = build()
    subject.useSkill()
    tap(subject)
    subject.system.update(0)
    subject.system.update(0)
    expect(subject.system.isHeroShielded).toBe(true)
  })

  it("loops the manaShield frames at 24 fps, sized to the width, at the Mage's position", () => {
    const subject = build()
    subject.useSkill()
    subject.player.container.x = 40
    subject.player.container.y = 60
    tap(subject)
    subject.system.update(0)

    expect(subject.shield.visible).toBe(true)
    expect(subject.shield.x).toBe(40)
    expect(subject.shield.y).toBe(60)
    expect(subject.shield.scaleX * SOURCE_WIDTH).toBeCloseTo(BLINK_SHIELD_WIDTH_PX, 6)
    expect(subject.shield.alpha).toBe(BLINK_SHIELD_ALPHA)
    expect(subject.shield.frameName).toBe(`${BLINK_SHIELD_EFFECT}/0`)

    subject.system.update(FRAME_MS * 5 + 1)
    expect(subject.shield.frameName).toBe(`${BLINK_SHIELD_EFFECT}/5`)

    // Loops: 12 frames later it is back at frame 5
    subject.system.update(FRAME_MS * 12)
    expect(subject.shield.frameName).toBe(`${BLINK_SHIELD_EFFECT}/5`)

    // Follows him
    subject.player.container.x = -30
    subject.player.container.y = 15
    subject.system.update(10)
    expect(subject.shield.x).toBe(-30)
    expect(subject.shield.y).toBe(15)
  })

  it("keeps the full alpha until the last BLINK_SHIELD_FADE_MS, then fades to 0 and hides", () => {
    const subject = build()
    subject.useSkill()
    tap(subject)

    subject.system.update(BLINK_SHIELD_MS - BLINK_SHIELD_FADE_MS)
    expect(subject.shield.alpha).toBe(BLINK_SHIELD_ALPHA)

    subject.system.update(BLINK_SHIELD_FADE_MS / 2)
    expect(subject.shield.alpha).toBeCloseTo(BLINK_SHIELD_ALPHA / 2, 6)
    expect(subject.shield.visible).toBe(true)

    subject.system.update(BLINK_SHIELD_FADE_MS / 2)
    expect(subject.shield.visible).toBe(false)
    expect(subject.system.isHeroShielded).toBe(false)
  })

  it("a clear() ends the shield and the next blink starts a fresh one", () => {
    const subject = build()
    subject.useSkill()
    tap(subject)
    subject.system.update(BLINK_SHIELD_MS - 100)
    subject.system.clear()
    expect(subject.system.isHeroShielded).toBe(false)
    expect(subject.shield.visible).toBe(false)

    subject.useSkill()
    tap(subject)
    expect(subject.system.isHeroShielded).toBe(true)
  })

  it("clear() ends the shield and hides the sprite", () => {
    const subject = build()
    subject.useSkill()
    tap(subject)
    expect(subject.shield.visible).toBe(true)

    subject.system.clear()

    expect(subject.system.isHeroShielded).toBe(false)
    expect(subject.shield.visible).toBe(false)
  })

  it("creates no game object and no tween for the shield", () => {
    const subject = build()
    const addCallCounts = (): number[] =>
      Object.values(subject.scene.add).map((add) => (add as SpyFn).mock.calls.length)
    const before = addCallCounts()
    subject.useSkill()
    tap(subject)
    subject.system.update(BLINK_SHIELD_MS)
    expect(addCallCounts()).toEqual(before)
    expect(subject.scene.tweens.add).not.toHaveBeenCalled()
  })

  it("a Warrior or an Archer system is never shielded", () => {
    expect(makeSystem("warrior").system.isHeroShielded).toBe(false)
    expect(makeSystem("archer").system.isHeroShielded).toBe(false)
  })
})

// Feature 039 T007 (research R3; inventory 02 #3): the Blink slows the world through the game time
// that physics and every system step on, so it changes no body velocity. It used to multiply every
// enemy's and projectile's velocity by 0.2 on each aiming frame: a projectile keeps the velocity it
// was fired with, so it shrank to 0.2ⁿ of it and stayed slow after the Blink. Regression for that.
describe("Void Blink changes no body velocity (feature 039)", () => {
  type MovingBody = BlinkProjectileStub["sprite"]["body"]

  /** A body whose setVelocity really sets the velocity, so a change would show. */
  const createMovingBody = (velocityX: number, velocityY: number): MovingBody => {
    const body: MovingBody = {
      velocity: { x: velocityX, y: velocityY },
      setVelocity: vi.fn((x: number, y: number) => {
        body.velocity.x = x
        body.velocity.y = y
      }),
    }
    return body
  }
  // Far outside the blast around the tap at (10, 20).
  const makeMovingEnemy = (): BlinkEnemyStub => ({
    alive: true,
    spawnCount: 1,
    hp: 5,
    takeDamage: vi.fn(() => false),
    sprite: { x: 1000, y: 1000, body: createMovingBody(120, -80) },
    applyDamage: vi.fn(() => false),
  })
  const makeFlyingProjectile = (velocityX: number, velocityY: number): BlinkProjectileStub => ({
    alive: true,
    sprite: { x: -1000, y: 1000, body: createMovingBody(velocityX, velocityY) },
  })
  const tap = (scene: ReturnType<typeof makeSystem>["scene"]): void => {
    const handler = scene.input.once.mock.calls[0][1] as (pointer: {
      worldX: number
      worldY: number
      downTime: number
    }) => void
    handler({ worldX: 10, worldY: 20, downTime: 1 })
  }

  it("changes no enemy or projectile velocity on the aiming frames", () => {
    const enemy = makeMovingEnemy()
    const projectile = makeFlyingProjectile(600, -300)
    const { system, useSkill } = makeSystem("mage", [enemy], () => 0.9, 0, [], [projectile])
    useSkill()

    for (let frame = 0; frame < 10; frame++) system.update(16)

    expect(system.isAimingBlink).toBe(true)
    expect(enemy.sprite.body.setVelocity).not.toHaveBeenCalled()
    expect(enemy.sprite.body.velocity).toEqual({ x: 120, y: -80 })
    expect(projectile.sprite.body.setVelocity).not.toHaveBeenCalled()
    expect(projectile.sprite.body.velocity).toEqual({ x: 600, y: -300 })
  })

  it("leaves a projectile flying at its fire velocity after the Blink", () => {
    const projectile = makeFlyingProjectile(600, -300)
    const { system, scene, player, useSkill } = makeSystem(
      "mage",
      [],
      () => 0.9,
      0,
      [],
      [projectile]
    )
    useSkill()
    for (let frame = 0; frame < 10; frame++) system.update(16)

    tap(scene)
    system.update(16)

    expect(player.container.setPosition).toHaveBeenCalledWith(10, 20)
    expect(system.timeScale).toBe(1)
    expect(projectile.sprite.body.velocity).toEqual({ x: 600, y: -300 })
  })
})
