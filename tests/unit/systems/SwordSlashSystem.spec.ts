import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { SwordSlashSystem } from "@/game/systems/SwordSlashSystem"
import { SLASH_FRAMES, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import {
  INFERNO_EMBER_TEXTURE_KEY,
  INFERNO_EMBER_TEXTURE_RADIUS_PX,
  INFERNO_SHADOW_TEXTURE_KEY,
  INFERNO_SLASH_TEXTURE_KEY,
} from "@/game/effects/infernoSlashTextures"
import {
  INFERNO_EMBER_DEPTH,
  INFERNO_EMBER_FADE_MS,
  INFERNO_EMBER_MAX_DISTANCE_SHARE,
  INFERNO_EMBER_MAX_RADIUS_PX,
  INFERNO_EMBER_MIN_DISTANCE_SHARE,
  INFERNO_EMBER_MIN_RADIUS_PX,
  INFERNO_EMBERS_PER_SLASH,
  INFERNO_EMBER_STAGGER_MS,
  INFERNO_SHADOW_ALPHA,
  INFERNO_SHADOW_DEPTH,
  INFERNO_SHADOW_DIAMETER_SCALE,
  INFERNO_SHADOW_TEXTURE_SIZE,
  SLASH_DEPTH,
  SLASH_FPS,
  SLASH_FRAME_COUNT,
  SLASH_ORIGIN_X,
  SLASH_ORIGIN_Y,
  SLASH_POOL_SIZE,
} from "@/data/effectArt.config"
import { SWORD_SLASH_TIMING } from "@/data/heroArt.config"
import { swordSlashPoolSizes, type SwordSlashPoolSizes } from "@/data/basicAttackCards.config"
import { writeSlashPlacement, type SlashPlacement } from "@/data/swordSlash.rules"
import {
  countSceneCreations,
  createSceneStub,
  type CanvasTextureStub,
  type SceneStub,
  type createSpriteStub,
} from "tests/helpers/phaserStub"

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

  // Feature 040 T012 (research R10): the pool grows 4 → 12, so four overlapping Mega swings (3
  // slashes each) or several back-and-front swings fit. Feature 040 Revision 2: the Mega is named
  // "Trinity Slash" (was "Whirlwind").
  it("holds 12 slashes, so four Trinity Slash swings of 3 slashes play at once", () => {
    const { system, slashes } = build()

    expect(SLASH_POOL_SIZE).toBe(12)
    expect(slashes).toHaveLength(12)
    for (let swingIndex = 0; swingIndex < 4; swingIndex++) {
      for (let slashIndex = 0; slashIndex < 3; slashIndex++) {
        expect(system.play({ x: swingIndex, y: 0 }, 1, 0, 1, 135, 120)).toBe(true)
      }
    }
    expect(playingSlashes(slashes)).toHaveLength(12)
    expect(system.play({ x: 9, y: 0 }, 1, 0, 1, 135, 120)).toBe(false)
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

// Feature 040 Revision 2 T026 (spec FR-019a, research R20; contract "Effects seam (Revision 2)"):
// the Trinity Slash "Inferno + ember sparks" look. A slash system built with ember and shadow pools
// (a Cleave run) builds the inferno textures once; an inferno play shows the recoloured
// `slash_inferno` frames, 12 gold ember sparks inside the slash's wedge that appear one by one over
// the first 150 ms after the slash shows and fade over 150 ms each, and one dark-red ground shadow
// that fades over the slash's play. The embers and the shadow follow the hero with the slash and are
// released with it. The default scene stub gives the slash frames their real 400 x 300 source size.

const CLEAVE_POOLS = swordSlashPoolSizes("cleave")
const TRINITY_REACH = 103.5
const TRINITY_ARC_DEG = 120
const EMBER_STEP_MS = INFERNO_EMBER_STAGGER_MS / INFERNO_EMBERS_PER_SLASH
// The last ember appears (11 / 12) x 150 ms after the slash shows and is gone 150 ms later
const LAST_EMBER_GONE_MS =
  ((INFERNO_EMBERS_PER_SLASH - 1) * INFERNO_EMBER_STAGGER_MS) / INFERNO_EMBERS_PER_SLASH +
  INFERNO_EMBER_FADE_MS
// Every ember shows at this time after the slash shows (the first has not faded yet)
const ALL_EMBERS_SHOWN_MS = 140

type ImageStub = ReturnType<typeof createSpriteStub>

const imagesWithTexture = (scene: SceneStub, key: string): ImageStub[] => {
  const images: ImageStub[] = []
  scene.add.image.mock.calls.forEach((call, index) => {
    if (call[2] === key) images.push(scene.add.image.mock.results[index].value as ImageStub)
  })
  return images
}

const buildInferno = (
  pools: SwordSlashPoolSizes = CLEAVE_POOLS,
  prepare?: (scene: SceneStub) => void
) => {
  const scene = createSceneStub()
  prepare?.(scene)
  const system = new SwordSlashSystem(scene as unknown as Phaser.Scene, pools)
  const slashes = scene.add.sprite.mock.results.map((result) => result.value as SpriteStub)
  const embers = imagesWithTexture(scene, INFERNO_EMBER_TEXTURE_KEY)
  const shadows = imagesWithTexture(scene, INFERNO_SHADOW_TEXTURE_KEY)
  return { scene, system, slashes, embers, shadows }
}

// The stub reports a code-drawn texture only once it was made
const textureExists = (scene: SceneStub, key: string): boolean =>
  (scene.textures.exists as unknown as (textureKey: string) => boolean)(key)

const shownOf = (images: ImageStub[]): ImageStub[] => images.filter((image) => image.visible)
const takenOf = (images: ImageStub[]): ImageStub[] => images.filter((image) => image.active)

// A canvas whose pixels cannot be read: getImageData throws, as on a tainted canvas
const taintCanvases = (scene: SceneStub): void => {
  const makeCanvas = scene.textures.createCanvas.getMockImplementation() as
    | ((key?: string, width?: number, height?: number) => CanvasTextureStub)
    | undefined
  if (!makeCanvas) throw new Error("no createCanvas")
  scene.textures.createCanvas.mockImplementation(
    (key?: string, width?: number, height?: number) => {
      const texture = makeCanvas(key, width, height)
      texture.context.getImageData.mockImplementation(() => {
        const error = new Error("The canvas has been tainted by cross-origin data.")
        error.name = "SecurityError"
        throw error
      })
      return texture
    }
  )
}

// The alphas the embers of one inferno slash show `shownMs` after the slash showed, sorted
const expectedEmberAlphas = (shownMs: number): number[] => {
  const alphas: number[] = []
  for (let emberIndex = 0; emberIndex < INFERNO_EMBERS_PER_SLASH; emberIndex++) {
    const age = shownMs - emberIndex * EMBER_STEP_MS
    if (age >= 0 && age < INFERNO_EMBER_FADE_MS) alphas.push(1 - age / INFERNO_EMBER_FADE_MS)
  }
  return alphas.sort((first, second) => first - second)
}

const shownAlphas = (images: ImageStub[]): number[] =>
  shownOf(images)
    .map((image) => image.alpha)
    .sort((first, second) => first - second)

describe("SwordSlashSystem inferno look: construction (feature 040 Revision 2)", () => {
  it("a Cleave run's pools: 144 hidden embers over the slash, 12 hidden shadows on the ground, the inferno frames once", () => {
    const { scene, embers, shadows } = buildInferno()

    expect(embers).toHaveLength(144)
    expect(shadows).toHaveLength(12)
    for (const ember of embers) {
      expect(ember.depth).toBe(INFERNO_EMBER_DEPTH)
      expect(ember.visible).toBe(false)
      expect(ember.active).toBe(false)
    }
    for (const shadow of shadows) {
      expect(shadow.depth).toBe(INFERNO_SHADOW_DEPTH)
      expect(shadow.visible).toBe(false)
      expect(shadow.active).toBe(false)
    }
    // Embers over the slash, the shadow under the enemies (6)
    expect(INFERNO_EMBER_DEPTH).toBeGreaterThan(SLASH_DEPTH)
    expect(INFERNO_SHADOW_DEPTH).toBeLessThan(6)
    const infernoCanvases = scene.textures.createCanvas.mock.calls.filter(
      (call) => call[0] === INFERNO_SLASH_TEXTURE_KEY
    )
    expect(infernoCanvases).toHaveLength(1)
    expect(textureExists(scene, INFERNO_SLASH_TEXTURE_KEY)).toBe(true)
    expect(scene.add.sprite).toHaveBeenCalledTimes(SLASH_POOL_SIZE)
  })

  it("a second system (a later Cleave run) builds no inferno texture again", () => {
    const scene = createSceneStub()
    new SwordSlashSystem(scene as unknown as Phaser.Scene, CLEAVE_POOLS)
    const canvasesBefore = scene.textures.createCanvas.mock.calls.length
    const graphicsBefore = scene.make.graphics.mock.calls.length

    new SwordSlashSystem(scene as unknown as Phaser.Scene, CLEAVE_POOLS)

    expect(scene.textures.createCanvas.mock.calls.length).toBe(canvasesBefore)
    expect(scene.make.graphics.mock.calls.length).toBe(graphicsBefore)
  })

  it.each([
    ["no pool sizes", undefined],
    ["0 + 0 pool sizes", { embers: 0, shadows: 0 }],
  ] as const)(
    "with %s it builds no ember or shadow images and no inferno texture",
    (_name, pools) => {
      const scene = createSceneStub()

      new SwordSlashSystem(scene as unknown as Phaser.Scene, pools)

      expect(scene.add.image).not.toHaveBeenCalled()
      expect(scene.textures.createCanvas).not.toHaveBeenCalled()
      expect(scene.make.graphics).not.toHaveBeenCalled()
      expect(textureExists(scene, INFERNO_SLASH_TEXTURE_KEY)).toBe(false)
      expect(textureExists(scene, INFERNO_EMBER_TEXTURE_KEY)).toBe(false)
      expect(textureExists(scene, INFERNO_SHADOW_TEXTURE_KEY)).toBe(false)
    }
  )
})

describe("SwordSlashSystem inferno look: play (feature 040 Revision 2)", () => {
  it("an inferno play uses the inferno frames and takes 12 embers and one shadow, hidden for the wind-up", () => {
    const { system, slashes, embers, shadows } = buildInferno()

    expect(system.play({ x: 40, y: -30 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")).toBe(
      true
    )

    const slash = playingSlashes(slashes)[0]
    expect(slash.setTexture).toHaveBeenCalledTimes(1)
    expect(slash.setTexture).toHaveBeenLastCalledWith(INFERNO_SLASH_TEXTURE_KEY, SLASH_FRAMES[0])
    expect(slash.frameName).toBe(SLASH_FRAMES[0])
    expect(takenOf(embers)).toHaveLength(INFERNO_EMBERS_PER_SLASH)
    expect(takenOf(shadows)).toHaveLength(1)
    // They wait with the slash for the sword's wind-up
    expect(shownOf(embers)).toHaveLength(0)
    expect(shownOf(shadows)).toHaveLength(0)
    system.update(WIND_UP_MS - 1)
    expect(slash.visible).toBe(false)
    expect(shownOf(embers)).toHaveLength(0)
    expect(shownOf(shadows)).toHaveLength(0)
  })

  it("shows 12 embers and one shadow while the slash plays", () => {
    const { system, slashes, embers, shadows } = buildInferno()
    system.play({ x: 40, y: -30 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")

    system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)

    const slash = playingSlashes(slashes)[0]
    expect(slash.visible).toBe(true)
    expect(slash.frameName).toBe(SLASH_FRAMES[Math.floor((ALL_EMBERS_SHOWN_MS * SLASH_FPS) / 1000)])
    expect(shownOf(embers)).toHaveLength(INFERNO_EMBERS_PER_SLASH)
    expect(shownOf(shadows)).toHaveLength(1)
    // The slash art itself keeps the recoloured frames' own colour
    expect(slash.setTint).not.toHaveBeenCalled()
  })

  it("ember i appears i / 12 x 150 ms after the slash shows and fades from 1 to 0 over 150 ms", () => {
    const { system, embers } = buildInferno()
    system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    system.update(WIND_UP_MS)

    const STEP_MS = 2.5
    for (let shownMs = 0; shownMs < SLASH_DURATION_MS; shownMs += STEP_MS) {
      const expected = expectedEmberAlphas(shownMs)
      const actual = shownAlphas(embers)
      expect(actual, `${shownMs} ms`).toHaveLength(expected.length)
      actual.forEach((alpha, index) =>
        expect(alpha, `${shownMs} ms`).toBeCloseTo(expected[index], 10)
      )
      system.update(STEP_MS)
    }
  })

  it("the last ember reaches alpha 0 before the slash is released; the slash keeps its frames and lifetime", () => {
    const { system, slashes, embers } = buildInferno()
    system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    const slash = playingSlashes(slashes)[0]
    system.update(WIND_UP_MS)

    const STEP_MS = 2.5
    let shownMs = 0
    while (shownMs < LAST_EMBER_GONE_MS) {
      system.update(STEP_MS)
      shownMs += STEP_MS
    }

    expect(LAST_EMBER_GONE_MS).toBe(287.5)
    expect(LAST_EMBER_GONE_MS).toBeLessThan(SLASH_DURATION_MS)
    expect(shownOf(embers)).toHaveLength(0)
    for (const ember of takenOf(embers)) expect(ember.alpha).toBe(0)
    expect(slash.visible).toBe(true)
    // No frame index past 11
    for (const [frameName] of slash.setFrame.mock.calls) expect(SLASH_FRAMES).toContain(frameName)
    expect(slash.frameName).toBe(SLASH_FRAMES[SLASH_FRAME_COUNT - 1])

    // The slash still ends 300 ms after it showed
    system.update(SLASH_DURATION_MS - shownMs - 0.5)
    expect(slash.visible).toBe(true)
    system.update(1)
    expect(slash.visible).toBe(false)
    expect(slash.active).toBe(false)
  })

  it("puts each ember inside the slash's wedge (aim +/- arc / 2), 0.55-1.05 x reach out, 5-10 px in radius", () => {
    const anchor = { x: 25, y: -40 }
    const aimAngle = (20 * Math.PI) / 180
    const { system, embers } = buildInferno()
    system.play(
      anchor,
      Math.cos(aimAngle),
      Math.sin(aimAngle),
      -1,
      TRINITY_REACH,
      TRINITY_ARC_DEG,
      "inferno"
    )
    system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)

    const shown = shownOf(embers)
    expect(shown).toHaveLength(INFERNO_EMBERS_PER_SLASH)
    const halfArcRad = ((TRINITY_ARC_DEG / 2) * Math.PI) / 180
    for (const ember of shown) {
      const offsetX = ember.x - anchor.x
      const offsetY = ember.y - anchor.y
      const distance = Math.hypot(offsetX, offsetY)
      expect(distance).toBeGreaterThanOrEqual(
        INFERNO_EMBER_MIN_DISTANCE_SHARE * TRINITY_REACH - 1e-9
      )
      expect(distance).toBeLessThanOrEqual(INFERNO_EMBER_MAX_DISTANCE_SHARE * TRINITY_REACH + 1e-9)
      // The bearing from the aim, wrapped to -180..180 degrees
      const bearing = Math.atan2(offsetY, offsetX) - aimAngle
      const fromAim = Math.atan2(Math.sin(bearing), Math.cos(bearing))
      expect(Math.abs(fromAim)).toBeLessThanOrEqual(halfArcRad + 1e-9)
      expect(ember.scaleX).toBe(ember.scaleY)
      expect(ember.scaleX * INFERNO_EMBER_TEXTURE_RADIUS_PX).toBeGreaterThanOrEqual(
        INFERNO_EMBER_MIN_RADIUS_PX - 1e-9
      )
      expect(ember.scaleX * INFERNO_EMBER_TEXTURE_RADIUS_PX).toBeLessThanOrEqual(
        INFERNO_EMBER_MAX_RADIUS_PX + 1e-9
      )
    }
  })

  it.each([
    ["0", 0, -1, INFERNO_EMBER_MIN_DISTANCE_SHARE, INFERNO_EMBER_MIN_RADIUS_PX],
    ["almost 1", 1 - 1e-12, 1, INFERNO_EMBER_MAX_DISTANCE_SHARE, INFERNO_EMBER_MAX_RADIUS_PX],
  ] as const)(
    "with every visual-only roll at %s the embers sit at the wedge's edge, distance and size limit",
    (_name, roll, edgeSign, distanceShare, radiusPx) => {
      const random = vi.spyOn(Math, "random").mockReturnValue(roll)
      try {
        const anchor = { x: 10, y: 20 }
        const { system, embers } = buildInferno()
        system.play(anchor, 0, -1, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
        system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)

        // Three visual-only rolls per ember: angle, distance, size
        expect(random).toHaveBeenCalledTimes(3 * INFERNO_EMBERS_PER_SLASH)
        const edgeAngle = -Math.PI / 2 + (edgeSign * ((TRINITY_ARC_DEG / 2) * Math.PI)) / 180
        const distance = distanceShare * TRINITY_REACH
        for (const ember of shownOf(embers)) {
          expect(ember.x).toBeCloseTo(anchor.x + Math.cos(edgeAngle) * distance, 6)
          expect(ember.y).toBeCloseTo(anchor.y + Math.sin(edgeAngle) * distance, 6)
          expect(ember.scaleX).toBeCloseTo(radiusPx / INFERNO_EMBER_TEXTURE_RADIUS_PX, 6)
        }
      } finally {
        random.mockRestore()
      }
    }
  )

  it("the embers and the shadow follow the anchor with the slash", () => {
    const anchor = { x: 10, y: 20 }
    const { system, slashes, embers, shadows } = buildInferno()
    system.play(anchor, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)
    const shadow = shownOf(shadows)[0]
    expect([shadow.x, shadow.y]).toEqual([10, 20])
    const offsetsBefore = shownOf(embers).map((ember) => [ember.x - 10, ember.y - 20])

    anchor.x = 60
    anchor.y = -15
    system.update(1)

    const slash = playingSlashes(slashes)[0]
    expect([slash.x, slash.y]).toEqual([60, -15])
    expect([shadow.x, shadow.y]).toEqual([60, -15])
    const offsetsAfter = shownOf(embers).map((ember) => [ember.x - 60, ember.y + 15])
    expect(offsetsAfter).toHaveLength(offsetsBefore.length)
    offsetsAfter.forEach(([offsetX, offsetY], index) => {
      expect(offsetX).toBeCloseTo(offsetsBefore[index][0], 10)
      expect(offsetY).toBeCloseTo(offsetsBefore[index][1], 10)
    })
  })

  it("the shadow is centred on the hero, 1.9 x reach across, alpha 0.18 fading to 0 over the slash", () => {
    const anchor = { x: -5, y: 7 }
    const { system, shadows } = buildInferno()
    system.play(anchor, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    const shadow = takenOf(shadows)[0]
    const expectedScale =
      (INFERNO_SHADOW_DIAMETER_SCALE * TRINITY_REACH) / INFERNO_SHADOW_TEXTURE_SIZE
    expect(shadow.scaleX).toBeCloseTo(expectedScale, 10)
    expect(shadow.scaleY).toBeCloseTo(expectedScale, 10)
    expect(shadow.visible).toBe(false)

    system.update(WIND_UP_MS)
    expect(shadow.visible).toBe(true)
    expect([shadow.x, shadow.y]).toEqual([-5, 7])
    expect(shadow.alpha).toBeCloseTo(INFERNO_SHADOW_ALPHA, 10)

    system.update(SLASH_DURATION_MS / 2)
    expect(shadow.alpha).toBeCloseTo(INFERNO_SHADOW_ALPHA / 2, 10)

    system.update(SLASH_DURATION_MS / 2 - 1)
    expect(shadow.alpha).toBeCloseTo(INFERNO_SHADOW_ALPHA / SLASH_DURATION_MS, 10)
    expect(shadow.visible).toBe(true)

    system.update(1)
    expect(shadow.visible).toBe(false)
    expect(shadow.active).toBe(false)
  })

  it("a plain play after an inferno play on the same entry is plain, with no embers or shadow", () => {
    const { system, slashes, embers, shadows } = buildInferno()
    system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    const slash = playingSlashes(slashes)[0]
    system.update(WIND_UP_MS + SLASH_DURATION_MS)
    expect(playingSlashes(slashes)).toHaveLength(0)

    system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90, "plain")

    expect(playingSlashes(slashes)[0]).toBe(slash)
    expect(slash.setTexture).toHaveBeenCalledTimes(2)
    expect(slash.setTexture).toHaveBeenLastCalledWith(EFFECTS_ATLAS_KEY, SLASH_FRAMES[0])
    system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)
    expect(slash.visible).toBe(true)
    expect(takenOf(embers)).toHaveLength(0)
    expect(takenOf(shadows)).toHaveLength(0)
    expect(shownOf(embers)).toHaveLength(0)
    expect(shownOf(shadows)).toHaveLength(0)

    // A play without a look is plain too; the entry already shows the plain frames
    system.update(SLASH_DURATION_MS)
    system.play({ x: 0, y: 0 }, 1, 0, 1, 90, 90)
    expect(playingSlashes(slashes)[0]).toBe(slash)
    expect(slash.setTexture).toHaveBeenCalledTimes(2)
    system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)
    expect(takenOf(embers)).toHaveLength(0)
    expect(takenOf(shadows)).toHaveLength(0)
  })

  it("plain plays never switch a texture, and an entry already on the inferno frames keeps them", () => {
    const { system, slashes } = buildInferno()
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      system.play({ x: index, y: 0 }, 1, 0, 1, 90, 90, "plain")
    }
    for (const slash of slashes) expect(slash.setTexture).not.toHaveBeenCalled()
    system.clear()

    system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    const slash = playingSlashes(slashes)[0]
    system.update(WIND_UP_MS + SLASH_DURATION_MS)
    system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")

    expect(playingSlashes(slashes)[0]).toBe(slash)
    expect(slash.setTexture).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["the pixels cannot be read", taintCanvases],
    [
      "no canvas can be made",
      (scene: SceneStub) => {
        scene.textures.createCanvas.mockImplementation(() => null)
      },
    ],
  ] as const)(
    "without the inferno frames (%s) an inferno play is plain, without error",
    (_name, prepare) => {
      const { scene, system, slashes, embers, shadows } = buildInferno(CLEAVE_POOLS, prepare)
      expect(textureExists(scene, INFERNO_SLASH_TEXTURE_KEY)).toBe(false)
      // No ember or shadow image is built for a look that cannot show
      expect(embers).toHaveLength(0)
      expect(shadows).toHaveLength(0)

      expect(() => {
        system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
        system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)
      }).not.toThrow()

      const slash = playingSlashes(slashes)[0]
      expect(slash.visible).toBe(true)
      expect(slash.setTexture).not.toHaveBeenCalled()
      expect(slash.frameName).toBe(
        SLASH_FRAMES[Math.floor((ALL_EMBERS_SHOWN_MS * SLASH_FPS) / 1000)]
      )
      expect(scene.add.image).not.toHaveBeenCalled()
    }
  )

  it("full ember and shadow pools skip only those visuals: every slash still plays", () => {
    const { system, slashes, embers, shadows } = buildInferno({ embers: 20, shadows: 1 })
    expect(embers).toHaveLength(20)
    expect(shadows).toHaveLength(1)

    for (let slashIndex = 0; slashIndex < 3; slashIndex++) {
      expect(system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")).toBe(
        true
      )
    }
    system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)

    expect(shownOf(slashes)).toHaveLength(3)
    for (const slash of playingSlashes(slashes)) {
      expect(slash.setTexture).toHaveBeenLastCalledWith(INFERNO_SLASH_TEXTURE_KEY, SLASH_FRAMES[0])
    }
    // 12 for the first slash, the 8 left for the second, none for the third; one shadow
    expect(shownOf(embers)).toHaveLength(20)
    expect(shownOf(shadows)).toHaveLength(1)
  })
})

describe("SwordSlashSystem inferno look: release (feature 040 Revision 2)", () => {
  it("releases the embers and the shadow when the slash ends, so every slash can take them again", () => {
    const { system, slashes, embers, shadows } = buildInferno()
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      system.play({ x: index, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    }
    expect(takenOf(embers)).toHaveLength(144)
    expect(takenOf(shadows)).toHaveLength(12)

    system.update(WIND_UP_MS + SLASH_DURATION_MS)

    expect(playingSlashes(slashes)).toHaveLength(0)
    expect(takenOf(embers)).toHaveLength(0)
    expect(takenOf(shadows)).toHaveLength(0)
    expect(shownOf(embers)).toHaveLength(0)
    expect(shownOf(shadows)).toHaveLength(0)
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      system.play({ x: index, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    }
    expect(takenOf(embers)).toHaveLength(144)
    expect(takenOf(shadows)).toHaveLength(12)
  })

  it("clear() hides and releases every ember and shadow with the slashes", () => {
    const { system, embers, shadows } = buildInferno()
    for (let slashIndex = 0; slashIndex < 3; slashIndex++) {
      system.play({ x: 0, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    }
    system.update(WIND_UP_MS + ALL_EMBERS_SHOWN_MS)
    expect(shownOf(embers)).toHaveLength(36)
    expect(shownOf(shadows)).toHaveLength(3)

    system.clear()

    expect(takenOf(embers)).toHaveLength(0)
    expect(takenOf(shadows)).toHaveLength(0)
    expect(shownOf(embers)).toHaveLength(0)
    expect(shownOf(shadows)).toHaveLength(0)
    // An update after clear shows none of them again
    system.update(16)
    expect(shownOf(embers)).toHaveLength(0)
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      system.play({ x: index, y: 0 }, 1, 0, 1, TRINITY_REACH, TRINITY_ARC_DEG, "inferno")
    }
    expect(takenOf(embers)).toHaveLength(144)
    expect(takenOf(shadows)).toHaveLength(12)
  })
})

describe("SwordSlashSystem inferno look: allocation guard (feature 040 Revision 2, FR-024)", () => {
  it("repeated Trinity Slash swings (3 inferno slashes each), mixed with plain swings, create nothing after construction", () => {
    const { scene, system } = buildInferno()
    const anchor = { x: 0, y: 0 }
    const creationsBefore = countSceneCreations(scene)
    const lookupsBefore = {
      exists: scene.textures.exists.mock.calls.length,
      getFrame: scene.textures.getFrame.mock.calls.length,
      get: scene.textures.get.mock.calls.length,
    }
    // The counter does see the pools' and the textures' construction
    expect(creationsBefore).toBeGreaterThan(0)

    for (let swing = 0; swing < 1000; swing++) {
      anchor.x = swing
      const look = swing % 5 === 4 ? "plain" : "inferno"
      for (let slashIndex = 0; slashIndex < 3; slashIndex++) {
        const angle = (slashIndex * 2 * Math.PI) / 3
        system.play(
          anchor,
          Math.cos(angle),
          Math.sin(angle),
          swing % 2 === 0 ? 1 : -1,
          TRINITY_REACH,
          TRINITY_ARC_DEG,
          look
        )
      }
      system.update(16)
    }
    system.clear()

    expect(countSceneCreations(scene)).toBe(creationsBefore)
    expect(scene.textures.exists.mock.calls.length).toBe(lookupsBefore.exists)
    expect(scene.textures.getFrame.mock.calls.length).toBe(lookupsBefore.getFrame)
    expect(scene.textures.get.mock.calls.length).toBe(lookupsBefore.get)
  })
})
