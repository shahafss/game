import { describe, expect, it } from "vitest"
import type * as Phaser from "phaser"
import { AmbientParticles } from "@/game/systems/AmbientParticles"
import { createRng, deriveSeed } from "@/data/rng"
import {
  LAYOUT_BASE_SEED,
  PARTICLE_TUNING,
  POLLEN_ALPHA_MAX,
  POLLEN_ALPHA_MIN,
  POLLEN_DEPTH,
  POLLEN_SIZE_PX,
  POLLEN_SPEED_MAX_PX_PER_S,
  POLLEN_SPEED_MIN_PX_PER_S,
  POLLEN_VIEW_MARGIN_PX,
} from "@/data/stageLooks.config"
import type { ParticleTuning } from "@/types/stageLooks"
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

// Feature 022 (T008): the constructor takes the kind's tuning; the existing cases use the pollen's.
const build = (
  scene: SceneStub,
  count = COUNT,
  seed = SEED,
  tuning: ParticleTuning = PARTICLE_TUNING.pollen
) => new AmbientParticles(scene as unknown as Phaser.Scene, count, COLOR, seed, tuning)

/** A camera as `update` reads it: only its world view matters. */
const camera = (x: number, y: number, width: number, height: number) =>
  ({ worldView: { x, y, width, height } }) as unknown as Phaser.Cameras.Scene2D.Camera

const VIEW = { x: -400, y: -300, width: 800, height: 600 }
const view = () => camera(VIEW.x, VIEW.y, VIEW.width, VIEW.height)
const EMPTY = () => camera(0, 0, 0, 0)

const specksOf = (scene: SceneStub) =>
  scene.add.image.mock.results.map((result) => result.value as ReturnType<typeof createSpriteStub>)

const positionsOf = (scene: SceneStub) => specksOf(scene).map((speck) => [speck.x, speck.y])

// Feature 022 (T002): [x, y, alpha] per speck, recorded from the pre-022 code
const POLLEN_GOLDEN_AFTER_FIRST_UPDATE: readonly (readonly [number, number, number])[] = [
  [352.283, -61.115, 0.421],
  [-306.067, -156.71, 0.357],
  [-56.993, 193.185, 0.203],
  [-106.638, 240.323, 0.208],
  [58.915, 268.56, 0.394],
  [87.08, 176.282, 0.396],
  [-375.371, 41.867, 0.349],
  [-324.337, 60.7, 0.33],
  [-330.941, -42.645, 0.383],
  [-362.092, 169.999, 0.302],
  [86.328, 146.753, 0.241],
  [279.849, 86.731, 0.221],
  [-109.495, -113.297, 0.321],
  [360.271, 230.438, 0.269],
  [268.155, 190.472, 0.379],
  [53.244, 130.993, 0.369],
  [207.642, 237.704, 0.368],
  [-199.219, 60.661, 0.4],
  [352.935, -118.453, 0.317],
  [346.24, 74.73, 0.411],
  [-101.866, -162.395, 0.419],
  [133.36, 199.429, 0.202],
  [257.937, 162.725, 0.447],
  [379.187, 267.246, 0.247],
]

const POLLEN_GOLDEN_AFTER_TEN_UPDATES: readonly (readonly [number, number, number])[] = [
  [353.197, -60.22, 0.421],
  [-308.16, -154.953, 0.357],
  [-57.373, 194.417, 0.203],
  [-107.483, 239.785, 0.208],
  [60.38, 269.481, 0.394],
  [84.788, 177.337, 0.396],
  [-376.498, 40.178, 0.349],
  [-323.426, 60.169, 0.33],
  [-332.63, -44.958, 0.383],
  [-361.649, 167.894, 0.302],
  [87.572, 148.556, 0.241],
  [280.643, 87.644, 0.221],
  [-112.136, -113.447, 0.321],
  [358.646, 232.088, 0.269],
  [268.984, 192.357, 0.379],
  [55.309, 130.069, 0.369],
  [207.746, 235.075, 0.368],
  [-198.202, 61.457, 0.4],
  [351.647, -119.068, 0.317],
  [344.086, 75.404, 0.411],
  [-100.184, -164.397, 0.419],
  [135.9, 198.583, 0.202],
  [256.287, 161.375, 0.447],
  [378.743, 266.021, 0.247],
]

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

  // Feature 022 (T002; FR-013, SC-003): the meadow's pollen on stage 1, recorded from the code as it
  // was before the per-look particle kinds, rounded to 3 decimals. It must pass untouched when the
  // constructor gains the tuning argument (T008).
  it("keeps the meadow's stage 1 pollen exactly as recorded (golden)", () => {
    const GOLDEN_COUNT = 24
    const scene = makeScene()
    const particles = build(
      scene,
      GOLDEN_COUNT,
      deriveSeed(LAYOUT_BASE_SEED, "pollen:sunlitMeadow:1")
    )
    const round = (value: number) => Math.round(value * 1000) / 1000
    const snapshot = () =>
      specksOf(scene).map((speck) => [round(speck.x), round(speck.y), round(speck.alpha)])

    particles.update(FRAME_MS, view())
    const afterFirstUpdate = snapshot()
    for (let step = 0; step < 10; step++) particles.update(FRAME_MS, view())
    const afterTenUpdates = snapshot()

    expect(afterFirstUpdate).toEqual(POLLEN_GOLDEN_AFTER_FIRST_UPDATE)
    expect(afterTenUpdates).toEqual(POLLEN_GOLDEN_AFTER_TEN_UPDATES)
  })
})

// Feature 022 (T008; FR-005, FR-020; contracts/stage-looks-in-run.md "AmbientParticles"; research
// R6): the per-look particle kinds. A wide view keeps every speck from wrapping in short runs.
describe("AmbientParticles kinds", () => {
  const WIDE = () => camera(-500_000, -500_000, 1_000_000, 1_000_000)
  const KINDS = ["pollen", "leaves", "fireflies", "snow", "dust"] as const
  const creationCounts = (scene: SceneStub) => [
    scene.add.image.mock.calls.length,
    scene.add.graphics.mock.calls.length,
    scene.add.sprite.mock.calls.length,
    scene.add.container.mock.calls.length,
    scene.add.tileSprite.mock.calls.length,
    scene.make.graphics.mock.calls.length,
    scene.textures.createCanvas.mock.calls.length,
    scene.tweens.add.mock.calls.length,
  ]
  const meanY = (scene: SceneStub) => positionsOf(scene).reduce((sum, [, y]) => sum + y, 0) / COUNT

  it.each(["leaves", "snow"] as const)("moves %s down on average over 60 updates", (kind) => {
    const scene = makeScene()
    const particles = build(scene, COUNT, SEED, PARTICLE_TUNING[kind])
    particles.update(0, WIDE())
    const before = meanY(scene)

    for (let step = 0; step < 60; step++) particles.update(FRAME_MS, WIDE())

    expect(meanY(scene)).toBeGreaterThan(before)
  })

  it.each(["leaves", "snow"] as const)(
    "wraps %s from below the view (plus margin) to its top",
    (kind) => {
      const scene = makeScene()
      const particles = build(scene, COUNT, SEED, PARTICLE_TUNING[kind])
      const small = camera(0, 0, 200, 100)
      const top = -POLLEN_VIEW_MARGIN_PX
      const bottom = 100 + POLLEN_VIEW_MARGIN_PX
      particles.update(0, small)
      let wraps = 0
      let previous = positionsOf(scene).map(([, y]) => y)

      // 60 s at 16+ px/s crosses the 164 px tall grown view several times
      for (let step = 0; step < 3750; step++) {
        particles.update(FRAME_MS, small)
        const current = positionsOf(scene).map(([, y]) => y)
        current.forEach((y, index) => {
          if (y < previous[index]) {
            wraps++
            // It left through the bottom and reappeared at the top
            expect(previous[index]).toBeGreaterThan(bottom - 2)
            expect(y).toBeLessThan(top + 2)
          }
          expect(y).toBeGreaterThanOrEqual(top)
          expect(y).toBeLessThan(bottom)
        })
        previous = current
      }
      expect(wraps).toBeGreaterThan(0)
    }
  )

  it.each(["leaves", "snow"] as const)(
    "keeps the drawn x of a swaying %s within the sway amplitude of its world x",
    (kind) => {
      const tuning = PARTICLE_TUNING[kind]
      const amplitude = tuning.swayAmplitudePx
      // Straight down with no spread: the world x never changes, so it is the placement x and the
      // drawn x is that plus the sway. A sway kind draws six random values per speck (stride 6),
      // the first being its offsetX.
      const straightDown: ParticleTuning = {
        ...tuning,
        headingRad: Math.PI / 2,
        headingSpreadRad: 0,
      }
      const draws = createRng(SEED)
      const sequence = Array.from({ length: COUNT * 6 }, () => draws.next())
      const worldXs = Array.from(
        { length: COUNT },
        (_, index) => VIEW.x + sequence[index * 6] * VIEW.width
      )
      const scene = makeScene()
      const particles = build(scene, COUNT, SEED, straightDown)
      particles.update(0, view())
      const largestOffsets = worldXs.map(() => 0)

      // 6 s covers more than one sway period of either kind
      for (let step = 0; step < 375; step++) {
        particles.update(FRAME_MS, view())
        positionsOf(scene).forEach(([x], index) => {
          const offset = Math.abs(x - worldXs[index])
          // A constant offset from the world x would fail here, and so would a sway above A
          expect(offset).toBeLessThanOrEqual(amplitude + 1e-6)
          largestOffsets[index] = Math.max(largestOffsets[index], offset)
        })
      }

      // The sway really happens: every speck reaches (nearly) the full amplitude in 6 s
      for (const largest of largestOffsets) expect(largest).toBeGreaterThan(0.9 * amplitude)
    }
  )

  it("tilts a leaf within tiltRad, changes it over time, and never rotates a dot", () => {
    const leafScene = makeScene()
    const leaves = build(leafScene, COUNT, SEED, PARTICLE_TUNING.leaves)
    const rotations: number[][] = []
    leaves.update(0, WIDE())
    for (let step = 0; step < 150; step++) {
      leaves.update(FRAME_MS, WIDE())
      rotations.push(specksOf(leafScene).map((speck) => speck.rotation))
    }
    for (const row of rotations) {
      for (const rotation of row) {
        expect(Math.abs(rotation)).toBeLessThanOrEqual(PARTICLE_TUNING.leaves.tiltRad + 1e-9)
      }
    }
    expect(new Set(rotations.map((row) => row[0])).size).toBeGreaterThan(10)

    for (const kind of ["pollen", "fireflies", "snow", "dust"] as const) {
      const scene = makeScene()
      const dots = build(scene, COUNT, SEED, PARTICLE_TUNING[kind])
      dots.update(0, WIDE())
      for (let step = 0; step < 20; step++) dots.update(FRAME_MS, WIDE())
      for (const speck of specksOf(scene)) {
        expect(speck.rotation).toBe(0)
        expect(speck.setRotation).not.toHaveBeenCalled()
      }
    }
  })

  it("draws the leaf ellipse once as stage_particle_leaf, only when missing, and uses it for leaves", () => {
    const missing = makeScene()
    build(missing, COUNT, SEED, PARTICLE_TUNING.leaves)
    expect(missing.make.graphics).toHaveBeenCalledTimes(1)
    const generator = missing.make.graphics.mock.results[0].value
    expect(generator.generateTexture).toHaveBeenCalledTimes(1)
    // A flat ellipse twice as wide as it is tall, as large as the leaf tuning says
    const leafSizePx = PARTICLE_TUNING.leaves.sizePx
    expect(generator.generateTexture).toHaveBeenCalledWith(
      "stage_particle_leaf",
      2 * leafSizePx,
      leafSizePx
    )
    expect(generator.fillEllipse).toHaveBeenCalledTimes(1)
    expect(generator.fillEllipse).toHaveBeenCalledWith(
      leafSizePx,
      leafSizePx / 2,
      2 * leafSizePx,
      leafSizePx
    )
    expect(generator.destroy).toHaveBeenCalledTimes(1)
    for (const call of missing.add.image.mock.calls) expect(call[2]).toBe("stage_particle_leaf")

    const cached = makeScene(["stage_particle_leaf"])
    build(cached, COUNT, SEED, PARTICLE_TUNING.leaves)
    expect(cached.make.graphics).not.toHaveBeenCalled()
    for (const call of cached.add.image.mock.calls) expect(call[2]).toBe("stage_particle_leaf")
  })

  it("uses the stage_pollen dot for every dot kind", () => {
    for (const kind of ["pollen", "fireflies", "snow", "dust"] as const) {
      const scene = makeScene(["stage_pollen"])
      build(scene, COUNT, SEED, PARTICLE_TUNING[kind])
      expect(scene.make.graphics).not.toHaveBeenCalled()
      for (const call of scene.add.image.mock.calls) expect(call[2]).toBe("stage_pollen")
    }
  })

  it("keeps a firefly's alpha within [0.3, 1] x its base alpha and changes it over time", () => {
    const scene = makeScene()
    const particles = build(scene, COUNT, SEED, PARTICLE_TUNING.fireflies)
    const base = specksOf(scene).map((speck) => speck.alpha)
    const seen: Set<number>[] = base.map(() => new Set<number>())

    particles.update(0, WIDE())
    // 6 s covers three pulse periods
    for (let step = 0; step < 375; step++) {
      particles.update(FRAME_MS, WIDE())
      specksOf(scene).forEach((speck, index) => {
        expect(speck.alpha).toBeGreaterThanOrEqual(base[index] * 0.3 - 1e-9)
        expect(speck.alpha).toBeLessThanOrEqual(base[index] + 1e-9)
        seen[index].add(Math.round(speck.alpha * 1e6))
      })
    }
    for (const values of seen) expect(values.size).toBeGreaterThan(10)
  })

  it("moves dust at most speedMaxPxPerS x delta per step", () => {
    const tuning = PARTICLE_TUNING.dust
    const scene = makeScene()
    const particles = build(scene, COUNT, SEED, tuning)
    particles.update(0, WIDE())

    for (let step = 0; step < 100; step++) {
      const before = positionsOf(scene)
      particles.update(FRAME_MS, WIDE())
      positionsOf(scene).forEach(([x, y], index) => {
        const moved = Math.hypot(x - before[index][0], y - before[index][1])
        expect(moved).toBeLessThanOrEqual((tuning.speedMaxPxPerS * FRAME_MS) / MS_PER_S + 1e-9)
        expect(moved).toBeGreaterThanOrEqual((tuning.speedMinPxPerS * FRAME_MS) / MS_PER_S - 1e-9)
      })
    }
  })

  it("scales a dot with another size by sizePx / POLLEN_SIZE_PX once, and leaves the pollen dot alone", () => {
    const snowScene = makeScene()
    const snow = build(snowScene, COUNT, SEED, PARTICLE_TUNING.snow)
    const expectedScale = PARTICLE_TUNING.snow.sizePx / POLLEN_SIZE_PX
    for (const speck of specksOf(snowScene)) {
      expect(speck.setScale).toHaveBeenCalledTimes(1)
      expect(speck.scaleX).toBeCloseTo(expectedScale, 9)
      expect(speck.scaleY).toBeCloseTo(expectedScale, 9)
    }
    snow.update(0, WIDE())
    for (let step = 0; step < 20; step++) snow.update(FRAME_MS, WIDE())
    for (const speck of specksOf(snowScene)) expect(speck.setScale).toHaveBeenCalledTimes(1)

    const pollenScene = makeScene()
    build(pollenScene)
    for (const speck of specksOf(pollenScene)) expect(speck.setScale).not.toHaveBeenCalled()
  })

  it("draws exactly five random values per pollen speck, and six for a kind with sway or pulse", () => {
    const seed = deriveSeed(LAYOUT_BASE_SEED, "pollen:test")
    for (const kind of KINDS) {
      const tuning = PARTICLE_TUNING[kind]
      const drawsPerSpeck = tuning.swayAmplitudePx > 0 || tuning.pulsePeriodMs > 0 ? 6 : 5
      expect(drawsPerSpeck).toBe(kind === "pollen" || kind === "dust" ? 5 : 6)
      const draws = createRng(seed)
      const sequence = Array.from({ length: COUNT * 6 }, () => draws.next())

      const scene = makeScene()
      build(scene, COUNT, seed, tuning)

      // The fifth draw of each speck is its alpha: its position in the stream tells the stride
      specksOf(scene).forEach((speck, index) => {
        const alphaDraw = sequence[index * drawsPerSpeck + 4]
        expect(speck.alpha).toBeCloseTo(
          tuning.alphaMin + alphaDraw * (tuning.alphaMax - tuning.alphaMin),
          9
        )
      })
    }
  })

  it.each(KINDS)("creates no game object, texture or tween in 100 updates of %s", (kind) => {
    const scene = makeScene()
    const particles = build(scene, COUNT, SEED, PARTICLE_TUNING[kind])
    particles.update(0, view())
    const before = creationCounts(scene)

    for (let step = 0; step < 100; step++) particles.update(FRAME_MS, view())

    expect(creationCounts(scene)).toEqual(before)
    expect(scene.add.image.mock.calls.length).toBe(COUNT)
  })
})
