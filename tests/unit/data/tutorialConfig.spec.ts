import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  GUIDE_NAME,
  GUIDE_SPRITE,
  TUTORIAL_LABELS,
  TUTORIAL_LETTERS_PER_SECOND,
  TUTORIAL_MAX_LINE_LENGTH,
  TUTORIAL_SCRIPT,
} from "@/data/tutorial.config"
import type { TutorialLine, TutorialPhase, TutorialTab, TutorialTarget } from "@/types/tutorial"

// Feature 044 T001 (data-model section 3, FR-017, FR-018, FR-027, SC-001): the real tutorial script.

type ScriptPhase = Exclude<TutorialPhase, "none">
// Revision 1, FR-054 / FR-058 / FR-060: the side tours join the script.
const PHASES: readonly ScriptPhase[] = [
  "tour",
  "startBattle",
  "closing",
  "skillsTour",
  "blacksmithTour",
]
const FIRST_TUTORIAL_PHASES: readonly ScriptPhase[] = ["tour", "startBattle", "closing"]

// Where each target lives (data-model 3a): null is the shell, shown on every tab. Test-only.
const TARGET_TAB: Record<TutorialTarget, TutorialTab | null> = {
  currencies: null,
  tabs: null,
  tabCharacter: null,
  tabSkills: null,
  tabBlacksmith: null,
  heroes: "battle",
  stage: "battle",
  start: "battle",
  characterSlots: "character",
  characterPower: "character",
  characterStats: "character",
  characterInventory: "character",
  skillsPoints: "skills",
  skillsTree: "skills",
  blacksmithModes: "blacksmith",
  blacksmithInventory: "blacksmith",
  blacksmithAnvil: "blacksmith",
}
const TAB_BUTTON_TAB: Partial<Record<TutorialTarget, TutorialTab>> = {
  tabCharacter: "character",
  tabSkills: "skills",
  tabBlacksmith: "blacksmith",
}
const allLines: readonly TutorialLine[] = PHASES.flatMap((phase) => TUTORIAL_SCRIPT[phase])

describe("tutorial config values", () => {
  it("has the guide name, speed, length limit and labels", () => {
    expect(GUIDE_NAME).toBe("Pip")
    expect(TUTORIAL_LETTERS_PER_SECOND).toBe(40)
    expect(TUTORIAL_MAX_LINE_LENGTH).toBe(140)
    expect(TUTORIAL_LABELS).toEqual({
      skip: "Skip",
      ready: "Ready!",
      skipQuestion: "Skip the tutorial?",
      skipYes: "Yes",
      skipNo: "No",
      replay: "Replay tutorial",
      continueHint: "Tap to continue",
    })
  })
})

describe("tutorial script", () => {
  // Revision 1, FR-054 / FR-058 / FR-060: the side tours join the script.
  // Revision 1, FR-053: the closing ends with the Character tour.
  it("has 21 lines with the data-model ids in order", () => {
    expect(TUTORIAL_SCRIPT.tour.map((line) => line.id)).toEqual([
      "welcome-1",
      "welcome-2",
      "welcome-3",
      "currencies-1",
      "heroes-1",
      "heroes-2",
      "heroes-3",
      "heroes-pick",
      "stage-1",
      "stage-2",
      "stage-3",
      "tabs-1",
    ])
    expect(TUTORIAL_SCRIPT.startBattle.map((line) => line.id)).toEqual(["start-1"])
    expect(TUTORIAL_SCRIPT.closing.map((line) => line.id)).toEqual([
      "closing-1",
      "closing-tab",
      "character-1",
      "character-2",
      "character-3",
      "character-4",
      "character-5",
      "character-6",
    ])
    expect(FIRST_TUTORIAL_PHASES.flatMap((phase) => TUTORIAL_SCRIPT[phase])).toHaveLength(21)
  })

  it("has unique ids", () => {
    const ids = allLines.map((line) => line.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("has non-empty texts within the length limit", () => {
    for (const line of allLines) {
      expect(line.text.length).toBeGreaterThan(0)
      expect(line.text.length).toBeLessThanOrEqual(TUTORIAL_MAX_LINE_LENGTH)
    }
  })

  it("makes button and start lines interactive with a target, and tap lines not interactive", () => {
    for (const line of allLines) {
      // Revision 1: tab lines join button and start lines.
      if (line.wait === "button" || line.wait === "start" || line.wait === "tab") {
        expect(line.interactive).toBe(true)
        expect(line.target).not.toBeNull()
      } else {
        expect(line.interactive).toBe(false)
      }
    }
  })

  it("has exactly one startBattle line, lighting start and waiting for start", () => {
    expect(TUTORIAL_SCRIPT.startBattle).toHaveLength(1)
    expect(TUTORIAL_SCRIPT.startBattle[0].target).toBe("start")
    expect(TUTORIAL_SCRIPT.startBattle[0].wait).toBe("start")
  })

  it("has non-empty tour and closing, neither ending on a start line", () => {
    for (const phase of ["tour", "closing"] as const) {
      const lines = TUTORIAL_SCRIPT[phase]
      expect(lines.length).toBeGreaterThan(0)
      expect(lines[lines.length - 1].wait).not.toBe("start")
    }
  })

  it("never repeats a text on two consecutive lines of a phase", () => {
    for (const phase of PHASES) {
      const lines = TUTORIAL_SCRIPT[phase]
      for (let index = 1; index < lines.length; index++) {
        expect(lines[index].text).not.toBe(lines[index - 1].text)
      }
    }
  })

  it("lights the tour's targets in order: none, currencies, heroes, stage, tabs (FR-017)", () => {
    const targets: (string | null)[] = []
    for (const line of TUTORIAL_SCRIPT.tour) {
      if (targets[targets.length - 1] !== line.target) targets.push(line.target)
    }
    expect(targets).toEqual([null, "currencies", "heroes", "stage", "tabs"])
  })

  // Revision 1, FR-053: the closing ends with the Character tour.
  it("has at most 3 welcome lines, and a closing that ends with the Character tour (FR-018, FR-053)", () => {
    expect(
      TUTORIAL_SCRIPT.tour.filter((line) => line.id.startsWith("welcome-")).length
    ).toBeLessThanOrEqual(3)
    // data-model 3a: "Welcome back" without a target, then the Character tab line, then the
    // Character lines in FR-055's order; only the tab line is interactive.
    const [welcomeBack, tabLine, ...characterLines] = TUTORIAL_SCRIPT.closing
    expect(welcomeBack.target).toBeNull()
    expect(welcomeBack.wait).toBe("tap")
    expect(tabLine.wait).toBe("tab")
    expect(tabLine.target).toBe("tabCharacter")
    expect(tabLine.opensTab).toBe("character")
    expect(characterLines.map((line) => line.target)).toEqual([
      "characterSlots",
      "characterPower",
      "characterStats",
      "characterInventory",
      "characterSlots",
      null,
    ])
    for (const line of characterLines) expect(line.tab).toBe("character")
    expect(TUTORIAL_SCRIPT.closing.filter((line) => line.interactive)).toEqual([tabLine])
  })

  it("lets the tour and start lines be read in 45 seconds and tapped in 30 taps (SC-001)", () => {
    const lines = [...TUTORIAL_SCRIPT.tour, ...TUTORIAL_SCRIPT.startBattle]
    const letters = lines.reduce((sum, line) => sum + line.text.length, 0)
    expect(letters / TUTORIAL_LETTERS_PER_SECOND).toBeLessThanOrEqual(45)
    // Revision 1: lines gain `tab` / `opensTab`
    const tapsPerLine = { tap: 2, button: 2, start: 1, tab: 1 } as const
    const taps = lines.reduce((sum, line) => sum + tapsPerLine[line.wait], 0)
    expect(taps).toBeLessThanOrEqual(30)
  })

  it("sets target, wait and interactive as in the data-model table", () => {
    const byId = new Map(allLines.map((line) => [line.id, line]))
    const expectLine = (id: string, target: string | null, wait: string, interactive: boolean) => {
      const line = byId.get(id)
      expect(line?.target).toBe(target)
      expect(line?.wait).toBe(wait)
      expect(line?.interactive).toBe(interactive)
    }
    for (const id of ["welcome-1", "welcome-2", "welcome-3"]) expectLine(id, null, "tap", false)
    expectLine("currencies-1", "currencies", "tap", false)
    for (const id of ["heroes-1", "heroes-2", "heroes-3"]) expectLine(id, "heroes", "tap", false)
    expectLine("heroes-pick", "heroes", "button", true)
    for (const id of ["stage-1", "stage-2", "stage-3"]) expectLine(id, "stage", "tap", false)
    expectLine("tabs-1", "tabs", "tap", false)
    expectLine("start-1", "start", "start", true)
    // Revision 1, FR-053: the closing ends with the Character tour.
    expectLine("closing-1", null, "tap", false)
    expectLine("closing-tab", "tabCharacter", "tab", true)
    expectLine("character-1", "characterSlots", "tap", false)
    expectLine("character-2", "characterPower", "tap", false)
    expectLine("character-3", "characterStats", "tap", false)
    expectLine("character-4", "characterInventory", "tap", false)
    expectLine("character-5", "characterSlots", "tap", false)
    expectLine("character-6", null, "tap", false)
  })
})

// Revision 1 (FR-057 to FR-061, FR-064; data-model 3a): tabs, side tours, validity.
describe("Revision 1: lines gain `tab` / `opensTab`", () => {
  it("gives every line a tab and an opensTab field", () => {
    for (const line of allLines) {
      expect(line).toHaveProperty("tab")
      expect(line).toHaveProperty("opensTab")
    }
  })

  it("puts every first-tutorial line on the Battle tab with no opensTab (slice 1)", () => {
    for (const phase of ["tour", "startBattle"] as const) {
      for (const line of TUTORIAL_SCRIPT[phase]) {
        expect(line.tab).toBe("battle")
        expect(line.opensTab).toBeNull()
      }
    }
    expect(TUTORIAL_SCRIPT.closing[0].tab).toBe("battle")
    expect(TUTORIAL_SCRIPT.closing[0].opensTab).toBeNull()
  })

  it("has the two side tours", () => {
    expect(TUTORIAL_SCRIPT.skillsTour.length).toBeGreaterThan(0)
    expect(TUTORIAL_SCRIPT.blacksmithTour.length).toBeGreaterThan(0)
  })

  it("has a TARGET_TAB entry for every target in use", () => {
    for (const line of allLines) {
      if (line.target !== null) expect(line.target in TARGET_TAB).toBe(true)
    }
  })
})

describe("Revision 1: script validity (data-model 3a)", () => {
  it("makes every tab line interactive, on a tab button, opening that button's tab", () => {
    for (const phase of PHASES) {
      const lines = TUTORIAL_SCRIPT[phase]
      lines.forEach((line, index) => {
        if (line.wait !== "tab") return
        expect(line.interactive).toBe(true)
        expect(line.target).not.toBeNull()
        expect(line.tab).toBeNull()
        expect(line.opensTab).toBe(TAB_BUTTON_TAB[line.target as TutorialTarget])
        expect(line.opensTab).not.toBeNull()
        expect(index).toBeLessThan(lines.length - 1)
        expect(lines[index + 1].tab).toBe(line.opensTab)
      })
    }
  })

  it("gives every other line a tab and no opensTab", () => {
    for (const line of allLines) {
      if (line.wait === "tab") continue
      expect(line.tab).not.toBeNull()
      expect(line.opensTab).toBeNull()
    }
  })

  it("puts every target on its line's tab", () => {
    for (const line of allLines) {
      if (line.target === null || line.tab === null) continue
      const targetTab = TARGET_TAB[line.target]
      expect(targetTab === null || targetTab === line.tab).toBe(true)
    }
  })

  it("starts each side tour with its tab line and has no other interactive line", () => {
    const expected = { skillsTour: "skills", blacksmithTour: "blacksmith" } as const
    for (const phase of ["skillsTour", "blacksmithTour"] as const) {
      const lines = TUTORIAL_SCRIPT[phase]
      expect(lines[0].wait).toBe("tab")
      expect(lines[0].opensTab).toBe(expected[phase])
      expect(lines.filter((line) => line.interactive)).toHaveLength(1)
      // The second line stands alone: a tour opens on it when the tab line is dropped (FR-062).
      expect(lines[1].target).not.toBeNull()
      expect(lines[lines.length - 1].target).toBeNull()
    }
  })

  it("lights the Skills tour's targets in FR-058's order", () => {
    expect(TUTORIAL_SCRIPT.skillsTour.map((line) => line.target)).toEqual([
      "tabSkills",
      "skillsPoints",
      "skillsTree",
      "skillsTree",
      "skillsTree",
      null,
    ])
    expect(TUTORIAL_SCRIPT.skillsTour.map((line) => line.id)).toEqual([
      "skills-tab",
      "skills-1",
      "skills-2",
      "skills-3",
      "skills-4",
      "skills-5",
    ])
  })

  it("lights the Blacksmith tour's targets in FR-060's order", () => {
    expect(TUTORIAL_SCRIPT.blacksmithTour.map((line) => line.target)).toEqual([
      "tabBlacksmith",
      "blacksmithModes",
      "blacksmithInventory",
      "blacksmithAnvil",
      "blacksmithAnvil",
      "blacksmithModes",
      null,
    ])
    expect(TUTORIAL_SCRIPT.blacksmithTour.map((line) => line.id)).toEqual([
      "blacksmith-tab",
      "blacksmith-1",
      "blacksmith-2",
      "blacksmith-3",
      "blacksmith-4",
      "blacksmith-5",
      "blacksmith-6",
    ])
  })

  it("has the Revision 1 draft texts word for word", () => {
    expect(TUTORIAL_SCRIPT.skillsTour.map((line) => line.text)).toEqual([
      "You have a skill point to spend! Tap the Skills tab.",
      "Every level-up gives your hero one point. Your unspent points show here.",
      "Spend points on this tree. Every node makes your hero stronger in its own way.",
      "Tap a node to see what it does, then rank it up. Deeper nodes open as you go.",
      "The tree splits into paths. Picking one closes the others for good, so choose with care.",
      "Each hero has their own points and tree. Go spend that point!",
    ])
    expect(TUTORIAL_SCRIPT.blacksmithTour.map((line) => line.text)).toEqual([
      "Ooh, an upgrade material! Let's visit the Blacksmith. Tap the Blacksmith tab.",
      "The Blacksmith works in two modes: Upgrade and Enhance.",
      "Tap a piece of gear to put it on the anvil. Your scrolls and stones are under Materials.",
      "Upgrading costs gold and scrolls (and diamonds from +6) and raises the item's level, all the way to +15.",
      "The scroll's rank must match the item's rarity. From +4 an upgrade can fail, and from +8 a fail can cost a level.",
      "Enhance uses a stone to add 1 to 3 random bonus options. A Purity Stone wipes them so you can try again.",
      "Now go make your gear shine!",
    ])
  })

  it("has the closing's Revision 1 texts word for word (FR-053, FR-055)", () => {
    expect(TUTORIAL_SCRIPT.closing.map((line) => line.text)).toEqual([
      "Welcome back! That was a real fight.",
      "Let's see what you brought home. Tap the Character tab!",
      "These are your hero's gear slots. Whatever is worn here powers up your hero.",
      "ATK is how hard you hit. HP is how much damage you can take before you fall.",
      "Here are all your hero's stats. Gear, levels and skills all raise them.",
      "Everything you find in battle lands here. Tap an item, then Equip to wear it.",
      "To take something off, tap it in its slot and choose Unequip.",
      "That's all for now. Everything is open, so go win some battles!",
    ])
  })

  it("has unique ids across the whole script", () => {
    const ids = allLines.map((line) => line.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe("tutorial.config.ts source", () => {
  it("uses only `import type` (Cypress bundles it and has no @/ alias)", () => {
    const source = readFileSync(
      `${import.meta.dirname}/../../../src/data/tutorial.config.ts`,
      "utf8"
    )
    const imports = source.split("\n").filter((row) => /^\s*import\b/.test(row))
    expect(imports.length).toBeGreaterThan(0)
    for (const row of imports) expect(row.startsWith("import type")).toBe(true)
  })
})

// Feature 044 T026 (data-model 6, research R26, FR-052): the guide's sprite strip.
describe("guide sprite values", () => {
  it("describes the 18-frame strip and positive timings", () => {
    expect(GUIDE_SPRITE.frames).toBe(18)
    expect(GUIDE_SPRITE.frameWidth).toBe(240)
    expect(GUIDE_SPRITE.frameHeight).toBe(152)
    expect(GUIDE_SPRITE.loopMs).toBeGreaterThan(0)
  })
})
