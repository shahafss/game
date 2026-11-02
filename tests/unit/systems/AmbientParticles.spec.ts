import { describe, expect, it } from "vitest"
import type * as Phaser from "phaser"
import { AmbientParticles } from "@/game/systems/AmbientParticles"
import {
  POLLEN_ALPHA_MAX,
  POLLEN_ALPHA_MIN,
  POLLEN_DEPTH,
  POLLEN_SPEED_MAX_PX_PER_S,
  POLLEN_SPEED_MIN_PX_PER_S,
  POLLEN_VIEW_MARGIN_PX,
} from "@/data/stageLooks.config"
import { createSceneStub } from "tests/helpers/phaserStub"
import type { createSpriteStub } from "tests/helpers/phaserStub"

// Feature 020 (T012; contracts/stage-look-system.md "AmbientParticles"; research R7): a fixed pool of
// world-anchored specks that drift, wrap around the view and allocate nothing per frame.
// Feature 020: Phase D feedback, pollen in world space (2026-11-02): scrollFactor 1, placed on the
// first non-empty world view, modulo wrap into the view plus POLLEN_VIEW_MARGIN_PX.

const COLOR = 0xfff3b0
const SEED = "0123456789abcdef0123456789abcdef"
const COUNT = 12
const FRAME_MS = 16
const MS_PER_S = 1000

const makeScene = (cachedKeys: string[] = []) => {
  const scene = createSceneStub()
  scene.textures.exists.mockImplementation((key: string) => cachedKeys.includes(key))
  return scene
}

type SceneStub = ReturnType<typeof makeScene>

const build = (scene: SceneStub, count = COUNT, seed = SEED) =>
  new AmbientParticles(scene as unknown as Phaser.Scene, count, COLOR, seed)

/** A camera as `update` reads it: only its world view matters. */
const camera = (x: number, y: number, width: number, height: number) =>
  ({ worldView: { x, y, width, height } }) as unknown as Phaser.Cameras.Scene2D.Camera

const VIEW = { x: -400, y: -300, width: 800, height: 600 }
const view = () => camera(VIEW.x, VIEW.y, VIEW.width, VIEW.height)
const EMPTY = () => camera(0, 0, 0, 0)

const specksOf = (scene: SceneStub) =>
  scene.add.image.mock.results.map((result) => result.value as ReturnType<typeof createSpriteStub>)

const positionsOf = (scene: SceneStub) => specksOf(scene).map((speck) => [speck.x, speck.y])

describe("AmbientParticles", () => {
  it("creates `count` world-space images at the pollen depth, tinted, hidden, with a seeded alpha", () => {
    const scene = makeScene()
    build(scene)

    const specks = specksOf(scene)
    expect(specks).toHaveLength(COUNT)
    for (const speck of specks) {
      expect(speck.scrollFactorX).toBe(1)
      expect(speck.scrollFactorY).toBe(1)
      expect(speck.depth).toBe(POLLEN_DEPTH)
      expect(speck.visible).toBe(false)
      expect(speck.setTint).toHaveBeenCalledWith(COLOR)
      expect(speck.alpha).toBeGreaterThanOrEqual(POLLEN_ALPHA_MIN)
      expect(speck.alpha).toBeLessThanOrEqual(POLLEN_ALPHA_MAX)
    }
  })

  it("places and wraps nothing while the world view is empty", () => {
    const scene = makeScene()
    const particles = build(scene)

    for (let step = 0; step < 10; step++) particles.update(FRAME_MS, EMPTY())

    for (const speck of specksOf(scene)) {
      expect(speck.visible).toBe(false)
      expect(speck.setPosition).not.toHaveBeenCalled()
    }
  })

  it("places every speck inside the first real view, shown, at distinct positions", () => {
    const scene = makeScene()
    const particles = build(scene)
    particles.update(FRAME_MS, EMPTY())

    particles.update(FRAME_MS, view())

    const positions = positionsOf(scene)
    for (const [x, y] of positions) {
      expect(x).toBeGreaterThanOrEqual(VIEW.x)
      expect(x).toBeLessThanOrEqual(VIEW.x + VIEW.width)
      expect(y).toBeGreaterThanOrEqual(VIEW.y)
      expect(y).toBeLessThanOrEqual(VIEW.y + VIEW.height)
    }
    expect(new Set(positions.map(([x, y]) => `${x},${y}`)).size).toBe(COUNT)
    for (const speck of specksOf(scene)) expect(speck.visible).toBe(true)
  })

  it("draws the soft dot texture once, only when it is missing", () => {
    const missing = makeScene()
    build(missing)
    expect(missing.make.graphics).toHaveBeenCalledTimes(1)
    const generator = missing.make.graphics.mock.results[0].value
    expect(generator.generateTexture).toHaveBeenCalledTimes(1)
    expect(generator.generateTexture.mock.calls[0][0]).toBe("stage_pollen")
    expect(generator.destroy).toHaveBeenCalledTimes(1)
    for (const call of missing.add.image.mock.calls) expect(call[2]).toBe("stage_pollen")

    const cached = makeScene(["stage_pollen"])
    build(cached)
    expect(cached.make.graphics).not.toHaveBeenCalled()
  })

  it("starts two instances with the same seed identically, and a different seed differently", () => {
    const first = makeScene()
    const second = makeScene()
    const other = makeScene()
    build(first).update(FRAME_MS, view())
    build(second).update(FRAME_MS, view())
    build(other, COUNT, "fedcba9876543210fedcba9876543210").update(FRAME_MS, view())

    expect(positionsOf(second)).toEqual(positionsOf(first))
    expect(specksOf(second).map((speck) => speck.alpha)).toEqual(
      specksOf(first).map((speck) => speck.alpha)
    )
    expect(positionsOf(other)).not.toEqual(positionsOf(first))
  })

  it("moves each speck by its velocity x delta, at a speed inside the configured range", () => {
    const scene = makeScene()
    const particles = build(scene)
    const specks = specksOf(scene)
    // A view far larger than the start spread, so no speck wraps in a short step
    const wide = camera(-500_000, -500_000, 1_000_000, 1_000_000)
    particles.update(0, wide)
    const before = positionsOf(scene)

    particles.update(FRAME_MS, wide)
    const afterOne = positionsOf(scene)
    particles.update(FRAME_MS, wide)
    const afterTwo = positionsOf(scene)

    specks.forEach((_speck, index) => {
      const stepX = afterOne[index][0] - before[index][0]
      const stepY = afterOne[index][1] - before[index][1]
      const speed = (Math.hypot(stepX, stepY) / FRAME_MS) * MS_PER_S
      expect(speed).toBeGreaterThanOrEqual(POLLEN_SPEED_MIN_PX_PER_S - 1e-6)
      expect(speed).toBeLessThanOrEqual(POLLEN_SPEED_MAX_PX_PER_S + 1e-6)
      // Constant velocity: the second step equals the first
      expect(afterTwo[index][0] - afterOne[index][0]).toBeCloseTo(stepX, 6)
      expect(afterTwo[index][1] - afterOne[index][1]).toBeCloseTo(stepY, 6)
    })
  })

  it("creates nothing in update (100 steps)", () => {
    const scene = makeScene()
    const particles = build(scene)
    const counts = () => [
      scene.add.image.mock.calls.length,
      scene.add.graphics.mock.calls.length,
      scene.add.sprite.mock.calls.length,
      scene.make.graphics.mock.calls.length,
      scene.textures.createCanvas.mock.calls.length,
    ]
    const before = counts()

    for (let step = 0; step < 100; step++) particles.update(FRAME_MS, view())

    expect(counts()).toEqual(before)
  })

  it("keeps every speck inside the view plus the margin over a long drift", () => {
    const scene = makeScene()
    const particles = build(scene)

    // 60 s at up to 18 px/s crosses the 800 x 600 view more than once
    for (let step = 0; step < 3750; step++) particles.update(FRAME_MS, view())

    for (const [x, y] of positionsOf(scene)) {
      expect(x).toBeGreaterThanOrEqual(VIEW.x - POLLEN_VIEW_MARGIN_PX)
      expect(x).toBeLessThanOrEqual(VIEW.x + VIEW.width + POLLEN_VIEW_MARGIN_PX)
      expect(y).toBeGreaterThanOrEqual(VIEW.y - POLLEN_VIEW_MARGIN_PX)
      expect(y).toBeLessThanOrEqual(VIEW.y + VIEW.height + POLLEN_VIEW_MARGIN_PX)
    }
  })

  it("keeps each speck's world position when the camera scrolls a little (it does not follow)", () => {
    const scene = makeScene()
    const particles = build(scene)
    particles.update(0, view())
    const atRest = positionsOf(scene)

    // A small scroll: every speck stays inside the scrolled view plus margin (no speck wraps)
    particles.update(0, camera(VIEW.x + 10, VIEW.y + 5, VIEW.width, VIEW.height))

    expect(positionsOf(scene)).toEqual(atRest)
  })

  it.each([
    ["left", 1, 0],
    ["right", -1, 0],
    ["top", 0, 1],
    ["bottom", 0, -1],
  ])("reappears a speck that falls behind the %s side on the opposite side", (_side, dx, dy) => {
    const scene = makeScene()
    const particles = build(scene)
    particles.update(0, view())
    const before = positionsOf(scene)
    const shiftX = dx * 250
    const shiftY = dy * 250
    const moved = camera(VIEW.x + shiftX, VIEW.y + shiftY, VIEW.width, VIEW.height)
    particles.update(0, moved)

    const left = VIEW.x + shiftX - POLLEN_VIEW_MARGIN_PX
    const top = VIEW.y + shiftY - POLLEN_VIEW_MARGIN_PX
    const right = left + VIEW.width + 2 * POLLEN_VIEW_MARGIN_PX
    const bottom = top + VIEW.height + 2 * POLLEN_VIEW_MARGIN_PX
    let wrapped = 0
    positionsOf(scene).forEach(([x, y], index) => {
      const [beforeX, beforeY] = before[index]
      if (beforeX < left) {
        wrapped++
        expect(x).toBeCloseTo(beforeX + (right - left), 6)
      } else if (beforeX > right) {
        wrapped++
        expect(x).toBeCloseTo(beforeX - (right - left), 6)
      } else expect(x).toBe(beforeX)
      if (beforeY < top) {
        wrapped++
        expect(y).toBeCloseTo(beforeY + (bottom - top), 6)
      } else if (beforeY > bottom) {
        wrapped++
        expect(y).toBeCloseTo(beforeY - (bottom - top), 6)
      } else expect(y).toBe(beforeY)
    })
    expect(wrapped).toBeGreaterThan(0)
  })

  it("brings every speck back into the grown view after a camera jump of several view widths", () => {
    const scene = makeScene()
    const particles = build(scene)
    particles.update(0, view())

    const jumpX = 5 * VIEW.width + 123
    const jumpY = -4 * VIEW.height - 77
    particles.update(0, camera(VIEW.x + jumpX, VIEW.y + jumpY, VIEW.width, VIEW.height))

    for (const [x, y] of positionsOf(scene)) {
      expect(x).toBeGreaterThanOrEqual(VIEW.x + jumpX - POLLEN_VIEW_MARGIN_PX)
      expect(x).toBeLessThan(VIEW.x + jumpX + VIEW.width + POLLEN_VIEW_MARGIN_PX)
      expect(y).toBeGreaterThanOrEqual(VIEW.y + jumpY - POLLEN_VIEW_MARGIN_PX)
      expect(y).toBeLessThan(VIEW.y + jumpY + VIEW.height + POLLEN_VIEW_MARGIN_PX)
    }
  })

  it("wraps the specks into the new view after a resize", () => {
    const scene = makeScene()
    const particles = build(scene)
    particles.update(0, view())

    particles.update(FRAME_MS, camera(-50, -25, 100, 50))

    for (const [x, y] of positionsOf(scene)) {
      expect(x).toBeGreaterThanOrEqual(-50 - POLLEN_VIEW_MARGIN_PX)
      expect(x).toBeLessThanOrEqual(50 + POLLEN_VIEW_MARGIN_PX)
      expect(y).toBeGreaterThanOrEqual(-25 - POLLEN_VIEW_MARGIN_PX)
      expect(y).toBeLessThanOrEqual(25 + POLLEN_VIEW_MARGIN_PX)
    }
  })

  it("moves nothing for a zero delta with an unchanged camera", () => {
    const scene = makeScene()
    const particles = build(scene)
    particles.update(FRAME_MS, view())
    particles.update(FRAME_MS, view())
    const before = positionsOf(scene)

    particles.update(0, view())

    expect(positionsOf(scene)).toEqual(before)
  })

  it("destroys every image once", () => {
    const scene = makeScene()
    const particles = build(scene)
    const specks = specksOf(scene)

    particles.destroy()
    particles.destroy()

    for (const speck of specks) expect(speck.destroy).toHaveBeenCalledTimes(1)
  })
})
