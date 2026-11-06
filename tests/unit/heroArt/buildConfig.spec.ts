import { describe, it, expect } from "vitest"
import {
  BAKED_CHARACTER_IDS,
  BARE_CHARACTER_IDS,
  BARE_PACK_FOLDER,
  BASE_LOOK_OF_HERO,
  CHARACTER_FOLDERS,
  CHARACTER_IDS,
  CLIP_ANIMATIONS,
  MAGICIAN_PACK_FOLDER,
  PACK_FOLDERS,
  PART_TIMELINES,
  SLOTS,
  checkPackInputs,
  SKILL_CLIPS_OF_HERO,
  clipsOf,
  heroOfCharacter,
  imagesOf,
  scmlPath,
  slotsOf,
  sourceFileName,
} from "../../../scripts/hero-art/config.ts"

// Feature 017 (T045; art source change, R19): the pure input check of the build script and the
// tables it reads. No file is read. T053 (R19.10) adds the 4th pack, the Barbarian Warrior, whose
// Body and arms are the Warrior's bare body. T063 (R19.13) adds the heads and faces of the
// Barbarian Warrior, Archer Guy and Magician 2 (a 5th pack, 781165).

const DIR = "/packs"

function allPaths(): Set<string> {
  const paths = new Set<string>()
  for (const pack of Object.keys(PACK_FOLDERS) as Array<keyof typeof PACK_FOLDERS>) {
    paths.add(`${DIR}/${PACK_FOLDERS[pack]}`)
  }
  paths.add(`${DIR}/${BARE_PACK_FOLDER}`)
  paths.add(`${DIR}/${MAGICIAN_PACK_FOLDER}`)
  for (const character of BAKED_CHARACTER_IDS) paths.add(scmlPath(DIR, character))
  return paths
}

describe("checkPackInputs", () => {
  it("fails for an unset or empty HERO_PACKS_DIR, naming the variable and the five folders", () => {
    for (const env of [{}, { HERO_PACKS_DIR: "" }]) {
      const result = checkPackInputs(env, () => true)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain("HERO_PACKS_DIR")
      for (const folder of [
        ...Object.values(PACK_FOLDERS),
        BARE_PACK_FOLDER,
        MAGICIAN_PACK_FOLDER,
      ]) {
        expect(result.error).toContain(folder)
      }
      expect(result.error).toContain("five")
    }
  })

  it("expects the 5th pack folder for the Mage's bare head and face (Magician Chibi, id 781165)", () => {
    expect(MAGICIAN_PACK_FOLDER).toBe("craftpix-781165-magician-chibi-2d-game-sprites")
    const present = allPaths()
    present.delete(`${DIR}/${MAGICIAN_PACK_FOLDER}`)
    const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(MAGICIAN_PACK_FOLDER)
    expect(result.error).not.toContain(BARE_PACK_FOLDER)
  })

  it("expects the 4th pack folder for the bare body (Archer, Barbarian & Mage, id 661390)", () => {
    expect(BARE_PACK_FOLDER).toBe("craftpix-661390-archer-barbarian-mage-chibi-2d-game-sprites")
    const present = allPaths()
    present.delete(`${DIR}/${BARE_PACK_FOLDER}`)
    const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(BARE_PACK_FOLDER)
    expect(result.error).not.toContain(PACK_FOLDERS.knight)
  })

  it("expects the three chibi pack folders", () => {
    expect(PACK_FOLDERS).toEqual({
      knight: "craftpix-789901-armored-knight-chibi-2d-game-sprites",
      archer: "craftpix-341176-archer-chibi-2d-game-sprites",
      shaman: "craftpix-net-444508-shaman-chibi-character-sprites",
    })
  })

  it("fails for a missing pack folder, naming it", () => {
    const present = allPaths()
    present.delete(`${DIR}/${PACK_FOLDERS.archer}`)
    const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(PACK_FOLDERS.archer)
    expect(result.error).not.toContain(PACK_FOLDERS.knight)
  })

  it("fails for a missing Animations.scml of any of the 9 characters, naming the path", () => {
    expect(CHARACTER_IDS).toHaveLength(9)
    for (const character of CHARACTER_IDS) {
      const present = allPaths()
      const missing = scmlPath(DIR, character)
      present.delete(missing)
      const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain(missing)
    }
  })

  it("fails for a missing Barbarian Warrior Animations.scml, naming the path", () => {
    const present = allPaths()
    const missing = scmlPath(DIR, "barbarian")
    expect(missing).toBe(
      `${DIR}/${BARE_PACK_FOLDER}/Barbarian Warrior/PNG/Vector Parts/Animations.scml`
    )
    present.delete(missing)
    const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(missing)
  })

  it("fails for a missing Archer Guy or Magician 2 Animations.scml, naming the path", () => {
    const expected = {
      archerGuy: `${DIR}/${BARE_PACK_FOLDER}/Archer Guy/PNG/Vector Parts/Animations.scml`,
      magician2: `${DIR}/${MAGICIAN_PACK_FOLDER}/Magician_2/PNG/Vector Parts/Animations.scml`,
    } as const
    for (const character of ["archerGuy", "magician2"] as const) {
      const present = allPaths()
      const missing = scmlPath(DIR, character)
      expect(missing).toBe(expected[character])
      present.delete(missing)
      const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain(missing)
    }
  })

  it("is ok with every input present and returns the resolved paths per character", () => {
    const present = allPaths()
    const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, (path) => present.has(path))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.packsDir).toBe(DIR)
    expect(result.characters.knight2.scml).toBe(
      `${DIR}/craftpix-789901-armored-knight-chibi-2d-game-sprites/White Armored Knight/PNG/Vector Parts/Animations.scml`
    )
    expect(result.characters.shaman1.root).toBe(
      `${DIR}/craftpix-net-444508-shaman-chibi-character-sprites/Shaman_3/PNG/Vector Parts`
    )
    expect(result.characters.barbarian.root).toBe(
      `${DIR}/${BARE_PACK_FOLDER}/Barbarian Warrior/PNG/Vector Parts`
    )
    expect(result.characters.archerGuy.root).toBe(
      `${DIR}/${BARE_PACK_FOLDER}/Archer Guy/PNG/Vector Parts`
    )
    expect(result.characters.magician2.root).toBe(
      `${DIR}/${MAGICIAN_PACK_FOLDER}/Magician_2/PNG/Vector Parts`
    )
    expect(Object.keys(result.characters).sort()).toEqual([...BAKED_CHARACTER_IDS].sort())
  })

  it("lists every missing input, not only the first", () => {
    const result = checkPackInputs({ HERO_PACKS_DIR: DIR }, () => false)
    expect(result.ok).toBe(false)
    if (result.ok) return
    for (const folder of [...Object.values(PACK_FOLDERS), BARE_PACK_FOLDER, MAGICIAN_PACK_FOLDER]) {
      expect(result.error).toContain(folder)
    }
  })
})

describe("character map", () => {
  it("maps the ranks to the pack characters in the user's order (R19.3)", () => {
    expect(CHARACTER_FOLDERS).toEqual({
      knight1: "Medieval Knight",
      knight2: "White Armored Knight",
      knight3: "Templar Knight",
      archer1: "Archer_1",
      archer2: "Archer_2",
      archer3: "Archer_3",
      shaman1: "Shaman_3",
      shaman2: "Shaman_1",
      shaman3: "Shaman_2",
      barbarian: "Barbarian Warrior",
      archerGuy: "Archer Guy",
      magician2: "Magician_2",
    })
  })

  it("bakes the nine gear characters and the three bare ones (no gear item maps to them)", () => {
    expect(CHARACTER_IDS).toHaveLength(9)
    expect([...BARE_CHARACTER_IDS]).toEqual(["barbarian", "archerGuy", "magician2"])
    for (const character of BARE_CHARACTER_IDS) {
      expect((CHARACTER_IDS as readonly string[]).includes(character)).toBe(false)
    }
    expect(BAKED_CHARACTER_IDS).toEqual([...CHARACTER_IDS, ...BARE_CHARACTER_IDS])
  })

  it("gives every hero a base look", () => {
    expect(BASE_LOOK_OF_HERO).toEqual({
      warrior: "knight1",
      archer: "archer1",
      mage: "shaman1",
    })
  })
})

describe("clips", () => {
  it("maps the clip names to the pack animations", () => {
    expect(CLIP_ANIMATIONS.Idle.animation).toBe("Idle")
    expect(CLIP_ANIMATIONS.Walk.animation).toBe("Walking")
    expect(CLIP_ANIMATIONS.Run.animation).toBe("Running")
    expect(CLIP_ANIMATIONS.Died.animation).toBe("Dying")
    expect(CLIP_ANIMATIONS.IdleBlinking.animation).toBe("Idle Blinking")
  })

  it("loops every clip but Died", () => {
    expect(CLIP_ANIMATIONS.Died.loop).toBe(false)
    for (const clip of ["Idle", "Walk", "Run", "IdleBlinking"] as const) {
      expect(CLIP_ANIMATIONS[clip].loop).toBe(true)
    }
  })

  // feature 027: the skill clips (Jump Start / Jump Loop for the Warrior looks, Throwing for the
  // Archer looks) on top of today's clips
  it("maps the skill clips to the pack animations", () => {
    expect(CLIP_ANIMATIONS.Throwing).toEqual({ animation: "Throwing", loop: false })
    expect(CLIP_ANIMATIONS.JumpStart).toEqual({ animation: "Jump Start", loop: false })
    expect(CLIP_ANIMATIONS.JumpLoop).toEqual({ animation: "Jump Loop", loop: true })
  })

  it("gives each hero its skill clips", () => {
    expect(SKILL_CLIPS_OF_HERO).toEqual({
      warrior: ["JumpStart", "JumpLoop"],
      archer: ["Throwing"],
      mage: [],
    })
  })

  it("maps all 12 characters to a hero", () => {
    expect(heroOfCharacter("knight1")).toBe("warrior")
    expect(heroOfCharacter("knight2")).toBe("warrior")
    expect(heroOfCharacter("knight3")).toBe("warrior")
    expect(heroOfCharacter("barbarian")).toBe("warrior")
    expect(heroOfCharacter("archer1")).toBe("archer")
    expect(heroOfCharacter("archer2")).toBe("archer")
    expect(heroOfCharacter("archer3")).toBe("archer")
    expect(heroOfCharacter("archerGuy")).toBe("archer")
    expect(heroOfCharacter("shaman1")).toBe("mage")
    expect(heroOfCharacter("shaman2")).toBe("mage")
    expect(heroOfCharacter("shaman3")).toBe("mage")
    expect(heroOfCharacter("magician2")).toBe("mage")
    expect(BAKED_CHARACTER_IDS).toHaveLength(12)
  })

  it("gives knight3 no Idle Blinking, and every other character today's five clips first", () => {
    expect(clipsOf("knight3")).toEqual(["Idle", "Walk", "Run", "Died", "JumpStart", "JumpLoop"])
    for (const character of BAKED_CHARACTER_IDS.filter((id) => id !== "knight3")) {
      expect(clipsOf(character).slice(0, 5)).toEqual([
        "Idle",
        "IdleBlinking",
        "Walk",
        "Run",
        "Died",
      ])
    }
  })

  it("adds the jump clips to the knight and barbarian looks, Throwing to the archer looks and nothing to the mage looks", () => {
    for (const character of ["knight1", "knight2", "knight3", "barbarian"] as const) {
      expect(clipsOf(character).slice(-2)).toEqual(["JumpStart", "JumpLoop"])
      expect(clipsOf(character)).not.toContain("Throwing")
    }
    for (const character of ["archer1", "archer2", "archer3", "archerGuy"] as const) {
      expect(clipsOf(character).slice(-1)).toEqual(["Throwing"])
      expect(clipsOf(character)).toHaveLength(6)
    }
    for (const character of ["shaman1", "shaman2", "shaman3", "magician2"] as const) {
      expect(clipsOf(character)).toEqual(["Idle", "IdleBlinking", "Walk", "Run", "Died"])
    }
  })
})

describe("slot whitelist", () => {
  it("names the 9 part timelines and nothing else", () => {
    expect(PART_TIMELINES).toEqual({
      Body: "Body",
      Head: "Head",
      "Face 01": "Face",
      "Left Arm": "Left_Arm",
      "Right Arm": "Right_Arm",
      "Left Hand": "Left_Hand",
      "Right Hand": "Right_Hand",
      "Left Leg": "Left_Leg",
      "Right Leg": "Right_Leg",
    })
    expect([...SLOTS].sort()).toEqual(Object.values(PART_TIMELINES).sort())
  })
})

describe("images per character", () => {
  const BASE = [
    "Body",
    "Head",
    "Left_Arm",
    "Right_Arm",
    "Left_Hand",
    "Right_Hand",
    "Left_Leg",
    "Right_Leg",
  ]

  it("lists only the body parts, no faces, for the nine gear characters (the Face slot always uses HERO_FACE_LOOK, T065)", () => {
    for (const character of CHARACTER_IDS) {
      expect([...imagesOf(character)].sort()).toEqual([...BASE].sort())
    }
  })

  it("lists Body, the arms, Head and Face 01 to 03 for the barbarian (bare body T053, head and face T063)", () => {
    expect([...imagesOf("barbarian")].sort()).toEqual(
      ["Body", "Head", "Left_Arm", "Right_Arm", "Face_01", "Face_02", "Face_03"].sort()
    )
    expect([...slotsOf("barbarian")].sort()).toEqual(
      ["Body", "Head", "Face", "Left_Arm", "Right_Arm"].sort()
    )
    expect([...slotsOf("knight1")].sort()).toEqual([...SLOTS].sort())
  })

  it("lists only Head and Face 01 to 03 for archerGuy and magician2 (T063)", () => {
    for (const character of ["archerGuy", "magician2"] as const) {
      expect([...imagesOf(character)].sort()).toEqual(["Face_01", "Face_02", "Face_03", "Head"])
      expect([...slotsOf(character)].sort()).toEqual(["Face", "Head"])
    }
  })

  it("never lists a weapon or effect image", () => {
    for (const character of BAKED_CHARACTER_IDS) {
      for (const image of imagesOf(character)) {
        expect(image).not.toMatch(/Sword|Weapon|SlashFX|Bow|Arrow/)
      }
    }
  })

  it("turns an image name into the pack's file name", () => {
    expect(sourceFileName("Left_Arm")).toBe("Left Arm.png")
    expect(sourceFileName("Face_02")).toBe("Face 02.png")
    expect(sourceFileName("Body")).toBe("Body.png")
  })
})
