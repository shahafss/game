import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  TOUR_DONE_EVENTS,
  TUTORIAL_STEPS,
  TUTORIAL_TOURS,
  applyTutorialEvent,
  applyTutorialToursEvent,
  dueTutorialTour,
  hasUnspentPassivePoint,
  hasUpgradeMaterial,
  isTutorialEvent,
  isTutorialStep,
  isTutorialTour,
  laterTutorialStep,
  mergeToursDone,
  toursDoneFromDto,
  tutorialPhase,
  tutorialPhaseWithTour,
  tutorialStepAfterRunStart,
  visibleLetterCount,
} from "@/data/tutorial.rules"
import { MATERIAL_IDS } from "@/data/materials.config"
import type { TutorialEvent, TutorialStep, TutorialTour } from "@/types/tutorial"

// Feature 044 T001 (data-model section 1, contracts/server-api.md S5): the pure tutorial rules.

const EVENTS: readonly TutorialEvent[] = [
  "tourDone",
  "finish",
  "restart",
  "skillsTourDone",
  "blacksmithTourDone",
]

describe("TUTORIAL_STEPS", () => {
  it("lists the four steps in order and is frozen", () => {
    expect(TUTORIAL_STEPS).toEqual(["notStarted", "tourDone", "battleStarted", "finished"])
    expect(Object.isFrozen(TUTORIAL_STEPS)).toBe(true)
  })
})

describe("isTutorialStep / isTutorialEvent", () => {
  it("accept only the exact strings", () => {
    for (const step of TUTORIAL_STEPS) expect(isTutorialStep(step)).toBe(true)
    for (const event of EVENTS) expect(isTutorialEvent(event)).toBe(true)
    for (const bad of [
      "nope",
      "",
      "Finished",
      "NOTSTARTED",
      null,
      undefined,
      3,
      {},
      ["finished"],
    ]) {
      expect(isTutorialStep(bad)).toBe(false)
    }
    for (const bad of ["nope", "", "Finish", "battleStarted", null, undefined, 3, {}]) {
      expect(isTutorialEvent(bad)).toBe(false)
    }
  })
})

describe("applyTutorialEvent", () => {
  const expected: Record<TutorialEvent, Record<TutorialStep, TutorialStep>> = {
    tourDone: {
      notStarted: "tourDone",
      tourDone: "tourDone",
      battleStarted: "battleStarted",
      finished: "finished",
    },
    finish: {
      notStarted: "finished",
      tourDone: "finished",
      battleStarted: "finished",
      finished: "finished",
    },
    restart: {
      notStarted: "notStarted",
      tourDone: "notStarted",
      battleStarted: "notStarted",
      finished: "notStarted",
    },
    // Revision 1: the two tour events leave every step unchanged.
    skillsTourDone: {
      notStarted: "notStarted",
      tourDone: "tourDone",
      battleStarted: "battleStarted",
      finished: "finished",
    },
    blacksmithTourDone: {
      notStarted: "notStarted",
      tourDone: "tourDone",
      battleStarted: "battleStarted",
      finished: "finished",
    },
  }

  for (const event of EVENTS) {
    for (const step of TUTORIAL_STEPS) {
      it(`${event} at ${step} gives ${expected[event][step]}`, () => {
        expect(applyTutorialEvent(step, event)).toBe(expected[event][step])
      })
    }
  }
})

describe("tutorialStepAfterRunStart", () => {
  it("turns tourDone into battleStarted and leaves every other step", () => {
    expect(tutorialStepAfterRunStart("tourDone")).toBe("battleStarted")
    expect(tutorialStepAfterRunStart("notStarted")).toBe("notStarted")
    expect(tutorialStepAfterRunStart("battleStarted")).toBe("battleStarted")
    expect(tutorialStepAfterRunStart("finished")).toBe("finished")
  })
})

describe("laterTutorialStep", () => {
  it("returns the later step for every pair", () => {
    TUTORIAL_STEPS.forEach((first, firstIndex) => {
      TUTORIAL_STEPS.forEach((second, secondIndex) => {
        const expectedStep = firstIndex >= secondIndex ? first : second
        expect(laterTutorialStep(first, second)).toBe(expectedStep)
      })
    })
  })

  it("returns the first step when the second is null", () => {
    for (const step of TUTORIAL_STEPS) expect(laterTutorialStep(step, null)).toBe(step)
  })
})

describe("tutorialPhase", () => {
  it("maps every step and run flag", () => {
    expect(tutorialPhase("finished", false)).toBe("none")
    expect(tutorialPhase("finished", true)).toBe("none")
    expect(tutorialPhase("notStarted", true)).toBe("none")
    expect(tutorialPhase("tourDone", true)).toBe("none")
    expect(tutorialPhase("battleStarted", true)).toBe("none")
    expect(tutorialPhase("notStarted", false)).toBe("tour")
    expect(tutorialPhase("tourDone", false)).toBe("startBattle")
    expect(tutorialPhase("battleStarted", false)).toBe("closing")
  })
})

describe("visibleLetterCount", () => {
  it("counts whole letters within 0..length", () => {
    expect(visibleLetterCount(0, 40, 10)).toBe(0)
    expect(visibleLetterCount(25, 40, 10)).toBe(1)
    expect(visibleLetterCount(249, 40, 10)).toBe(9)
    expect(visibleLetterCount(250, 40, 10)).toBe(10)
    expect(visibleLetterCount(99999, 40, 10)).toBe(10)
  })

  it("gives 0 for a negative or non-finite elapsed time", () => {
    expect(visibleLetterCount(-5, 40, 10)).toBe(0)
    expect(visibleLetterCount(Number.NaN, 40, 10)).toBe(0)
    expect(visibleLetterCount(Number.POSITIVE_INFINITY, 40, 10)).toBe(0)
  })
})

// Revision 1 (FR-057 to FR-061, contracts/server-api.md S5a): the side tours.
describe("TUTORIAL_TOURS / isTutorialTour / TOUR_DONE_EVENTS", () => {
  it("lists the tours Skills first, frozen", () => {
    expect(TUTORIAL_TOURS).toEqual(["skills", "blacksmith"])
    expect(Object.isFrozen(TUTORIAL_TOURS)).toBe(true)
  })

  it("accepts only the exact strings", () => {
    expect(isTutorialTour("skills")).toBe(true)
    expect(isTutorialTour("blacksmith")).toBe(true)
    for (const bad of ["Skills", "shop", "", null, undefined, 3, {}, ["skills"]]) {
      expect(isTutorialTour(bad)).toBe(false)
    }
  })

  it("accepts the two tour events as tutorial events", () => {
    expect(isTutorialEvent("skillsTourDone")).toBe(true)
    expect(isTutorialEvent("blacksmithTourDone")).toBe(true)
    expect(isTutorialEvent("shopTourDone")).toBe(false)
  })

  it("maps each tour to its event", () => {
    expect(TOUR_DONE_EVENTS).toEqual({
      skills: "skillsTourDone",
      blacksmith: "blacksmithTourDone",
    })
  })
})

describe("applyTutorialToursEvent", () => {
  it("restart empties the list", () => {
    expect(applyTutorialToursEvent(["skills", "blacksmith"], "restart")).toEqual([])
  })

  it("adds a tour in TUTORIAL_TOURS order", () => {
    expect(applyTutorialToursEvent([], "skillsTourDone")).toEqual(["skills"])
    expect(applyTutorialToursEvent(["blacksmith"], "skillsTourDone")).toEqual([
      "skills",
      "blacksmith",
    ])
    expect(applyTutorialToursEvent(["skills"], "blacksmithTourDone")).toEqual([
      "skills",
      "blacksmith",
    ])
  })

  it("gives no duplicate for a repeated tour event", () => {
    expect(applyTutorialToursEvent(["skills"], "skillsTourDone")).toEqual(["skills"])
  })

  it("returns an equal list for tourDone and finish", () => {
    expect(applyTutorialToursEvent(["skills"], "tourDone")).toEqual(["skills"])
    expect(applyTutorialToursEvent(["blacksmith"], "finish")).toEqual(["blacksmith"])
    expect(applyTutorialToursEvent([], "finish")).toEqual([])
  })
})

describe("toursDoneFromDto", () => {
  it("treats a missing or malformed value as every tour done", () => {
    for (const bad of [undefined, null, "skills", {}]) {
      expect(toursDoneFromDto(bad)).toEqual(["skills", "blacksmith"])
    }
  })

  it("reads an array: empty stays empty, unknown dropped, once each, in order", () => {
    expect(toursDoneFromDto([])).toEqual([])
    expect(toursDoneFromDto(["blacksmith", "skills", "skills", "bogus", 3])).toEqual([
      "skills",
      "blacksmith",
    ])
  })
})

describe("mergeToursDone", () => {
  it("gives the union in TUTORIAL_TOURS order", () => {
    expect(mergeToursDone(["blacksmith"], ["skills"])).toEqual(["skills", "blacksmith"])
    expect(mergeToursDone([], [])).toEqual([])
    expect(mergeToursDone(["skills"], ["skills"])).toEqual(["skills"])
  })
})

describe("hasUpgradeMaterial", () => {
  it("is false for no materials and for all at 0", () => {
    expect(hasUpgradeMaterial({})).toBe(false)
    const zeros = Object.fromEntries(MATERIAL_IDS.map((id) => [id, 0]))
    expect(MATERIAL_IDS).toHaveLength(6)
    expect(hasUpgradeMaterial(zeros)).toBe(false)
  })

  it.each(MATERIAL_IDS)("is true when %s is 1", (id) => {
    expect(hasUpgradeMaterial({ [id]: 1 })).toBe(true)
  })
})

describe("hasUnspentPassivePoint", () => {
  it("counts only the selected hero's points", () => {
    expect(hasUnspentPassivePoint({}, "warrior")).toBe(false)
    expect(hasUnspentPassivePoint({ warrior: { passivePoints: 0 } }, "warrior")).toBe(false)
    expect(hasUnspentPassivePoint({ warrior: { passivePoints: 1 } }, "warrior")).toBe(true)
    expect(
      hasUnspentPassivePoint(
        { warrior: { passivePoints: 0 }, mage: { passivePoints: 3 } },
        "warrior"
      )
    ).toBe(false)
    expect(hasUnspentPassivePoint({ mage: { passivePoints: 3 } }, "warrior")).toBe(false)
  })
})

describe("dueTutorialTour", () => {
  const doneLists: TutorialTour[][] = [[], ["skills"], ["blacksmith"], ["skills", "blacksmith"]]
  for (const done of doneLists) {
    for (const point of [false, true]) {
      for (const material of [false, true]) {
        const skillsDue = point && !done.includes("skills")
        const blacksmithDue = material && !done.includes("blacksmith")
        const expected = skillsDue ? "skills" : blacksmithDue ? "blacksmith" : null
        it(`done [${done.join(",")}], point ${point}, material ${material} gives ${expected}`, () => {
          expect(dueTutorialTour(done, point, material)).toBe(expected)
        })
      }
    }
  }
})

describe("tutorialPhaseWithTour", () => {
  const tours: (TutorialTour | null)[] = ["skills", "blacksmith", null]

  it("equals tutorialPhase before the tutorial is finished, whatever the visit tour", () => {
    for (const step of ["notStarted", "tourDone", "battleStarted"] as const) {
      for (const run of [false, true]) {
        for (const tour of tours) {
          expect(tutorialPhaseWithTour(step, run, tour)).toBe(tutorialPhase(step, run))
        }
      }
    }
  })

  it("gives the tour phase when finished without a run, none otherwise", () => {
    expect(tutorialPhaseWithTour("finished", false, "skills")).toBe("skillsTour")
    expect(tutorialPhaseWithTour("finished", false, "blacksmith")).toBe("blacksmithTour")
    expect(tutorialPhaseWithTour("finished", false, null)).toBe("none")
    expect(tutorialPhaseWithTour("finished", true, "skills")).toBe("none")
    expect(tutorialPhaseWithTour("finished", true, "blacksmith")).toBe("none")
  })
})

describe("module shape", () => {
  it.each(["tutorial.rules.ts", "tutorial.config.ts", "../types/tutorial.ts"])(
    "%s imports only @/types and @/data",
    (file) => {
      const source = readFileSync(`${import.meta.dirname}/../../../src/data/${file}`, "utf8")
      const specifiers = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1])
      for (const specifier of specifiers) {
        expect(specifier.startsWith("@/types") || specifier.startsWith("@/data")).toBe(true)
      }
    }
  )
})
