import { describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import { OfferCard } from "@/components/game/levelUp/OfferCard"
import { pipPopDelayMs } from "@/components/game/levelUp/levelUpMotion"
import { cardFace } from "@/components/game/levelUp/cardFace"
import { cardIconSheetClass, cardIconStyle } from "@/components/game/levelUp/cardIcon"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { nextCardFor } from "@/data/skillOffers.rules"
import { toSkillCardId } from "@/types/ids"
import type { ActiveSkillId, PassiveSkillId, RunBuild, SkillCard } from "@/types/skills"

// Feature 030 (T007, FR-008 to FR-013, contracts/ui-test-hooks.md): one card's body. Faces are
// built with `cardFace` from real catalog cards.

const EMPTY_BUILD: RunBuild = { actives: [], passives: [], basicCardKey: null }

const cardAt = (cardKey: string, level: number): SkillCard => {
  const view = nextCardFor(level > 1 ? { [cardKey]: level - 1 } : {}, cardKey)
  const definition = getSkillDefinitionByKey(cardKey)
  if (!view || !definition) throw new Error(`unknown card ${cardKey}`)
  return {
    id: toSkillCardId(`${cardKey}-${level}`),
    cardKey,
    title: view.title,
    description: view.description,
    rarity: view.rarity,
    effect: { kind: "fallback", reward: "heal" },
    weight: 0,
    level: view.level ?? 1,
    maxLevel: view.level === null ? 1 : view.maxLevel,
    isMega: view.isMega,
    skillKind: view.kind,
  }
}

const buildWith = (activeKeys: string[], passiveKeys: string[]): RunBuild => ({
  actives: activeKeys.map((cardKey) => ({ cardKey: cardKey as ActiveSkillId, level: 1 })),
  passives: passiveKeys.map((cardKey) => ({ cardKey: cardKey as PassiveSkillId, level: 1 })),
  basicCardKey: null,
})

const mountCard = (
  cardKey: string,
  level: number,
  build: RunBuild = EMPTY_BUILD,
  props: Record<string, unknown> = {}
) =>
  mount(OfferCard, {
    props: {
      face: cardFace(cardAt(cardKey, level), build, "offer"),
      testId: `card-${cardKey}`,
      tappable: true,
      entryIndex: 0,
      picked: false,
      dropped: false,
      ...props,
    },
  })

describe("OfferCard body", () => {
  it("renders name, text, icon and 5 pips for Fireball 3 -> 4", () => {
    const wrapper = mountCard("fireball", 4)
    expect(wrapper.get('[data-testid="card-name"]').text()).toBe("Fireball")
    expect(wrapper.get('[data-testid="card-text"]').text()).toBe(cardAt("fireball", 4).description)
    expect(wrapper.attributes("data-look")).toBe("skill")

    const pips = wrapper.findAll('[data-testid="card-pip"]')
    expect(pips.map((pip) => pip.attributes("data-state"))).toEqual([
      "filled",
      "filled",
      "filled",
      "offered",
      "empty",
    ])
    expect(pips.map((pip) => pip.attributes("data-filled"))).toEqual([
      "true",
      "true",
      "true",
      "true",
      "false",
    ])
    expect(wrapper.find('[data-testid="card-new-tag"]').exists()).toBe(false)
  })

  it("draws the icon from the sheet with the cell style of its key", () => {
    // happy-dom drops the calc() background-position, so the cell offset is covered by cardIcon.spec
    const wrapper = mountCard("might", 2)
    const icon = wrapper.get('[data-testid="card-icon"]')
    expect(icon.classes()).toContain(cardIconSheetClass)
    const expected = cardIconStyle("might")
    const element = icon.element as HTMLElement
    expect(element.style.backgroundSize).toBe(expected.backgroundSize)
    expect(icon.attributes("data-icon-key")).toBe("might")
  })

  it("shows the New tag on a level 1 card", () => {
    const wrapper = mountCard("fireball", 1)
    expect(wrapper.get('[data-testid="card-new-tag"]').text()).toBe("New")
  })

  // feature 030 Revision 2 (T031, FR-008, FR-010): the name banner is the card's top element and the
  // New tag sits in the icon area (top-left of the frame), not above the name
  it("puts the New tag inside the icon area on a level 1 card", () => {
    const wrapper = mountCard("fireball", 1)
    const area = wrapper.get('[data-testid="card-icon-area"]')
    expect(area.find('[data-testid="card-new-tag"]').exists()).toBe(true)
    expect(area.find('[data-testid="card-icon"]').exists()).toBe(true)
  })

  it.each([
    ["a new skill", "fireball", 1],
    ["a levelled skill", "fireball", 3],
    ["a Mega", "twin_fang", 5],
  ])("makes the name plate the first element of the card (%s)", (_label, cardKey, level) => {
    const wrapper = mountCard(cardKey, level)
    const first = wrapper.element.firstElementChild
    expect(first).not.toBeNull()
    expect(first?.contains(wrapper.get('[data-testid="card-name"]').element)).toBe(true)
    expect(first).toBe(wrapper.get('[data-testid="card-name"]').element.parentElement)
  })

  it("shows the sub-line and the mega look on a Twin Fang 5 face", () => {
    const wrapper = mountCard("twin_fang", 5)
    expect(wrapper.get('[data-testid="card-name"]').text()).toBe("Blade Fury")
    expect(wrapper.get('[data-testid="card-subline"]').text()).toBe("Twin Fang evolves")
    expect(wrapper.attributes("data-look")).toBe("mega")
  })

  it("has no sub-line on a normal card", () => {
    expect(mountCard("fireball", 2).find('[data-testid="card-subline"]').exists()).toBe(false)
  })
})

describe("OfferCard pair socket", () => {
  it("shows an owned socket with the paired icon and an accessible name", () => {
    const wrapper = mountCard("fireball", 2, buildWith([], ["might"]))
    const socket = wrapper.get('[data-testid="card-pairs-with"]')
    expect(socket.attributes("role")).toBe("img")
    expect(socket.attributes("aria-label")).toBe("Pairs with Might")
    expect(socket.attributes("data-owned")).toBe("true")
    expect(socket.text()).toBe("")
    expect(socket.get("[data-icon-key]").attributes("data-icon-key")).toBe("might")
    const icon = socket.get(`.${cardIconSheetClass}`).element as HTMLElement
    expect(icon.style.backgroundSize).toBe(cardIconStyle("might").backgroundSize)
  })

  it("marks the socket not owned for a new Shuriken without Critical Eye", () => {
    const wrapper = mountCard("shuriken", 1)
    const socket = wrapper.get('[data-testid="card-pairs-with"]')
    expect(socket.attributes("data-owned")).toBe("false")
    expect(socket.attributes("aria-label")).toBe("Pairs with Critical Eye")
    expect(socket.get("[data-icon-key]").attributes("data-icon-key")).toBe("critical_eye")
  })

  it("shows two sockets on Haste, in different corners with their own accessible names", () => {
    const build: RunBuild = { actives: [], passives: [], basicCardKey: "multishot" }
    const sockets = mountCard("haste", 1, build).findAll('[data-testid="card-pairs-with"]')
    expect(sockets).toHaveLength(2)
    expect(sockets[0].attributes("aria-label")).toBe("Pairs with Wind Boomerang")
    expect(sockets[1].attributes("aria-label")).toBe("Pairs with Multishot")
    expect(sockets[0].classes()).not.toEqual(sockets[1].classes())
    expect(sockets[1].get("[data-icon-key]").attributes("data-icon-key")).toBe("multishot")
  })

  it("shows one socket on Haste when the run has no basic card", () => {
    expect(mountCard("haste", 1).findAll('[data-testid="card-pairs-with"]')).toHaveLength(1)
  })

  it("shows a basic card's Haste socket and no New tag", () => {
    const wrapper = mountCard("cleave", 2)
    expect(wrapper.get('[data-testid="card-pairs-with"]').attributes("aria-label")).toBe(
      "Pairs with Haste"
    )
    expect(wrapper.find('[data-testid="card-new-tag"]').exists()).toBe(false)
  })

  it("has no socket on Focus and on a fallback", () => {
    expect(mountCard("focus", 1).find('[data-testid="card-pairs-with"]').exists()).toBe(false)
    expect(mountCard("fallback_heal", 1).find('[data-testid="card-pairs-with"]').exists()).toBe(
      false
    )
  })
})

describe("OfferCard Mega needs line", () => {
  it("shows the lock line for Golden Ward 3 -> 4 without Vitality", () => {
    const wrapper = mountCard("golden_ward", 4)
    const line = wrapper.get('[data-testid="card-mega-needs"]')
    expect(line.text()).toBe("Mega needs Vitality")
    expect(line.find('[data-testid="card-lock-mark"]').exists()).toBe(true)
  })

  it("hides it when Vitality is owned", () => {
    const wrapper = mountCard("golden_ward", 4, buildWith([], ["vitality"]))
    expect(wrapper.find('[data-testid="card-mega-needs"]').exists()).toBe(false)
  })
})

describe("OfferCard modes", () => {
  it("is a button with the given test id that emits pick when tappable", async () => {
    const wrapper = mountCard("fireball", 2)
    expect(wrapper.element.tagName).toBe("BUTTON")
    expect(wrapper.attributes("type")).toBe("button")
    expect(wrapper.attributes("data-testid")).toBe("card-fireball")
    await wrapper.trigger("click")
    expect(wrapper.emitted("pick")).toHaveLength(1)
  })

  it("is a div that emits nothing in display (chest) mode", async () => {
    const wrapper = mountCard("fireball", 2, EMPTY_BUILD, { tappable: false })
    expect(wrapper.element.tagName).toBe("DIV")
    expect(wrapper.attributes("data-testid")).toBe("card-fireball")
    await wrapper.trigger("click")
    expect(wrapper.emitted("pick")).toBeUndefined()
  })

  it("sets data-pick for the picked and the dropped card only", () => {
    expect(mountCard("fireball", 2).attributes("data-pick")).toBeUndefined()
    expect(mountCard("fireball", 2, EMPTY_BUILD, { picked: true }).attributes("data-pick")).toBe(
      "picked"
    )
    expect(mountCard("fireball", 2, EMPTY_BUILD, { dropped: true }).attributes("data-pick")).toBe(
      "dropped"
    )
  })

  it("uses a different class for the picked and the dropped card (lift and drop styles)", () => {
    const idle = mountCard("fireball", 2).classes().join(" ")
    const picked = mountCard("fireball", 2, EMPTY_BUILD, { picked: true }).classes().join(" ")
    const dropped = mountCard("fireball", 2, EMPTY_BUILD, { dropped: true }).classes().join(" ")
    expect(new Set([idle, picked, dropped]).size).toBe(3)
  })
})

// Feature 030 T013 (FR-014, FR-015): the Mega look.
// Feature 030 T015 (FR-017): the gained pip's pop delay.
const generatedCss = (): string =>
  Array.from(document.head.querySelectorAll("style"))
    .map(
      (tag) =>
        (tag.textContent ?? "") +
        Array.from(tag.sheet?.cssRules ?? [])
          .map((rule) => rule.cssText)
          .join("")
    )
    .join("\n")

describe("OfferCard Mega look", () => {
  it("renders the mega icon, pips 1-4 filled and 5 offered, the sweep flag, no MEGA prefix", () => {
    const wrapper = mountCard("twin_fang", 5)
    expect(wrapper.get('[data-testid="card-icon"]').attributes("data-icon-key")).toBe(
      "twin_fang_mega"
    )
    expect(
      wrapper.findAll('[data-testid="card-pip"]').map((pip) => pip.attributes("data-state"))
    ).toEqual(["filled", "filled", "filled", "filled", "offered"])
    expect(wrapper.get('[data-testid="card-text"]').text()).not.toContain("MEGA Blade Fury:")
    expect(wrapper.attributes("data-sweep")).toBe("true")
  })

  it("has no data-sweep on a normal card", () => {
    expect(mountCard("fireball", 2).attributes("data-sweep")).toBeUndefined()
  })

  it("uses a different card class for the Mega look", () => {
    expect(mountCard("twin_fang", 5).classes().join(" ")).not.toBe(
      mountCard("fireball", 2).classes().join(" ")
    )
  })

  it("keeps the picked ring on a Mega card (feature 030: FR-020, specificity beats the Mega inset)", () => {
    mountCard("fireball", 5, EMPTY_BUILD, { picked: true })
    const css = generatedCss()
    // The picked rule is doubled ("&&") so it outranks the Mega card's own box-shadow
    expect(css).toMatch(/\.css-[\w-]+\.css-[\w-]+\s*\{[^}]*box-shadow:\s*0 0 0 0\.1875rem/)
  })

  it("adds the inner dark line to the picked ring only on a Mega card", () => {
    // The doubled-class rule of the card's own picked class (order-independent of other tests)
    const pickedShadow = (cardKey: string, level: number): string => {
      const classes = mountCard(cardKey, level, EMPTY_BUILD, { picked: true }).classes()
      const css = generatedCss()
      for (const className of classes) {
        const rule = css.match(
          new RegExp(`\\.${className}\\.${className}\\s*\\{[^}]*?box-shadow:([^;}]*)`)
        )
        if (rule) return rule[1]
      }
      throw new Error("no picked rule")
    }
    expect(pickedShadow("fireball", 2)).not.toContain("inset")
    expect(pickedShadow("fireball", 5)).toContain("inset")
  })
})

// Feature 030 T014 (FR-016, US4): the fallback look.
describe("OfferCard fallback look", () => {
  it.each(["fallback_heal", "fallback_gold"])("renders %s as a reward card", (cardKey) => {
    const wrapper = mountCard(cardKey, 1)
    expect(wrapper.attributes("data-look")).toBe("fallback")
    expect(wrapper.get('[data-testid="card-name"]').text()).toBe(
      getSkillDefinitionByKey(cardKey)?.title
    )
    expect(wrapper.get('[data-testid="card-icon"]').attributes("data-icon-key")).toBe(cardKey)
    expect(wrapper.get('[data-testid="card-text"]').text()).not.toBe("")
    expect(wrapper.get('[data-testid="card-reward-footer"]').text()).toBe("Reward")
    expect(wrapper.findAll('[data-testid="card-pip"]')).toHaveLength(0)
    expect(wrapper.find('[data-testid="card-new-tag"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="card-pairs-with"]').exists()).toBe(false)
    expect(wrapper.attributes("data-sweep")).toBeUndefined()
  })

  it("shows no reward footer on a skill card", () => {
    expect(mountCard("fireball", 2).find('[data-testid="card-reward-footer"]').exists()).toBe(false)
  })

  it("uses a different name plate class for the fallback look (stone plate)", () => {
    const plateClass = (cardKey: string, level: number) =>
      mountCard(cardKey, level).get('[data-testid="card-name"]').element.parentElement?.className
    expect(plateClass("fallback_heal", 1)).not.toBe(plateClass("fireball", 2))
  })
})

describe("OfferCard chest pip pop", () => {
  const chestCard = (entryIndex: number) =>
    mount(OfferCard, {
      props: {
        face: cardFace(cardAt("fireball", 4), EMPTY_BUILD, "chest"),
        testId: "chest-card",
        tappable: false,
        entryIndex,
      },
    })

  it("marks the gained pip with data-pop-index = the card index, and no offered pip", () => {
    for (const index of [0, 1, 2]) {
      const pips = chestCard(index).findAll('[data-testid="card-pip"]')
      const gained = pips.filter((pip) => pip.attributes("data-state") === "gained")
      expect(gained).toHaveLength(1)
      expect(gained[0].attributes("data-pop-index")).toBe(String(index))
      expect(pips.filter((pip) => pip.attributes("data-state") === "offered")).toHaveLength(0)
      expect(
        pips
          .filter((pip) => pip.attributes("data-state") !== "gained")
          .every((pip) => pip.attributes("data-pop-index") === undefined)
      ).toBe(true)
    }
  })

  it("uses a different pip class per entry index (pop delay)", () => {
    const gainedClass = (index: number) =>
      chestCard(index).findAll('[data-state="gained"]')[0].classes().join(" ")
    expect(new Set([gainedClass(0), gainedClass(1), gainedClass(2)]).size).toBe(3)
  })

  it("writes each pip's pop delay into the generated CSS", () => {
    for (const index of [0, 1, 2]) chestCard(index)
    const css = generatedCss()
    for (const index of [0, 1, 2]) expect(css).toContain(`${pipPopDelayMs(index)}ms`)
  })
})
