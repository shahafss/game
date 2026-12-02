import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import type { Projectile } from "@/game/entities/Projectile"
import {
  VOLLEY_GLOW_TEXTURE_KEY,
  VOLLEY_SPARKLE_TEXTURE_KEY,
  VOLLEY_SPARKLE_TEXTURE_RADIUS_PX,
  VOLLEY_TRAIL_TEXTURE_KEY,
  VolleyTrailSystem,
} from "@/game/systems/VolleyTrailSystem"
import {
  VOLLEY_ARROW_POOL_SIZE,
  VOLLEY_GLOW_ALPHA,
  VOLLEY_GLOW_COLOR,
  VOLLEY_GLOW_DEPTH,
  VOLLEY_GLOW_HEIGHT_PX,
  VOLLEY_GLOW_WIDTH_PX,
  VOLLEY_SPARKLE_COLOR,
  VOLLEY_SPARKLE_DEPTH,
  VOLLEY_SPARKLE_FADE_MS,
  VOLLEY_SPARKLE_INTERVAL_MS,
  VOLLEY_SPARKLE_MAX_RADIUS_PX,
  VOLLEY_SPARKLE_MIN_RADIUS_PX,
  VOLLEY_SPARKLE_POOL_SIZE,
  VOLLEY_TRAIL_ALPHA,
  VOLLEY_TRAIL_DEPTH,
  VOLLEY_TRAIL_HEAD_COLOR,
  VOLLEY_TRAIL_HEAD_WIDTH_PX,
  VOLLEY_TRAIL_LENGTH_PX,
  VOLLEY_TRAIL_PATH_SAMPLES,
  VOLLEY_TRAIL_TAIL_COLOR,
  VOLLEY_TRAIL_TAIL_WIDTH_PX,
} from "@/data/effectArt.config"
import { countSceneCreations, createSceneStub, type createSpriteStub } from "tests/helpers/phaserStub"

// Feature 040 Revision 1 T020 (spec FR-015a, research R17 and "Revision 1, plan-review round 2"):
// the Hunter's Volley "Gold comet + sparkles" look (preview C). Every volley arrow gets a soft gold
// glow and a gold-to-orange light trail that follow it, and drops a sparkle along its trail every
// 100 ms of game time. Fixed pools (32 glows, 32 trails, 128 sparkles) and the three generated
// textures are made once; attach, update and clear allocate nothing (Principle V).

type SpriteStub = ReturnType<typeof createSpriteStub>
type SceneStub = ReturnType<typeof createSceneStub>
type GraphicsStub = {
  fillStyle: ReturnType<typeof vi.fn>
  fillRect: ReturnType<typeof vi.fn>
  fillEllipse: ReturnType<typeof vi.fn>
  fillTriangle: ReturnType<typeof vi.fn>
  fillCircle: ReturnType<typeof vi.fn>
  generateTexture: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

/** The part of a projectile the system reads: alive, fire generation, flight and its sprite. */
interface FakeArrow {
  alive: boolean
  fireCount: number
  dirX: number
  dirY: number
  sprite: {
    x: number
    y: number
    rotation: number
    body: { center: { x: number; y: number } }
  }
}

/** A volley arrow just fired at (x, y) along the unit vector (dirX, dirY). */
const makeArrow = (x = 0, y = 0, dirX = 1, dirY = 0): FakeArrow => ({
  alive: true,
  fireCount: 1,
  dirX,
  dirY,
  sprite: { x, y, rotation: Math.atan2(dirY, dirX), body: { center: { x, y } } },
})

const asProjectile = (arrow: FakeArrow): Projectile => arrow as unknown as Projectile

/** Where Arcade moved the arrow's body this step (the sprite takes it only after the update). */
const moveBody = (arrow: FakeArrow, x: number, y: number): void => {
  arrow.sprite.body.center.x = x
  arrow.sprite.body.center.y = y
}

const imagesWithTexture = (scene: SceneStub, key: string): SpriteStub[] =>
  scene.add.image.mock.calls
    .map((call, index) => ({ call, image: scene.add.image.mock.results[index].value }))
    .filter(({ call }) => call[2] === key)
    .map(({ image }) => image as SpriteStub)

const build = (scene: SceneStub = createSceneStub()) => {
  const system = new VolleyTrailSystem(scene as unknown as Phaser.Scene)
  return {
    scene,
    system,
    glows: imagesWithTexture(scene, VOLLEY_GLOW_TEXTURE_KEY),
    trails: imagesWithTexture(scene, VOLLEY_TRAIL_TEXTURE_KEY),
    sparkles: imagesWithTexture(scene, VOLLEY_SPARKLE_TEXTURE_KEY),
  }
}

const visible = (objects: SpriteStub[]): SpriteStub[] => objects.filter((object) => object.visible)

const onlyVisible = (objects: SpriteStub[]): SpriteStub => {
  const shown = visible(objects)
  expect(shown).toHaveLength(1)
  return shown[0]
}

/** The graphics stub that generated the texture `key` (undefined when none did). */
const graphicsFor = (scene: SceneStub, key: string): GraphicsStub | undefined =>
  scene.make.graphics.mock.results
    .map((result) => result.value as GraphicsStub)
    .find((graphics) => graphics.generateTexture.mock.calls.some((call) => call[0] === key))

const generatedCount = (scene: SceneStub, key: string): number =>
  scene.make.graphics.mock.results
    .map((result) => result.value as GraphicsStub)
    .flatMap((graphics) => graphics.generateTexture.mock.calls)
    .filter((call) => call[0] === key).length

const channels = (color: number): [number, number, number] => [
  (color >> 16) & 0xff,
  (color >> 8) & 0xff,
  color & 0xff,
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe("VolleyTrailSystem construction", () => {
  it("builds 32 glows, 32 trails and 128 sparkles once, hidden, at their depths", () => {
    const { glows, trails, sparkles } = build()

    expect(VOLLEY_ARROW_POOL_SIZE).toBe(32)
    expect(VOLLEY_SPARKLE_POOL_SIZE).toBe(128)
    expect(glows).toHaveLength(VOLLEY_ARROW_POOL_SIZE)
    expect(trails).toHaveLength(VOLLEY_ARROW_POOL_SIZE)
    expect(sparkles).toHaveLength(VOLLEY_SPARKLE_POOL_SIZE)
    for (const glow of glows) expect(glow.depth).toBe(VOLLEY_GLOW_DEPTH)
    for (const trail of trails) expect(trail.depth).toBe(VOLLEY_TRAIL_DEPTH)
    for (const sparkle of sparkles) expect(sparkle.depth).toBe(VOLLEY_SPARKLE_DEPTH)
    for (const image of [...glows, ...trails, ...sparkles]) {
      expect(image.visible).toBe(false)
      expect(image.active).toBe(false)
    }
  })

  it("anchors each trail at its head (the right end of the strip), so it stretches behind the arrow", () => {
    const { trails } = build()

    for (const trail of trails) expect([trail.originX, trail.originY]).toEqual([1, 0.5])
  })

  it("uses normal blending (additive washes out on the bright meadow)", () => {
    const { glows, trails, sparkles } = build()

    for (const image of [...glows, ...trails, ...sparkles]) {
      expect(image.setBlendMode).not.toHaveBeenCalled()
    }
  })

  it("makes the three textures once per game: a later run's system reuses them", () => {
    const scene = createSceneStub()
    build(scene)
    build(scene)

    for (const key of [
      VOLLEY_GLOW_TEXTURE_KEY,
      VOLLEY_TRAIL_TEXTURE_KEY,
      VOLLEY_SPARKLE_TEXTURE_KEY,
    ]) {
      expect(generatedCount(scene, key)).toBe(1)
    }
  })

  it("draws the glow as a soft ellipse of 72 x 28 px in the glow colour, brightest in the middle", () => {
    const { scene } = build()
    const graphics = graphicsFor(scene, VOLLEY_GLOW_TEXTURE_KEY)

    expect(graphics).toBeDefined()
    expect(graphics?.generateTexture).toHaveBeenCalledWith(
      VOLLEY_GLOW_TEXTURE_KEY,
      VOLLEY_GLOW_WIDTH_PX,
      VOLLEY_GLOW_HEIGHT_PX
    )
    const styles = graphics?.fillStyle.mock.calls ?? []
    expect(styles.length).toBeGreaterThan(1)
    for (const [color] of styles) expect(color).toBe(VOLLEY_GLOW_COLOR)
    // Stacked from the rim in: each ellipse smaller than the one before, all centred
    const ellipses = graphics?.fillEllipse.mock.calls ?? []
    expect(ellipses.length).toBe(styles.length)
    expect(ellipses[0]).toEqual([
      VOLLEY_GLOW_WIDTH_PX / 2,
      VOLLEY_GLOW_HEIGHT_PX / 2,
      VOLLEY_GLOW_WIDTH_PX,
      VOLLEY_GLOW_HEIGHT_PX,
    ])
    for (let index = 1; index < ellipses.length; index++) {
      expect(ellipses[index][2]).toBeLessThan(ellipses[index - 1][2])
    }
    expect(graphics?.destroy).toHaveBeenCalled()
  })

  it("draws the trail as a 90 x 12 strip: orange and clear at the tail, gold and solid at the head, 3 px to 12 px wide", () => {
    const { scene } = build()
    const graphics = graphicsFor(scene, VOLLEY_TRAIL_TEXTURE_KEY)

    expect(graphics?.generateTexture).toHaveBeenCalledWith(
      VOLLEY_TRAIL_TEXTURE_KEY,
      VOLLEY_TRAIL_LENGTH_PX,
      VOLLEY_TRAIL_HEAD_WIDTH_PX
    )
    const styles = graphics?.fillStyle.mock.calls ?? []
    const rects = graphics?.fillRect.mock.calls ?? []
    expect(rects.length).toBe(VOLLEY_TRAIL_LENGTH_PX)
    expect(styles.length).toBe(rects.length)

    // The tail column (x = 0) is orange and almost clear, the head column (x = 89) gold and solid
    const [tailColor, tailAlpha] = styles[0]
    const [headColor, headAlpha] = styles[styles.length - 1]
    channels(tailColor).forEach((channel, index) =>
      expect(Math.abs(channel - channels(VOLLEY_TRAIL_TAIL_COLOR)[index])).toBeLessThanOrEqual(2)
    )
    channels(headColor).forEach((channel, index) =>
      expect(Math.abs(channel - channels(VOLLEY_TRAIL_HEAD_COLOR)[index])).toBeLessThanOrEqual(2)
    )
    expect(tailAlpha).toBeLessThan(0.02)
    expect(headAlpha).toBeGreaterThan(0.98)

    // Columns left to right, centred on the strip's middle, widening from the tail to the head
    const [tailX, tailY, tailWidth, tailHeight] = rects[0]
    const [headX, , , headHeight] = rects[rects.length - 1]
    expect(tailX).toBe(0)
    expect(tailWidth).toBe(1)
    expect(headX).toBe(VOLLEY_TRAIL_LENGTH_PX - 1)
    expect(tailHeight).toBeCloseTo(VOLLEY_TRAIL_TAIL_WIDTH_PX, 0)
    expect(headHeight).toBeCloseTo(VOLLEY_TRAIL_HEAD_WIDTH_PX, 0)
    expect(tailY).toBeCloseTo((VOLLEY_TRAIL_HEAD_WIDTH_PX - tailHeight) / 2, 9)
    for (let index = 1; index < rects.length; index++) {
      expect(rects[index][3]).toBeGreaterThan(rects[index - 1][3])
      expect(styles[index][1]).toBeGreaterThan(styles[index - 1][1])
    }
  })

  it("draws the sparkle as a four-point star in the sparkle colour with a white centre", () => {
    const { scene } = build()
    const graphics = graphicsFor(scene, VOLLEY_SPARKLE_TEXTURE_KEY)
    const size = VOLLEY_SPARKLE_TEXTURE_RADIUS_PX * 2

    expect(graphics?.generateTexture).toHaveBeenCalledWith(VOLLEY_SPARKLE_TEXTURE_KEY, size, size)
    expect(graphics?.fillTriangle).toHaveBeenCalledTimes(4)
    const colors = (graphics?.fillStyle.mock.calls ?? []).map((call) => call[0])
    expect(colors).toContain(VOLLEY_SPARKLE_COLOR)
    expect(colors.at(-1)).toBe(0xffffff)
    expect(graphics?.fillCircle).toHaveBeenCalledTimes(1)
  })
})

describe("VolleyTrailSystem.attach", () => {
  it("shows a glow and a trail on the arrow where it was fired, turned with it; the trail starts empty", () => {
    const { system, glows, trails } = build()
    const arrow = makeArrow(10, 20, 0.6, 0.8)
    // The body still holds the end of the projectile's last flight: Arcade syncs it on its next step
    moveBody(arrow, 500, 500)

    expect(system.attach(asProjectile(arrow))).toBe(true)

    const glow = onlyVisible(glows)
    const trail = onlyVisible(trails)
    for (const image of [glow, trail]) {
      expect([image.x, image.y]).toEqual([10, 20])
      expect(image.rotation).toBeCloseTo(Math.atan2(0.8, 0.6), 10)
      expect(image.active).toBe(true)
    }
    expect(glow.alpha).toBe(VOLLEY_GLOW_ALPHA)
    expect([glow.scaleX, glow.scaleY]).toEqual([1, 1])
    expect(trail.alpha).toBe(VOLLEY_TRAIL_ALPHA)
    expect(trail.scaleX).toBe(0)
    expect(trail.scaleY).toBe(1)
  })

  it("returns false when every glow and trail is in use: only the visual is skipped", () => {
    const { system, glows, trails } = build()
    for (let index = 0; index < VOLLEY_ARROW_POOL_SIZE; index++) {
      expect(system.attach(asProjectile(makeArrow(index, 0)))).toBe(true)
    }

    expect(system.attach(asProjectile(makeArrow(999, 0)))).toBe(false)
    expect(visible(glows)).toHaveLength(VOLLEY_ARROW_POOL_SIZE)
    expect(visible(trails)).toHaveLength(VOLLEY_ARROW_POOL_SIZE)
    expect(glows.some((glow) => glow.x === 999)).toBe(false)
  })
})

describe("VolleyTrailSystem.update: following the arrow", () => {
  it("copies the arrow's body centre (where Arcade moved it this step) and angle to its glow and trail", () => {
    const { system, glows, trails } = build()
    const arrow = makeArrow(0, 0, 1, 0)
    system.attach(asProjectile(arrow))
    // Inside the scene's update the sprite still holds the position from before this physics step
    moveBody(arrow, 40, 0)

    system.update(16)

    expect([onlyVisible(glows).x, onlyVisible(glows).y]).toEqual([40, 0])
    expect([onlyVisible(trails).x, onlyVisible(trails).y]).toEqual([40, 0])
    expect(onlyVisible(trails).rotation).toBe(arrow.sprite.rotation)
  })

  it("grows the trail with the flight, up to 90 px", () => {
    const { system, trails } = build()
    const arrow = makeArrow(100, 50, 0, 1)
    system.attach(asProjectile(arrow))

    moveBody(arrow, 100, 80)
    system.update(16)
    expect(onlyVisible(trails).scaleX).toBeCloseTo(30 / VOLLEY_TRAIL_LENGTH_PX, 10)

    moveBody(arrow, 100, 50 + VOLLEY_TRAIL_LENGTH_PX)
    system.update(16)
    expect(onlyVisible(trails).scaleX).toBeCloseTo(1, 10)

    moveBody(arrow, 100, 400)
    system.update(16)
    expect(onlyVisible(trails).scaleX).toBe(1)
    expect(onlyVisible(trails).scaleY).toBe(1)
  })

  it("releases the glow and trail when the arrow is no longer alive", () => {
    const { system, glows, trails } = build()
    const arrow = makeArrow()
    system.attach(asProjectile(arrow))

    arrow.alive = false
    system.update(16)

    expect(visible(glows)).toHaveLength(0)
    expect(visible(trails)).toHaveLength(0)
    for (const image of [...glows, ...trails]) expect(image.active).toBe(false)
  })

  it("releases them when the pooled arrow was fired again (its fire generation changed)", () => {
    const { system, glows } = build()
    const arrow = makeArrow()
    system.attach(asProjectile(arrow))

    // Released and fired again as a plain arrow between two updates: still alive, a new generation
    arrow.fireCount++
    system.update(16)

    expect(visible(glows)).toHaveLength(0)
  })

  it("frees the entry of a released arrow for the next one", () => {
    const { system, glows } = build()
    const arrows = Array.from({ length: VOLLEY_ARROW_POOL_SIZE }, (_, index) => makeArrow(index, 0))
    for (const arrow of arrows) system.attach(asProjectile(arrow))
    expect(system.attach(asProjectile(makeArrow()))).toBe(false)

    arrows[3].alive = false
    system.update(16)

    expect(system.attach(asProjectile(makeArrow(777, 0)))).toBe(true)
    expect(glows.filter((glow) => glow.visible && glow.x === 777)).toHaveLength(1)
  })

  it("changes nothing for a zero delta", () => {
    const { system, glows, trails, sparkles } = build()
    const arrow = makeArrow()
    system.attach(asProjectile(arrow))
    moveBody(arrow, 60, 0)
    arrow.alive = false

    system.update(0)

    expect(onlyVisible(glows).x).toBe(0)
    expect(onlyVisible(trails).scaleX).toBe(0)
    expect(visible(sparkles)).toHaveLength(0)
  })
})

describe("VolleyTrailSystem sparkles", () => {
  it("drops one sparkle every 100 ms of game time", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, sparkles } = build()
    const arrow = makeArrow()
    system.attach(asProjectile(arrow))
    moveBody(arrow, 60, 0)

    system.update(60)
    expect(visible(sparkles)).toHaveLength(0)

    system.update(VOLLEY_SPARKLE_INTERVAL_MS - 60)
    expect(visible(sparkles)).toHaveLength(1)

    // 150 ms more: one more boundary (200 ms), 50 ms carried over; all still fading in (< 300 ms)
    system.update(150)
    expect(visible(sparkles)).toHaveLength(2)
    system.update(49)
    expect(visible(sparkles)).toHaveLength(2)
    system.update(1)
    expect(visible(sparkles)).toHaveLength(3)
  })

  it("puts a sparkle at a random point along the trail, within its head width, sized 3 to 6 px", () => {
    // along the trail, then across it, then the radius
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0.25)
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(0)
    const { system, sparkles } = build()
    const arrow = makeArrow(0, 0, 1, 0)
    system.attach(asProjectile(arrow))
    moveBody(arrow, 60, 0)

    system.update(VOLLEY_SPARKLE_INTERVAL_MS)

    const sparkle = onlyVisible(sparkles)
    // 60 px of trail: a quarter of the way back from the head; to the side by half the head width
    expect(sparkle.x).toBeCloseTo(60 - 15, 10)
    expect(sparkle.y).toBeCloseTo(VOLLEY_TRAIL_HEAD_WIDTH_PX / 2, 10)
    expect(sparkle.scaleX).toBeCloseTo(
      VOLLEY_SPARKLE_MIN_RADIUS_PX / VOLLEY_SPARKLE_TEXTURE_RADIUS_PX,
      10
    )
    expect(sparkle.alpha).toBe(1)
    expect(sparkle.active).toBe(true)
  })

  it("draws the largest sparkle at the maximum radius", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.999999)
    const { system, sparkles } = build()
    const arrow = makeArrow()
    system.attach(asProjectile(arrow))

    system.update(VOLLEY_SPARKLE_INTERVAL_MS)

    expect(onlyVisible(sparkles).scaleX).toBeCloseTo(
      VOLLEY_SPARKLE_MAX_RADIUS_PX / VOLLEY_SPARKLE_TEXTURE_RADIUS_PX,
      4
    )
  })

  it("stays where it was dropped and fades over 300 ms, also after its arrow is gone", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5)
    const { system, sparkles } = build()
    const arrow = makeArrow()
    system.attach(asProjectile(arrow))
    moveBody(arrow, 60, 0)
    system.update(VOLLEY_SPARKLE_INTERVAL_MS)
    const sparkle = onlyVisible(sparkles)
    const dropX = sparkle.x
    arrow.alive = false

    moveBody(arrow, 200, 0)
    system.update(VOLLEY_SPARKLE_FADE_MS / 2)
    expect(sparkle.visible).toBe(true)
    expect(sparkle.x).toBe(dropX)
    expect(sparkle.alpha).toBeCloseTo(0.5, 10)

    system.update(VOLLEY_SPARKLE_FADE_MS / 2)
    expect(sparkle.visible).toBe(false)
    expect(sparkle.active).toBe(false)
  })

  it("a full sparkle pool skips only the sparkle: the glows and trails still follow", () => {
    const { system, glows, sparkles } = build()
    const arrows = Array.from({ length: VOLLEY_ARROW_POOL_SIZE }, (_, index) =>
      makeArrow(0, index * 10)
    )
    for (const arrow of arrows) system.attach(asProjectile(arrow))
    for (const arrow of arrows) moveBody(arrow, 50, arrow.sprite.y)

    // Five boundaries in one frame for each of the 32 arrows: 160 sparkles asked for, 128 kept
    system.update(5 * VOLLEY_SPARKLE_INTERVAL_MS)

    expect(visible(sparkles)).toHaveLength(VOLLEY_SPARKLE_POOL_SIZE)
    expect(visible(glows)).toHaveLength(VOLLEY_ARROW_POOL_SIZE)
    for (const glow of glows) expect(glow.x).toBe(50)
  })

  it("draws its positions from Math.random (visual only), never from a run stream", () => {
    const random = vi.spyOn(Math, "random")
    const { system } = build()
    system.attach(asProjectile(makeArrow()))

    system.update(VOLLEY_SPARKLE_INTERVAL_MS)

    expect(random).toHaveBeenCalled()
  })
})

describe("VolleyTrailSystem.clear", () => {
  it("hides every glow, trail and sparkle and frees the pools", () => {
    const { system, glows, trails, sparkles } = build()
    for (let index = 0; index < VOLLEY_ARROW_POOL_SIZE; index++) {
      system.attach(asProjectile(makeArrow(index, 0)))
    }
    system.update(VOLLEY_SPARKLE_INTERVAL_MS)
    expect(visible(sparkles).length).toBeGreaterThan(0)

    system.clear()

    expect(visible([...glows, ...trails, ...sparkles])).toHaveLength(0)
    for (let index = 0; index < VOLLEY_ARROW_POOL_SIZE; index++) {
      expect(system.attach(asProjectile(makeArrow()))).toBe(true)
    }
  })
})

describe("VolleyTrailSystem allocation (FR-024)", () => {
  it("creates nothing after construction: attaches, follows, sparkles, releases and clears reuse the pools", () => {
    const { scene, system } = build()
    const arrows = Array.from({ length: 40 }, (_, index) => makeArrow(0, index, 1, 0))
    const creationsBefore = countSceneCreations(scene)

    for (let frame = 0; frame < 1000; frame++) {
      const arrow = arrows[frame % arrows.length]
      if (frame % 7 === 0) {
        // A volley arrow fired again from the pool
        arrow.alive = true
        arrow.fireCount++
        moveBody(arrow, 0, arrow.sprite.y)
        system.attach(asProjectile(arrow))
      }
      for (const flying of arrows) moveBody(flying, flying.sprite.body.center.x + 9, flying.sprite.y)
      if (frame % 11 === 0) arrows[(frame * 3) % arrows.length].alive = false
      system.update(16)
      if (frame % 400 === 399) system.clear()
    }

    expect(countSceneCreations(scene)).toBe(creationsBefore)
  })
})

// Feature 040 Revision 3 T031 (spec "Superseded": FR-015a's trail follows the arrow's curved path,
// research R23 "Volley trail follows the curve"): each trail keeps a fixed ring of recent head
// positions, one every VOLLEY_TRAIL_LENGTH_PX / VOLLEY_TRAIL_PATH_SAMPLES px of path (so the trail
// is the same at any frame rate). The streak is laid from the head to the recorded path point a
// full trail length of path behind it (its angle and length from that chord, capped at today's
// length) and the sparkles sit on the recorded path. On a straight flight that is today's trail.
// These tests drive the arrow's path directly, not through the steering values.
describe("VolleyTrailSystem curved trail (feature 040 Revision 3)", () => {
  const ARC_RADIUS_PX = 150
  const ARROW_SPEED_PX_PER_S = 540

  /** An arrow fired at (0, 0) along +x that flies on a circle of ARC_RADIUS_PX round (0, R). */
  const arcPoint = (pathPx: number): { x: number; y: number; tangent: number } => {
    const turned = pathPx / ARC_RADIUS_PX
    return {
      x: ARC_RADIUS_PX * Math.sin(turned),
      y: ARC_RADIUS_PX * (1 - Math.cos(turned)),
      tangent: turned,
    }
  }

  /** Every sparkle rolls these: along the trail, across it, then its size (the system's order). */
  const mockSparkleRolls = (along: number, side: number, size: number): void => {
    const rolls = [along, side, size]
    let next = 0
    vi.spyOn(Math, "random").mockImplementation(() => rolls[next++ % rolls.length])
  }

  /** Flies `arrow` on the arc for `flightMs` in steps of `stepMs`, updating the system each step. */
  const flyArc = (
    system: VolleyTrailSystem,
    arrow: FakeArrow,
    flightMs: number,
    stepMs: number
  ): number => {
    let elapsedMs = 0
    while (elapsedMs < flightMs - 1e-9) {
      elapsedMs += stepMs
      const point = arcPoint((ARROW_SPEED_PX_PER_S * elapsedMs) / 1000)
      moveBody(arrow, point.x, point.y)
      arrow.sprite.rotation = point.tangent
      arrow.dirX = Math.cos(point.tangent)
      arrow.dirY = Math.sin(point.tangent)
      system.update(stepMs)
    }
    return (ARROW_SPEED_PX_PER_S * elapsedMs) / 1000
  }

  it("samples the path 8 times per trail length", () => {
    expect(VOLLEY_TRAIL_PATH_SAMPLES).toBe(8)
  })

  it("a straight flight draws today's trail: at the head, along the flight, growing to 90 px", () => {
    const { system, trails } = build()
    const flight = { x: 0.6, y: -0.8 }
    const arrow = makeArrow(20, 30, flight.x, flight.y)
    system.attach(asProjectile(arrow))

    for (let frame = 1; frame <= 30; frame++) {
      const flownPx = frame * 8.64
      moveBody(arrow, 20 + flight.x * flownPx, 30 + flight.y * flownPx)
      system.update(16)
      const trail = onlyVisible(trails)
      expect(trail.x).toBeCloseTo(20 + flight.x * flownPx, 9)
      expect(trail.y).toBeCloseTo(30 + flight.y * flownPx, 9)
      expect(trail.rotation).toBeCloseTo(Math.atan2(flight.y, flight.x), 9)
      expect(trail.scaleX).toBeCloseTo(Math.min(flownPx, VOLLEY_TRAIL_LENGTH_PX) / 90, 9)
    }
  })

  it("draws the same trail at 16 ms and 33 ms steps", () => {
    const at16 = build()
    const at33 = build()
    const arrow16 = makeArrow(0, 0, 1, 0)
    const arrow33 = makeArrow(0, 0, 1, 0)
    at16.system.attach(asProjectile(arrow16))
    at33.system.attach(asProjectile(arrow33))

    // 528 ms is 33 steps of 16 ms and 16 steps of 33 ms
    flyArc(at16.system, arrow16, 528, 16)
    flyArc(at33.system, arrow33, 528, 33)

    const trail16 = onlyVisible(at16.trails)
    const trail33 = onlyVisible(at33.trails)
    expect(trail33.x).toBeCloseTo(trail16.x, 9)
    expect(trail33.y).toBeCloseTo(trail16.y, 9)
    expect(trail33.rotation).toBeCloseTo(trail16.rotation, 2)
    expect(trail33.scaleX).toBeCloseTo(trail16.scaleX, 2)
  })

  it("a turning arrow's streak points along the chord to its recent path, not along its rotation", () => {
    const { system, trails } = build()
    const arrow = makeArrow(0, 0, 1, 0)
    system.attach(asProjectile(arrow))

    const pathPx = flyArc(system, arrow, 400, 16)

    const head = arcPoint(pathPx)
    const tail = arcPoint(pathPx - VOLLEY_TRAIL_LENGTH_PX)
    const chordAngle = Math.atan2(head.y - tail.y, head.x - tail.x)
    const chordLength = Math.hypot(head.x - tail.x, head.y - tail.y)
    const trail = onlyVisible(trails)
    expect([trail.x, trail.y]).toEqual([head.x, head.y])
    expect(trail.rotation).toBeCloseTo(chordAngle, 2)
    expect(trail.scaleX * VOLLEY_TRAIL_LENGTH_PX).toBeCloseTo(chordLength, 0)
    // Shorter than the path it covers, and clearly not along the arrow's own rotation
    expect(chordLength).toBeLessThan(VOLLEY_TRAIL_LENGTH_PX)
    expect(Math.abs(trail.rotation - arrow.sprite.rotation)).toBeGreaterThan(0.2)
  })

  it("puts the sparkles on the recorded path, not on a straight line behind the arrow", () => {
    // Every sparkle: halfway along the trail, no sideways offset, the smallest size
    mockSparkleRolls(0.5, 0.5, 0)
    const { system, sparkles } = build()
    const arrow = makeArrow(0, 0, 1, 0)
    system.attach(asProjectile(arrow))

    // 25 steps of 16 ms: 400 ms, the fourth sparkle drops at the last step
    const pathPx = flyArc(system, arrow, 400, 16)

    const lastDropped = visible(sparkles).find((sparkle) => sparkle.alpha === 1)
    expect(lastDropped).toBeDefined()
    if (!lastDropped) return
    const expected = arcPoint(pathPx - VOLLEY_TRAIL_LENGTH_PX / 2)
    expect(lastDropped.x).toBeCloseTo(expected.x, 0)
    expect(lastDropped.y).toBeCloseTo(expected.y, 0)
    // On the circle the arrow flew (a straight line back would be about 6.6 px outside it)
    const fromCentre = Math.hypot(lastDropped.x, lastDropped.y - ARC_RADIUS_PX)
    expect(Math.abs(fromCentre - ARC_RADIUS_PX)).toBeLessThan(0.5)
  })

  it("puts a sparkle beside the path along the path's own normal", () => {
    // Every sparkle: halfway along the trail, the farthest to the side, the smallest size
    mockSparkleRolls(0.5, 1, 0)
    const { system, sparkles } = build()
    const arrow = makeArrow(0, 0, 1, 0)
    system.attach(asProjectile(arrow))

    const pathPx = flyArc(system, arrow, 400, 16)

    const lastDropped = visible(sparkles).find((sparkle) => sparkle.alpha === 1)
    expect(lastDropped).toBeDefined()
    if (!lastDropped) return
    const onPath = arcPoint(pathPx - VOLLEY_TRAIL_LENGTH_PX / 2)
    // The +side normal of the path there, (-sin, cos) of its tangent: toward the circle's centre
    const sideX = -Math.sin(onPath.tangent) * (VOLLEY_TRAIL_HEAD_WIDTH_PX / 2)
    const sideY = Math.cos(onPath.tangent) * (VOLLEY_TRAIL_HEAD_WIDTH_PX / 2)
    expect(lastDropped.x).toBeCloseTo(onPath.x + sideX, 0)
    expect(lastDropped.y).toBeCloseTo(onPath.y + sideY, 0)
  })

  it("starts a new path when a pooled arrow is attached again: nothing of its last flight is kept", () => {
    const { system, trails } = build()
    const arrow = makeArrow(0, 0, 1, 0)
    system.attach(asProjectile(arrow))
    for (let frame = 1; frame <= 40; frame++) {
      moveBody(arrow, frame * 8, 0)
      system.update(16)
    }

    // Released, then fired again elsewhere, heading +y
    arrow.fireCount++
    system.update(16)
    Object.assign(arrow, { dirX: 0, dirY: 1 })
    arrow.sprite.x = 500
    arrow.sprite.y = -200
    arrow.sprite.rotation = Math.PI / 2
    system.attach(asProjectile(arrow))
    moveBody(arrow, 500, -170)
    system.update(16)

    const trail = onlyVisible(trails)
    expect([trail.x, trail.y]).toEqual([500, -170])
    expect(trail.rotation).toBeCloseTo(Math.PI / 2, 12)
    expect(trail.scaleX).toBeCloseTo(30 / VOLLEY_TRAIL_LENGTH_PX, 12)
  })

  it("a long step that passes several samples still gives a full straight trail", () => {
    const { system, trails } = build()
    const arrow = makeArrow(0, 0, 0, 1)
    system.attach(asProjectile(arrow))

    moveBody(arrow, 0, 54)
    system.update(100)
    moveBody(arrow, 0, 400)
    system.update(100)

    const trail = onlyVisible(trails)
    expect(trail.rotation).toBeCloseTo(Math.PI / 2, 12)
    expect(trail.scaleX).toBe(1)
  })

  it("allocates nothing in update: the path ring is made with the entry, the path code builds no objects", () => {
    const { scene, system } = build()
    const arrows = Array.from({ length: 8 }, () => makeArrow(0, 0, 1, 0))
    for (const arrow of arrows) system.attach(asProjectile(arrow))
    const creationsBefore = countSceneCreations(scene)
    for (const arrow of arrows) flyArc(system, arrow, 1400, 16)
    expect(countSceneCreations(scene)).toBe(creationsBefore)

    const source = readFileSync(
      resolve(__dirname, "../../../src/game/systems/VolleyTrailSystem.ts"),
      "utf8"
    )
    for (const method of ["update", "follow", "recordPath", "writePathPoint", "dropSparkle"]) {
      const pattern = new RegExp(`\\n {2}(private )?${method}\\([\\s\\S]*?\\n {2}\\}\\n`)
      const body = source.match(pattern)?.[0] ?? ""
      expect(body, method).not.toBe("")
      const code = body
        .split("\n")
        .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
        .join("\n")
      expect(code, method).not.toMatch(/=\s*[[{]/)
      expect(code, method).not.toMatch(/new\s+[A-Z]/)
      expect(code, method).not.toMatch(/\.\.\./)
      expect(code, method).not.toMatch(/=>/)
    }
  })
})
