import { describe, expect, it } from "vitest"
import type * as Phaser from "phaser"
import { buildEdgeTorchLayout } from "@/data/stageLayout.rules"
import { LOOKS, TORCH_DEPTH } from "@/data/stageLooks.config"
import { WORLD_MAX_PX } from "@/data/world.config"
import { stagePropsKey } from "@/game/stageArt/stageArtAssets"
import { EdgeTorches } from "@/game/systems/EdgeTorches"
import type { EdgeTorchArt, LookArt } from "@/types/stageLooks"
import { lookFrameSizes } from "tests/helpers/meadowFrameSizes"
import { createSceneStub } from "tests/helpers/phaserStub"
import type { createSpriteStub } from "tests/helpers/phaserStub"

// Feature 022 (T010; contracts/stage-looks-in-run.md "EdgeTorches"; research R5): the crypt's wall
// torches, a handle with a flickering flame on it, 32 of them outside the field.

const crypt = LOOKS.darkCrypt.art
if (crypt === null || crypt.edgeTorches === null) throw new Error("The crypt has art and torches")
const art: LookArt = crypt
const torches: EdgeTorchArt = crypt.edgeTorches
const PROPS_KEY = stagePropsKey("darkCrypt")
const TINT = 0xc8c0c8
const FRAME_SIZES = lookFrameSizes("darkCrypt")
const HANDLE_HEIGHT = FRAME_SIZES[torches.handleFrame].h
const FIRE_HEIGHT = FRAME_SIZES[torches.fireFrames[0]].h
const TORCH_HEIGHT = HANDLE_HEIGHT + FIRE_HEIGHT
const FRAME_COUNT = torches.fireFrames.length
const TORCH_COUNT = 32
const PHASE_STEP = 3
const UPDATE_STEP_COUNT = 300
const FRAME_STEP_MS = 16

type SpriteStub = ReturnType<typeof createSpriteStub>

/** A scene whose props texture reports the crypt atlas sizes, like the loaded one. */
const makeScene = () => {
  const scene = createSceneStub()
  scene.textures.getFrame.mockImplementation((_key: string, frame: string) => {
    const size = FRAME_SIZES[frame]
    return size === undefined ? null : { realWidth: size.w, realHeight: size.h }
  })
  return scene
}

type SceneStub = ReturnType<typeof makeScene>

const build = (scene: SceneStub) =>
  new EdgeTorches(scene as unknown as Phaser.Scene, PROPS_KEY, art, torches, TINT)

/** Every image the system made, with the frame it was created on. */
const imagesOf = (scene: SceneStub) =>
  scene.add.image.mock.calls.map((call, index) => ({
    createdFrame: call[3] as string,
    image: scene.add.image.mock.results[index].value as SpriteStub,
  }))

const handlesOf = (scene: SceneStub) =>
  imagesOf(scene)
    .filter((entry) => entry.createdFrame === torches.handleFrame)
    .map((entry) => entry.image)

const firesOf = (scene: SceneStub) =>
  imagesOf(scene)
    .filter((entry) => entry.createdFrame !== torches.handleFrame)
    .map((entry) => entry.image)

describe("EdgeTorches", () => {
  it("reads the crypt's built sizes (the test premise)", () => {
    expect(HANDLE_HEIGHT).toBeGreaterThan(0)
    expect(FIRE_HEIGHT).toBeGreaterThan(0)
    expect(TORCH_HEIGHT).toBeLessThanOrEqual(art.edgeWidthPx)
  })

  it("makes 32 handles and 32 fires from the props texture, upright, at the torch depth, tinted", () => {
    const scene = makeScene()
    build(scene)

    expect(scene.add.image).toHaveBeenCalledTimes(2 * TORCH_COUNT)
    for (const call of scene.add.image.mock.calls) expect(call[2]).toBe(PROPS_KEY)
    expect(handlesOf(scene)).toHaveLength(TORCH_COUNT)
    expect(firesOf(scene)).toHaveLength(TORCH_COUNT)
    for (const { image } of imagesOf(scene)) {
      expect(image.originX).toBe(0.5)
      expect(image.originY).toBe(1)
      expect(image.depth).toBe(TORCH_DEPTH)
      expect(image.tint).toBe(TINT)
      expect(image.rotation).toBe(0)
      expect(image.setRotation).not.toHaveBeenCalled()
    }
  })

  it("centres every torch (handle plus flame) on its layout point, the flame standing on the handle", () => {
    const scene = makeScene()
    build(scene)
    const layout = buildEdgeTorchLayout(art.edgeWidthPx, torches.spacingPx)
    const handles = handlesOf(scene)
    const fires = firesOf(scene)

    expect(layout).toHaveLength(TORCH_COUNT)
    layout.forEach((point, index) => {
      expect(handles[index].x).toBe(point.x)
      expect(fires[index].x).toBe(point.x)
      expect(handles[index].y).toBeCloseTo(point.y + TORCH_HEIGHT / 2, 9)
      expect(fires[index].y).toBeCloseTo(point.y + TORCH_HEIGHT / 2 - HANDLE_HEIGHT, 9)
    })
  })

  it("keeps the whole torch outside the field and inside its strip on all four sides", () => {
    const scene = makeScene()
    build(scene)
    const handles = handlesOf(scene)
    const fires = firesOf(scene)
    const halfWidth =
      Math.max(
        FRAME_SIZES[torches.handleFrame].w,
        ...torches.fireFrames.map((frame) => FRAME_SIZES[frame].w)
      ) / 2
    const stripOuter = WORLD_MAX_PX + art.edgeWidthPx

    handles.forEach((handle, index) => {
      const fire = fires[index]
      const top = fire.y - FIRE_HEIGHT
      const bottom = handle.y
      expect(top).toBeCloseTo(bottom - TORCH_HEIGHT, 9)
      const onTopOrBottom = Math.abs(handle.x) <= WORLD_MAX_PX
      if (onTopOrBottom) {
        // Top and bottom strips: the vertical extent is what has to be outside and inside
        const mirrored = handle.y > 0
        const near = mirrored ? top : -bottom
        const far = mirrored ? bottom : -top
        expect(near).toBeGreaterThan(WORLD_MAX_PX)
        expect(far).toBeLessThanOrEqual(stripOuter)
      } else {
        // Side strips: the horizontal extent
        expect(Math.abs(handle.x) - halfWidth).toBeGreaterThan(WORLD_MAX_PX)
        expect(Math.abs(handle.x) + halfWidth).toBeLessThanOrEqual(stripOuter)
        expect(top).toBeGreaterThanOrEqual(-WORLD_MAX_PX)
        expect(bottom).toBeLessThanOrEqual(WORLD_MAX_PX)
      }
    })
  })

  it("starts torch i on fireFrames[(i x 3) mod 7], so neighbours differ", () => {
    const scene = makeScene()
    build(scene)
    const fires = firesOf(scene)

    expect(FRAME_COUNT).toBe(7)
    const startFrames = imagesOf(scene)
      .filter((entry) => entry.createdFrame !== torches.handleFrame)
      .map((entry) => entry.createdFrame)
    startFrames.forEach((frame, index) => {
      expect(frame).toBe(torches.fireFrames[(index * PHASE_STEP) % FRAME_COUNT])
      if (index > 0) expect(frame).not.toBe(startFrames[index - 1])
    })
    for (const fire of fires) expect(fire.setFrame).not.toHaveBeenCalled()
  })

  it("moves every fire to its next frame after one frameMs, and back to the start after 7 frameMs", () => {
    const scene = makeScene()
    const system = build(scene)
    const fires = firesOf(scene)

    system.update(torches.frameMs)
    fires.forEach((fire, index) => {
      expect(fire.frameName).toBe(torches.fireFrames[(index * PHASE_STEP + 1) % FRAME_COUNT])
    })

    for (let step = 1; step < FRAME_COUNT; step++) system.update(torches.frameMs)
    fires.forEach((fire, index) => {
      expect(fire.frameName).toBe(torches.fireFrames[(index * PHASE_STEP) % FRAME_COUNT])
    })
  })

  it("steps by whole frame boundaries over a long run of small updates", () => {
    const scene = makeScene()
    const system = build(scene)
    const fires = firesOf(scene)
    let elapsed = 0

    for (let step = 0; step < 100; step++) {
      system.update(FRAME_STEP_MS)
      elapsed += FRAME_STEP_MS
      const boundaries = Math.floor(elapsed / torches.frameMs)
      fires.forEach((fire, index) => {
        const expected = torches.fireFrames[(boundaries + index * PHASE_STEP) % FRAME_COUNT]
        expect(fire.frameName).toBe(expected)
      })
    }
  })

  it("calls no setFrame while less than one frame boundary has passed", () => {
    const scene = makeScene()
    const system = build(scene)
    const fires = firesOf(scene)

    system.update(torches.frameMs / 2)
    system.update(torches.frameMs / 4)
    for (const fire of fires) expect(fire.setFrame).not.toHaveBeenCalled()

    // Crossing the boundary changes every fire exactly once
    system.update(torches.frameMs / 2)
    for (const fire of fires) expect(fire.setFrame).toHaveBeenCalledTimes(1)
  })

  it("creates nothing in update (300 steps)", () => {
    const scene = makeScene()
    const system = build(scene)
    const counts = () => [
      scene.add.image.mock.calls.length,
      scene.add.graphics.mock.calls.length,
      scene.add.sprite.mock.calls.length,
      scene.add.container.mock.calls.length,
      scene.add.tileSprite.mock.calls.length,
      scene.make.graphics.mock.calls.length,
      scene.textures.createCanvas.mock.calls.length,
      scene.tweens.add.mock.calls.length,
    ]
    const before = counts()

    for (let step = 0; step < UPDATE_STEP_COUNT; step++) system.update(FRAME_STEP_MS)

    expect(counts()).toEqual(before)
  })

  it("throws when a torch frame is missing from the props atlas", () => {
    const scene = makeScene()
    scene.textures.getFrame.mockImplementation(() => null)
    expect(() => build(scene)).toThrow(/has no frame/)
  })

  it("reads the frame heights once, in the constructor", () => {
    const scene = makeScene()
    const system = build(scene)
    const readsAfterBuild = scene.textures.getFrame.mock.calls.length

    for (let step = 0; step < 20; step++) system.update(torches.frameMs)

    expect(scene.textures.getFrame.mock.calls.length).toBe(readsAfterBuild)
  })

  it("destroys all 64 images once, and a second call does nothing", () => {
    const scene = makeScene()
    const system = build(scene)

    system.destroy()
    system.destroy()

    const images = imagesOf(scene)
    expect(images).toHaveLength(2 * TORCH_COUNT)
    for (const { image } of images) expect(image.destroy).toHaveBeenCalledTimes(1)
  })

  it("steps nothing after destroy", () => {
    const scene = makeScene()
    const system = build(scene)
    const fires = firesOf(scene)

    system.destroy()
    system.update(torches.frameMs)

    for (const fire of fires) expect(fire.setFrame).not.toHaveBeenCalled()
  })
})
