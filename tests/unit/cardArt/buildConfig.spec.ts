import { describe, it, expect } from "vitest"
import { CARD_ICON_KEYS } from "../../../src/assets/cardIcons/layout.ts"
import {
  CARD_ICON_BUDGET_BYTES,
  CARD_ICON_OUTPUT_DIR,
  CARD_ICON_SOURCES,
  checkCardIconInputs,
} from "../../../scripts/card-art/config.ts"

// Feature 030 (T003): the card icon sources and the pure input check of the build. No file is
// read; `exists` is injected. The default test environment is used because tests/setup.ts needs a
// window.

const sourceOf = (key: string): string | undefined => {
  const source = CARD_ICON_SOURCES.find((candidate) => candidate.key === key)
  return source ? `${source.packFolder}/${source.file}` : undefined
}

describe("CARD_ICON_SOURCES", () => {
  it("lists exactly 27 sources whose keys equal CARD_ICON_KEYS in order", () => {
    expect(CARD_ICON_SOURCES).toHaveLength(27)
    expect(CARD_ICON_SOURCES.map((source) => source.key)).toEqual([...CARD_ICON_KEYS])
  })

  it("uses the pack folder and file of the spec's Card icons table", () => {
    const skills = "craftpix-net-213946-100-rpg-skill-icons"
    const gameSkills = "craftpix-net-550412-100-skill-game-icons"
    const buffs = "craftpix-net-844646-rpg-buff-skill-icons"
    expect(sourceOf("twin_fang")).toBe(`${skills}/PNG/skill 68.png`)
    expect(sourceOf("fireball")).toBe(`${gameSkills}/PNG/skill 75.png`)
    expect(sourceOf("shuriken")).toBe(`${skills}/PNG/skill 57.png`)
    expect(sourceOf("toxic_pool")).toBe("craftpix-net-473782-50-rpg-debuff-skill-icons/PNG/32.png")
    expect(sourceOf("wind_boomerang")).toBe(`${skills}/PNG/skill 75.png`)
    expect(sourceOf("golden_ward")).toBe("craftpix-net-390906-rpg-priest-skill-icons/PNG/13.png")
    expect(sourceOf("twin_fang_mega")).toBe(`${skills}/PNG/skill 39.png`)
    expect(sourceOf("fireball_mega")).toBe(`${skills}/PNG/skill 17.png`)
    expect(sourceOf("shuriken_mega")).toBe(`${skills}/PNG/skill 38.png`)
    expect(sourceOf("toxic_pool_mega")).toBe(`${skills}/PNG/skill 63.png`)
    expect(sourceOf("wind_boomerang_mega")).toBe(`${skills}/PNG/skill 8.png`)
    expect(sourceOf("golden_ward_mega")).toBe(`${buffs}/PNG/21.png`)
    expect(sourceOf("might")).toBe(`${gameSkills}/PNG/skill 64.png`)
    expect(sourceOf("haste")).toBe(`${skills}/PNG/skill 7.png`)
    expect(sourceOf("swift_feet")).toBe(`${buffs}/PNG/27.png`)
    expect(sourceOf("vitality")).toBe(`${buffs}/PNG/8.png`)
    expect(sourceOf("critical_eye")).toBe(`${gameSkills}/PNG/skill 86.png`)
    expect(sourceOf("deadly_strikes")).toBe(`${buffs}/PNG/2.png`)
    expect(sourceOf("focus")).toBe(`${buffs}/PNG/15.png`)
    expect(sourceOf("fallback_heal")).toBe(`${skills}/PNG/skill 30.png`)
    expect(sourceOf("fallback_gold")).toBe(
      "craftpix-net-606038-100-rpg-game-icons/PNG/background/4.png"
    )
    // Feature 040 (T013): the basic-attack icons, all unused elsewhere on the sheet
    expect(sourceOf("cleave")).toBe(`${gameSkills}/PNG/skill 11.png`)
    expect(sourceOf("multishot")).toBe(`${gameSkills}/PNG/skill 43.png`)
    expect(sourceOf("chain_lightning")).toBe(`${gameSkills}/PNG/skill 6.png`)
    expect(sourceOf("cleave_mega")).toBe(`${skills}/PNG/skill 14.png`)
    expect(sourceOf("multishot_mega")).toBe(`${gameSkills}/PNG/skill 82.png`)
    expect(sourceOf("chain_lightning_mega")).toBe(`${skills}/PNG/skill 12.png`)
  })

  it("writes only under src/assets/cardIcons with a 131,072 byte budget", () => {
    expect(CARD_ICON_OUTPUT_DIR).toBe("src/assets/cardIcons")
    expect(CARD_ICON_BUDGET_BYTES).toBe(131_072)
  })
})

describe("checkCardIconInputs", () => {
  const everything = (): boolean => true

  it("returns the packs dir from EFFECT_PACKS_DIR and one path per key", () => {
    const check = checkCardIconInputs({ EFFECT_PACKS_DIR: "/packs", HOME: "/home/x" }, everything)
    expect(check.ok).toBe(true)
    if (!check.ok) return
    expect(check.packsDir).toBe("/packs")
    expect(check.paths.fireball_mega).toBe(
      "/packs/craftpix-net-213946-100-rpg-skill-icons/PNG/skill 17.png"
    )
    expect(Object.keys(check.paths)).toHaveLength(27)
  })

  it("falls back to $HOME/Downloads", () => {
    const check = checkCardIconInputs({ HOME: "/home/x" }, everything)
    expect(check.ok).toBe(true)
    if (check.ok) expect(check.packsDir).toBe("/home/x/Downloads")
  })

  it("fails naming EFFECT_PACKS_DIR when neither is set", () => {
    const check = checkCardIconInputs({}, everything)
    expect(check.ok).toBe(false)
    if (!check.ok) expect(check.error).toContain("EFFECT_PACKS_DIR")
  })

  it("names a missing pack folder once", () => {
    const missing = "/packs/craftpix-net-213946-100-rpg-skill-icons"
    const check = checkCardIconInputs(
      { EFFECT_PACKS_DIR: "/packs" },
      (path) => !path.startsWith(missing)
    )
    expect(check.ok).toBe(false)
    if (check.ok) return
    expect(check.error.split("\n").filter((line) => line.includes(missing))).toEqual([
      `Missing pack folder: ${missing}`,
    ])
  })

  it("names a missing file", () => {
    const gone = "/packs/craftpix-net-844646-rpg-buff-skill-icons/PNG/15.png"
    const check = checkCardIconInputs({ EFFECT_PACKS_DIR: "/packs" }, (path) => path !== gone)
    expect(check.ok).toBe(false)
    if (!check.ok) expect(check.error).toBe(`Missing icon file: ${gone}`)
  })
})
