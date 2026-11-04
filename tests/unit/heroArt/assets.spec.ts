import { describe, expect, it } from "vitest"
import { HERO_ART_URLS, PARTS_JSON_KEY, rigJsonKey, weaponTextureKey } from "@/heroArt/assets"
import { WEAPON_IMAGES } from "@/assets/items"

// Feature 017 T034 (research R17): the held weapon images are the game's own item PNGs.
describe("HERO_ART_URLS.weapons", () => {
  it("defines a URL for each of the three weapon types, from WEAPON_IMAGES (same files as before, FR-006)", () => {
    for (const id of ["sword", "bow", "staff"] as const) {
      expect(HERO_ART_URLS.weapons[id]).toBeTruthy()
      expect(HERO_ART_URLS.weapons[id]).toBe(WEAPON_IMAGES[`dex_${id}`])
    }
  })
})

// Feature 017: art source change (R19.2): parts.json holds every character's placements.
describe("HERO_ART_URLS.parts", () => {
  it("defines the URL of parts.json", () => {
    expect(HERO_ART_URLS.parts).toBeTruthy()
    expect(HERO_ART_URLS.parts).toContain("parts")
  })

  it("names the Phaser cache key of parts.json", () => {
    expect(PARTS_JSON_KEY).toBe("hero_parts")
  })
})

describe("HERO_ART_URLS (the rest)", () => {
  it("defines the atlases and the three rig files", () => {
    expect(HERO_ART_URLS.runAtlasImage).toBeTruthy()
    expect(HERO_ART_URLS.runAtlasJson).toBeTruthy()
    expect(HERO_ART_URLS.lobbyAtlasImage).toBeTruthy()
    expect(HERO_ART_URLS.lobbyAtlasJson).toBeTruthy()
    for (const hero of ["warrior", "archer", "mage"] as const) {
      expect(HERO_ART_URLS.rigs[hero]).toBeTruthy()
      expect(rigJsonKey(hero)).toBe(`hero_rig_${hero}`)
    }
  })
})

describe("weaponTextureKey", () => {
  it("names the Phaser texture of each weapon type", () => {
    expect(weaponTextureKey("sword")).toBe("wpn_sword")
    expect(weaponTextureKey("bow")).toBe("wpn_bow")
    expect(weaponTextureKey("staff")).toBe("wpn_staff")
  })
})
