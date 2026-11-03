import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type {
  AtlasFile,
  HeroId,
  HeroLooks,
  HeroRigFile,
  LookId,
  RigSlot,
  WeaponArtId,
} from "@/types/heroArt"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { RARITIES, type EquipSlot, type Item, type Rarity } from "@/types/item"
import {
  CHARACTER_IDS,
  EMPTY_LOOKS,
  HERO_BARE_ARMOR_LOOK,
  HERO_BARE_HEAD_LOOK,
  HERO_BASE_LOOK,
  HERO_FACE_LOOK,
  PACK_IDS,
  frameNameFor,
  heroLooks,
  lookForItem,
  lookForSlot,
  lookKey,
} from "@/heroArt/looks"

// Feature 017 (T011, T018; rewritten in T048 for the art source change, R19.3): the gear to look
// mapping, the base looks and the atlas frame names. T063 (R19.13): the face is the hero's own
// whatever helmet is worn, and the head with no helmet is the hero's bare head.

const ASSET_DIR = join(import.meta.dirname, "../../../src/assets/heroes")
const HEROES = ["warrior", "archer", "mage"] as const satisfies readonly HeroId[]
const SLOTS: readonly RigSlot[] = [
  "Body",
  "Head",
  "Face",
  "Left_Arm",
  "Right_Arm",
  "Left_Hand",
  "Right_Hand",
  "Left_Leg",
  "Right_Leg",
]

function readJson<T>(fileName: string): T {
  return JSON.parse(readFileSync(join(ASSET_DIR, fileName), "utf8")) as T
}

const looksOf = (patch: Partial<HeroLooks>): HeroLooks => ({ ...EMPTY_LOOKS, ...patch })

describe("packs, characters and base looks", () => {
  it("lists the three packs and the nine characters", () => {
    expect([...PACK_IDS]).toEqual(["knight", "archer", "shaman"])
    expect([...CHARACTER_IDS].sort()).toEqual(
      [
        "knight1",
        "knight2",
        "knight3",
        "archer1",
        "archer2",
        "archer3",
        "shaman1",
        "shaman2",
        "shaman3",
      ].sort()
    )
  })

  it("gives each hero its base look", () => {
    expect(HERO_BASE_LOOK).toEqual({ warrior: "knight1", archer: "archer1", mage: "shaman1" })
  })

  // Feature 017 T053 (R19.10, spec Clarifications "Phase C, T052"): the bare body.
  it("gives each hero a bare armor look: Barbarian, Archer 3, Shaman 3 (the Mage's base)", () => {
    expect(HERO_BARE_ARMOR_LOOK).toEqual({
      warrior: "barbarian",
      archer: "archer3",
      mage: "shaman1",
    })
  })

  // Feature 017 T063 (R19.13, spec Clarifications "Phase C, faces and bare heads")
  it("gives each hero a face look and a bare head look: Barbarian, Archer Guy, Magician 2", () => {
    const expected = { warrior: "barbarian", archer: "archerGuy", mage: "magician2" }
    expect(HERO_FACE_LOOK).toEqual(expected)
    expect(HERO_BARE_HEAD_LOOK).toEqual(expected)
  })
})

// Feature 017 T018 (research R7; FR-011, FR-018; SC-002) with R19.3: the weapons give the weapon
// type at every rarity; the other gear gives the pack by theme and the rank by rarity.
type ClassGear = readonly [
  baseId: string,
  slot: EquipSlot,
  pack: "knight" | "archer" | "shaman" | WeaponArtId,
]
const CLASS_GEAR: readonly ClassGear[] = [
  ["dex_sword", "weapon", "sword"],
  ["dex_bow", "weapon", "bow"],
  ["dex_staff", "weapon", "staff"],
  ["plate_cuirass", "armor", "knight"],
  ["dex_vest", "armor", "archer"],
  ["cloth_robe", "armor", "shaman"],
  ["plate_helm", "helmet", "knight"],
  ["leather_cap", "helmet", "archer"],
  ["cloth_hood", "helmet", "shaman"],
  ["plate_gauntlets", "gloves", "knight"],
  ["leather_gloves", "gloves", "archer"],
  ["cloth_wraps", "gloves", "shaman"],
  ["plate_greaves", "boots", "knight"],
  ["leather_boots", "boots", "archer"],
  ["cloth_sandals", "boots", "shaman"],
]
const RANK_OF: Record<Rarity, 1 | 2 | 3> = {
  common: 1,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 3,
}

describe("lookForItem", () => {
  const cases = CLASS_GEAR.flatMap(([baseId, , pack]) =>
    RARITIES.map((rarity) => {
      if (pack === "sword" || pack === "bow" || pack === "staff") {
        return [baseId, rarity, pack] as const
      }
      // No exception for the leather cap any more (feature 017: art source change, R19.3)
      return [baseId, rarity, `${pack}${RANK_OF[rarity]}`] as const
    })
  )

  it("covers all 15 class gear items at 5 rarities", () => {
    expect(cases).toHaveLength(75)
  })

  it.each(cases)("%s at %s gives %s", (baseId, rarity, expected) => {
    expect(lookForItem(baseId, rarity)).toBe(expected)
  })

  it("never gives a bare character to a gear item (T053, T063: bare body, head and face only)", () => {
    const bare = ["barbarian", "archerGuy", "magician2"]
    for (const character of bare)
      expect(CHARACTER_IDS as readonly string[]).not.toContain(character)
    for (const [baseId, rarity] of cases) {
      expect(bare).not.toContain(lookForItem(baseId, rarity))
    }
  })

  it("gives no look to amulets, rings and unknown base ids", () => {
    for (const baseId of ["vitality_amulet", "fury_amulet", "might_ring", "reach_ring", "nope"]) {
      for (const rarity of RARITIES) expect(lookForItem(baseId, rarity)).toBeNull()
    }
  })
})

describe("heroLooks", () => {
  const itemOf = (baseId: string, rarity: Rarity = "common"): Item =>
    createItem({ id: toItemId(`id-${baseId}`), baseId, rarity })

  it("is all null for an empty loadout", () => {
    expect(heroLooks([], {})).toEqual(EMPTY_LOOKS)
  })

  it("reads each of the five entries from the equipped items", () => {
    const items = [
      itemOf("dex_bow", "epic"),
      itemOf("plate_helm", "rare"),
      itemOf("cloth_robe", "legendary"),
      itemOf("leather_gloves"),
      itemOf("cloth_sandals", "uncommon"),
      itemOf("might_ring"),
    ]
    const equipped: Partial<Record<EquipSlot, Item["id"]>> = {}
    for (const item of items) equipped[item.slot] = item.id

    expect(heroLooks(items, equipped)).toEqual({
      weapon: "bow",
      helmet: "knight2",
      armor: "shaman3",
      gloves: "archer1",
      boots: "shaman1",
    })
  })

  it("gives null for an equipped id that is not in the inventory, and for amulets and rings", () => {
    const ring = itemOf("might_ring")
    expect(heroLooks([ring], { weapon: toItemId("gone"), ring: ring.id })).toEqual(EMPTY_LOOKS)
  })
})

describe("look keys", () => {
  it("builds a key in slot order, 'none' for an empty slot", () => {
    expect(lookKey(EMPTY_LOOKS)).toBe("none|none|none|none|none")
    expect(
      lookKey({
        weapon: "sword",
        helmet: null,
        armor: "knight2",
        gloves: null,
        boots: null,
      })
    ).toBe("sword|none|knight2|none|none")
  })

  it("puts the weapon type first", () => {
    expect(lookKey({ ...EMPTY_LOOKS, weapon: "staff" })).toBe("staff|none|none|none|none")
  })
})

describe("lookForSlot", () => {
  const FULL: HeroLooks = {
    weapon: "bow",
    helmet: "knight2",
    armor: "archer3",
    gloves: "shaman2",
    boots: "knight3",
  }

  it("gives the equipped look of the slot's equip slot", () => {
    expect(lookForSlot("Head", "mage", FULL)).toBe("knight2")
    for (const slot of ["Body", "Left_Arm", "Right_Arm"] as const) {
      expect(lookForSlot(slot, "mage", FULL)).toBe("archer3")
    }
    for (const slot of ["Left_Hand", "Right_Hand"] as const) {
      expect(lookForSlot(slot, "mage", FULL)).toBe("shaman2")
    }
    for (const slot of ["Left_Leg", "Right_Leg"] as const) {
      expect(lookForSlot(slot, "mage", FULL)).toBe("knight3")
    }
  })

  // feature 017: T052 check, R19.10: an empty armor slot no longer draws the base character's
  // armor (Body was knight1 for the Warrior); it draws the hero's bare body.
  it("gives the hero's base look for an empty slot other than armor and helmet", () => {
    expect(lookForSlot("Right_Leg", "archer", EMPTY_LOOKS)).toBe("archer1")
    expect(lookForSlot("Left_Hand", "warrior", EMPTY_LOOKS)).toBe("knight1")
    expect(lookForSlot("Left_Leg", "mage", EMPTY_LOOKS)).toBe("shaman1")
    // only the empty equip slot falls back; the others keep their look
    expect(lookForSlot("Body", "mage", looksOf({ armor: "knight2" }))).toBe("knight2")
  })

  // T063 (R19.13): with no helmet the Head is the hero's bare head (Head.png of the Barbarian,
  // Archer Guy or Magician 2), no longer the base look's headgear.
  it("gives the hero's bare head look for the Head when no helmet is equipped", () => {
    expect(lookForSlot("Head", "warrior", EMPTY_LOOKS)).toBe("barbarian")
    expect(lookForSlot("Head", "archer", EMPTY_LOOKS)).toBe("archerGuy")
    expect(lookForSlot("Head", "mage", EMPTY_LOOKS)).toBe("magician2")
    // other gear does not change it
    expect(lookForSlot("Head", "mage", looksOf({ armor: "knight2", boots: "knight3" }))).toBe(
      "magician2"
    )
    // a helmet wins
    expect(lookForSlot("Head", "mage", looksOf({ helmet: "archer1" }))).toBe("archer1")
  })

  it("gives the hero's own face look for the Face whatever helmet is equipped (T063)", () => {
    const helmets = [null, ...CHARACTER_IDS] as const
    for (const helmet of helmets) {
      expect(lookForSlot("Face", "warrior", looksOf({ helmet }))).toBe("barbarian")
      expect(lookForSlot("Face", "archer", looksOf({ helmet }))).toBe("archerGuy")
      expect(lookForSlot("Face", "mage", looksOf({ helmet }))).toBe("magician2")
    }
  })

  it("gives the bare body for Body, Left_Arm and Right_Arm when no armor is equipped", () => {
    for (const slot of ["Body", "Left_Arm", "Right_Arm"] as const) {
      expect(lookForSlot(slot, "warrior", EMPTY_LOOKS)).toBe("barbarian")
      expect(lookForSlot(slot, "archer", EMPTY_LOOKS)).toBe("archer3")
      expect(lookForSlot(slot, "mage", EMPTY_LOOKS)).toBe("shaman1")
      // other gear does not change it
      expect(lookForSlot(slot, "warrior", looksOf({ helmet: "knight2", boots: "knight3" }))).toBe(
        "barbarian"
      )
    }
  })

  it("gives the armor's look for Body and the arms when armor is equipped", () => {
    for (const slot of ["Body", "Left_Arm", "Right_Arm"] as const) {
      expect(lookForSlot(slot, "warrior", looksOf({ armor: "knight1" }))).toBe("knight1")
      expect(lookForSlot(slot, "archer", looksOf({ armor: "shaman3" }))).toBe("shaman3")
    }
  })
})

describe("frameNameFor", () => {
  const FULL: HeroLooks = {
    weapon: "bow",
    helmet: "knight2",
    armor: "archer3",
    gloves: "shaman2",
    boots: "knight3",
  }

  it("names every slot after the look of its equip slot", () => {
    expect(frameNameFor("Head", "mage", FULL, 1)).toBe("knight2/Head")
    expect(frameNameFor("Body", "mage", FULL, 1)).toBe("archer3/Body")
    expect(frameNameFor("Left_Arm", "mage", FULL, 1)).toBe("archer3/Left_Arm")
    expect(frameNameFor("Right_Arm", "mage", FULL, 1)).toBe("archer3/Right_Arm")
    expect(frameNameFor("Left_Hand", "mage", FULL, 1)).toBe("shaman2/Left_Hand")
    expect(frameNameFor("Right_Hand", "mage", FULL, 1)).toBe("shaman2/Right_Hand")
    expect(frameNameFor("Left_Leg", "mage", FULL, 1)).toBe("knight3/Left_Leg")
    expect(frameNameFor("Right_Leg", "mage", FULL, 1)).toBe("knight3/Right_Leg")
  })

  // feature 017: T052 check, R19.10: the Body and the arms of a hero with no armor are the bare
  // body's frames; every other slot is still the base look's.
  it("draws the bare body, head and face, and the base look elsewhere, when nothing is equipped", () => {
    expect(frameNameFor("Body", "warrior", EMPTY_LOOKS, 1)).toBe("barbarian/Body")
    expect(frameNameFor("Left_Arm", "warrior", EMPTY_LOOKS, 1)).toBe("barbarian/Left_Arm")
    expect(frameNameFor("Right_Arm", "warrior", EMPTY_LOOKS, 1)).toBe("barbarian/Right_Arm")
    expect(frameNameFor("Head", "warrior", EMPTY_LOOKS, 1)).toBe("barbarian/Head")
    expect(frameNameFor("Left_Hand", "warrior", EMPTY_LOOKS, 1)).toBe("knight1/Left_Hand")
    expect(frameNameFor("Body", "archer", EMPTY_LOOKS, 1)).toBe("archer3/Body")
    expect(frameNameFor("Right_Arm", "archer", EMPTY_LOOKS, 1)).toBe("archer3/Right_Arm")
    expect(frameNameFor("Left_Leg", "archer", EMPTY_LOOKS, 1)).toBe("archer1/Left_Leg")
    expect(frameNameFor("Body", "mage", EMPTY_LOOKS, 1)).toBe("shaman1/Body")
    expect(frameNameFor("Head", "mage", EMPTY_LOOKS, 1)).toBe("magician2/Head")
    expect(frameNameFor("Head", "archer", EMPTY_LOOKS, 1)).toBe("archerGuy/Head")
  })

  it("never asks the atlas for a weapon (the weapon is not a rig slot)", () => {
    for (const weapon of ["sword", "bow", "staff"] as const) {
      for (const slot of SLOTS) {
        expect(frameNameFor(slot, "warrior", looksOf({ weapon }), 1)).toBe(
          frameNameFor(slot, "warrior", EMPTY_LOOKS, 1)
        )
      }
    }
  })

  // T063 (R19.13): the face is the hero's own for every helmet; the head follows the helmet.
  it("names the face after the hero's face look and the face index", () => {
    expect(frameNameFor("Face", "warrior", EMPTY_LOOKS, 1)).toBe("barbarian/Face_01")
    expect(frameNameFor("Face", "warrior", EMPTY_LOOKS, 2)).toBe("barbarian/Face_02")
    expect(frameNameFor("Face", "warrior", EMPTY_LOOKS, 3)).toBe("barbarian/Face_03")
    expect(frameNameFor("Face", "archer", EMPTY_LOOKS, 2)).toBe("archerGuy/Face_02")
    expect(frameNameFor("Face", "mage", EMPTY_LOOKS, 3)).toBe("magician2/Face_03")
    // armor does not change the face
    expect(frameNameFor("Face", "mage", looksOf({ armor: "knight3" }), 1)).toBe("magician2/Face_01")
  })

  it("keeps the face when the helmet changes, and changes the head only", () => {
    const helmets = [
      "knight1",
      "knight2",
      "archer1",
      "archer2",
      "archer3",
      "shaman1",
      "shaman2",
      "shaman3",
    ] as const
    const expectedFace = { warrior: "barbarian", archer: "archerGuy", mage: "magician2" } as const
    for (const hero of HEROES) {
      for (const helmet of [null, ...helmets]) {
        for (const face of [1, 2, 3]) {
          expect(frameNameFor("Face", hero, looksOf({ helmet }), face)).toBe(
            `${expectedFace[hero]}/Face_0${face}`
          )
        }
        expect(frameNameFor("Head", hero, looksOf({ helmet }), 1)).toBe(
          `${helmet ?? expectedFace[hero]}/Head`
        )
      }
    }
  })

  it("names the head after the helmet's look, the bare head with no helmet", () => {
    expect(frameNameFor("Head", "mage", looksOf({ helmet: "archer2" }), 1)).toBe("archer2/Head")
    expect(frameNameFor("Head", "warrior", looksOf({ helmet: "shaman3" }), 1)).toBe("shaman3/Head")
    expect(frameNameFor("Head", "archer", looksOf({ armor: "knight1" }), 1)).toBe("archerGuy/Head")
  })

  it("hides the face for knight3 (closed visor) and for a face index outside 1 to 3", () => {
    expect(frameNameFor("Face", "warrior", looksOf({ helmet: "knight3" }), 1)).toBeNull()
    for (const hero of HEROES) {
      expect(frameNameFor("Face", hero, looksOf({ helmet: "knight3" }), 3)).toBeNull()
      expect(frameNameFor("Head", hero, looksOf({ helmet: "knight3" }), 3)).toBe("knight3/Head")
    }
    expect(frameNameFor("Face", "warrior", EMPTY_LOOKS, 0)).toBeNull()
    expect(frameNameFor("Face", "warrior", EMPTY_LOOKS, 4)).toBeNull()
  })

  it("throws for an unknown hero", () => {
    expect(() => frameNameFor("Body", "knight" as HeroId, EMPTY_LOOKS, 1)).toThrow(/knight/)
  })
})

describe("the atlases", () => {
  const runAtlas = readJson<AtlasFile>("run-atlas.json")
  const lobbyAtlas = readJson<AtlasFile>("lobby-atlas.json")

  it("hold the same frames, named character/image, and no weapon or effect image", () => {
    const runNames = Object.keys(runAtlas.frames).sort()
    expect(Object.keys(lobbyAtlas.frames).sort()).toEqual(runNames)
    // 9 characters x 8 body parts (no gear face, T065) + the barbarian's
    // Body, two arms (T053), Head and 3 faces (T063) + the Head and 3 faces of archerGuy and
    // magician2 (T063)
    expect(runNames).toHaveLength(9 * 8 + 7 + 4 + 4)
    expect(runNames.filter((name) => name.startsWith("barbarian/"))).toEqual([
      "barbarian/Body",
      "barbarian/Face_01",
      "barbarian/Face_02",
      "barbarian/Face_03",
      "barbarian/Head",
      "barbarian/Left_Arm",
      "barbarian/Right_Arm",
    ])
    for (const bare of ["archerGuy", "magician2"]) {
      expect(runNames.filter((name) => name.startsWith(`${bare}/`))).toEqual([
        `${bare}/Face_01`,
        `${bare}/Face_02`,
        `${bare}/Face_03`,
        `${bare}/Head`,
      ])
    }
    for (const name of runNames) {
      expect(name).toMatch(
        /^((knight|archer|shaman)[123]|barbarian|archerGuy|magician2)\/[A-Za-z_0-9]+$/
      )
      expect(name).not.toMatch(/\/(Sword|Weapon|SlashFX|Bow|Arrow)$/)
    }
  })

  it("contain every frame any hero, look and face can produce (knight3 has no face)", () => {
    // No helmet and no other gear (the bare body, head and face) is one more case (T063)
    const cases: Array<readonly [LookId | null, LookId | null]> = [
      [null, null],
      ...CHARACTER_IDS.flatMap((look) => [[look, look] as const, [null, look] as const]),
    ]
    for (const hero of HEROES) {
      for (const slot of SLOTS) {
        for (const [helmet, other] of cases) {
          const equipped: Partial<HeroLooks> = {
            helmet,
            armor: other,
            gloves: other,
            boots: other,
          }
          for (const face of [1, 2, 3]) {
            const name = frameNameFor(slot, hero, looksOf(equipped), face)
            if (name === null) {
              expect(`${helmet} ${slot}`, `${hero} ${helmet} ${slot} has no frame`).toBe(
                "knight3 Face"
              )
              continue
            }
            expect(runAtlas.frames[name], `${hero} ${name} in the run atlas`).toBeDefined()
            expect(lobbyAtlas.frames[name], `${hero} ${name} in the lobby atlas`).toBeDefined()
          }
        }
      }
    }
  })

  it("contain the frame of every slot of every rig with nothing equipped (bare body included)", () => {
    for (const hero of HEROES) {
      const rig = readJson<HeroRigFile>(`${hero}.rig.json`)
      expect(rig.baseLook).toBe(HERO_BASE_LOOK[hero])
      for (const slot of rig.slots) {
        const name = frameNameFor(slot, hero, EMPTY_LOOKS, 1)
        expect(name && runAtlas.frames[name], `${hero} ${slot}`).toBeTruthy()
      }
    }
  })
})
