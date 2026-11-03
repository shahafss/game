import { describe, it, expect } from "vitest"
import type * as Phaser from "phaser"
import { HitSparkSystem } from "@/game/systems/HitSparkSystem"
import { BLOOD_FRAMES, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import {
  SPARK_DEPTH,
  SPARK_FPS,
  SPARK_FRAME_COUNT,
  SPARK_ORIGIN_X,
  SPARK_ORIGIN_Y,
  SPARK_POOL_SIZE,
  SPARK_SIZE_PX,
  SPARK_SPRAY_ANGLE_RAD,
} from "@/data/effectArt.config"
import { createSceneStub, type createSpriteStub } from "tests/helpers/phaserStub"

// Feature 019 T014 (contracts/hit-sparks.md "HitSparkSystem"; data-model "SparkEntry"): the pooled
// blood splash played on an arrow hit. The splash frame's source size is set to 160 x 160 here
// (the build output's blood frames are 174 x 174 px).

const SOURCE_WIDTH = 160
const SPARK_DURATION_MS = (SPARK_FRAME_COUNT * 1000) / SPARK_FPS
const FRAME_MS = 1000 / SPARK_FPS
// Lands inside a frame, clear of floating point error at its start.
const INSIDE_FRAME_MS = 0.5

type SpriteStub = ReturnType<typeof createSpriteStub>

const build = () => {
  const scene = createSceneStub()
  scene.textures.getFrame.mockImplementation(() => ({
    realWidth: SOURCE_WIDTH,
    realHeight: SOURCE_WIDTH,
    cutWidth: SOURCE_WIDTH,
    cutHeight: SOURCE_WIDTH,
  }))
  const system = new HitSparkSystem(scene as unknown as Phaser.Scene)
  const sparks = scene.add.sprite.mock.results.map((result) => result.value as SpriteStub)
  return { scene, system, sparks }
}

const visibleSparks = (sparks: SpriteStub[]): SpriteStub[] =>
  sparks.filter((spark) => spark.visible)

describe("HitSparkSystem construction", () => {
  it("creates the pool once: blood frame 0, origin, depth, scale, hidden and inactive", () => {
    const { scene, sparks } = build()

    expect(scene.textures.getFrame).toHaveBeenCalledWith(EFFECTS_ATLAS_KEY, BLOOD_FRAMES[0])
    expect(scene.add.sprite).toHaveBeenCalledTimes(SPARK_POOL_SIZE)
    expect(sparks).toHaveLength(SPARK_POOL_SIZE)
    for (const call of scene.add.sprite.mock.calls) {
      expect(call.slice(2, 4)).toEqual([EFFECTS_ATLAS_KEY, BLOOD_FRAMES[0]])
    }
    for (const spark of sparks) {
      expect(spark.originX).toBe(SPARK_ORIGIN_X)
      expect(spark.originY).toBe(SPARK_ORIGIN_Y)
      expect(spark.depth).toBe(SPARK_DEPTH)
      expect(spark.scaleX).toBeCloseTo(SPARK_SIZE_PX / SOURCE_WIDTH, 10)
      expect(spark.scaleY).toBeCloseTo(SPARK_SIZE_PX / SOURCE_WIDTH, 10)
      expect(spark.visible).toBe(false)
      expect(spark.active).toBe(false)
    }
  })
})

describe("HitSparkSystem.play", () => {
  it("places, turns and shows a splash along the hit direction, untinted", () => {
    const { system, sparks } = build()

    expect(system.play(40, -25, 0, 1)).toBe(true)

    const shown = visibleSparks(sparks)
    expect(shown).toHaveLength(1)
    const spark = shown[0]
    expect(spark.x).toBe(40)
    expect(spark.y).toBe(-25)
    expect(spark.rotation).toBeCloseTo(Math.atan2(1, 0) - SPARK_SPRAY_ANGLE_RAD, 10)
    expect(spark.frameName).toBe(BLOOD_FRAMES[0])
    expect(spark.alpha).toBe(1)
    expect(spark.active).toBe(true)
    // The art keeps its own colour.
    expect(spark.setTint).not.toHaveBeenCalled()
  })

  it("uses a different pool entry for each simultaneous splash", () => {
    const { system, sparks } = build()

    system.play(1, 1, 1, 0)
    system.play(2, 2, 1, 0)
    system.play(3, 3, 1, 0)

    const positions = visibleSparks(sparks).map((spark) => spark.x)
    expect(positions.sort()).toEqual([1, 2, 3])
  })

  it("returns false and changes nothing when every entry is playing", () => {
    const { system, sparks } = build()
    for (let index = 0; index < SPARK_POOL_SIZE; index++) {
      expect(system.play(index, 0, 1, 0)).toBe(true)
    }
    const before = sparks.map((spark) => [spark.x, spark.y, spark.rotation, spark.frameName])

    expect(system.play(999, 999, 0, -1)).toBe(false)

    expect(sparks.map((spark) => [spark.x, spark.y, spark.rotation, spark.frameName])).toEqual(
      before
    )
    expect(visibleSparks(sparks)).toHaveLength(SPARK_POOL_SIZE)
  })
})

describe("HitSparkSystem.update", () => {
  it("steps the frames at the playback speed and sets a frame only when the index changes", () => {
    const { system, sparks } = build()
    system.play(0, 0, 1, 0)
    const spark = visibleSparks(sparks)[0]
    spark.setFrame.mockClear()

    // Frame 0 is already set at play; staying inside it sets nothing.
    system.update(FRAME_MS / 2)
    expect(spark.setFrame).not.toHaveBeenCalled()

    // Frame k starts at k * 1000 / 30 ms.
    let elapsed = FRAME_MS / 2
    for (let frame = 1; frame < SPARK_FRAME_COUNT; frame++) {
      const target = frame * FRAME_MS + INSIDE_FRAME_MS
      system.update(target - elapsed)
      elapsed = target
      expect(spark.frameName).toBe(BLOOD_FRAMES[frame])
      expect(spark.setFrame).toHaveBeenCalledTimes(frame)
      // Another step inside the same frame sets nothing.
      system.update(0.1)
      elapsed += 0.1
      expect(spark.setFrame).toHaveBeenCalledTimes(frame)
    }
  })

  it("keeps full alpha until the last frame, then fades linearly to 0", () => {
    const { system, sparks } = build()
    system.play(0, 0, 1, 0)
    const spark = visibleSparks(sparks)[0]

    system.update((SPARK_FRAME_COUNT - 1) * FRAME_MS - 1)
    expect(spark.alpha).toBe(1)

    // Halfway through the last frame.
    system.update(1 + FRAME_MS / 2)
    expect(spark.alpha).toBeCloseTo(0.5, 6)

    // Three quarters through it.
    system.update(FRAME_MS / 4)
    expect(spark.alpha).toBeCloseTo(0.25, 6)
  })

  it("frees the entry after the last frame and the slot can be played again", () => {
    const { system, sparks } = build()
    system.play(5, 6, 1, 0)
    const spark = visibleSparks(sparks)[0]

    system.update(SPARK_DURATION_MS - 1)
    expect(spark.visible).toBe(true)

    system.update(2)
    expect(spark.visible).toBe(false)
    expect(spark.active).toBe(false)
    expect(visibleSparks(sparks)).toHaveLength(0)

    // Every slot is reusable, also when the whole pool was full.
    for (let index = 0; index < SPARK_POOL_SIZE; index++) {
      expect(system.play(index, 0, 1, 0)).toBe(true)
    }
    expect(system.play(0, 0, 1, 0)).toBe(false)
    system.update(SPARK_DURATION_MS)
    expect(visibleSparks(sparks)).toHaveLength(0)
    expect(system.play(0, 0, 1, 0)).toBe(true)
  })

  it("restarts a reused entry at frame 0 and full alpha", () => {
    const { system, sparks } = build()
    system.play(0, 0, 1, 0)
    system.update(SPARK_DURATION_MS + 2)

    system.play(7, 8, 0, 1)

    const spark = visibleSparks(sparks)[0]
    expect(spark.x).toBe(7)
    expect(spark.frameName).toBe(BLOOD_FRAMES[0])
    expect(spark.alpha).toBe(1)
    // It runs the whole splash again, not the remainder of the last one.
    system.update(SPARK_DURATION_MS - 1)
    expect(spark.visible).toBe(true)
    system.update(2)
    expect(spark.visible).toBe(false)
  })

  it("keeps each splash on its own clock when several play at different times", () => {
    const { system, sparks } = build()
    system.play(1, 0, 1, 0)
    system.update(SPARK_DURATION_MS / 2)
    system.play(2, 0, 1, 0)

    // The first ends; the second is halfway.
    system.update(SPARK_DURATION_MS / 2)

    const shown = visibleSparks(sparks)
    expect(shown).toHaveLength(1)
    expect(shown[0].x).toBe(2)
    system.update(SPARK_DURATION_MS / 2)
    expect(visibleSparks(sparks)).toHaveLength(0)
  })

  it("changes nothing for a zero delta", () => {
    const { system, sparks } = build()
    system.play(0, 0, 1, 0)
    const spark = visibleSparks(sparks)[0]
    spark.setFrame.mockClear()
    spark.setAlpha.mockClear()

    system.update(0)

    expect(spark.setFrame).not.toHaveBeenCalled()
    expect(spark.setAlpha).not.toHaveBeenCalled()
    system.update(SPARK_DURATION_MS - 1)
    expect(spark.visible).toBe(true)
  })
})

describe("HitSparkSystem.clear", () => {
  it("hides and frees every playing splash", () => {
    const { system, sparks } = build()
    for (let index = 0; index < 5; index++) system.play(index, 0, 1, 0)

    system.clear()

    expect(visibleSparks(sparks)).toHaveLength(0)
    expect(sparks.every((spark) => !spark.active)).toBe(true)
    for (let index = 0; index < SPARK_POOL_SIZE; index++) {
      expect(system.play(index, 0, 1, 0)).toBe(true)
    }
  })
})

describe("HitSparkSystem allocation guard", () => {
  it("creates no objects, textures or tweens in 1,000 plays interleaved with updates", () => {
    const { scene, system } = build()
    const countBefore = {
      sprites: scene.add.sprite.mock.calls.length,
      images: scene.add.image.mock.calls.length,
      graphics: scene.make.graphics.mock.calls.length,
      tweens: scene.tweens.add.mock.calls.length,
      exists: scene.textures.exists.mock.calls.length,
    }

    for (let cycle = 0; cycle < 1000; cycle++) {
      system.play(cycle, cycle, 1, 0)
      system.update(16)
    }
    system.clear()

    expect(scene.add.sprite.mock.calls.length).toBe(countBefore.sprites)
    expect(scene.add.image.mock.calls.length).toBe(countBefore.images)
    expect(scene.make.graphics.mock.calls.length).toBe(countBefore.graphics)
    expect(scene.tweens.add.mock.calls.length).toBe(countBefore.tweens)
    expect(scene.textures.exists.mock.calls.length).toBe(countBefore.exists)
  })
})
