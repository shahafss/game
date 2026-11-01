import { describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import {
  HERO_ART_URLS,
  PARTS_JSON_KEY,
  RUN_ATLAS_KEY,
  rigJsonKey,
  weaponTextureKey,
} from "@/heroArt/assets"

// Feature 017 T016 (research R9, R16; FR-008): the scene loads the hero art itself. T037 (research
// R17): it loads the three weapon PNGs again, because the hero holds them. T049 (feature 017: art
// source change, R19): it also loads parts.json (the placements of every character).

interface PreloadProbe {
  preload: () => void
  textures: { exists: ReturnType<typeof vi.fn> }
  cache: { json: { exists: ReturnType<typeof vi.fn> } }
  load: {
    atlas: ReturnType<typeof vi.fn>
    json: ReturnType<typeof vi.fn>
    image: ReturnType<typeof vi.fn>
    spritesheet: ReturnType<typeof vi.fn>
  }
}

const createProbe = (
  options: { atlasCached?: boolean; cachedRigs?: string[]; cachedTextures?: string[] } = {}
) => {
  const scene = Object.create(RunScene.prototype) as PreloadProbe
  const cachedRigs = options.cachedRigs ?? []
  const cachedTextures = options.cachedTextures ?? []
  scene.textures = {
    exists: vi.fn(
      (key: string) =>
        (!!options.atlasCached && key === RUN_ATLAS_KEY) || cachedTextures.includes(key)
    ),
  }
  scene.cache = { json: { exists: vi.fn((key: string) => cachedRigs.includes(key)) } }
  scene.load = { atlas: vi.fn(), json: vi.fn(), image: vi.fn(), spritesheet: vi.fn() }
  return scene
}

describe("RunScene.preload hero art", () => {
  it("loads the run atlas, the three rig files and parts.json", () => {
    const scene = createProbe()

    scene.preload()

    expect(scene.load.atlas).toHaveBeenCalledTimes(1)
    expect(scene.load.atlas).toHaveBeenCalledWith(
      RUN_ATLAS_KEY,
      HERO_ART_URLS.runAtlasImage,
      HERO_ART_URLS.runAtlasJson
    )
    expect(scene.load.json).toHaveBeenCalledTimes(4)
    for (const heroId of ["warrior", "archer", "mage"] as const) {
      expect(scene.load.json).toHaveBeenCalledWith(rigJsonKey(heroId), HERO_ART_URLS.rigs[heroId])
    }
    expect(scene.load.json).toHaveBeenCalledWith(PARTS_JSON_KEY, HERO_ART_URLS.parts)
  })

  it("loads each file only when it is not cached yet", () => {
    const scene = createProbe({
      atlasCached: true,
      cachedRigs: [rigJsonKey("warrior"), rigJsonKey("mage"), PARTS_JSON_KEY],
    })

    scene.preload()

    expect(scene.load.atlas).not.toHaveBeenCalled()
    expect(scene.load.json).toHaveBeenCalledTimes(1)
    expect(scene.load.json).toHaveBeenCalledWith(rigJsonKey("archer"), HERO_ART_URLS.rigs.archer)
  })

  it("loads parts.json when only the rig files are cached", () => {
    const scene = createProbe({
      atlasCached: true,
      cachedRigs: [rigJsonKey("warrior"), rigJsonKey("archer"), rigJsonKey("mage")],
    })

    scene.preload()

    expect(scene.load.json).toHaveBeenCalledTimes(1)
    expect(scene.load.json).toHaveBeenCalledWith(PARTS_JSON_KEY, HERO_ART_URLS.parts)
  })

  it("loads wpn_sword, wpn_bow and wpn_staff from HERO_ART_URLS.weapons", () => {
    const scene = createProbe()

    scene.preload()

    for (const id of ["sword", "bow", "staff"] as const) {
      expect(scene.load.image).toHaveBeenCalledWith(weaponTextureKey(id), HERO_ART_URLS.weapons[id])
    }
  })

  it("loads each weapon image only when it is not cached", () => {
    const scene = createProbe({
      cachedTextures: [weaponTextureKey("sword"), weaponTextureKey("staff")],
    })

    scene.preload()

    const imageKeys = scene.load.image.mock.calls.map((call) => call[0])
    expect(imageKeys).toContain(weaponTextureKey("bow"))
    expect(imageKeys).not.toContain(weaponTextureKey("sword"))
    expect(imageKeys).not.toContain(weaponTextureKey("staff"))
  })
})
