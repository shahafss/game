import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import {
  LightningEffectSystem,
  HALO_TEXTURE_KEY,
  staffLightningPoolSizes,
  type LightningPoolSizes,
} from "@/game/systems/LightningEffectSystem"
import { EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES } from "@/game/effects/effectAssets"
import {
  VOID_HALO_TEXTURE_KEY,
  VOID_LIGHTNING_FRAMES,
  VOID_LIGHTNING_TEXTURE_KEY,
  VOID_SHADOW_TEXTURE_KEY,
} from "@/game/effects/voidLightningTextures"
import {
  BEAM_BLEND_ADD,
  BEAM_DEPTH,
  BEAM_FPS,
  BEAM_FRAME_COUNT,
  BEAM_MIN_LENGTH_PX,
  BEAM_POOL_SIZE,
  BEAM_WIDTH_PX,
  HALO_CORE_ALPHA,
  HALO_CORE_RATIO,
  HALO_DEPTH,
  HALO_DURATION_MS,
  HALO_OUTER_ALPHA,
  HALO_POOL_SIZE,
  HALO_RADIUS_PX,
  HALO_TINT,
  VOID_BEAM_SHADOW_ALPHA,
  VOID_BEAM_SHADOW_EXTRA_LENGTH_PX,
  VOID_BEAM_SHADOW_POOL_SIZE,
  VOID_BEAM_SHADOW_WIDTH_PX,
  VOID_HALO_SHADOW_ALPHA,
  VOID_HALO_SHADOW_POOL_SIZE,
  VOID_HALO_SHADOW_SIZE_PX,
  VOID_SHADOW_DEPTH,
  VOID_SHADOW_TEXTURE_SIZE,
} from "@/data/effectArt.config"
import { createSceneStub, type createSpriteStub } from "tests/helpers/phaserStub"

// Feature 018 T008 (contracts/lightning-effects.md; data-model "BeamEntry", "HaloEntry"): the pooled
// lightning beams and impact halos. The scene stub models the source size of the lightning frame
// as 77 x 429 (see createSceneStub).

const SOURCE_WIDTH = 77
const SOURCE_HEIGHT = 429
const BEAM_DURATION_MS = (BEAM_FRAME_COUNT * 1000) / BEAM_FPS
const FRAME_MS = 1000 / BEAM_FPS

type SpriteStub = ReturnType<typeof createSpriteStub>

const build = (options: { haloTextureExists?: boolean } = {}) => {
  const scene = createSceneStub()
  scene.textures.exists.mockImplementation(
    (key: string) => key !== HALO_TEXTURE_KEY || options.haloTextureExists !== false
  )
  const system = new LightningEffectSystem(scene as unknown as Phaser.Scene)
  const beams = scene.add.sprite.mock.results.map((result) => result.value as SpriteStub)
  const halos = scene.add.image.mock.results.map((result) => result.value as SpriteStub)
  return { scene, system, beams, halos }
}

const visibleCount = (objects: SpriteStub[]): number =>
  objects.filter((object) => object.visible).length

// Feature 027 T012 (research R4): the Void Blink builds its own small instance for the charge
// bolts: 6 beams, no halos. Feature 040 Revision 1: the sizes also name the Void Storm shadow pools
// (0 here), so these instances pass beamShadows and haloShadows 0.
describe("LightningEffectSystem pool sizes (feature 027)", () => {
  it("builds the pool sizes it is given: 6 beams and 0 halos", () => {
    const scene = createSceneStub()
    const system = new LightningEffectSystem(scene as unknown as Phaser.Scene, {
      beams: 6,
      halos: 0,
      beamShadows: 0,
      haloShadows: 0,
    })

    expect(scene.add.sprite).toHaveBeenCalledTimes(6)
    expect(scene.add.image).toHaveBeenCalledTimes(0)
    expect(system.playHalo(10, 10)).toBe(false)
    expect(system.playBeam(0, 0, 100, 0)).toBe(true)
  })

  it("a small beam pool is full after its size", () => {
    const scene = createSceneStub()
    const system = new LightningEffectSystem(scene as unknown as Phaser.Scene, {
      beams: 2,
      halos: 1,
      beamShadows: 0,
      haloShadows: 0,
    })

    expect(system.playBeam(0, 0, 100, 0)).toBe(true)
    expect(system.playBeam(0, 0, 100, 0)).toBe(true)
    expect(system.playBeam(0, 0, 100, 0)).toBe(false)
    expect(system.playHalo(0, 0)).toBe(true)
    expect(system.playHalo(0, 0)).toBe(false)
  })

  it("the default constructor still builds BEAM_POOL_SIZE beams and HALO_POOL_SIZE halos", () => {
    const scene = createSceneStub()
    new LightningEffectSystem(scene as unknown as Phaser.Scene)

    expect(scene.add.sprite).toHaveBeenCalledTimes(BEAM_POOL_SIZE)
    expect(scene.add.image).toHaveBeenCalledTimes(HALO_POOL_SIZE)
  })
})

describe("LightningEffectSystem construction", () => {
  it("creates the pools once, hidden, at their depths", () => {
    const { scene, beams, halos } = build()

    expect(scene.add.sprite).toHaveBeenCalledTimes(BEAM_POOL_SIZE)
    expect(scene.add.image).toHaveBeenCalledTimes(HALO_POOL_SIZE)
    for (const call of scene.add.sprite.mock.calls) {
      expect(call.slice(2, 4)).toEqual([EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES[0]])
    }
    for (const call of scene.add.image.mock.calls) {
      expect(call.slice(2, 3)).toEqual([HALO_TEXTURE_KEY])
    }
    for (const beam of beams) {
      expect(beam.depth).toBe(BEAM_DEPTH)
      expect(beam.originX).toBe(0.5)
      expect(beam.originY).toBe(0)
      expect(beam.visible).toBe(false)
      expect(beam.active).toBe(false)
    }
    for (const halo of halos) {
      expect(halo.depth).toBe(HALO_DEPTH)
      expect(halo.visible).toBe(false)
      expect(halo.active).toBe(false)
    }
  })

  it("draws the halo texture when it is missing: a cyan disc and a white core", () => {
    const { scene } = build({ haloTextureExists: false })

    expect(scene.make.graphics).toHaveBeenCalledTimes(1)
    const graphics = scene.make.graphics.mock.results[0].value
    expect(graphics.fillStyle.mock.calls).toEqual([
      [HALO_TINT, HALO_OUTER_ALPHA],
      [0xffffff, HALO_CORE_ALPHA],
    ])
    const radii = graphics.fillCircle.mock.calls.map((call: number[]) => call[2])
    expect(radii).toEqual([HALO_RADIUS_PX, HALO_RADIUS_PX * HALO_CORE_RATIO])
    expect(graphics.generateTexture).toHaveBeenCalledWith(
      HALO_TEXTURE_KEY,
      HALO_RADIUS_PX * 2,
      HALO_RADIUS_PX * 2
    )
    expect(graphics.destroy).toHaveBeenCalled()
  })

  it("does not draw the halo texture when it already exists", () => {
    const { scene } = build({ haloTextureExists: true })

    expect(scene.make.graphics).not.toHaveBeenCalled()
  })
})

describe("LightningEffectSystem.playBeam", () => {
  it("places, turns and stretches the beam along the bolt", () => {
    const { system, beams } = build()

    // A bolt going right: the column (which points down at rotation 0) is turned a quarter turn.
    expect(system.playBeam(10, 20, 10 + 100, 20)).toBe(true)

    const beam = beams.find((candidate) => candidate.visible)
    expect(beam).toBeDefined()
    if (!beam) return
    expect(beam.x).toBe(10)
    expect(beam.y).toBe(20)
    expect(beam.rotation).toBeCloseTo(Math.atan2(0, 100) - Math.PI / 2, 10)
    expect(beam.scaleX).toBeCloseTo(BEAM_WIDTH_PX / SOURCE_WIDTH, 10)
    expect(beam.scaleY).toBeCloseTo(100 / SOURCE_HEIGHT, 10)
    expect(beam.frameName).toBe(LIGHTNING_FRAMES[0])
    expect(beam.alpha).toBe(1)
    expect(beam.active).toBe(true)
    // The art keeps its own colour (spec FR-004).
    expect(beam.setTint).not.toHaveBeenCalled()
  })

  it("points a downward bolt along the unturned column", () => {
    const { system, beams } = build()

    system.playBeam(0, 0, 0, 50)

    const beam = beams.find((candidate) => candidate.visible)
    expect(beam?.rotation).toBeCloseTo(0, 10)
    expect(beam?.scaleY).toBeCloseTo(50 / SOURCE_HEIGHT, 10)
  })

  it("uses the blend mode switch from the config", () => {
    const { system, beams } = build()

    system.playBeam(0, 0, 0, 50)

    const beam = beams.find((candidate) => candidate.visible)
    expect(beam?.blendMode === 1).toBe(BEAM_BLEND_ADD)
  })

  it("skips a beam shorter than the minimum length", () => {
    const { system, beams } = build()

    expect(system.playBeam(0, 0, BEAM_MIN_LENGTH_PX - 1, 0)).toBe(false)
    expect(visibleCount(beams)).toBe(0)
  })

  it("returns false and changes nothing when every beam is playing", () => {
    const { system, beams } = build()
    for (let count = 0; count < BEAM_POOL_SIZE; count++) {
      expect(system.playBeam(0, 0, 0, 100)).toBe(true)
    }
    const snapshot = beams.map((beam) => [beam.x, beam.y, beam.rotation, beam.scaleY, beam.alpha])

    expect(system.playBeam(500, 500, 600, 600)).toBe(false)

    expect(beams.map((beam) => [beam.x, beam.y, beam.rotation, beam.scaleY, beam.alpha])).toEqual(
      snapshot
    )
    expect(visibleCount(beams)).toBe(BEAM_POOL_SIZE)
  })
})

describe("LightningEffectSystem.playHalo", () => {
  it("shows a halo at the point", () => {
    const { system, halos } = build()

    expect(system.playHalo(30, 40)).toBe(true)

    const halo = halos.find((candidate) => candidate.visible)
    expect(halo).toBeDefined()
    expect(halo?.x).toBe(30)
    expect(halo?.y).toBe(40)
    expect(halo?.alpha).toBe(1)
    expect(halo?.active).toBe(true)
  })

  it("returns false and changes nothing when every halo is playing", () => {
    const { system, halos } = build()
    for (let count = 0; count < HALO_POOL_SIZE; count++) {
      expect(system.playHalo(count, count)).toBe(true)
    }
    const snapshot = halos.map((halo) => [halo.x, halo.y, halo.alpha])

    expect(system.playHalo(999, 999)).toBe(false)

    expect(halos.map((halo) => [halo.x, halo.y, halo.alpha])).toEqual(snapshot)
  })
})

describe("LightningEffectSystem.update", () => {
  it("steps the beam frames at 30 fps and sets a frame only when the index changes", () => {
    const { system, beams } = build()
    system.playBeam(0, 0, 0, 100)
    const beam = beams.find((candidate) => candidate.visible)
    expect(beam).toBeDefined()
    if (!beam) return
    beam.setFrame.mockClear()

    // 10 ms steps: frame k begins at k x 33.3 ms.
    let elapsedMs = 0
    for (let step = 0; step < 16; step++) {
      system.update(10)
      elapsedMs += 10
      const expectedIndex = Math.min(
        Math.floor((elapsedMs * BEAM_FPS) / 1000),
        BEAM_FRAME_COUNT - 1
      )
      expect(beam.frameName).toBe(LIGHTNING_FRAMES[expectedIndex])
    }
    // 160 ms is frame 4: the frame was set for 1, 2, 3 and 4 only.
    expect(beam.setFrame.mock.calls.map((call: string[]) => call[0])).toEqual(
      LIGHTNING_FRAMES.slice(1, 5)
    )
  })

  it("keeps the beam opaque, then fades it linearly to 0 during the last frame", () => {
    const { system, beams } = build()
    system.playBeam(0, 0, 0, 100)
    const beam = beams.find((candidate) => candidate.visible)
    expect(beam).toBeDefined()
    if (!beam) return

    system.update(FRAME_MS * (BEAM_FRAME_COUNT - 1) - 1)
    expect(beam.alpha).toBe(1)

    // Halfway through the last frame.
    system.update(1 + FRAME_MS / 2)
    expect(beam.alpha).toBeCloseTo(0.5, 5)
    expect(beam.visible).toBe(true)
  })

  it("frees the beam after 200 ms so it can play again", () => {
    const { system, beams } = build()
    system.playBeam(0, 0, 0, 100)

    system.update(BEAM_DURATION_MS - 1)
    expect(visibleCount(beams)).toBe(1)
    system.update(1)

    expect(visibleCount(beams)).toBe(0)
    expect(beams.every((beam) => !beam.active)).toBe(true)
    for (let count = 0; count < BEAM_POOL_SIZE; count++) {
      expect(system.playBeam(0, 0, 0, 100)).toBe(true)
    }
  })

  it("fades the halo as (1 - t)^3 and frees it after 180 ms", () => {
    const { system, halos } = build()
    system.playHalo(0, 0)
    const halo = halos.find((candidate) => candidate.visible)
    expect(halo).toBeDefined()
    if (!halo) return

    system.update(HALO_DURATION_MS / 2)
    expect(halo.alpha).toBeCloseTo(0.125, 5)

    system.update(HALO_DURATION_MS / 2 - 1)
    expect(halo.visible).toBe(true)
    system.update(1)

    expect(halo.visible).toBe(false)
    expect(halo.active).toBe(false)
  })

  it("changes nothing for a zero delta", () => {
    const { system, beams, halos } = build()
    system.playBeam(0, 0, 0, 100)
    system.playHalo(0, 0)
    system.update(50)
    const beam = beams.find((candidate) => candidate.visible)
    const halo = halos.find((candidate) => candidate.visible)
    expect(beam).toBeDefined()
    expect(halo).toBeDefined()
    if (!beam || !halo) return
    const beamState = [beam.frameName, beam.alpha, beam.visible]
    const haloState = [halo.alpha, halo.visible]
    beam.setFrame.mockClear()
    beam.setAlpha.mockClear()
    halo.setAlpha.mockClear()

    system.update(0)

    expect([beam.frameName, beam.alpha, beam.visible]).toEqual(beamState)
    expect([halo.alpha, halo.visible]).toEqual(haloState)
    expect(beam.setFrame).not.toHaveBeenCalled()
    expect(beam.setAlpha).not.toHaveBeenCalled()
    expect(halo.setAlpha).not.toHaveBeenCalled()
  })

  it("keeps the other entries playing when one finishes", () => {
    const { system, beams } = build()
    system.playBeam(0, 0, 0, 100)
    system.update(100)
    system.playBeam(0, 0, 0, 200)
    system.playBeam(0, 0, 0, 300)

    // The first beam is at 200 ms (finished); the other two are at 100 ms.
    system.update(100)

    expect(visibleCount(beams)).toBe(2)
    system.update(BEAM_DURATION_MS - 100)
    expect(visibleCount(beams)).toBe(0)
  })
})

// Feature 018 T020 (user note 1): a beam with an anchor re-reads its start every update and keeps
// its end point fixed.
describe("LightningEffectSystem anchored beams", () => {
  const makeAnchor = (startX: number, startY: number, succeeds = true) => {
    const anchor = {
      x: startX,
      y: startY,
      succeeds,
      writeBeamStart(out: { x: number; y: number }): boolean {
        if (!anchor.succeeds) return false
        out.x = anchor.x
        out.y = anchor.y
        return true
      },
    }
    return anchor
  }

  it("moves the start, turns and stretches the beam toward the fixed end", () => {
    const { system, beams } = build()
    const anchor = makeAnchor(0, 0)
    system.playBeam(0, 0, 100, 0, anchor)
    const beam = beams.find((candidate) => candidate.visible)
    expect(beam).toBeDefined()
    if (!beam) return

    anchor.x = 0
    anchor.y = 50
    system.update(10)

    expect(beam.x).toBe(0)
    expect(beam.y).toBe(50)
    const length = Math.sqrt(100 * 100 + 50 * 50)
    expect(beam.rotation).toBeCloseTo(Math.atan2(-50, 100) - Math.PI / 2, 10)
    expect(beam.scaleY).toBeCloseTo(length / SOURCE_HEIGHT, 10)
    expect(beam.scaleX).toBeCloseTo(BEAM_WIDTH_PX / SOURCE_WIDTH, 10)
  })

  it("keeps the last start when the anchor fails", () => {
    const { system, beams } = build()
    const anchor = makeAnchor(0, 0)
    system.playBeam(0, 0, 100, 0, anchor)
    const beam = beams.find((candidate) => candidate.visible)
    if (!beam) throw new Error("no beam")
    anchor.x = 0
    anchor.y = 50
    system.update(10)
    anchor.succeeds = false
    anchor.x = 999
    system.update(10)

    expect(beam.x).toBe(0)
    expect(beam.y).toBe(50)
  })

  it("leaves a beam without an anchor fixed", () => {
    const { system, beams } = build()
    system.playBeam(0, 0, 100, 0)
    const beam = beams.find((candidate) => candidate.visible)
    if (!beam) throw new Error("no beam")
    beam.setPosition.mockClear()
    beam.setRotation.mockClear()

    system.update(10)

    expect(beam.setPosition).not.toHaveBeenCalled()
    expect(beam.setRotation).not.toHaveBeenCalled()
  })

  it("changes nothing on a zero delta", () => {
    const { system, beams } = build()
    const anchor = makeAnchor(0, 0)
    system.playBeam(0, 0, 100, 0, anchor)
    const beam = beams.find((candidate) => candidate.visible)
    if (!beam) throw new Error("no beam")
    anchor.y = 50

    system.update(0)

    expect(beam.y).toBe(0)
  })

  it("hides the beam for a frame when the followed length is too short, then shows it again", () => {
    const { system, beams } = build()
    const anchor = makeAnchor(0, 0)
    system.playBeam(0, 0, 100, 0, anchor)
    const beam = beams.find((candidate) => candidate.visible)
    if (!beam) throw new Error("no beam")

    anchor.x = 100 - (BEAM_MIN_LENGTH_PX - 1)
    system.update(1)
    expect(beam.visible).toBe(false)
    expect(beam.active).toBe(true)

    anchor.x = 0
    system.update(1)
    expect(beam.visible).toBe(true)
    expect(beam.scaleY).toBeCloseTo(100 / SOURCE_HEIGHT, 10)
  })

  it("drops the anchor when the beam ends and when cleared", () => {
    const { system } = build()
    const anchor = makeAnchor(0, 0)
    const reads = vi.spyOn(anchor, "writeBeamStart")
    system.playBeam(0, 0, 100, 0, anchor)
    system.update(BEAM_DURATION_MS + 1)
    reads.mockClear()
    // Reuse the pooled entry without an anchor: it must not read the old one
    system.playBeam(0, 0, 100, 0)
    system.update(10)
    expect(reads).not.toHaveBeenCalled()

    system.playBeam(0, 0, 100, 0, anchor)
    system.clear()
    system.playBeam(0, 0, 100, 0)
    system.update(10)
    expect(reads).not.toHaveBeenCalled()
    const entries = (system as unknown as { beams: { anchor: unknown }[] }).beams
    expect(entries.every((entry) => entry.anchor === null)).toBe(true)
  })

  it("allocates nothing with anchored beams", () => {
    const { scene, system } = build()
    const anchor = makeAnchor(0, 0)
    const spies = [scene.add.sprite, scene.add.image, scene.tweens.add, scene.make.graphics]
    const callsBefore = spies.map((spy) => spy.mock.calls.length)

    for (let attack = 0; attack < 1000; attack++) {
      anchor.y = attack % 20
      system.playBeam(0, 0, 100, 0, anchor)
      system.update(16)
    }

    expect(spies.map((spy) => spy.mock.calls.length)).toEqual(callsBefore)
  })
})

describe("LightningEffectSystem.clear", () => {
  it("hides and frees every beam and halo", () => {
    const { system, beams, halos } = build()
    system.playBeam(0, 0, 0, 100)
    system.playBeam(0, 0, 100, 0)
    system.playHalo(0, 0)

    system.clear()

    expect(visibleCount(beams)).toBe(0)
    expect(visibleCount(halos)).toBe(0)
    expect(beams.every((beam) => !beam.active)).toBe(true)
    for (let count = 0; count < BEAM_POOL_SIZE; count++) {
      expect(system.playBeam(0, 0, 0, 100)).toBe(true)
    }
    for (let count = 0; count < HALO_POOL_SIZE; count++) {
      expect(system.playHalo(0, 0)).toBe(true)
    }
  })
})

describe("LightningEffectSystem allocation", () => {
  it("creates no objects, textures or tweens after construction (SC-004)", () => {
    const { scene, system } = build({ haloTextureExists: false })
    const spies = [
      scene.add.sprite,
      scene.add.image,
      scene.add.graphics,
      scene.add.container,
      scene.make.graphics,
      scene.tweens.add,
      scene.time.addEvent,
      scene.time.delayedCall,
    ]
    const callsBefore = spies.map((spy) => spy.mock.calls.length)

    for (let attack = 0; attack < 1000; attack++) {
      system.playBeam(0, 0, 100, attack % 50)
      system.playBeam(100, attack % 50, 200, 0)
      system.playHalo(100, 100)
      system.playHalo(200, 0)
      system.update(16)
    }

    expect(spies.map((spy) => spy.mock.calls.length)).toEqual(callsBefore)
  })
})

// Feature 040 T008 (research R8): the pools hold two overlapping Void Storm casts.
describe("LightningEffectSystem pool sizes (feature 040)", () => {
  it("pools hold 32 beams and 32 halos", () => {
    expect(BEAM_POOL_SIZE).toBe(32)
    expect(HALO_POOL_SIZE).toBe(32)
  })
})

// Feature 040 Revision 1 T019 (spec FR-012a, research R16 and "Revision 1, plan-review round 2"):
// the Void Storm "Dark void" look replaces T008's purple tint. A void play shows the recoloured
// `lightning_void` frames and the violet halo, each with a pooled black-purple shadow under it; a
// plain play shows today's atlas frames and halo with no shadow, whatever the reused entry showed
// before. The tint tests of T008 are gone with the tint (no play tints an entry any more).
describe("LightningEffectSystem void look (feature 040 Revision 1)", () => {
  const VOID_POOLS: LightningPoolSizes = {
    beams: BEAM_POOL_SIZE,
    halos: HALO_POOL_SIZE,
    beamShadows: VOID_BEAM_SHADOW_POOL_SIZE,
    haloShadows: VOID_HALO_SHADOW_POOL_SIZE,
  }

  // A real scene stub: the void textures are made by the constructor (createCanvas, graphics)
  const buildVoid = (
    pools: LightningPoolSizes = VOID_POOLS,
    scene: ReturnType<typeof createSceneStub> = createSceneStub()
  ) => {
    const imagesBefore = scene.add.image.mock.calls.length
    const spritesBefore = scene.add.sprite.mock.calls.length
    const system = new LightningEffectSystem(scene as unknown as Phaser.Scene, pools)
    const beams = scene.add.sprite.mock.results
      .slice(spritesBefore)
      .map((result) => result.value as SpriteStub)
    const imageCalls = scene.add.image.mock.calls.slice(imagesBefore)
    const images = scene.add.image.mock.results
      .slice(imagesBefore)
      .map((result) => result.value as SpriteStub)
    const halos = images.filter((_image, index) => imageCalls[index][2] === HALO_TEXTURE_KEY)
    const shadows = images.filter(
      (_image, index) => imageCalls[index][2] === VOID_SHADOW_TEXTURE_KEY
    )
    return { scene, system, beams, halos, shadows }
  }

  const visibleOf = (objects: SpriteStub[]): SpriteStub[] =>
    objects.filter((object) => object.visible)

  const onlyVisible = (objects: SpriteStub[]): SpriteStub => {
    const visible = visibleOf(objects)
    expect(visible).toHaveLength(1)
    return visible[0]
  }

  it("staffLightningPoolSizes: shadow pools only on a Chain Lightning run", () => {
    expect(staffLightningPoolSizes("chain_lightning")).toEqual(VOID_POOLS)
    for (const key of ["cleave", "multishot", null] as const) {
      expect(staffLightningPoolSizes(key), String(key)).toEqual({
        beams: BEAM_POOL_SIZE,
        halos: HALO_POOL_SIZE,
        beamShadows: 0,
        haloShadows: 0,
      })
    }
  })

  it("a Chain Lightning instance builds the void textures and the hidden shadow pools", () => {
    const { scene, halos, shadows } = buildVoid()

    expect(scene.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(scene.textures.createCanvas.mock.calls[0][0]).toBe(VOID_LIGHTNING_TEXTURE_KEY)
    expect(halos).toHaveLength(HALO_POOL_SIZE)
    expect(shadows).toHaveLength(VOID_BEAM_SHADOW_POOL_SIZE + VOID_HALO_SHADOW_POOL_SIZE)
    for (const shadow of shadows) {
      expect(shadow.depth).toBe(VOID_SHADOW_DEPTH)
      expect(shadow.visible).toBe(false)
      expect(shadow.active).toBe(false)
    }
  })

  it("a void beam uses the lightning_void frames and shows a shadow stretched along it", () => {
    const { system, beams, shadows } = buildVoid()

    expect(system.playBeam(10, 20, 110, 20, undefined, "void")).toBe(true)

    const beam = onlyVisible(beams)
    expect(beam.setTexture).toHaveBeenLastCalledWith(
      VOID_LIGHTNING_TEXTURE_KEY,
      VOID_LIGHTNING_FRAMES[0]
    )
    expect(beam.frameName).toBe(VOID_LIGHTNING_FRAMES[0])
    // Same placement and size as a plain beam: the void frames have the atlas frames' source size
    expect(beam.scaleX).toBeCloseTo(BEAM_WIDTH_PX / SOURCE_WIDTH, 10)
    expect(beam.scaleY).toBeCloseTo(100 / SOURCE_HEIGHT, 10)
    expect(beam.tint).toBe(0xffffff)
    const shadow = onlyVisible(shadows)
    expect(shadow.active).toBe(true)
    expect(shadow.x).toBe(60)
    expect(shadow.y).toBe(20)
    expect(shadow.rotation).toBeCloseTo(0, 10)
    expect(shadow.scaleX).toBeCloseTo(
      (100 + VOID_BEAM_SHADOW_EXTRA_LENGTH_PX) / VOID_SHADOW_TEXTURE_SIZE,
      10
    )
    expect(shadow.scaleY).toBeCloseTo(VOID_BEAM_SHADOW_WIDTH_PX / VOID_SHADOW_TEXTURE_SIZE, 10)
    expect(shadow.alpha).toBe(VOID_BEAM_SHADOW_ALPHA)
  })

  it("a beam shadow turns with a diagonal beam", () => {
    const { system, shadows } = buildVoid()

    system.playBeam(0, 0, 30, 40, undefined, "void")

    const shadow = onlyVisible(shadows)
    expect(shadow.x).toBe(15)
    expect(shadow.y).toBe(20)
    expect(shadow.rotation).toBeCloseTo(Math.atan2(40, 30), 10)
    expect(shadow.scaleX).toBeCloseTo(
      (50 + VOID_BEAM_SHADOW_EXTRA_LENGTH_PX) / VOID_SHADOW_TEXTURE_SIZE,
      10
    )
  })

  it("steps a void beam through the void frames", () => {
    const { system, beams } = buildVoid()
    system.playBeam(0, 0, 0, 100, undefined, "void")
    const beam = onlyVisible(beams)

    system.update(FRAME_MS * 2 + 1)

    expect(beam.frameName).toBe(VOID_LIGHTNING_FRAMES[2])
  })

  it("a void halo uses lightning_halo_void and shows a 60 px shadow disc under it", () => {
    const { system, halos, shadows } = buildVoid()

    expect(system.playHalo(30, 40, "void")).toBe(true)

    const halo = onlyVisible(halos)
    expect(halo.setTexture).toHaveBeenLastCalledWith(VOID_HALO_TEXTURE_KEY)
    expect(halo.tint).toBe(0xffffff)
    const shadow = onlyVisible(shadows)
    expect(shadow.x).toBe(30)
    expect(shadow.y).toBe(40)
    expect(shadow.scaleX).toBeCloseTo(VOID_HALO_SHADOW_SIZE_PX / VOID_SHADOW_TEXTURE_SIZE, 10)
    expect(shadow.scaleY).toBeCloseTo(VOID_HALO_SHADOW_SIZE_PX / VOID_SHADOW_TEXTURE_SIZE, 10)
    expect(shadow.alpha).toBe(VOID_HALO_SHADOW_ALPHA)
  })

  it("a plain play after a void play on the same entry uses the atlas art and hides the shadow", () => {
    const { system, beams, halos, shadows } = buildVoid()
    system.playBeam(0, 0, 100, 0, undefined, "void")
    system.playHalo(10, 10, "void")
    const voidBeam = onlyVisible(beams)
    const voidHalo = onlyVisible(halos)
    system.update(1000)
    expect(visibleOf(beams)).toHaveLength(0)
    expect(visibleOf(shadows)).toHaveLength(0)

    system.playBeam(0, 0, 100, 0, undefined, "plain")
    system.playHalo(10, 10, "plain")

    // The pool hands out the same entries again
    expect(onlyVisible(beams)).toBe(voidBeam)
    expect(onlyVisible(halos)).toBe(voidHalo)
    expect(voidBeam.setTexture).toHaveBeenLastCalledWith(EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES[0])
    expect(voidBeam.frameName).toBe(LIGHTNING_FRAMES[0])
    expect(voidHalo.setTexture).toHaveBeenLastCalledWith(HALO_TEXTURE_KEY)
    expect(visibleOf(shadows)).toHaveLength(0)
    expect(shadows.every((shadow) => !shadow.active)).toBe(true)
  })

  it("a plain play (or one with no look) on a fresh entry keeps today's art: no texture switch", () => {
    const { system, beams, halos, shadows } = buildVoid()

    system.playBeam(0, 0, 100, 0, undefined, "plain")
    system.playBeam(0, 0, 0, 100)
    system.playHalo(10, 10, "plain")
    system.playHalo(20, 20)

    for (const beam of visibleOf(beams)) {
      expect(beam.setTexture).not.toHaveBeenCalled()
      expect(beam.frameName).toBe(LIGHTNING_FRAMES[0])
    }
    for (const halo of visibleOf(halos)) expect(halo.setTexture).not.toHaveBeenCalled()
    expect(visibleOf(shadows)).toHaveLength(0)
  })

  it("a full shadow pool skips only the shadow: the void beam and halo still play", () => {
    const { system, beams, halos, shadows } = buildVoid({
      beams: 4,
      halos: 4,
      beamShadows: 1,
      haloShadows: 1,
    })

    expect(system.playBeam(0, 0, 100, 0, undefined, "void")).toBe(true)
    expect(system.playBeam(0, 0, 0, 100, undefined, "void")).toBe(true)
    expect(system.playHalo(10, 10, "void")).toBe(true)
    expect(system.playHalo(20, 20, "void")).toBe(true)

    expect(visibleOf(beams)).toHaveLength(2)
    for (const beam of visibleOf(beams)) expect(beam.frameName).toBe(VOID_LIGHTNING_FRAMES[0])
    expect(visibleOf(halos)).toHaveLength(2)
    // One beam shadow and one halo shadow
    expect(visibleOf(shadows)).toHaveLength(2)
  })

  it("returns a shadow with its beam, so a later void beam gets it again", () => {
    const { system, shadows } = buildVoid({ beams: 4, halos: 0, beamShadows: 1, haloShadows: 0 })
    system.playBeam(0, 0, 100, 0, undefined, "void")
    system.update(1000)
    expect(visibleOf(shadows)).toHaveLength(0)

    system.playBeam(0, 0, 0, 100, undefined, "void")

    const shadow = onlyVisible(shadows)
    expect(shadow.y).toBe(50)
  })

  it("an anchored void beam's shadow moves with it and hides with it", () => {
    const { system, beams, shadows } = buildVoid()
    const anchor = {
      x: 0,
      y: 0,
      writeBeamStart(out: { x: number; y: number }): boolean {
        out.x = anchor.x
        out.y = anchor.y
        return true
      },
    }
    system.playBeam(0, 0, 100, 0, anchor, "void")
    const beam = onlyVisible(beams)
    const shadow = onlyVisible(shadows)

    anchor.y = 50
    system.update(1)
    const length = Math.sqrt(100 * 100 + 50 * 50)
    expect(shadow.x).toBe(50)
    expect(shadow.y).toBe(25)
    expect(shadow.rotation).toBeCloseTo(Math.atan2(-50, 100), 10)
    expect(shadow.scaleX).toBeCloseTo(
      (length + VOID_BEAM_SHADOW_EXTRA_LENGTH_PX) / VOID_SHADOW_TEXTURE_SIZE,
      10
    )

    // Too short: both hidden for the frame, then shown again
    anchor.x = 100 - (BEAM_MIN_LENGTH_PX - 1)
    anchor.y = 0
    system.update(1)
    expect(beam.visible).toBe(false)
    expect(shadow.visible).toBe(false)
    anchor.x = 0
    system.update(1)
    expect(beam.visible).toBe(true)
    expect(shadow.visible).toBe(true)
    expect(shadow.x).toBe(50)
    expect(shadow.y).toBe(0)
  })

  it("a shadow's alpha follows its beam's and its halo's fade", () => {
    const { system, beams, shadows } = buildVoid()
    system.playBeam(0, 0, 100, 0, undefined, "void")
    system.playHalo(200, 200, "void")
    const beam = onlyVisible(beams)
    const beamShadow = visibleOf(shadows).find((shadow) => shadow.x === 50)
    const haloShadow = visibleOf(shadows).find((shadow) => shadow.x === 200)
    if (!beamShadow || !haloShadow) throw new Error("no shadows")

    // Halfway through the halo's fade: (1 - 0.5)^3 = 0.125
    system.update(HALO_DURATION_MS / 2)
    expect(beamShadow.alpha).toBe(VOID_BEAM_SHADOW_ALPHA)
    expect(haloShadow.alpha).toBeCloseTo(VOID_HALO_SHADOW_ALPHA * 0.125, 5)

    // Halfway through the beam's last frame: the beam is at 0.5
    system.update(FRAME_MS * (BEAM_FRAME_COUNT - 0.5) - HALO_DURATION_MS / 2)
    expect(beam.alpha).toBeCloseTo(0.5, 5)
    expect(beamShadow.alpha).toBeCloseTo(VOID_BEAM_SHADOW_ALPHA * 0.5, 5)
  })

  it("clear hides every beam, halo and shadow and returns the shadows to their pools", () => {
    const { system, shadows } = buildVoid({ beams: 2, halos: 2, beamShadows: 1, haloShadows: 1 })
    system.playBeam(0, 0, 100, 0, undefined, "void")
    system.playHalo(10, 10, "void")

    system.clear()

    expect(visibleOf(shadows)).toHaveLength(0)
    expect(shadows.every((shadow) => !shadow.active)).toBe(true)
    system.playBeam(0, 0, 100, 0, undefined, "void")
    system.playHalo(10, 10, "void")
    expect(visibleOf(shadows)).toHaveLength(2)
  })

  it("with no canvas the void play shows the plain look without error; the shadows still show", () => {
    const scene = createSceneStub()
    scene.textures.createCanvas.mockReturnValue(null)
    const { system, beams, halos, shadows } = buildVoid(VOID_POOLS, scene)

    expect(() => system.playBeam(0, 0, 100, 0, undefined, "void")).not.toThrow()
    expect(() => system.playHalo(10, 10, "void")).not.toThrow()

    const beam = onlyVisible(beams)
    expect(beam.setTexture).not.toHaveBeenCalled()
    expect(beam.frameName).toBe(LIGHTNING_FRAMES[0])
    system.update(FRAME_MS + 1)
    expect(beam.frameName).toBe(LIGHTNING_FRAMES[1])
    expect(onlyVisible(halos).setTexture).not.toHaveBeenCalled()
    expect(visibleOf(shadows)).toHaveLength(2)
  })

  it("an instance without shadow pools (Void Blink; a Warrior or Archer run) builds no shadow and no void texture", () => {
    const scene = createSceneStub()
    const system = new LightningEffectSystem(scene as unknown as Phaser.Scene, {
      beams: 6,
      halos: 2,
      beamShadows: 0,
      haloShadows: 0,
    })

    const shadowImages = scene.add.image.mock.calls.filter(
      (call) => call[2] === VOID_SHADOW_TEXTURE_KEY
    )
    expect(shadowImages).toHaveLength(0)
    expect(scene.add.image).toHaveBeenCalledTimes(2)
    expect(scene.textures.createCanvas).not.toHaveBeenCalled()
    // A void play there falls back to the plain look, with no shadow
    expect(system.playBeam(0, 0, 100, 0, undefined, "void")).toBe(true)
    const beam = scene.add.sprite.mock.results
      .map((result) => result.value as SpriteStub)
      .find((sprite) => sprite.visible)
    expect(beam?.setTexture).not.toHaveBeenCalled()
  })

  it("the boot recolour runs once: a later run's instance and the Void Blink's reuse the textures", () => {
    const scene = createSceneStub()
    buildVoid(VOID_POOLS, scene)
    const graphicsAfterFirst = scene.make.graphics.mock.calls.length

    // The next run's staff instance on the same game, then the Void Blink's charge bolts
    const later = buildVoid(VOID_POOLS, scene)
    new LightningEffectSystem(scene as unknown as Phaser.Scene, {
      beams: 6,
      halos: 0,
      beamShadows: 0,
      haloShadows: 0,
    })

    expect(scene.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(scene.make.graphics.mock.calls.length).toBe(graphicsAfterFirst)
    // The later instance still shows the void look from the textures made by the first
    later.system.playBeam(0, 0, 100, 0, undefined, "void")
    expect(onlyVisible(later.beams).frameName).toBe(VOID_LIGHTNING_FRAMES[0])
  })

  it("allocates nothing after construction with void plays, anchored beams and shadows", () => {
    const { scene, system } = buildVoid()
    const anchor = {
      writeBeamStart(out: { x: number; y: number }): boolean {
        out.x = 0
        out.y = 5
        return true
      },
    }
    const spies = [
      scene.add.sprite,
      scene.add.image,
      scene.add.graphics,
      scene.make.graphics,
      scene.tweens.add,
      scene.textures.createCanvas,
    ]
    const callsBefore = spies.map((spy) => spy.mock.calls.length)

    for (let attack = 0; attack < 1000; attack++) {
      const look = attack % 3 === 0 ? "plain" : "void"
      system.playBeam(0, 0, 100, attack % 50, anchor, look)
      system.playBeam(100, attack % 50, 200, 0, undefined, look)
      system.playHalo(100, 100, look)
      system.update(16)
    }

    expect(spies.map((spy) => spy.mock.calls.length)).toEqual(callsBefore)
  })
})
