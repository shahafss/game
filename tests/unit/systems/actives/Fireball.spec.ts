import { afterEach, describe, expect, it, vi } from "vitest"
import { Fireball } from "@/game/systems/actives/Fireball"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { AreaHit } from "@/game/systems/skills/skillHits"
import {
  FIRE_EXPLOSION_FRAMES,
  FIREBALL_BURST_FRAMES,
  METEOR_FRAMES,
  SKILLS_ATLAS_KEY,
} from "@/game/effects/skillAssets"
import {
  BOSS_CELL_WEIGHT,
  EXPLOSION_POOL_SIZE,
  FIREBALL_LEVELS,
  METEOR_CELL_PX,
  METEOR_FALL_MS,
  METEOR_GRID_HALF_PX,
  METEOR_POOL_SIZE,
  METEOR_REPEAT_OFFSET_PX,
  METEOR_STAGGER_MS,
  METEOR_STRIKE,
} from "@/data/activeSkills.config"
import { fanAngle } from "@/data/activeSkills.rules"
import {
  FIRE_EXPLOSION_FPS,
  FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS,
  FIREBALL_BODY_RADIUS_PX,
  FIREBALL_BURST_FPS,
  FIREBALL_BURST_WIDTH_PER_RADIUS,
  FIREBALL_SIZE_PX,
  METEOR_ART_ANGLE_DEG,
  METEOR_HEAD_OFFSET_SHARE,
  METEOR_LENGTH_PX,
  METEOR_SHADOW_TEXTURE_KEY,
} from "@/data/skillArt.config"
import { METEOR_FALL_OFFSET_X, METEOR_FALL_OFFSET_Y } from "@/data/activeSkills.config"
import {
  createSceneStub,
  PHONE_VIEW_AT_ORIGIN,
  setStubWorldView,
} from "../../../helpers/phaserStub"
import {
  asProjectile,
  makeActiveContext,
  makeFakeProjectile,
  makeTarget,
  runSkill,
} from "../../../helpers/activeSkillHarness"
import type { TargetStub } from "../../../helpers/activeSkillHarness"
import { REF_DISTANCE_PX, singleTargetRate } from "../../data/helpers/singleTargetRate"

// Feature 028 T018 (FR-008; research R5 and R6; data-model §5): Fireball -> Meteor Strike.

afterEach(() => {
  vi.restoreAllMocks()
})

const REAL_HIT_AREA = SkillHits.prototype.hitArea

const makeFireball = (
  level: number,
  options: Parameters<typeof makeActiveContext>[0] = {},
  shadowTextureExists = true
) => {
  const scene = createSceneStub()
  vi.mocked(scene.textures.exists).mockImplementation(() => shadowTextureExists)
  const harness = makeActiveContext({ ...options, scene })
  // Every area hit, recorded as a copy (the skill refills one member), and still carried out.
  const areaHits: AreaHit[] = []
  vi.spyOn(SkillHits.prototype, "hitArea").mockImplementation(function (this: SkillHits, hit) {
    areaHits.push({ ...hit })
    REAL_HIT_AREA.call(this, hit)
  })
  const skill = new Fireball(harness.context)
  skill.setLevel(level)
  const constructedSprites = vi.mocked(scene.add.sprite).mock.results.length
  return { ...harness, skill, scene, areaHits, constructedSprites }
}

/** The explosion sprites currently shown (the first sprites the skill created). */
const visibleExplosions = (scene: ReturnType<typeof createSceneStub>): number =>
  vi
    .mocked(scene.add.sprite)
    .mock.results.slice(0, EXPLOSION_POOL_SIZE)
    .filter((result) => (result.value as { visible: boolean }).visible).length

const cellCentre = (value: number): number =>
  -METEOR_GRID_HALF_PX +
  (Math.floor((value + METEOR_GRID_HALF_PX) / METEOR_CELL_PX) + 0.5) * METEOR_CELL_PX

describe("Fireball levels 1-4", () => {
  it.each([1, 2, 3, 4])("level %i fires its count of explode fireballs", (level) => {
    const config = FIREBALL_LEVELS[level - 1]
    const { skill, shots } = makeFireball(level, { enemies: [makeTarget(0, 300)] })

    runSkill(skill, config.cooldownMs - 10)
    expect(shots).toHaveLength(0)
    runSkill(skill, 10)

    expect(shots).toHaveLength(config.count)
    shots.forEach((shot, index) => {
      const angle = fanAngle(index, config.count, config.spreadDeg, Math.PI / 2)
      expect(shot.dirX).toBeCloseTo(Math.cos(angle), 9)
      expect(shot.dirY).toBeCloseTo(Math.sin(angle), 9)
      expect(shot.mode).toBe("explode")
      expect(shot.look).toBe("fireball")
      expect(shot.speed).toBe(config.speed)
      expect(shot.rangeMs).toBe(config.rangeMs)
      expect(shot.damageMultiplier).toBe(config.multiplier)
      expect(shot.skillTag).toBe(config.explosionRadius)
      expect(shot.activeSkill).toBe(skill)
    })
  })

  it("draws the ball 102 px (3 x) with a body radius of 42, and fires it at that size", () => {
    const { skill, shots } = makeFireball(1, { enemies: [makeTarget(0, 300)] })

    runSkill(skill, FIREBALL_LEVELS[0].cooldownMs)

    expect(FIREBALL_SIZE_PX).toBe(102)
    expect(FIREBALL_BODY_RADIUS_PX).toBe(42)
    expect(shots[0].sizePx).toBe(102)
  })

  it("with no target it fires nothing, keeps the cooldown and fires when one appears", () => {
    const { skill, shots, enemies } = makeFireball(1)

    runSkill(skill, 5_000)
    expect(shots).toHaveLength(0)
    enemies.push(makeTarget(200, 0))
    runSkill(skill, 10)

    expect(shots).toHaveLength(1)
  })

  it("a cooldownFactor of 0.7 shortens the period by 30%", () => {
    const { skill, shots } = makeFireball(1, { enemies: [makeTarget(200, 0)] })

    runSkill(skill, 1_390, { cooldownFactor: 0.7 })
    expect(shots).toHaveLength(0)
    runSkill(skill, 20, { cooldownFactor: 0.7 })

    expect(shots).toHaveLength(1)
  })

  it("a hit explodes once centred on the struck target with the level's radius, bosses included", () => {
    const enemy = makeTarget(100, 0)
    const boss = makeTarget(120, 10)
    const far = makeTarget(400, 0)
    const { skill, areaHits, callbacks } = makeFireball(2, {
      enemies: [enemy, far],
      bosses: [boss],
    })
    const fireball = makeFakeProjectile(60, 0)
    fireball.damageMultiplier = FIREBALL_LEVELS[1].multiplier
    fireball.skillTag = FIREBALL_LEVELS[1].explosionRadius

    const released = skill.resolveHit(asProjectile(fireball), enemy as never, false, false)

    expect(released).toBe(true)
    expect(areaHits).toHaveLength(1)
    expect(areaHits[0]).toMatchObject({
      centreX: 100,
      centreY: 0,
      radius: 70,
      multiplier: FIREBALL_LEVELS[1].multiplier,
      knockback: 0,
    })
    expect(enemy.applyDamage).toHaveBeenCalledTimes(1)
    expect(boss.applyDamage).toHaveBeenCalledTimes(1)
    expect(far.applyDamage).not.toHaveBeenCalled()
    expect(callbacks.onDamageDealt).toHaveBeenCalledTimes(2)
  })

  it("rolls the explosion's crit once per target at critRollChance, not critChance (feature 036)", () => {
    const enemies = [makeTarget(100, 0), makeTarget(110, 10), makeTarget(120, -10)]
    const { skill, callbacks } = makeFireball(1, {
      enemies,
      rolls: [0.2, 0.4, 0.29],
      atk: 40,
      critChance: 0.9,
      critRollChance: 0.3,
    })
    const fireball = makeFakeProjectile(60, 0)
    fireball.damageMultiplier = FIREBALL_LEVELS[0].multiplier
    fireball.skillTag = FIREBALL_LEVELS[0].explosionRadius

    skill.resolveHit(asProjectile(fireball), enemies[0] as never, false, false)

    expect(callbacks.onDamageDealt.mock.calls.map((call) => call[3])).toEqual([true, false, true])
  })

  it("a shield block explodes at the contact point (centre + direction x 42), the range end at the ball", () => {
    // Ball at (40, 0) flying right: contact (82, 0). The shield stands 80 px from the ball (out of
    // reach of an explosion at the ball, 60) and 38 px from the contact point.
    const shield = makeTarget(120, 0)
    const { skill, areaHits, scene } = makeFireball(1, { enemies: [shield] })
    const blocked = makeFakeProjectile(40, 0)
    blocked.dirX = 1
    blocked.dirY = 0
    blocked.damageMultiplier = 1.6
    blocked.skillTag = 60
    const expired = makeFakeProjectile(-200, 40)
    expired.dirX = 0
    expired.dirY = 1
    expired.damageMultiplier = 1.6
    expired.skillTag = 60

    const released = skill.resolveHit(asProjectile(blocked), shield as never, false, true)
    skill.onExpired(asProjectile(expired))

    expect(released).toBe(true)
    expect(areaHits.map((hit) => [hit.centreX, hit.centreY])).toEqual([
      [40 + FIREBALL_BODY_RADIUS_PX, 0],
      [-200, 40],
    ])
    expect(shield.applyDamage).toHaveBeenCalledTimes(1)
    expect(visibleExplosions(scene)).toBe(2)
  })

  it.each([1, 2, 3, 4])(
    "level %i: a boss (body 50) touched by the body-42 ball takes the explosion, centred on the boss",
    (level) => {
      // Centres 42 + 50 = 92 px apart: the ball touches the boss and has not reached its centre
      const boss = makeTarget(92, 0)
      const { skill, areaHits, scene } = makeFireball(level, { bosses: [boss] })
      const ball = makeFakeProjectile(0, 0)
      ball.dirX = 1
      ball.damageMultiplier = FIREBALL_LEVELS[level - 1].multiplier
      ball.skillTag = FIREBALL_LEVELS[level - 1].explosionRadius

      skill.resolveHit(asProjectile(ball), boss as never, true, false)

      expect(areaHits).toHaveLength(1)
      expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([92, 0])
      expect(boss.applyDamage).toHaveBeenCalledTimes(1)
      // The art plays on the boss (the first sprite is the first explosion slot)
      const sprite = vi.mocked(scene.add.sprite).mock.results[0].value as { visible: boolean }
      expect(sprite.visible).toBe(true)
    }
  )

  it("a struck enemy is the explosion centre, not the ball", () => {
    const enemy = makeTarget(70, 20)
    const { skill, areaHits } = makeFireball(1, { enemies: [enemy] })
    const ball = makeFakeProjectile(40, 0)
    ball.dirX = 1
    ball.skillTag = 60

    skill.resolveHit(asProjectile(ball), enemy as never, false, false)

    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([70, 20])
  })

  it("plays one pooled explosion per blast as the 14 flame2 burst frames at 30 fps, then hides it", () => {
    const { skill, scene } = makeFireball(1, { enemies: [makeTarget(100, 0)] })
    const fireball = makeFakeProjectile(100, 20)
    fireball.skillTag = 60

    skill.onExpired(asProjectile(fireball))

    const sprite = vi.mocked(scene.add.sprite).mock.results[0].value as {
      visible: boolean
      x: number
      y: number
      scaleX: number
      originX: number
      originY: number
      frameName: string
    }
    expect(sprite.visible).toBe(true)
    // One scale for the whole animation: the widest of the 14 frames (the stub's 7th, 400 px) is
    // 3.4 x the 60 px radius across
    expect(FIREBALL_BURST_WIDTH_PER_RADIUS).toBe(3.4)
    expect(FIREBALL_BURST_FRAMES).toHaveLength(14)
    const scale = (60 * FIREBALL_BURST_WIDTH_PER_RADIUS) / 400
    expect(sprite.scaleX).toBeCloseTo(scale, 9)
    // Placed once on the explosion point, origin 0.5, no trim offset (Phaser anchors a trimmed
    // frame on its source canvas)
    expect([sprite.originX, sprite.originY]).toEqual([0.5, 0.5])
    expect([sprite.x, sprite.y]).toEqual([100, 20])
    expect(sprite.frameName).toBe(FIREBALL_BURST_FRAMES[0])
    expect(FIREBALL_BURST_FPS).toBe(30)
    skill.update(100, 1)
    expect(sprite.frameName).toBe(FIREBALL_BURST_FRAMES[3])
    // Frames with other trims play and the sprite does not move
    skill.update(100, 1)
    expect(sprite.frameName).toBe(FIREBALL_BURST_FRAMES[6])
    expect(sprite.scaleX).toBeCloseTo(scale, 9)
    expect([sprite.x, sprite.y]).toEqual([100, 20])
    skill.update(260, 1)
    expect(sprite.visible).toBe(true)
    skill.update(100, 1)
    expect(sprite.visible).toBe(false)
    expect(vi.mocked(scene.add.sprite).mock.calls[0][2]).toBe(SKILLS_ATLAS_KEY)
  })

  describe("a pooled explosion sprite changes look with its use", () => {
    const meteorScale =
      (METEOR_STRIKE.explosionRadius * FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS) / 428
    const burstScale = (60 * FIREBALL_BURST_WIDTH_PER_RADIUS) / 400
    const roundMs = METEOR_STRIKE.cooldownMs + METEOR_FALL_MS + 4 * METEOR_STAGGER_MS

    const firstSlot = (scene: ReturnType<typeof createSceneStub>) =>
      vi.mocked(scene.add.sprite).mock.results[0].value as {
        visible: boolean
        x: number
        y: number
        scaleX: number
        frameName: string
      }

    it("a meteor impact, then a fireball blast: the Fire Explosion offset is cleared", () => {
      const { skill, scene, areaHits } = makeFireball(5, { enemies: [makeTarget(100, 0)] })
      const slot = firstSlot(scene)

      const elapsedMs = runSkill(skill, roundMs)
      expect(slot.scaleX).toBeCloseTo(meteorScale, 9)
      expect(FIRE_EXPLOSION_FRAMES).toContain(slot.frameName)
      // The visible-centre offset of the first Fire Explosion frame (-40, +20 px) is applied
      expect(slot.x).toBeCloseTo(areaHits[0].centreX + 40 * meteorScale, 9)
      expect(slot.y).toBeCloseTo(areaHits[0].centreY - 20 * meteorScale, 9)

      // Every explosion finishes, then a fireball blast takes the same first free slot
      runSkill(skill, 1_000, { startMs: elapsedMs })
      const ball = makeFakeProjectile(10, 20)
      ball.skillTag = 60
      skill.onExpired(asProjectile(ball))

      expect(slot.scaleX).toBeCloseTo(burstScale, 9)
      expect(slot.frameName).toBe(FIREBALL_BURST_FRAMES[0])
      expect([slot.x, slot.y]).toEqual([10, 20])
    })

    it("a fireball blast, then a meteor impact: the frames, rate, scale and offset return", () => {
      const { skill, scene, areaHits } = makeFireball(5, { enemies: [makeTarget(100, 0)] })
      const slot = firstSlot(scene)
      const ball = makeFakeProjectile(10, 20)
      ball.skillTag = 60
      skill.onExpired(asProjectile(ball))
      expect(slot.frameName).toBe(FIREBALL_BURST_FRAMES[0])
      skill.update(600, 1)
      expect(areaHits).toHaveLength(1)

      // Step to the frame of the first meteor impact (it starts its clock in that frame)
      let elapsedMs = 600
      while (areaHits.length < 2 && elapsedMs < 600 + roundMs) {
        elapsedMs += 10
        skill.update(10, 1)
      }

      expect(areaHits).toHaveLength(2)
      expect(slot.scaleX).toBeCloseTo(meteorScale, 9)
      expect(slot.frameName).toBe(FIRE_EXPLOSION_FRAMES[0])
      expect(slot.x).toBeCloseTo(areaHits[1].centreX + 40 * meteorScale, 9)
      expect(slot.y).toBeCloseTo(areaHits[1].centreY - 20 * meteorScale, 9)
      // 24 fps (not the burst's 30): clock 10 ms now; 80 ms is frame 1, and 12 frames last 500 ms
      expect(FIRE_EXPLOSION_FPS).toBe(24)
      skill.update(70, 1)
      expect(slot.frameName).toBe(FIRE_EXPLOSION_FRAMES[1])
      skill.update(370, 1)
      expect(slot.visible).toBe(true)
      expect(slot.frameName).toBe(FIRE_EXPLOSION_FRAMES[10])
      skill.update(70, 1)
      expect(slot.visible).toBe(false)
    })
  })

  it("the Fire Explosion keeps its look constants", () => {
    expect(FIRE_EXPLOSION_FPS).toBe(24)
    expect(FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS).toBe(2)
    expect(FIRE_EXPLOSION_FRAMES).toHaveLength(12)
  })

  it("a full explosion pool skips the picture, still deals the damage, and creates no sprite", () => {
    const enemy = makeTarget(100, 0)
    const { skill, scene, areaHits, constructedSprites } = makeFireball(1, { enemies: [enemy] })
    const fireball = makeFakeProjectile(100, 0)
    fireball.skillTag = 60

    for (let i = 0; i < EXPLOSION_POOL_SIZE + 1; i++) skill.onExpired(asProjectile(fireball))

    expect(visibleExplosions(scene)).toBe(EXPLOSION_POOL_SIZE)
    expect(areaHits).toHaveLength(EXPLOSION_POOL_SIZE + 1)
    expect(enemy.applyDamage).toHaveBeenCalledTimes(EXPLOSION_POOL_SIZE + 1)
    expect(vi.mocked(scene.add.sprite).mock.results).toHaveLength(constructedSprites)
  })

  it("clear() hides every explosion", () => {
    const { skill, scene } = makeFireball(1, { enemies: [makeTarget(100, 0)] })
    const fireball = makeFakeProjectile(100, 0)
    fireball.skillTag = 60
    skill.onExpired(asProjectile(fireball))

    skill.clear()

    expect(visibleExplosions(scene)).toBe(0)
  })
})

describe("Meteor Strike (level 5)", () => {
  /** Enemies in four clusters of 5, 3, 2 and 1 around the hero. */
  const makeCrowd = (): TargetStub[] => [
    ...Array.from({ length: 5 }, (_unused, index) => makeTarget(200 + index, 10)),
    ...Array.from({ length: 3 }, (_unused, index) => makeTarget(-300 + index, 200)),
    ...Array.from({ length: 2 }, (_unused, index) => makeTarget(index, -250)),
    makeTarget(350, 300),
  ]

  it("fires no projectile; 4 meteors land on the densest cells, staggered, each with one hit", () => {
    const { skill, shots, areaHits } = makeFireball(5, { enemies: makeCrowd() })

    let elapsedMs = runSkill(skill, METEOR_STRIKE.cooldownMs)
    expect(shots).toHaveLength(0)
    expect(areaHits).toHaveLength(0)

    const landedAt: number[] = []
    const startMs = elapsedMs
    for (let passed = 0; passed < METEOR_FALL_MS + 4 * METEOR_STAGGER_MS; passed += 10) {
      elapsedMs += 10
      const before = areaHits.length
      skill.update(10, 1)
      if (areaHits.length > before) landedAt.push(elapsedMs - startMs)
    }

    expect(areaHits).toHaveLength(4)
    // The k-th meteor lands METEOR_FALL_MS + k * METEOR_STAGGER_MS after the cast (frame-accurate)
    landedAt.forEach((landedMs, index) => {
      expect(landedMs).toBeGreaterThanOrEqual(METEOR_FALL_MS + index * METEOR_STAGGER_MS)
      expect(landedMs).toBeLessThan(METEOR_FALL_MS + index * METEOR_STAGGER_MS + 20)
    })
    // Fullest cell first
    expect(areaHits.map((hit) => [hit.centreX, hit.centreY])).toEqual([
      [cellCentre(200), cellCentre(10)],
      [cellCentre(-300), cellCentre(200)],
      [cellCentre(0), cellCentre(-250)],
      [cellCentre(350), cellCentre(300)],
    ])
    for (const hit of areaHits) {
      expect(hit.radius).toBe(METEOR_STRIKE.explosionRadius)
      expect(hit.multiplier).toBe(METEOR_STRIKE.multiplier)
    }
  })

  it("plays one explosion per impact and shows the meteor and its shadow only while falling", () => {
    const { skill, scene } = makeFireball(5, { enemies: makeCrowd() })
    const sprites = vi
      .mocked(scene.add.sprite)
      .mock.results.map(
        (result) => result.value as { visible: boolean; alpha: number; scaleX: number }
      )
    const meteors = sprites.slice(EXPLOSION_POOL_SIZE)
    let elapsedMs = runSkill(skill, METEOR_STRIKE.cooldownMs)
    elapsedMs = runSkill(skill, METEOR_FALL_MS / 2, { startMs: elapsedMs })
    expect(meteors.some((sprite) => sprite.visible)).toBe(true)
    const shadow = meteors.find((sprite) => sprite.visible && sprite.alpha < 1)
    expect(shadow).toBeDefined()
    runSkill(skill, METEOR_FALL_MS / 2 + 4 * METEOR_STAGGER_MS, { startMs: elapsedMs })

    expect(meteors.some((sprite) => sprite.visible)).toBe(false)
    // Four explosions were started (the earlier ones may have finished playing by now)
    const explosionSprites = sprites.slice(0, EXPLOSION_POOL_SIZE) as unknown as Array<{
      setVisible: { mock: { calls: boolean[][] } }
    }>
    const shown = explosionSprites.reduce(
      (total, sprite) => total + sprite.setVisible.mock.calls.filter(([visible]) => visible).length,
      0
    )
    expect(shown).toBe(4)
  })

  it("a meteor's impact plays the same Fire Explosion at radius 110", () => {
    const { skill, scene } = makeFireball(5, { enemies: [makeTarget(100, 0)] })
    runSkill(skill, METEOR_STRIKE.cooldownMs + METEOR_FALL_MS + 4 * METEOR_STAGGER_MS)

    const explosionSprites = vi
      .mocked(scene.add.sprite)
      .mock.results.slice(0, EXPLOSION_POOL_SIZE)
      .map((result) => result.value as { setFrame: { mock: { calls: string[][] } } })
    const framesSet = explosionSprites.flatMap((sprite) =>
      sprite.setFrame.mock.calls.map((c) => c[0])
    )
    expect(framesSet.length).toBeGreaterThan(0)
    expect(framesSet.every((frame) => FIRE_EXPLOSION_FRAMES.includes(frame))).toBe(true)
    const shown = explosionSprites as unknown as { visible: boolean; scaleX: number }[]
    const drawn = shown.filter((sprite) => sprite.scaleX !== 1)
    expect(drawn.length).toBeGreaterThan(0)
    for (const sprite of drawn) {
      expect(sprite.scaleX).toBeCloseTo(
        (METEOR_STRIKE.explosionRadius * FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS) / 428,
        9
      )
    }
  })

  it("draws the meteor head first: turned by the arrival angle minus 180, 180 px long, centre 0.36 x length behind the fall point", () => {
    const { skill, scene } = makeFireball(5, { enemies: [makeTarget(100, 0)] })
    const meteor = vi.mocked(scene.add.sprite).mock.results[EXPLOSION_POOL_SIZE].value as {
      visible: boolean
      x: number
      y: number
      scaleX: number
      rotation: number
      frameName: string
    }
    const arrival = Math.atan2(-METEOR_FALL_OFFSET_Y, -METEOR_FALL_OFFSET_X)

    runSkill(skill, METEOR_STRIKE.cooldownMs + METEOR_FALL_MS / 2)

    expect(METEOR_ART_ANGLE_DEG).toBe(180)
    expect(METEOR_LENGTH_PX).toBe(180)
    expect(METEOR_HEAD_OFFSET_SHARE).toBe(0.36)
    expect(meteor.visible).toBe(true)
    expect(METEOR_FRAMES).toContain(meteor.frameName)
    expect(meteor.rotation).toBeCloseTo(arrival - Math.PI, 9)
    // The stub meteor frame is 77 x 429: the longest side is drawn 180 px
    expect(meteor.scaleX).toBeCloseTo(METEOR_LENGTH_PX / 429, 9)
    // Half way down the fall: the fall point is the target plus half the fall offset. The cell
    // centre of (100, 0) is the target.
    const target = { x: cellCentre(100), y: cellCentre(0) }
    const fallX = target.x + METEOR_FALL_OFFSET_X * 0.5
    const fallY = target.y + METEOR_FALL_OFFSET_Y * 0.5
    const behind = METEOR_HEAD_OFFSET_SHARE * METEOR_LENGTH_PX
    expect(meteor.x).toBeCloseTo(fallX - Math.cos(arrival) * behind, 6)
    expect(meteor.y).toBeCloseTo(fallY - Math.sin(arrival) * behind, 6)
  })

  it("generates the shadow texture once, only when it does not exist yet", () => {
    const fresh = makeFireball(5, {}, false)
    expect(fresh.scene.make.graphics).toHaveBeenCalledTimes(1)
    expect(
      vi
        .mocked(fresh.scene.add.sprite)
        .mock.calls.filter((call) => call[2] === METEOR_SHADOW_TEXTURE_KEY)
    ).toHaveLength(8)

    const known = makeFireball(5, {}, true)
    expect(known.scene.make.graphics).not.toHaveBeenCalled()
  })

  it("with one boss and no enemies all 4 meteors land on the boss cell, repeats shifted by 24 px", () => {
    const boss = makeTarget(180, 0)
    const { skill, areaHits } = makeFireball(5, { bosses: [boss] })

    runSkill(skill, METEOR_STRIKE.cooldownMs + METEOR_FALL_MS + 4 * METEOR_STAGGER_MS)

    expect(areaHits).toHaveLength(4)
    const cellX = cellCentre(180)
    const cellY = cellCentre(0)
    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([cellX, cellY])
    for (let index = 1; index < 4; index++) {
      const angle = fanAngle(index, 4, 360, 0)
      expect(areaHits[index].centreX).toBeCloseTo(
        cellX + Math.cos(angle) * METEOR_REPEAT_OFFSET_PX,
        9
      )
      expect(areaHits[index].centreY).toBeCloseTo(
        cellY + Math.sin(angle) * METEOR_REPEAT_OFFSET_PX,
        9
      )
    }
    expect(boss.applyDamage).toHaveBeenCalledTimes(4)
  })

  it("a boss outweighs a bigger crowd (BOSS_CELL_WEIGHT)", () => {
    const crowd = Array.from({ length: BOSS_CELL_WEIGHT - 1 }, (_unused, index) =>
      makeTarget(-300 + index, 0)
    )
    const boss = makeTarget(300, 300)
    const { skill, areaHits } = makeFireball(5, { enemies: crowd, bosses: [boss] })

    runSkill(skill, METEOR_STRIKE.cooldownMs + METEOR_FALL_MS)

    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([cellCentre(300), cellCentre(300)])
  })

  it("with no crowd cell but a target in range it aims at that target", () => {
    // 500 px away on a diagonal: inside the 520 px range, outside the +-480 px grid
    const corner = makeTarget(350, 350)
    const { skill, areaHits, scene } = makeFireball(5, { enemies: [corner] })
    // (350, 350) is inside the grid; move it out to test the fallback
    corner.sprite.x = 495
    corner.sprite.y = 100
    // Feature 043, research R7: targets are chosen only inside the visible view, so a desktop view
    // (1920 x 1080) holds the point and the grid and the 520 px range alone decide, as intended
    setStubWorldView(scene, { left: -960, top: -540, right: 960, bottom: 540 })

    runSkill(skill, METEOR_STRIKE.cooldownMs + METEOR_FALL_MS)

    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([495, 100])
  })

  it("with nothing in range it casts nothing and stays ready", () => {
    const { skill, areaHits, enemies } = makeFireball(5)

    runSkill(skill, 5_000)
    expect(areaHits).toHaveLength(0)
    enemies.push(makeTarget(100, 0))
    runSkill(skill, 10 + METEOR_FALL_MS)

    expect(areaHits.length).toBeGreaterThan(0)
  })

  it("a cooldownFactor shortens the cast period like any other skill", () => {
    const { skill, areaHits } = makeFireball(5, { enemies: makeCrowd() })

    runSkill(skill, 1_270 + METEOR_FALL_MS + 4 * METEOR_STAGGER_MS, { cooldownFactor: 0.7 })

    expect(areaHits).toHaveLength(4)
  })

  it("a full meteor pool skips the extra meteors: at most 8 land per fall window, no slot is reused mid-fall", () => {
    const { skill, areaHits, scene, constructedSprites } = makeFireball(5, {
      enemies: makeCrowd(),
    })
    const stepMs = 10
    const landingTimesMs: number[] = []
    let elapsedMs = 0

    // A cooldown of 18 ms: a cast every other frame would pile up far more than 8 meteors
    while (elapsedMs < 4_000) {
      elapsedMs += stepMs
      const before = areaHits.length
      skill.update(stepMs, 0.01)
      for (let landed = before; landed < areaHits.length; landed++) landingTimesMs.push(elapsedMs)
    }

    expect(vi.mocked(scene.add.sprite).mock.results).toHaveLength(constructedSprites)
    // It ran well past the first landings, and landed more than one pool's worth
    expect(landingTimesMs.length).toBeGreaterThan(METEOR_POOL_SIZE)
    // A slot is reserved for the whole fall: the n-th and the (n + 8)-th landing are a fall apart
    for (let index = 0; index + METEOR_POOL_SIZE < landingTimesMs.length; index++) {
      expect(
        landingTimesMs[index + METEOR_POOL_SIZE] - landingTimesMs[index]
      ).toBeGreaterThanOrEqual(METEOR_FALL_MS - stepMs)
    }
    skill.clear()
  })

  it("clear() hides the meteors and their shadows and drops the pending impacts", () => {
    const { skill, areaHits, scene } = makeFireball(5, { enemies: makeCrowd() })
    const elapsedMs = runSkill(skill, METEOR_STRIKE.cooldownMs + 200)

    skill.clear()
    runSkill(skill, 2_000, { startMs: elapsedMs, cooldownFactor: 100 })

    expect(areaHits).toHaveLength(0)
    const sprites = vi
      .mocked(scene.add.sprite)
      .mock.results.map((result) => result.value as { visible: boolean })
    expect(sprites.some((sprite) => sprite.visible)).toBe(false)
  })

  it("the explosion pool is built once, in the constructor", () => {
    const { constructedSprites } = makeFireball(1)
    expect(constructedSprites).toBe(EXPLOSION_POOL_SIZE)
  })
})

describe("Fireball single-target check (FR-011)", () => {
  /** Hits a lone target takes from one cast of the level (explosions that cover it). */
  const hitsFromOneCast = (level: number): number => {
    if (level === 5) {
      const boss = makeTarget(REF_DISTANCE_PX, 0)
      const { skill } = makeFireball(5, { bosses: [boss] })
      runSkill(skill, METEOR_STRIKE.cooldownMs + METEOR_FALL_MS + 4 * METEOR_STAGGER_MS)
      return boss.applyDamage.mock.calls.length
    }
    const enemy = makeTarget(REF_DISTANCE_PX, 0)
    const { skill, shots } = makeFireball(level, { enemies: [enemy] })
    runSkill(skill, FIREBALL_LEVELS[level - 1].cooldownMs)
    for (const shot of shots) {
      const fireball = makeFakeProjectile(REF_DISTANCE_PX, 0)
      fireball.damageMultiplier = shot.damageMultiplier ?? 0
      fireball.skillTag = shot.skillTag ?? 0
      skill.resolveHit(asProjectile(fireball), enemy as never, false, false)
    }
    return enemy.applyDamage.mock.calls.length
  }

  const rowOf = (level: number) =>
    level === 5
      ? ({
          kind: "explosion",
          cooldownMs: METEOR_STRIKE.cooldownMs,
          multiplier: METEOR_STRIKE.multiplier,
          count: METEOR_STRIKE.count,
        } as const)
      : ({
          kind: "explosion",
          cooldownMs: FIREBALL_LEVELS[level - 1].cooldownMs,
          multiplier: FIREBALL_LEVELS[level - 1].multiplier,
          count: FIREBALL_LEVELS[level - 1].count,
        } as const)

  it("the table rises every level and level 5 is at least 1.3 times level 4", () => {
    const rates = [1, 2, 3, 4, 5].map((level) => singleTargetRate(rowOf(level)))

    for (let level = 1; level < 5; level++) expect(rates[level]).toBeGreaterThan(rates[level - 1])
    expect(rates[4]).toBeGreaterThanOrEqual(1.3 * rates[3])
  })

  it("a lone target takes `count` explosions a cast at every level (a lone boss at level 5)", () => {
    for (const level of [1, 2, 3, 4, 5]) {
      expect(hitsFromOneCast(level)).toBe(rowOf(level).count)
    }
  })
})

// Feature 043 T009 (FR-019, SC-007, research R7): the fireballs (levels 1-4) aim and the meteors
// (level 5) count enemies only inside the visible view.
describe("Fireball and the visible view (feature 043)", () => {
  it("does not throw a fireball at an enemy 300 px to the side on a phone even though it is in range", () => {
    const { skill, shots, scene } = makeFireball(1, { enemies: [makeTarget(300, 0)] })
    setStubWorldView(scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, FIREBALL_LEVELS[0].cooldownMs * 2)

    expect(shots).toHaveLength(0)
  })

  it("throws it once the enemy is 20 px inside the view", () => {
    const { skill, shots, scene } = makeFireball(1, { enemies: [makeTarget(175, 0)] })
    setStubWorldView(scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, FIREBALL_LEVELS[0].cooldownMs)

    expect(shots).toHaveLength(FIREBALL_LEVELS[0].count)
  })

  it("drops no meteor on a crowd 300 px to the side on a phone, even inside the grid and range", () => {
    const offViewCrowd = Array.from({ length: 5 }, (_unused, index) => makeTarget(300 + index, 10))
    const { skill, areaHits, scene } = makeFireball(5, { enemies: offViewCrowd })
    setStubWorldView(scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, METEOR_STRIKE.cooldownMs * 2 + METEOR_FALL_MS)

    expect(areaHits).toHaveLength(0)
  })

  it("drops the meteors on the in-view enemy, not on the bigger crowd off the view", () => {
    const offViewCrowd = Array.from({ length: 5 }, (_unused, index) => makeTarget(300 + index, 10))
    const inView = makeTarget(-100, 0)
    const { skill, areaHits, scene } = makeFireball(5, { enemies: [...offViewCrowd, inView] })
    setStubWorldView(scene, PHONE_VIEW_AT_ORIGIN)

    runSkill(skill, METEOR_STRIKE.cooldownMs + METEOR_FALL_MS)

    expect([areaHits[0].centreX, areaHits[0].centreY]).toEqual([cellCentre(-100), cellCentre(0)])
  })
})
