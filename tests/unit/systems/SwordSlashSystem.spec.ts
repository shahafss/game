import { describe, it, expect } from "vitest"
import type * as Phaser from "phaser"
import { SwordSlashSystem } from "@/game/systems/SwordSlashSystem"
import { SLASH_FRAMES, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import {
  SLASH_DEPTH,
  SLASH_FPS,
  SLASH_FRAME_COUNT,
  SLASH_ORIGIN_X,
  SLASH_ORIGIN_Y,
  SLASH_POOL_SIZE,
} from "@/data/effectArt.config"
import { SWORD_SLASH_TIMING } from "@/data/heroArt.config"
import { writeSlashPlacement, type SlashPlacement } from "@/data/swordSlash.rules"
import { createSceneStub, type createSpriteStub } from "tests/helpers/phaserStub"

// Feature 023 T008 (contracts/sword-slash.md "SwordSlashSystem"; data-model "SlashEntry"): the
// pooled fire slash of the sword's attack. The slash frame's source width is set to 400 here (the
// build output's slash frames are 400 px wide at scale 0.5). The pattern of HitSparkSystem.spec.ts.

const SOURCE_WIDTH = 400
const SLASH_DURATION_MS = (SLASH_FRAME_COUNT * 1000) / SLASH_FPS
const FRAME_MS = 1000 / SLASH_FPS
const WIND_UP_MS = SWORD_SLASH_TIMING.windUpMs
// Lands inside a frame, clear of floating point error at its start.
const INSIDE_FRAME_MS = 0.5

type SpriteStub = ReturnType<typeof createSpriteStub>

const build = () => {
  const scene = createSceneStub()
  scene.textures.getFrame.mockImplementation(() => ({
    realWidth: SOURCE_WIDTH,
    realHeight: 300,
    cutWidth: SOURCE_WIDTH,
    cutHeight: 300,
  }))
  const system = new SwordSlashSystem(scene as unknown as Phaser.Scene)
  const slashes = scene.add.sprite.mock.results.map((result) => result.value as SpriteStub)
  return { scene, system, slashes }
}

const visibleSlashes = (slashes: SpriteStub[]): SpriteStub[] =>
  slashes.filter((slash) => slash.visible)

const playingSlashes = (slashes: SpriteStub[]): SpriteStub[] =>
  slashes.filter((slash) => slash.active)

describe("SwordSlashSystem construction", () => {
  it("creates the pool once: slash frame 0, origin, depth, hidden and inactive", () => {
    const { scene, slashes } = build()

    expect(scene.textures.getFrame).toHaveBeenCalledWith(EFFECTS_ATLAS_KEY, SLASH_FRAMES[0])
    expect(scene.add.sprite).toHaveBeenCalledTimes(SLASH_POOL_SIZE)
    expect(slashes).toHaveLength(SLASH_POOL_SIZE)
    for (const call of scene.add.sprite.mock.calls) {
      expect(call.slice(2, 4)).toEqual([EFFECTS_ATLAS_KEY, SLASH_FRAMES[0]])
    }
    for (const slash of slashes) {
      expect(slash.originX).toBe(SLASH_ORIGIN_X)
      expect(slash.originY).toBe(SLASH_ORIGIN_Y)
      expect(slash.depth).toBe(SLASH_DEPTH)
      expect(slash.visible).toBe(false)
      expect(slash.active).toBe(false)
    }
  })
})

describe("SwordSlashSystem.play", () => {
  it("places and turns the slash like the placement rule, untinted and still hidden", () => {
    const { system, slashes } = build()
    const anchor = { x: 30, y: -20 }

    expect(system.play(anchor, 0, 1, 1, 90, 90)).toBe(true)

    const expected: SlashPlacement = { rotation: 0, scaleX: 0, scaleY: 0 }
    writeSlashPlacement(0, 1, 1, 90, 90, SOURCE_WIDTH, expected)
    const playing = playingSlashes(slashes)
    expect(playing).toHaveLength(1)
    const slash = playing[0]
    expect(slash.rotation).toBeCloseTo(expected.rotation, 10)
    expect(slash.scaleX).toBeCloseTo(expected.scaleX, 10)
    expect(slash.scaleY).toBeCloseTo(expected.scaleY, 10)
    // Facing right mirrors the art across its forward axis.
    expect(slash.scaleY).toBeLessThan(0)
    expect(slash.frameName).toBe(SLASH_FRAMES[0])
    expect(slash.x).toBe(30)
    expect(slash.y).toBe(-20)
    // It waits for the sword's slash to start.
    expect(slash.visible).toBe(false)
    // The art keeps its own colour.
    expect(slash.setTint).not.toHaveBeenCalled()
  })

  it("mirrors with the facing and passes the range and arc through the rule", () => {
    const { system, slashes } = build()

    expect(system.play({ x: 0, y: 0 }, -1, 0, -1, 117, 120)).toBe(true)

    const expected: SlashPlacement = { rotation: 0, scaleX: 0, scaleY: 0 }
    writeSlashPlacement(-1, 0, -1, 117, 120, SOURCE_WIDTH, expected)
    const slash = playingSlashes(slashes)[0]
    expect(slash.rotation).toBeCloseTo(expected.rotation, 10)
    expect(slash.scaleX).toBeCloseTo(expected.scaleX, 10)
    expect(slash.scaleY).toBeCloseTo(expected.scaleY, 10)
    expect(slash.scaleY).toBeGreaterThan(0)
  })

  it("uses a different pool entry for each simultaneous slash", () => {
    const { system, slashes } = build()

    system.play({ x: 1, y: 1 }, 1, 0, 1, 90, 90)
    system.play({ x: 2, y: 2 }, 1, 0, 1, 90, 90)
    system.play({ x: 3, y: 3 }, 1, 0, 1, 90, 90)

    const positions = playingSlashes(slashes).map((slash) => slash.x)
    expect(positions.sort()).toEqual([1, 2, 3])
  })

  it("returns false and changes nothing when every entry is playing, and cuts no slash short", () => {
    const { system, slashes } = build()
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      expect(system.play({ x: index, y: 0 }, 1, 0, 1, 90, 90)).toBe(true)
    }
    system.update(WIND_UP_MS + INSIDE_FRAME_MS)
    const before = slashes.map((slash) => [
      slash.x,
      slash.y,
      slash.rotation,
      slash.scaleX,
      slash.scaleY,
      slash.frameName,
    ])

    expect(system.play({ x: 999, y: 999 }, 0, -1, -1, 50, 60)).toBe(false)

    expect(
      slashes.map((slash) => [
        slash.x,
        slash.y,
        slash.rotation,
        slash.scaleX,
        slash.scaleY,
        slash.frameName,
      ])
    ).toEqual(before)
    expect(visibleSlashes(slashes)).toHaveLength(SLASH_POOL_SIZE)
  })

  it("does not cut an older slash short when a new one starts", () => {
    const { system, slashes } = build()
    system.play({ x: 1, y: 0 }, 1, 0, 1, 90, 90)
    system.update(WIND_UP_MS + SLASH_DURATION_MS / 2)
    system.play({ x: 2, y: 0 }, 1, 0, 1, 90, 90)

    // The first one is still alive just before its own end.
    system.update(SLASH_DURATION_MS / 2 - 1)
    expect(visibleSlashes(slashes).map((slash) => slash.x)).toContain(1)
    system.update(2)
    expect(visibleSlashes(slashes).map((slash) => slash.x)).not.toContain(1)
  })
})

describe("SwordSlashSystem.update", () => {
  it("stays hidden until the sword's wind-up has passed, then shows frame 0", () => {
    const { system, slashes } = build()
    system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90)
    const slash = playingSlashes(slashes)[0]

    system.update(WIND_UP_MS - 1)
    expect(slash.visible).toBe(false)

    system.update(2)
    expect(slash.visible).toBe(true)
    expect(slash.frameName).toBe(SLASH_FRAMES[0])
  })

  it("steps the frames at the playback speed and sets a frame only when the index changes", () => {
    const { system, slashes } = build()
    system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90)
    const slash = playingSlashes(slashes)[0]
    system.update(WIND_UP_MS)
    slash.setFrame.mockClear()

    // Frame 0 is showing; staying inside it sets nothing.
    system.update(FRAME_MS / 2)
    expect(slash.setFrame).not.toHaveBeenCalled()

    // Frame k starts at k * 1000 / SLASH_FPS ms after showing.
    let elapsed = FRAME_MS / 2
    for (let frame = 1; frame < SLASH_FRAME_COUNT; frame++) {
      const target = frame * FRAME_MS + INSIDE_FRAME_MS
      system.update(target - elapsed)
      elapsed = target
      expect(slash.frameName).toBe(SLASH_FRAMES[frame])
      expect(slash.setFrame).toHaveBeenCalledTimes(frame)
      // Another step inside the same frame sets nothing.
      system.update(0.1)
      elapsed += 0.1
      expect(slash.setFrame).toHaveBeenCalledTimes(frame)
    }
  })

  it("frees the entry about 300 ms after it showed and the slot can be played again", () => {
    const { system, slashes } = build()
    system.play({ x: 5, y: 6 }, 1, 0, 1, 90, 90)
    const slash = playingSlashes(slashes)[0]
    system.update(WIND_UP_MS)

    system.update(SLASH_DURATION_MS - FRAME_MS)
    expect(slash.visible).toBe(true)

    system.update(2 * FRAME_MS)
    expect(slash.visible).toBe(false)
    expect(slash.active).toBe(false)
    expect(playingSlashes(slashes)).toHaveLength(0)

    // Every slot is reusable, also when the whole pool was full.
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      expect(system.play({ x: index, y: 0 }, 1, 0, 1, 90, 90)).toBe(true)
    }
    expect(system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90)).toBe(false)
    system.update(WIND_UP_MS + SLASH_DURATION_MS)
    expect(playingSlashes(slashes)).toHaveLength(0)
    expect(system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90)).toBe(true)
  })

  it("restarts a reused entry hidden, at frame 0, and runs the whole slash again", () => {
    const { system, slashes } = build()
    system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90)
    system.update(WIND_UP_MS + SLASH_DURATION_MS + 2)

    system.play({ x: 7, y: 8 }, 0, 1, -1, 90, 90)

    const slash = playingSlashes(slashes)[0]
    expect(slash.x).toBe(7)
    expect(slash.frameName).toBe(SLASH_FRAMES[0])
    expect(slash.visible).toBe(false)
    system.update(WIND_UP_MS + SLASH_DURATION_MS - FRAME_MS)
    expect(slash.visible).toBe(true)
    system.update(2 * FRAME_MS)
    expect(slash.visible).toBe(false)
  })

  it("changes nothing for a zero delta", () => {
    const { system, slashes } = build()
    system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90)
    const slash = playingSlashes(slashes)[0]
    system.update(WIND_UP_MS + INSIDE_FRAME_MS)
    slash.setFrame.mockClear()
    slash.setPosition.mockClear()
    slash.setVisible.mockClear()

    system.update(0)

    expect(slash.setFrame).not.toHaveBeenCalled()
    expect(slash.setPosition).not.toHaveBeenCalled()
    expect(slash.setVisible).not.toHaveBeenCalled()
    // Still on its first frame, not advanced by the zero update.
    system.update(SLASH_DURATION_MS - FRAME_MS)
    expect(slash.visible).toBe(true)
  })

  it("follows the anchor's current position on every update", () => {
    const { system, slashes } = build()
    const anchor = { x: 10, y: 20 }
    system.play(anchor, 1, 0, 1, 90, 90)
    const slash = playingSlashes(slashes)[0]
    system.update(WIND_UP_MS + INSIDE_FRAME_MS)
    expect(slash.x).toBe(10)
    expect(slash.y).toBe(20)

    anchor.x = 55
    anchor.y = -35
    system.update(FRAME_MS)

    expect(slash.x).toBe(55)
    expect(slash.y).toBe(-35)
  })

  it("keeps each slash on its own clock when several play at different times", () => {
    const { system, slashes } = build()
    system.play({ x: 1, y: 0 }, 1, 0, 1, 90, 90)
    system.update(WIND_UP_MS + SLASH_DURATION_MS / 2)
    system.play({ x: 2, y: 0 }, 1, 0, 1, 90, 90)

    // The first ends; the second has not shown yet or has just shown.
    system.update(SLASH_DURATION_MS / 2 + FRAME_MS)

    const playing = playingSlashes(slashes)
    expect(playing).toHaveLength(1)
    expect(playing[0].x).toBe(2)
  })
})

describe("SwordSlashSystem.clear", () => {
  it("hides and frees every playing slash and drops the anchors", () => {
    const { system, slashes } = build()
    for (let index = 0; index < 3; index++) {
      system.play({ x: index, y: 0 }, 1, 0, 1, 90, 90)
    }
    system.update(WIND_UP_MS + INSIDE_FRAME_MS)
    expect(visibleSlashes(slashes)).toHaveLength(3)

    system.clear()

    expect(visibleSlashes(slashes)).toHaveLength(0)
    expect(slashes.every((slash) => !slash.active)).toBe(true)
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      expect(system.play({ x: index, y: 0 }, 1, 0, 1, 90, 90)).toBe(true)
    }
    // An update after clear does not touch the cleared anchors' sprites.
    system.clear()
    system.update(16)
    expect(visibleSlashes(slashes)).toHaveLength(0)
  })
})

describe("SwordSlashSystem allocation guard", () => {
  it("creates no objects, textures or tweens in 1,000 plays interleaved with updates", () => {
    const { scene, system } = build()
    const anchor = { x: 0, y: 0 }
    const countBefore = {
      sprites: scene.add.sprite.mock.calls.length,
      images: scene.add.image.mock.calls.length,
      graphics: scene.make.graphics.mock.calls.length,
      tweens: scene.tweens.add.mock.calls.length,
      exists: scene.textures.exists.mock.calls.length,
    }

    for (let cycle = 0; cycle < 1000; cycle++) {
      anchor.x = cycle
      system.play(anchor, 1, 0, cycle % 2 === 0 ? 1 : -1, 90, 90)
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
