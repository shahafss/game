import { describe, it, expect } from "vitest"
import {
  EFFECTS,
  EFFECTS_BUDGET_BYTES,
  EFFECTS_OUTPUT_DIR,
  checkEffectInputs,
  effectFrameName,
} from "../../../scripts/effect-art/config.ts"
import { ATLAS_MAX_SIZE, WEBP_OPTIONS } from "../../../scripts/hero-art/config.ts"

// Feature 018 (T003): the pure input check of the effects build and the effect list it reads. No
// file is read; `exists` is injected. The default test environment is used because
// tests/setup.ts needs a window (same as tests/unit/heroArt/buildConfig.spec.ts).

const PACK_FOLDER = "craftpix-net-840730-free-animated-explosion-sprite-pack"
const ARCHER_PACK_FOLDER = "craftpix-341176-archer-chibi-2d-game-sprites"
const BLOOD_PACK_FOLDER = "craftpix-net-538115-blood-splash-sprite-effects-asset-pack"
const SLASH_PACK_FOLDER = "craftpix-net-837255-free-magic-slash-effects-asset-pack"

function everyPath(packsDir: string): Set<string> {
  const paths = new Set<string>()
  for (const effect of EFFECTS) {
    paths.add(`${packsDir}/${effect.packFolder}`)
    for (const frame of effect.frames) {
      paths.add(`${packsDir}/${effect.packFolder}/${effect.frameDir}/${frame}`)
    }
  }
  return paths
}

describe("EFFECTS", () => {
  // feature 023: slash effect
  it("has exactly the lightning, arrow, blood and slash entries", () => {
    expect(EFFECTS).toEqual([
      {
        key: "lightning",
        packFolder: PACK_FOLDER,
        frameDir: "PNG/Explosion_7/3",
        frames: [
          "Explosion_2_1.png",
          "Explosion_2_2.png",
          "Explosion_2_3.png",
          "Explosion_2_4.png",
          "Explosion_2_5.png",
          "Explosion_2_6.png",
        ],
        scale: 0.7,
      },
      {
        key: "arrow",
        packFolder: ARCHER_PACK_FOLDER,
        frameDir: "Archer_3/PNG/Vector Parts",
        frames: ["Arrow.png"],
        scale: 0.3,
      },
      {
        key: "blood",
        packFolder: BLOOD_PACK_FOLDER,
        frameDir: "PNG/9",
        frames: ["1.png", "2.png", "3.png", "4.png", "5.png", "6.png", "7.png", "8.png"],
        scale: 0.35,
      },
      {
        key: "slash",
        packFolder: SLASH_PACK_FOLDER,
        frameDir: "Fire Slash/PNG",
        frames: [
          "Fire Slash_Frame_01.png",
          "Fire Slash_Frame_02.png",
          "Fire Slash_Frame_03.png",
          "Fire Slash_Frame_04.png",
          "Fire Slash_Frame_05.png",
          "Fire Slash_Frame_06.png",
          "Fire Slash_Frame_07.png",
          "Fire Slash_Frame_08.png",
          "Fire Slash_Frame_09.png",
          "Fire Slash_Frame_10.png",
          "Fire Slash_Frame_11.png",
          "Fire Slash_Frame_12.png",
        ],
        scale: 0.5,
      },
    ])
    expect(EFFECTS).toHaveLength(4)
  })

  it("has unique keys, at least one frame and a positive scale per effect", () => {
    const keys = EFFECTS.map((effect) => effect.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const effect of EFFECTS) {
      expect(effect.frames.length).toBeGreaterThanOrEqual(1)
      expect(effect.scale).toBeGreaterThan(0)
    }
  })

  it("exposes the output folder, the budget and the shared atlas options", () => {
    expect(EFFECTS_OUTPUT_DIR).toBe("src/assets/effects")
    expect(EFFECTS_BUDGET_BYTES).toBe(262_144)
    expect(ATLAS_MAX_SIZE).toBe(2048)
    expect(WEBP_OPTIONS.quality).toBe(90)
  })
})

describe("effectFrameName", () => {
  it("names frame i of an effect `${key}/${i}`", () => {
    expect(effectFrameName("lightning", 0)).toBe("lightning/0")
    expect(effectFrameName("lightning", 5)).toBe("lightning/5")
    expect(effectFrameName("arrow", 0)).toBe("arrow/0")
    expect(effectFrameName("blood", 7)).toBe("blood/7")
    expect(effectFrameName("slash", 11)).toBe("slash/11")
  })
})

describe("checkEffectInputs", () => {
  it("uses EFFECT_PACKS_DIR when set and lists the frame paths per effect key", () => {
    const dir = "/custom/packs"
    const paths = everyPath(dir)
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: dir, HOME: "/home/x" }, (p) =>
      paths.has(p)
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.packsDir).toBe(dir)
    expect(result.framePaths.lightning).toEqual([
      `${dir}/${PACK_FOLDER}/PNG/Explosion_7/3/Explosion_2_1.png`,
      `${dir}/${PACK_FOLDER}/PNG/Explosion_7/3/Explosion_2_2.png`,
      `${dir}/${PACK_FOLDER}/PNG/Explosion_7/3/Explosion_2_3.png`,
      `${dir}/${PACK_FOLDER}/PNG/Explosion_7/3/Explosion_2_4.png`,
      `${dir}/${PACK_FOLDER}/PNG/Explosion_7/3/Explosion_2_5.png`,
      `${dir}/${PACK_FOLDER}/PNG/Explosion_7/3/Explosion_2_6.png`,
    ])
  })

  it("defaults to $HOME/Downloads when only HOME is set", () => {
    const paths = everyPath("/home/x/Downloads")
    const result = checkEffectInputs({ HOME: "/home/x" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.packsDir).toBe("/home/x/Downloads")
  })

  it("treats an empty EFFECT_PACKS_DIR as unset", () => {
    const paths = everyPath("/home/x/Downloads")
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "", HOME: "/home/x" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
  })

  it("fails when neither variable is set, naming EFFECT_PACKS_DIR and the pack folder", () => {
    for (const env of [{}, { EFFECT_PACKS_DIR: "", HOME: "" }]) {
      const result = checkEffectInputs(env, () => true)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.error).toContain("EFFECT_PACKS_DIR")
      expect(result.error).toContain(PACK_FOLDER)
      expect(result.error).toContain(ARCHER_PACK_FOLDER)
      expect(result.error).toContain(BLOOD_PACK_FOLDER)
      expect(result.error).toContain(SLASH_PACK_FOLDER)
      expect(result.error).toContain("the CraftPix packs")
    }
  })

  it("reports a missing pack folder once per pack, not once per frame", () => {
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, () => false)
    expect(result.ok).toBe(false)
    if (result.ok) return
    const lines = result.error.split("\n")
    expect(lines).toEqual([
      `Missing pack folder: /packs/${PACK_FOLDER}`,
      `Missing pack folder: /packs/${ARCHER_PACK_FOLDER}`,
      `Missing pack folder: /packs/${BLOOD_PACK_FOLDER}`,
      `Missing pack folder: /packs/${SLASH_PACK_FOLDER}`,
    ])
  })

  it("reports only the slash pack folder, once, when just that pack is missing", () => {
    const paths = everyPath("/packs")
    for (const path of [...paths]) {
      if (path.includes(SLASH_PACK_FOLDER)) paths.delete(path)
    }
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual([`Missing pack folder: /packs/${SLASH_PACK_FOLDER}`])
  })

  it("names a missing Fire Slash_Frame_07.png by its path, spaces kept", () => {
    const paths = everyPath("/packs")
    const missing = `/packs/${SLASH_PACK_FOLDER}/Fire Slash/PNG/Fire Slash_Frame_07.png`
    expect(paths.has(missing)).toBe(true)
    paths.delete(missing)
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe(`Missing frame file: ${missing}`)
  })

  it("lists the 12 frame paths of the slash effect in order", () => {
    const paths = everyPath("/packs")
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.framePaths.slash).toHaveLength(12)
    expect(result.framePaths.slash[0]).toBe(
      `/packs/${SLASH_PACK_FOLDER}/Fire Slash/PNG/Fire Slash_Frame_01.png`
    )
    expect(result.framePaths.slash[11]).toBe(
      `/packs/${SLASH_PACK_FOLDER}/Fire Slash/PNG/Fire Slash_Frame_12.png`
    )
  })

  it("reports only the blood pack folder, once, when just that pack is missing", () => {
    const paths = everyPath("/packs")
    for (const path of [...paths]) {
      if (path.includes(BLOOD_PACK_FOLDER)) paths.delete(path)
    }
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual([`Missing pack folder: /packs/${BLOOD_PACK_FOLDER}`])
  })

  it("names a missing Arrow.png by its path, including the space of `Vector Parts`", () => {
    const paths = everyPath("/packs")
    const missing = `/packs/${ARCHER_PACK_FOLDER}/Archer_3/PNG/Vector Parts/Arrow.png`
    expect(paths.has(missing)).toBe(true)
    paths.delete(missing)
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe(`Missing frame file: ${missing}`)
  })

  it("lists the frame paths of the arrow and blood effects", () => {
    const paths = everyPath("/packs")
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.framePaths.arrow).toEqual([
      `/packs/${ARCHER_PACK_FOLDER}/Archer_3/PNG/Vector Parts/Arrow.png`,
    ])
    expect(result.framePaths.blood).toHaveLength(8)
    expect(result.framePaths.blood[0]).toBe(`/packs/${BLOOD_PACK_FOLDER}/PNG/9/1.png`)
    expect(result.framePaths.blood[7]).toBe(`/packs/${BLOOD_PACK_FOLDER}/PNG/9/8.png`)
  })

  it("names a missing frame file", () => {
    const paths = everyPath("/packs")
    const missing = `/packs/${PACK_FOLDER}/PNG/Explosion_7/3/Explosion_2_4.png`
    paths.delete(missing)
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(missing)
    expect(result.error.split("\n")).toHaveLength(1)
  })
})
