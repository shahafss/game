import { describe, it, expect } from "vitest"
import {
  EFFECTS,
  EFFECTS_BUDGET_BYTES,
  EFFECTS_OUTPUT_DIR,
  SKILL_EFFECTS,
  SKILLS_BUDGET_BYTES,
  SKILLS_OUTPUT_DIR,
  checkEffectInputs,
  effectFrameName,
} from "../../../scripts/effect-art/config.ts"
import {
  DAGGER_FRAME_COUNT,
  DAGGER_MEGA_FRAME_COUNT,
  FIRE_EXPLOSION_FRAME_COUNT,
  FIREBALL_BURST_FRAME_COUNT,
  FIREBALL_FRAME_COUNT,
  HALO_ORB_FRAME_COUNT,
  METEOR_FRAME_COUNT,
  SHURIKEN_FRAME_COUNT,
  TYPHOON_FRAME_COUNT,
  WIND_FRAME_COUNT,
} from "../../../src/data/skillArt.config.ts"
import { ATLAS_MAX_SIZE, WEBP_OPTIONS } from "../../../scripts/hero-art/config.ts"

// Feature 018 (T003): the pure input check of the effects build and the effect list it reads. No
// file is read; `exists` is injected. The default test environment is used because
// tests/setup.ts needs a window (same as tests/unit/heroArt/buildConfig.spec.ts).

const PACK_FOLDER = "craftpix-net-840730-free-animated-explosion-sprite-pack"
const ARCHER_PACK_FOLDER = "craftpix-341176-archer-chibi-2d-game-sprites"
const BLOOD_PACK_FOLDER = "craftpix-net-538115-blood-splash-sprite-effects-asset-pack"
const BUFF_PACK_FOLDER = "craftpix-net-207889-magic-buff-effects-pack-for-top-down-games"
const SLASH_PACK_FOLDER = "craftpix-net-837255-free-magic-slash-effects-asset-pack"
// feature 027: the earth magic pack (ground hit, earth spike)
const EARTH_PACK_FOLDER = "craftpix-net-153715-fire-and-earth-magic-sprites-for-top-down-games"

const numbered = (prefix: string, count: number, suffix = ".png"): string[] =>
  Array.from({ length: count }, (_unused, index) => `${prefix}${index + 1}${suffix}`)
const padded = (prefix: string, count: number): string[] =>
  Array.from(
    { length: count },
    (_unused, index) => `${prefix}${String(index + 1).padStart(2, "0")}.png`
  )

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
  // feature 023: slash effect; feature 027: voidBlast, groundHit, earthSpike
  it("has exactly the lightning, arrow, blood, slash and feature 027 entries", () => {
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
      {
        key: "voidBlast",
        packFolder: PACK_FOLDER,
        frameDir: "PNG/Explosion_5",
        frames: numbered("Explosion_", 10),
        scale: 0.5,
      },
      {
        key: "groundHit",
        packFolder: EARTH_PACK_FOLDER,
        frameDir: "Ground Hit/PNG",
        frames: padded("Ground Hit_Frame_", 8),
        scale: 0.35,
      },
      {
        key: "earthSpike",
        packFolder: EARTH_PACK_FOLDER,
        frameDir: "Earth Spike/PNG",
        frames: padded("Earth Spike_Frame_", 12),
        scale: 0.16,
      },
      {
        key: "manaShield",
        packFolder: BUFF_PACK_FOLDER,
        frameDir: "Mana Recovery/PNG",
        frames: padded("Mana Recovery_Frame_", 12),
        scale: 0.2,
      },
    ])
    expect(EFFECTS).toHaveLength(8)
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
    // feature 027: the budget doubles for the three new effects
    expect(EFFECTS_BUDGET_BYTES).toBe(524_288)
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
    expect(effectFrameName("earthSpike", 11)).toBe("earthSpike/11")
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
      `Missing pack folder: /packs/${EARTH_PACK_FOLDER}`,
      `Missing pack folder: /packs/${BUFF_PACK_FOLDER}`,
    ])
  })

  it("reports the missing 153715 pack folder once, although two effects read it", () => {
    const paths = everyPath("/packs")
    for (const path of [...paths]) {
      if (path.includes(EARTH_PACK_FOLDER)) paths.delete(path)
    }
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual([`Missing pack folder: /packs/${EARTH_PACK_FOLDER}`])
  })

  it("lists the frame paths of the three feature 027 effects in numeric order", () => {
    const paths = everyPath("/packs")
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.framePaths.voidBlast).toHaveLength(10)
    expect(result.framePaths.voidBlast[1]).toBe(
      `/packs/${PACK_FOLDER}/PNG/Explosion_5/Explosion_2.png`
    )
    expect(result.framePaths.voidBlast[9]).toBe(
      `/packs/${PACK_FOLDER}/PNG/Explosion_5/Explosion_10.png`
    )
    expect(result.framePaths.groundHit).toHaveLength(8)
    expect(result.framePaths.earthSpike).toHaveLength(12)
    expect(result.framePaths.earthSpike[11]).toBe(
      `/packs/${EARTH_PACK_FOLDER}/Earth Spike/PNG/Earth Spike_Frame_12.png`
    )
  })

  it("lists the 12 manaShield frame paths in order", () => {
    const paths = everyPath("/packs")
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => paths.has(p))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.framePaths.manaShield).toHaveLength(12)
    expect(result.framePaths.manaShield[11]).toBe(
      `/packs/${BUFF_PACK_FOLDER}/Mana Recovery/PNG/Mana Recovery_Frame_12.png`
    )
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

// Feature 028 (T008; research R11, contracts/skills-atlas.md): the skills atlas target.
const ICON_PACK_FOLDER = "Liors Fantasy RPG Icons Pack"

const WATER_FIRE_PACK_FOLDER = "craftpix-net-381552-free-water-and-fire-magic-sprite-vector-pack"
const GEMINI_SHURIKEN = "Gemini_Generated_Image_2o9xlt2o9xlt2o9x.jpeg"
const GEMINI_TOXIC = "Gemini_Generated_Image_rgjaxnrgjaxnrgja.jpeg"
const GEMINI_RED_STAR = "Gemini_Generated_Image_evmk2devmk2devmk.jpeg"
const WIND_LIGHTNING_PACK_FOLDER =
  "craftpix-net-821246-top-down-wind-and-lightning-magic-effects-pack"

describe("SKILL_EFFECTS (feature 028, revisions 1 to 3)", () => {
  const byKey = Object.fromEntries(SKILL_EFFECTS.map((effect) => [effect.key, effect]))

  it("has the 14 keys of revision 3 in order (no flame, no explosion)", () => {
    expect(SKILL_EFFECTS.map((effect) => effect.key)).toEqual([
      "dagger",
      "daggerMega",
      "fireball",
      "fireExplosion",
      "fireballBurst",
      "meteor",
      "shuriken",
      "shurikenMega",
      "toxic",
      "toxicMega",
      "wind",
      "typhoon",
      "haloOrb",
    ])
    expect(byKey.wardOrb).toBeUndefined()
    expect(byKey.flame).toBeUndefined()
    expect(byKey.explosion).toBeUndefined()
  })

  it("takes the pack effects from their folders and frame lists", () => {
    expect(byKey.dagger).toMatchObject({
      packFolder: ICON_PACK_FOLDER,
      frameDir: "256x256/Daggers",
      frames: ["Dagger1.png"],
    })
    expect(byKey.daggerMega).toMatchObject({
      packFolder: ICON_PACK_FOLDER,
      frameDir: "256x256/Daggers",
      frames: ["Dagger6.png"],
    })
    expect(byKey.fireball).toMatchObject({
      packFolder: WATER_FIRE_PACK_FOLDER,
      frameDir: "Fire Spell/PNG",
      frames: padded("Fire Spell_Frame_", 8),
    })
    expect(byKey.fireExplosion).toMatchObject({
      packFolder: EARTH_PACK_FOLDER,
      frameDir: "Fire Explosion/PNG",
      frames: padded("Fire Explosion_Frame_", 12),
    })
    // Revision 3: the Fireball's explosion, flame2 frames 00-13 (14 and 15 are empty)
    expect(byKey.fireballBurst).toMatchObject({
      packFolder: "craftpix-net-460474-free-flame-effects-sprite-pack",
      frameDir: "flame2/png",
      frames: Array.from(
        { length: 14 },
        (_unused, index) => `${String(index).padStart(2, "0")}.png`
      ),
    })
    expect(byKey.fireballBurst.frames[0]).toBe("00.png")
    expect(byKey.fireballBurst.frames[13]).toBe("13.png")
    expect(byKey.typhoon).toMatchObject({
      packFolder: WIND_LIGHTNING_PACK_FOLDER,
      frameDir: "Typhoon/PNG",
      frames: padded("Typhoon_Frame_", 12),
    })
    expect(byKey.meteor).toMatchObject({
      packFolder: EARTH_PACK_FOLDER,
      frameDir: "Meteor/PNG",
      frames: padded("Meteor_Frame_", 12),
    })
    expect(byKey.wind).toMatchObject({
      packFolder: SLASH_PACK_FOLDER,
      frameDir: "Double Wind Slashes/PNG",
      frames: padded("Double Wind Slashes_Frame_", 18),
    })
    expect(byKey.haloOrb).toMatchObject({
      packFolder: WATER_FIRE_PACK_FOLDER,
      frameDir: "Water Ball/PNG",
      frames: padded("Water Ball_Frame_", 12),
    })
  })

  it("addresses the Gemini images as single files directly in the packs dir", () => {
    for (const key of ["shuriken", "shurikenMega", "toxic", "toxicMega"]) {
      expect(byKey[key].packFolder).toBe("")
      expect(byKey[key].frameDir).toBe("")
    }
    const result = checkEffectInputs(
      { EFFECT_PACKS_DIR: "/packs" },
      (path) => path === `/packs/${GEMINI_SHURIKEN}`,
      [byKey.shuriken]
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.framePaths.shuriken).toEqual([`/packs/${GEMINI_SHURIKEN}`])
    const missing = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, () => false, [byKey.toxic])
    expect(missing).toEqual({ ok: false, error: `Missing frame file: /packs/${GEMINI_TOXIC}` })
  })

  it("takes the shuriken and the puddle from the single Gemini images, cut out", () => {
    expect(byKey.shuriken.frames).toEqual([GEMINI_SHURIKEN])
    expect(byKey.toxic.frames).toEqual([GEMINI_TOXIC])
    // The star's enclosed round hole is seeded at the image centre; the puddle needs no seed
    expect(byKey.shuriken.cutoutCheckerboard?.seeds).toEqual([{ x: 0.5, y: 0.5 }])
    expect(byKey.toxic.cutoutCheckerboard).toBeDefined()
    expect(byKey.toxic.cutoutCheckerboard?.seeds ?? []).toEqual([])
  })

  it("takes the red star and the Mega puddle from Gemini images, cut out", () => {
    expect(byKey.shurikenMega.frames).toEqual([GEMINI_RED_STAR])
    // The border and the hole in the star's centre are both checkerboard
    expect(byKey.shurikenMega.cutoutCheckerboard?.seeds).toEqual([{ x: 0.5, y: 0.5 }])
    expect(byKey.toxicMega.frames).toEqual([GEMINI_TOXIC])
    expect(byKey.toxicMega.cutoutCheckerboard).toBeDefined()
    expect(byKey.toxicMega.cutoutCheckerboard?.seeds ?? []).toEqual([])
  })

  it("darkens the Mega puddle with a green glow and leaves the purple one alone", () => {
    expect(byKey.toxicMega.hueRotate).toMatchObject({ degrees: 0 })
    expect(byKey.toxicMega.hueRotate?.saturationScale).toBeGreaterThan(1)
    expect(byKey.toxicMega.hueRotate?.lightnessScale).toBeGreaterThan(0)
    expect(byKey.toxicMega.hueRotate?.lightnessScale).toBeLessThan(1)
    expect(byKey.toxicMega.outerGlow).toMatchObject({ color: "#5cff5c" })
    expect(byKey.toxicMega.outerGlow?.radiusPx).toBeGreaterThan(0)
    expect(byKey.toxicMega.outerGlow?.alpha).toBeGreaterThan(0)
    expect(byKey.toxicMega.outerGlow?.alpha).toBeLessThanOrEqual(1)
    expect(byKey.toxic.hueRotate).toBeUndefined()
    expect(byKey.toxic.outerGlow).toBeUndefined()
  })

  it("masks the black-purple halo orb's rim and only that", () => {
    expect(byKey.haloOrb.radialMask?.keepFraction).toBe(0.8)
    const masked = SKILL_EFFECTS.filter((effect) => effect.radialMask).map((effect) => effect.key)
    expect(masked).toEqual(["haloOrb"])
    const glowing = SKILL_EFFECTS.filter((effect) => effect.outerGlow).map((effect) => effect.key)
    expect(glowing).toEqual(["toxicMega"])
  })

  it("recolours the halo orb black-purple from the Water Ball frames (the only user of that source)", () => {
    expect(byKey.haloOrb.frameDir).toBe("Water Ball/PNG")
    expect(byKey.haloOrb.frames).toHaveLength(12)
    expect(SKILL_EFFECTS.filter((effect) => effect.frameDir === "Water Ball/PNG")).toHaveLength(1)
    const hueRotate = byKey.haloOrb.hueRotate
    expect(hueRotate).toBeDefined()
    // Cyan is about 190 degrees, black-purple about 290, so the shift is about +100
    expect(hueRotate?.degrees).toBeGreaterThanOrEqual(90)
    expect(hueRotate?.degrees).toBeLessThanOrEqual(110)
    expect(hueRotate?.saturationScale).toBeCloseTo(1.3, 5)
    expect(hueRotate?.lightnessScale).toBeCloseTo(0.4, 5)
    expect(hueRotate?.lightnessLift).toBeUndefined()
    expect(byKey.fireball.hueRotate).toBeUndefined()
  })

  it("cuts out only the Gemini images", () => {
    const cutOutKeys = SKILL_EFFECTS.filter((effect) => effect.cutoutCheckerboard).map(
      (effect) => effect.key
    )
    expect(cutOutKeys).toEqual(["shuriken", "shurikenMega", "toxic", "toxicMega"])
  })

  it("drops the old Explosion_9 toxic, Strength Buff ward and cyan star", () => {
    expect(byKey.ward).toBeUndefined()
    for (const effect of SKILL_EFFECTS) {
      expect(effect.frameDir).not.toContain("Explosion_9")
      expect(effect.frameDir).not.toContain("Explosion_7")
      expect(effect.frameDir).not.toContain("Strength Buff")
    }
  })

  it("holds 94 frames, unique keys and positive scales", () => {
    expect(SKILL_EFFECTS.reduce((sum, effect) => sum + effect.frames.length, 0)).toBe(94)
    expect(new Set(SKILL_EFFECTS.map((effect) => effect.key)).size).toBe(SKILL_EFFECTS.length)
    for (const effect of SKILL_EFFECTS) expect(effect.scale).toBeGreaterThan(0)
  })

  it("has as many frames per effect as the matching *_FRAME_COUNT in skillArt.config", () => {
    const expectedCounts: Record<string, number> = {
      dagger: DAGGER_FRAME_COUNT,
      daggerMega: DAGGER_MEGA_FRAME_COUNT,
      fireball: FIREBALL_FRAME_COUNT,
      fireExplosion: FIRE_EXPLOSION_FRAME_COUNT,
      fireballBurst: FIREBALL_BURST_FRAME_COUNT,
      meteor: METEOR_FRAME_COUNT,
      shuriken: SHURIKEN_FRAME_COUNT,
      shurikenMega: 1,
      toxic: 1,
      toxicMega: 1,
      wind: WIND_FRAME_COUNT,
      typhoon: TYPHOON_FRAME_COUNT,
      haloOrb: HALO_ORB_FRAME_COUNT,
    }
    expect(SKILL_EFFECTS.map((effect) => effect.key).sort()).toEqual(
      Object.keys(expectedCounts).sort()
    )
    for (const effect of SKILL_EFFECTS) {
      expect(effect.frames.length, effect.key).toBe(expectedCounts[effect.key])
    }
  })

  it("keeps each atlas scale near the drawn size (daggers and wind raised for revision 1)", () => {
    expect(byKey.dagger.scale).toBeGreaterThan(0.2)
    expect(byKey.daggerMega.scale).toBeGreaterThan(0.2)
    expect(byKey.wind.scale).toBeGreaterThan(0.15)
  })

  it("raises the fireball and meteor scales for their larger drawn sizes", () => {
    // 0.12 and 0.15 in revision 1 (drawn 34 px and 90 px; now 102 px and 180 px)
    expect(byKey.fireball.scale).toBeGreaterThan(0.2)
    expect(byKey.meteor.scale).toBeGreaterThan(0.25)
    expect(byKey.fireExplosion.scale).toBe(0.5)
    // Revision 3: the burst's widest frame is about 943 px, drawn at most 2 x 85 = 170 px
    // 0.15 rather than 0.2: at 0.2 the atlas was 99.7% of its byte budget (T045)
    expect(byKey.fireballBurst.scale).toBe(0.15)
    expect(byKey.typhoon.scale).toBe(0.25)
    // 0.18 for 44 px orbs in revision 1; the halo orb is drawn 18 px since revision 3
    expect(byKey.haloOrb.scale).toBeLessThan(0.115)
    expect(byKey.haloOrb.scale).toBeCloseTo(0.08, 2)
  })

  it("has keys that do not clash with EFFECTS", () => {
    const effectKeys = new Set(EFFECTS.map((effect) => effect.key))
    for (const effect of SKILL_EFFECTS) expect(effectKeys.has(effect.key)).toBe(false)
  })

  it("exposes the output folder and the budget", () => {
    expect(SKILLS_OUTPUT_DIR).toBe("src/assets/skills")
    expect(SKILLS_BUDGET_BYTES).toBe(524_288)
  })
})

describe("checkEffectInputs with SKILL_EFFECTS", () => {
  const allSkillPaths = (packsDir: string): Set<string> => {
    const paths = new Set<string>()
    for (const effect of SKILL_EFFECTS) {
      // Empty packFolder / frameDir: the file sits directly in the packs dir
      const packRoot = effect.packFolder ? `${packsDir}/${effect.packFolder}` : packsDir
      const frameRoot = effect.frameDir ? `${packRoot}/${effect.frameDir}` : packRoot
      paths.add(packRoot)
      for (const frame of effect.frames) paths.add(`${frameRoot}/${frame}`)
    }
    return paths
  }

  it("passes when every pack and frame exists and lists the paths per key", () => {
    const paths = allSkillPaths("/packs")
    const result = checkEffectInputs(
      { EFFECT_PACKS_DIR: "/packs" },
      (p) => paths.has(p),
      SKILL_EFFECTS
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.framePaths.wind).toHaveLength(18)
    expect(result.framePaths.dagger).toEqual([
      `/packs/${ICON_PACK_FOLDER}/256x256/Daggers/Dagger1.png`,
    ])
    expect(result.framePaths.lightning).toBeUndefined()
  })

  it("reports a missing pack once", () => {
    const paths = allSkillPaths("/packs")
    for (const path of [...paths]) {
      if (path.includes(ICON_PACK_FOLDER)) paths.delete(path)
    }
    const result = checkEffectInputs(
      { EFFECT_PACKS_DIR: "/packs" },
      (p) => paths.has(p),
      SKILL_EFFECTS
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.split("\n")).toEqual([`Missing pack folder: /packs/${ICON_PACK_FOLDER}`])
  })

  it("reports a missing frame of the list", () => {
    const paths = allSkillPaths("/packs")
    const missing = `/packs/${EARTH_PACK_FOLDER}/Meteor/PNG/Meteor_Frame_05.png`
    expect(paths.has(missing)).toBe(true)
    paths.delete(missing)
    const result = checkEffectInputs(
      { EFFECT_PACKS_DIR: "/packs" },
      (p) => paths.has(p),
      SKILL_EFFECTS
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe(`Missing frame file: ${missing}`)
  })

  it("names the skills packs when no directory is known", () => {
    const result = checkEffectInputs({}, () => true, SKILL_EFFECTS)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(ICON_PACK_FOLDER)
    expect(result.error).not.toContain(ARCHER_PACK_FOLDER)
  })

  it("still checks EFFECTS by default", () => {
    const skillOnly = allSkillPaths("/packs")
    const result = checkEffectInputs({ EFFECT_PACKS_DIR: "/packs" }, (p) => skillOnly.has(p))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain(`Missing pack folder: /packs/${ARCHER_PACK_FOLDER}`)
  })
})
