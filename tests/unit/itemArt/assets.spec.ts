import { describe, it, expect } from "vitest"
import { ITEM_ART_KEYS } from "@/itemArt/art"
import type { ItemArtKey } from "@/types/itemArt"
import {
  ITEM_ICON_URLS,
  LOOT_ATLAS_URLS,
  WEAPON_IMAGES,
  itemIconUrl,
  lookupItemIconUrl,
} from "@/assets/items"

// Feature 025 (T010, contracts/item-art-module.md "src/assets/items/index.ts").
describe("ITEM_ICON_URLS", () => {
  it("has a URL for each of the 54 art keys", () => {
    expect(ITEM_ART_KEYS).toHaveLength(54)
    for (const key of ITEM_ART_KEYS) expect(ITEM_ICON_URLS[key], key).toBeTruthy()
  })
})

describe("itemIconUrl", () => {
  it("returns the URL of the key", () => {
    expect(itemIconUrl("knight1-helmet")).toBe(ITEM_ICON_URLS["knight1-helmet"])
  })

  it("returns the fallback URL for a key without a file", () => {
    const unknown = "no-such-key" as ItemArtKey
    expect(itemIconUrl(unknown)).toBe(ITEM_ICON_URLS.fallback)
  })

  it("looks up in an injected map, falling back for a missing key", () => {
    const map = { "knight1-helmet": "/a.webp", fallback: "/f.webp" } as Partial<
      Record<ItemArtKey, string>
    >
    expect(lookupItemIconUrl(map, "knight1-helmet")).toBe("/a.webp")
    expect(lookupItemIconUrl(map, "knight1-armor")).toBe("/f.webp")
  })
})

describe("LOOT_ATLAS_URLS and WEAPON_IMAGES", () => {
  it("sets the atlas image and JSON URLs", () => {
    expect(LOOT_ATLAS_URLS.image).toBeTruthy()
    expect(LOOT_ATLAS_URLS.json).toBeTruthy()
  })

  it("has the three weapon pictures", () => {
    for (const id of ["dex_sword", "dex_bow", "dex_staff"] as const) {
      expect(WEAPON_IMAGES[id], id).toBeTruthy()
    }
  })
})
