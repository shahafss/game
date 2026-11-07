import { describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { EFFECTS_ATLAS_KEY, EFFECTS_ATLAS_URLS } from "@/game/effects/effectAssets"
import { SKILLS_ATLAS_KEY, SKILLS_ATLAS_URLS } from "@/game/effects/skillAssets"
import { LOOT_ATLAS_KEY } from "@/game/entities/GearDrop"
import { LOOT_ATLAS_URLS } from "@/assets/items"
import {
  HERO_ART_URLS,
  PARTS_JSON_KEY,
  RUN_ATLAS_KEY,
  rigJsonKey,
  weaponTextureKey,
} from "@/heroArt/assets"

// Feature 017 T016 (research R9, R16; FR-008): the scene loads the hero art itself. T037 (research
// R17): it loads the three weapon PNGs again, because the hero holds them. T049 (feature 017: art
// source change, R19): it also loads parts.json (the placements of every character). Feature 018
// (T006): it also loads the effects atlas (the staff's lightning frames).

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
  options: {
    atlasCached?: boolean
    effectsCached?: boolean
    lootCached?: boolean
    skillsCached?: boolean
    cachedRigs?: string[]
    cachedTextures?: string[]
  } = {}
) => {
  const scene = Object.create(RunScene.prototype) as PreloadProbe
  const cachedRigs = options.cachedRigs ?? []
  const cachedTextures = options.cachedTextures ?? []
  scene.textures = {
    exists: vi.fn(
      (key: string) =>
        (!!options.atlasCached && key === RUN_ATLAS_KEY) ||
        (!!options.effectsCached && key === EFFECTS_ATLAS_KEY) ||
        (!!options.lootCached && key === LOOT_ATLAS_KEY) ||
        (!!options.skillsCached && key === SKILLS_ATLAS_KEY) ||
        cachedTextures.includes(key)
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

    // feature 018: effects atlas (a second atlas is loaded, so the run atlas is counted by key)
    const runAtlasCalls = scene.load.atlas.mock.calls.filter((call) => call[0] === RUN_ATLAS_KEY)
    expect(runAtlasCalls).toHaveLength(1)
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
    // feature 018: effects atlas (the cached case caches it too)
    const scene = createProbe({
      atlasCached: true,
      effectsCached: true,
      lootCached: true,
      skillsCached: true,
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

describe("RunScene.preload effects atlas", () => {
  it("loads the effects atlas once", () => {
    const scene = createProbe()

    scene.preload()

    const effectsCalls = scene.load.atlas.mock.calls.filter((call) => call[0] === EFFECTS_ATLAS_KEY)
    expect(effectsCalls).toHaveLength(1)
    expect(scene.load.atlas).toHaveBeenCalledWith(
      EFFECTS_ATLAS_KEY,
      EFFECTS_ATLAS_URLS.image,
      EFFECTS_ATLAS_URLS.json
    )
  })

  it("does not load the effects atlas when its texture is cached", () => {
    const scene = createProbe({ effectsCached: true })

    scene.preload()

    const keys = scene.load.atlas.mock.calls.map((call) => call[0])
    expect(keys).not.toContain(EFFECTS_ATLAS_KEY)
    expect(keys).toContain(RUN_ATLAS_KEY)
  })
})

// Feature 028 (T010; contracts/skills-atlas.md): the skills atlas of the in-run skills.
describe("RunScene.preload skills atlas", () => {
  it("loads the skills atlas once", () => {
    const scene = createProbe()

    scene.preload()

    const skillsCalls = scene.load.atlas.mock.calls.filter((call) => call[0] === SKILLS_ATLAS_KEY)
    expect(skillsCalls).toHaveLength(1)
    expect(scene.load.atlas).toHaveBeenCalledWith(
      SKILLS_ATLAS_KEY,
      SKILLS_ATLAS_URLS.image,
      SKILLS_ATLAS_URLS.json
    )
  })

  it("does not load the skills atlas when its texture is cached", () => {
    const scene = createProbe({ skillsCached: true })

    scene.preload()

    const keys = scene.load.atlas.mock.calls.map((call) => call[0])
    expect(keys).not.toContain(SKILLS_ATLAS_KEY)
    expect(keys).toContain(EFFECTS_ATLAS_KEY)
  })
})

// Feature 025 (T016; research R4): the loot atlas of the ground drops.
describe("RunScene.preload loot atlas", () => {
  it("loads the loot atlas once", () => {
    const scene = createProbe()

    scene.preload()

    const lootCalls = scene.load.atlas.mock.calls.filter((call) => call[0] === LOOT_ATLAS_KEY)
    expect(lootCalls).toHaveLength(1)
    expect(scene.load.atlas).toHaveBeenCalledWith(
      LOOT_ATLAS_KEY,
      LOOT_ATLAS_URLS.image,
      LOOT_ATLAS_URLS.json
    )
  })

  it("does not load the loot atlas when its texture is cached", () => {
    const scene = createProbe({ lootCached: true })

    scene.preload()

    expect(scene.load.atlas.mock.calls.map((call) => call[0])).not.toContain(LOOT_ATLAS_KEY)
  })
})
