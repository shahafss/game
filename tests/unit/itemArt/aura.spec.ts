import { describe, expect, it } from "vitest"
import {
  auraColorNumberOf,
  auraColorOf,
  groundArtKey,
  groundLabelColor,
  groundLabelName,
} from "@/itemArt/aura"
import { itemArtKey, materialArtKey } from "@/itemArt/art"
import { RARITIES } from "@/types/item"
import type { GroundDropArt } from "@/types/itemArt"
import type { MaterialId } from "@/types/material"

// Feature 025 (T014; FR-013, FR-017; contracts/item-art-module.md "aura.ts"): the aura colour and
// the label colour and name of a ground drop.

const item = (rarity: (typeof RARITIES)[number]): GroundDropArt => ({
  kind: "item",
  baseId: "plate_helm",
  rarity,
})
const material = (id: MaterialId): GroundDropArt => ({ kind: "material", material: id })

describe("auraColorOf", () => {
  it("has no aura for a common item or a Low scroll", () => {
    expect(auraColorOf(item("common"))).toBeNull()
    expect(auraColorOf(material("scroll_low"))).toBeNull()
  })

  it("uses the rarity colour for uncommon to legendary items", () => {
    expect(auraColorOf(item("uncommon"))).toBe("#6ea74a")
    expect(auraColorOf(item("rare"))).toBe("#5b92c4")
    expect(auraColorOf(item("epic"))).toBe("#a876d8")
    expect(auraColorOf(item("legendary"))).toBe("#e8a23a")
  })

  it("uses the colour of the rank's rarity for Medium, High and Highest scrolls", () => {
    expect(auraColorOf(material("scroll_medium"))).toBe("#5b92c4")
    expect(auraColorOf(material("scroll_high"))).toBe("#a876d8")
    expect(auraColorOf(material("scroll_highest"))).toBe("#e8a23a")
  })

  it("gives the two stones their own colours", () => {
    expect(auraColorOf(material("enhancement_stone"))).toBe("#7dd3fc")
    expect(auraColorOf(material("purity_stone"))).toBe("#c4b5fd")
  })
})

describe("auraColorNumberOf", () => {
  it("gives the same colours as numbers, null where there is no aura", () => {
    expect(auraColorNumberOf(item("common"))).toBeNull()
    expect(auraColorNumberOf(material("scroll_low"))).toBeNull()
    expect(auraColorNumberOf(item("epic"))).toBe(0xa876d8)
    expect(auraColorNumberOf(material("purity_stone"))).toBe(0xc4b5fd)
    expect(auraColorNumberOf(material("enhancement_stone"))).toBe(0x7dd3fc)
  })

  it("returns the same value on repeated calls", () => {
    const first = auraColorNumberOf(item("legendary"))
    expect(auraColorNumberOf(item("legendary"))).toBe(first)
    expect(first).toBe(0xe8a23a)
  })
})

describe("groundLabelColor", () => {
  it("falls back to the common colour for a drop without an aura", () => {
    expect(groundLabelColor(item("common"))).toBe("#b5a992")
    expect(groundLabelColor(material("scroll_low"))).toBe("#b5a992")
  })

  it("matches the aura colour where there is one", () => {
    expect(groundLabelColor(item("rare"))).toBe("#5b92c4")
    expect(groundLabelColor(material("enhancement_stone"))).toBe("#7dd3fc")
  })
})

describe("groundLabelName", () => {
  it("is the item's display name", () => {
    expect(groundLabelName(item("rare"))).toBe("Plate Helm")
  })

  it("is the material's name", () => {
    expect(groundLabelName(material("scroll_medium"))).toBe("Medium Upgrade Scroll")
  })

  it("falls back to the base id for an unknown base", () => {
    expect(groundLabelName({ kind: "item", baseId: "nope", rarity: "common" })).toBe("nope")
  })
})

describe("groundArtKey", () => {
  it("agrees with itemArtKey and materialArtKey", () => {
    for (const rarity of RARITIES) {
      expect(groundArtKey(item(rarity))).toBe(itemArtKey("plate_helm", rarity))
    }
    expect(groundArtKey(material("scroll_high"))).toBe(materialArtKey("scroll_high"))
  })
})
