import { describe, it, expect } from "vitest"
import { ITEM_CATALOG, listItemBases } from "@/data/items.catalog"
import { MATERIAL_IDS } from "@/data/materials.config"
import { RARITIES, type Rarity } from "@/types/item"
import type { RigSlot } from "@/types/heroArt"
import type { ArmorLikeSlot } from "@/types/itemArt"
import {
  CHARACTER_IDS,
  EMPTY_LOOKS,
  LOOKS_WITHOUT_FACE,
  frameNameFor,
  lookForItem,
} from "@/heroArt/looks"
import {
  ICON_RIG_SLOTS,
  ITEM_ART_KEYS,
  isItemArtKey,
  itemArtKey,
  currencyArtKey,
  materialArtKey,
} from "@/itemArt/art"

// Feature 025 (T004; research R1, R2 "Parts per slot"; contracts/item-art-module.md): the art key
// of every picture and the rig slots an armor-like icon is drawn from.

const ARMOR_SLOTS: readonly ArmorLikeSlot[] = ["helmet", "armor", "gloves", "boots"]
const JEWELRY_IDS = [
  "dex_ring",
  "might_ring",
  "reach_ring",
  "dex_amulet",
  "vitality_amulet",
  "fury_amulet",
] as const
const WEAPON_IDS = ["dex_sword", "dex_bow", "dex_staff"] as const
const armorLikeBases = listItemBases().filter((base) =>
  (ARMOR_SLOTS as readonly string[]).includes(base.slot)
)

describe("ITEM_ART_KEYS", () => {
  // Feature 043: the meat and the elixir of a heal pickup bring the count from 54 to 56.
  it("holds 56 unique keys", () => {
    expect(ITEM_ART_KEYS).toHaveLength(56)
    expect(new Set(ITEM_ART_KEYS).size).toBe(56)
  })

  it("holds the 36 armor-like keys, the weapons, the jewelry, the materials, the two currency piles, the meat and elixir, and the fallback", () => {
    const expected = new Set<string>([
      ...CHARACTER_IDS.flatMap((look) => ARMOR_SLOTS.map((slot) => `${look}-${slot}`)),
      ...WEAPON_IDS,
      ...JEWELRY_IDS,
      ...MATERIAL_IDS,
      "gold_pile",
      "diamond",
      "meat",
      "elixir",
      "fallback",
    ])
    expect(expected.size).toBe(56)
    expect(new Set<string>(ITEM_ART_KEYS)).toEqual(expected)
  })

  it("recognises its keys and nothing else", () => {
    for (const key of ITEM_ART_KEYS) expect(isItemArtKey(key)).toBe(true)
    expect(isItemArtKey("plate_helm")).toBe(false)
    expect(isItemArtKey("")).toBe(false)
  })
})

describe("itemArtKey", () => {
  it("has 12 armor-like bases in the catalog", () => {
    expect(armorLikeBases).toHaveLength(12)
  })

  it("equals <look>-<slot> for every armor-like base and rarity (SC-002)", () => {
    for (const base of armorLikeBases) {
      for (const rarity of RARITIES) {
        expect(itemArtKey(base.baseId, rarity)).toBe(
          `${lookForItem(base.baseId, rarity)}-${base.slot}`
        )
      }
    }
  })

  it("shares a key for common and uncommon and for epic and legendary; rare stands alone", () => {
    for (const base of armorLikeBases) {
      const key = (rarity: Rarity) => itemArtKey(base.baseId, rarity)
      expect(key("common")).toBe(key("uncommon"))
      expect(key("epic")).toBe(key("legendary"))
      expect(key("rare")).not.toBe(key("common"))
      expect(key("rare")).not.toBe(key("epic"))
    }
  })

  it("gives dex_vest at common the archer1-armor picture", () => {
    expect(itemArtKey("dex_vest", "common")).toBe("archer1-armor")
  })

  it("gives each jewelry base its own id at every rarity", () => {
    for (const id of JEWELRY_IDS) {
      expect(ITEM_CATALOG[id]).toBeDefined()
      for (const rarity of RARITIES) expect(itemArtKey(id, rarity)).toBe(id)
    }
  })

  it("gives each weapon base its base id at every rarity", () => {
    for (const id of WEAPON_IDS) {
      for (const rarity of RARITIES) expect(itemArtKey(id, rarity)).toBe(id)
    }
  })

  it("gives fallback for an unknown base id and never throws", () => {
    expect(itemArtKey("no_such_item", "rare")).toBe("fallback")
    expect(itemArtKey("", "common")).toBe("fallback")
  })

  it("gives only keys of ITEM_ART_KEYS for every catalog base and rarity", () => {
    for (const base of listItemBases()) {
      for (const rarity of RARITIES)
        expect(isItemArtKey(itemArtKey(base.baseId, rarity))).toBe(true)
    }
  })
})

describe("materialArtKey", () => {
  it("gives the material id", () => {
    for (const material of MATERIAL_IDS) expect(materialArtKey(material)).toBe(material)
  })
})

describe("currency art keys (feature 037)", () => {
  it("are ordinary art keys", () => {
    expect(isItemArtKey("gold_pile")).toBe(true)
    expect(isItemArtKey("diamond")).toBe(true)
    expect(currencyArtKey("gold")).toBe("gold_pile")
    expect(currencyArtKey("diamonds")).toBe("diamond")
  })
})

describe("ICON_RIG_SLOTS", () => {
  it("lists the parts each slot's icon is drawn from", () => {
    expect(ICON_RIG_SLOTS).toEqual({
      armor: ["Body", "Left_Arm", "Right_Arm"],
      helmet: ["Head", "Face"],
      gloves: ["Left_Hand", "Right_Hand"],
      boots: ["Left_Leg", "Right_Leg"],
    })
  })

  it("holds, apart from the Face, exactly the rig slots that slot's look fills on the hero", () => {
    const rigSlots: readonly RigSlot[] = [
      "Body",
      "Head",
      "Left_Arm",
      "Right_Arm",
      "Left_Hand",
      "Right_Hand",
      "Left_Leg",
      "Right_Leg",
    ]
    for (const slot of ARMOR_SLOTS) {
      const looks = { ...EMPTY_LOOKS, [slot]: "knight2" as const }
      const changed = rigSlots.filter(
        (rigSlot) =>
          frameNameFor(rigSlot, "warrior", looks, 1) !==
          frameNameFor(rigSlot, "warrior", EMPTY_LOOKS, 1)
      )
      expect(
        ICON_RIG_SLOTS[slot].filter((rigSlot) => rigSlot !== "Face"),
        `slot ${slot}`
      ).toEqual(changed)
    }
  })

  it("lets only the helmet icon draw the Face", () => {
    for (const slot of ARMOR_SLOTS) {
      expect(ICON_RIG_SLOTS[slot].includes("Face")).toBe(slot === "helmet")
    }
  })
})

describe("LOOKS_WITHOUT_FACE", () => {
  it("holds exactly knight3", () => {
    expect([...LOOKS_WITHOUT_FACE]).toEqual(["knight3"])
  })
})
