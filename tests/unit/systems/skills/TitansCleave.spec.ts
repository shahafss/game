import { describe, it, expect, vi, afterEach } from "vitest"
import { makeSystem } from "tests/helpers/specialSkillHarness"
import type { BlinkEnemyStub } from "tests/helpers/specialSkillHarness"
import {
  cleaveImpactEndMs,
  cleaveJumpHeight,
  cleaveShadowScale,
  crackAlpha,
  crackFrame,
  skillHitDamage,
  spikeFrame,
  spikeRingPoint,
} from "@/data/specialSkills.rules"
import {
  CLEAVE_JUMP_MS,
  CLEAVE_RADIUS,
  CLEAVE_SHADOW_OFFSET_Y,
  CLEAVE_SHAKE_INTENSITY,
  CLEAVE_SHAKE_MS,
  CRACK_DEPTH,
  CRACK_WIDTH_PX,
  DUST_RING_ALPHA,
  DUST_RING_DEPTH,
  DUST_RING_MS,
  DUST_RING_START_SCALE,
  SPIKE_DEPTH,
  SPIKE_INNER_COUNT,
  SPIKE_OUTER_COUNT,
  SPIKE_OUTER_DELAY_MS,
  SPIKE_WIDTH_PX,
} from "@/data/specialSkills.config"
import {
  EARTH_SPIKE_FRAMES,
  EFFECTS_ATLAS_KEY,
  GROUND_HIT_FRAMES,
} from "@/game/effects/effectAssets"

// Feature 027 T006 (US1 AS1, AS5): Titan's Cleave is a 12x area hit of 220 px at the hero, with a
// crit per target. Enemies are pushed; bosses are damaged and never pushed. T018: the hit lands when
// the 0.6 s jump ends (SC-006), so these tests run the jump with `landCleave` first.

afterEach(() => {
  vi.restoreAllMocks()
})

const makeTarget = (x: number, y: number, killedByHit = false): BlinkEnemyStub => ({
  alive: true,
  spawnCount: 1,
  hp: 1000,
  takeDamage: vi.fn(() => false),
  sprite: { x, y, body: { velocity: { x: 0, y: 0 }, setVelocity: vi.fn() } },
  applyDamage: vi.fn(() => killedByHit),
})

type Subject = ReturnType<typeof makeSystem>

/** Taps the skill and runs the whole jump, so the landing (and its damage) has happened. */
const landCleave = (subject: Subject): void => {
  subject.useSkill()
  subject.system.update(CLEAVE_JUMP_MS)
}

describe("Titan's Cleave damage", () => {
  it("hits every enemy and boss within 220 px for 12x atk and pushes the enemies only", () => {
    const enemyInside = makeTarget(219, 0)
    const enemyOutside = makeTarget(221, 0)
    const boss = makeTarget(0, 200)
    const subject = makeSystem("warrior", [enemyInside, enemyOutside], () => 0.99, 0, [boss])
    Object.assign(subject.player, { atk: 40, critChance: 0.5, critRollChance: 0.5, critDmg: 2 })

    landCleave(subject)

    const expected = skillHitDamage(40, 12, false, 2)
    expect(expected).toBe(480)
    expect(enemyInside.applyDamage).toHaveBeenCalledWith(expected)
    expect(boss.applyDamage).toHaveBeenCalledWith(expected)
    expect(enemyOutside.applyDamage).not.toHaveBeenCalled()
    expect(enemyInside.sprite.body.setVelocity).toHaveBeenCalledWith(500, 0)
    expect(boss.sprite.body.setVelocity).not.toHaveBeenCalled()
  })

  it("rolls the crit per target and shows one number each", () => {
    const first = makeTarget(10, 0)
    const second = makeTarget(20, 0)
    const boss = makeTarget(30, 0)
    const rolls = [0.1, 0.9, 0.2]
    const subject = makeSystem("warrior", [first, second], () => rolls.shift() ?? 0.99, 0, [boss])
    Object.assign(subject.player, { atk: 40, critChance: 0.5, critRollChance: 0.5, critDmg: 2 })

    landCleave(subject)

    expect(subject.onDamageDealt).toHaveBeenCalledTimes(3)
    expect(subject.onDamageDealt).toHaveBeenNthCalledWith(1, 10, 0, 960, true)
    expect(subject.onDamageDealt).toHaveBeenNthCalledWith(2, 20, 0, 480, false)
    expect(subject.onDamageDealt).toHaveBeenNthCalledWith(3, 30, 0, 960, true)
  })

  it("routes killed enemies and bosses to their callbacks", () => {
    const enemy = makeTarget(10, 0, true)
    const boss = makeTarget(20, 0, true)
    const subject = makeSystem("warrior", [enemy], () => 0.99, 0, [boss])

    landCleave(subject)

    expect(subject.onEnemyKilled).toHaveBeenCalledWith(enemy)
    expect(subject.onBossKilled).toHaveBeenCalledWith(boss)
  })

  it("keeps the 5 s cooldown (FR-006)", () => {
    const subject = makeSystem("warrior")
    subject.useSkill()
    expect(subject.cooldownSpy).toHaveBeenCalledWith({ remainingMs: 5000, cooldownMs: 5000 })
  })
})

// ---- T018 (US4; FR-022, FR-003, SC-006; research R10): the jump and the landing damage ----------

const FRAME_MS = 1000 / 60

describe("Titan's Cleave jump (T018)", () => {
  it("plays Jump Start then Jump Loop and deals nothing at the tap", () => {
    const enemy = makeTarget(10, 0)
    const subject = makeSystem("warrior", [enemy])

    subject.useSkill()

    expect(subject.player.playSkillClip).toHaveBeenCalledWith("JumpStart", "JumpLoop")
    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(subject.onDamageDealt).not.toHaveBeenCalled()
  })

  it("lifts the hero by cleaveJumpHeight: 55 px at 400 ms, 0 at 600 ms", () => {
    const subject = makeSystem("warrior")
    subject.useSkill()

    subject.system.update(200)
    expect(subject.player.setLift).toHaveBeenLastCalledWith(expect.closeTo(cleaveJumpHeight(200)))
    subject.system.update(200)
    expect(subject.player.setLift).toHaveBeenLastCalledWith(expect.closeTo(55))
    subject.system.update(200)
    expect(subject.player.setLift).toHaveBeenLastCalledWith(0)
  })

  it("shows the shadow at the feet during the jump only, scaled by cleaveShadowScale", () => {
    const subject = makeSystem("warrior")
    subject.player.container.x = 40
    subject.player.container.y = 70
    const shadow = subject.scene.add.image.mock.results[0].value
    expect(shadow.visible).toBe(false)

    subject.useSkill()
    expect(shadow.visible).toBe(true)
    subject.system.update(400)

    expect(shadow.scaleX).toBeCloseTo(cleaveShadowScale(55))
    expect(shadow.x).toBe(40)
    expect(shadow.y).toBe(70 + CLEAVE_SHADOW_OFFSET_Y)
    expect(shadow.depth).toBe(5)

    subject.system.update(200)
    expect(shadow.visible).toBe(false)
  })

  it("hits once at 600 ms (within a frame), centred on the hero's position then", () => {
    const farFromStart = makeTarget(1100, 0)
    const atStart = makeTarget(0, 0)
    const subject = makeSystem("warrior", [farFromStart, atStart])
    subject.useSkill()

    subject.system.update(CLEAVE_JUMP_MS - FRAME_MS - 1)
    expect(farFromStart.applyDamage).not.toHaveBeenCalled()
    expect(atStart.applyDamage).not.toHaveBeenCalled()

    // The hero moved during the jump; the landing happens one frame later.
    subject.player.container.x = 1000
    subject.system.update(FRAME_MS + 1)

    expect(farFromStart.applyDamage).toHaveBeenCalledTimes(1)
    expect(atStart.applyDamage).not.toHaveBeenCalled()
    expect(subject.player.endSkillClip).toHaveBeenCalledTimes(1)
    expect(subject.player.setLift).toHaveBeenLastCalledWith(0)

    subject.system.update(5000)
    expect(farFromStart.applyDamage).toHaveBeenCalledTimes(1)
  })

  it("rejects a second use while the cooldown runs (FR-028)", () => {
    const subject = makeSystem("warrior")
    subject.useSkill()
    subject.system.update(100)

    subject.useSkill()

    expect(subject.player.playSkillClip).toHaveBeenCalledTimes(1)
  })
})

// ---- T019 (US4; FR-023, FR-024, FR-025): the impact art ------------------------------------------

const spritesOf = (subject: Subject) =>
  subject.scene.add.sprite.mock.results.map((result: { value: unknown }) => result.value) as Array<{
    x: number
    y: number
    scaleX: number
    alpha: number
    depth: number
    visible: boolean
    flipX: boolean
    frameName: string
  }>
const crackOf = (subject: Subject) =>
  spritesOf(subject).filter((sprite) => sprite.frameName?.startsWith("groundHit/"))[0]
const spikesOf = (subject: Subject) =>
  spritesOf(subject).filter((sprite) => sprite.frameName?.startsWith("earthSpike/"))
const dustOf = (subject: Subject) => subject.scene.add.image.mock.results[1].value
const sourceWidth = (subject: Subject, frame: string): number =>
  (
    subject.scene.textures.getFrame as unknown as (
      key: string,
      name: string
    ) => { realWidth: number }
  )(EFFECTS_ATLAS_KEY, frame).realWidth

describe("Titan's Cleave impact art (T019)", () => {
  it("shakes the camera once on landing", () => {
    const subject = makeSystem("warrior")
    subject.useSkill()
    subject.system.update(CLEAVE_JUMP_MS - 1)
    expect(subject.scene.cameras.main.shake).not.toHaveBeenCalled()

    subject.system.update(1)
    subject.system.update(300)

    expect(subject.scene.cameras.main.shake).toHaveBeenCalledTimes(1)
    expect(subject.scene.cameras.main.shake).toHaveBeenCalledWith(
      CLEAVE_SHAKE_MS,
      CLEAVE_SHAKE_INTENSITY
    )
    expect(CLEAVE_SHAKE_MS).toBe(250)
    expect(CLEAVE_SHAKE_INTENSITY).toBe(0.004)
  })

  it("steps the crack frames, fades it and hides it", () => {
    const subject = makeSystem("warrior")
    subject.player.container.x = 30
    subject.player.container.y = -20
    const crack = crackOf(subject)
    expect(crack.visible).toBe(false)
    landCleave(subject)

    expect(crack.visible).toBe(true)
    expect(crack.depth).toBe(CRACK_DEPTH)
    expect(crack.x).toBe(30)
    expect(crack.y).toBe(-20)
    expect(crack.scaleX).toBeCloseTo(CRACK_WIDTH_PX / sourceWidth(subject, GROUND_HIT_FRAMES[0]))

    const count = GROUND_HIT_FRAMES.length
    subject.system.update(100)
    expect(crack.frameName).toBe(GROUND_HIT_FRAMES[crackFrame(100, count)])
    expect(crack.alpha).toBe(1)

    subject.system.update(700)
    expect(crack.frameName).toBe(GROUND_HIT_FRAMES[count - 1])
    expect(crack.alpha).toBeCloseTo(crackAlpha(800, count))
    expect(crack.alpha).toBeLessThan(1)
    expect(crack.visible).toBe(true)

    subject.system.update(400)
    expect(crack.visible).toBe(false)
  })

  it("spreads the dust ring to the Cleave radius and fades it over 400 ms", () => {
    const subject = makeSystem("warrior")
    const dust = dustOf(subject)
    expect(dust.visible).toBe(false)
    landCleave(subject)

    expect(dust.visible).toBe(true)
    expect(dust.depth).toBe(DUST_RING_DEPTH)
    expect(dust.scaleX).toBeCloseTo(DUST_RING_START_SCALE)
    expect(dust.alpha).toBeCloseTo(DUST_RING_ALPHA)

    subject.system.update(DUST_RING_MS / 2)
    expect(dust.scaleX).toBeGreaterThan(DUST_RING_START_SCALE)
    expect(dust.scaleX).toBeLessThan(1)
    expect(dust.alpha).toBeCloseTo(DUST_RING_ALPHA / 2)

    subject.system.update(DUST_RING_MS / 2)
    expect(dust.visible).toBe(false)
    expect(CLEAVE_RADIUS).toBe(220)
  })

  it("starts 8 inner spikes at once and 12 outer ones 100 ms later, mirrored alternately", () => {
    const subject = makeSystem("warrior")
    subject.player.container.x = 15
    subject.player.container.y = 25
    landCleave(subject)
    const spikes = spikesOf(subject)
    const inner = spikes.slice(0, SPIKE_INNER_COUNT)
    const outer = spikes.slice(SPIKE_INNER_COUNT)
    expect(spikes).toHaveLength(SPIKE_INNER_COUNT + SPIKE_OUTER_COUNT)

    expect(inner.every((spike) => spike.visible)).toBe(true)
    expect(outer.every((spike) => !spike.visible)).toBe(true)
    expect(inner.every((spike) => spike.depth === SPIKE_DEPTH)).toBe(true)
    expect(SPIKE_DEPTH).toBe(11)
    const point = { x: 0, y: 0 }
    inner.forEach((spike, index) => {
      spikeRingPoint("inner", index, point)
      expect(spike.x).toBeCloseTo(15 + point.x)
      expect(spike.y).toBeCloseTo(25 + point.y)
      expect(spike.flipX).toBe(index % 2 === 1)
      expect(spike.scaleX).toBeCloseTo(SPIKE_WIDTH_PX / sourceWidth(subject, EARTH_SPIKE_FRAMES[0]))
    })

    subject.system.update(SPIKE_OUTER_DELAY_MS)
    expect(outer.every((spike) => spike.visible)).toBe(true)
    outer.forEach((spike, index) => {
      spikeRingPoint("outer", index, point)
      expect(spike.x).toBeCloseTo(15 + point.x)
      expect(spike.flipX).toBe(index % 2 === 1)
    })
  })

  it("follows spikeFrame and hides each spike once it has sunk", () => {
    const subject = makeSystem("warrior")
    landCleave(subject)
    const [innerSpike] = spikesOf(subject)
    const outerSpike = spikesOf(subject)[SPIKE_INNER_COUNT]
    const count = EARTH_SPIKE_FRAMES.length

    subject.system.update(250)
    expect(innerSpike.frameName).toBe(EARTH_SPIKE_FRAMES[spikeFrame(250, count)])
    expect(outerSpike.frameName).toBe(EARTH_SPIKE_FRAMES[spikeFrame(150, count)])

    subject.system.update(500)
    expect(innerSpike.frameName).toBe(EARTH_SPIKE_FRAMES[spikeFrame(750, count)])

    // The inner spike ends at 950 ms, the outer one at 1050 ms.
    subject.system.update(250)
    expect(innerSpike.visible).toBe(false)
    expect(outerSpike.visible).toBe(true)
    subject.system.update(100)
    expect(outerSpike.visible).toBe(false)
  })

  it("keeps the impact art until the last part reports done and hides it then", () => {
    const subject = makeSystem("warrior")
    landCleave(subject)
    const outerSpike = spikesOf(subject)[SPIKE_INNER_COUNT]
    const endMs = cleaveImpactEndMs(GROUND_HIT_FRAMES.length, EARTH_SPIKE_FRAMES.length)

    subject.system.update(endMs - 1)
    expect(crackOf(subject).visible || outerSpike.visible).toBe(true)

    subject.system.update(1)
    expect(crackOf(subject).visible).toBe(false)
    expect(dustOf(subject).visible).toBe(false)
    expect(spikesOf(subject).every((spike) => !spike.visible)).toBe(true)
  })

  it("draws no ring and adds no object, texture, tween or timer per cast (FR-025)", () => {
    const subject = makeSystem("warrior")
    const counts = () => [
      subject.scene.add.graphics.mock.calls.length,
      subject.scene.add.sprite.mock.calls.length,
      subject.scene.add.image.mock.calls.length,
      subject.scene.make.graphics.mock.calls.length,
      subject.scene.tweens.add.mock.calls.length,
      subject.scene.time.delayedCall.mock.calls.length,
    ]
    const before = counts()

    landCleave(subject)
    subject.system.update(2000)

    expect(counts()).toEqual(before)
    expect(subject.graphicsStubs).toHaveLength(0)
  })

  it("leaves nothing visible when the landing's last step clears the skill (final boss kill)", () => {
    const boss = makeTarget(10, 0, true)
    const subject = makeSystem("warrior", [], () => 0.99, 0, [boss])
    subject.onBossKilled.mockImplementation(() => subject.system.clear())

    landCleave(subject)

    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    const shadow = subject.scene.add.image.mock.results[0].value
    expect(shadow.visible).toBe(false)
    expect(dustOf(subject).visible).toBe(false)
    expect(crackOf(subject).visible).toBe(false)
    expect(spikesOf(subject).every((spike) => !spike.visible)).toBe(true)
    subject.system.update(100)
    expect(crackOf(subject).visible).toBe(false)
    expect(spikesOf(subject).every((spike) => !spike.visible)).toBe(true)
  })
})

// ---- T020 (US4 AS5; FR-026): teardown ------------------------------------------------------------

describe("Titan's Cleave teardown (T020)", () => {
  it("clear() during the jump: no damage later, lift 0, clip ended, shadow hidden", () => {
    const enemy = makeTarget(10, 0)
    const subject = makeSystem("warrior", [enemy])
    subject.useSkill()
    subject.system.update(300)

    subject.system.clear()
    subject.system.update(5000)

    expect(enemy.applyDamage).not.toHaveBeenCalled()
    expect(subject.player.setLift).toHaveBeenLastCalledWith(0)
    expect(subject.player.endSkillClip).toHaveBeenCalled()
    expect(subject.scene.add.image.mock.results[0].value.visible).toBe(false)
    expect(subject.scene.cameras.main.shake).not.toHaveBeenCalled()
  })

  it("clear() during the impact hides the crack, ring and spikes for good", () => {
    const subject = makeSystem("warrior")
    landCleave(subject)
    subject.system.update(150)

    subject.system.clear()
    subject.system.update(100)

    expect(crackOf(subject).visible).toBe(false)
    expect(dustOf(subject).visible).toBe(false)
    expect(spikesOf(subject).every((spike) => !spike.visible)).toBe(true)
  })

  it("clear() is safe with nothing out and twice", () => {
    const subject = makeSystem("warrior")
    expect(() => {
      subject.system.clear()
      subject.system.clear()
    }).not.toThrow()
  })
})
