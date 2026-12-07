import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { LevelUpModal, LEVEL_UP_FLASH_MS, cardRowStyle } from "@/components/game/LevelUpModal"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { toSkillCardId } from "@/types/ids"
import type { SkillCard } from "@/types/skills"
import { CHEST_EXIT_MS, PICK_ANIM_MS } from "@/components/game/levelUp/levelUpMotion"
import { warmCardIconSheet } from "@/components/game/levelUp/cardIcon"
import { useRunSession } from "@/composables/useRunSession"
import type { BridgeEventMap } from "@/types/events"

// Feature 030 (T009): the sheet warm-up is observed; the real icon helpers stay.
vi.mock("@/components/game/levelUp/cardIcon", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  warmCardIconSheet: vi.fn(),
}))

// Feature 015 T028 (FR-030): the cards appear after a short entrance delay, so the XP bar flash
// is seen first and a stray tap cannot pick a card.

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.useRealTimers()
})

const offerCards = async () => {
  // Feature 028 (T014): the cards come from the reworked catalog; the modal only reads keys,
  // titles and the kind (its look changes in T025).
  const cards: SkillCard[] = ["twin_fang", "fireball", "shuriken"].map((cardKey) => {
    const definition = getSkillDefinitionByKey(cardKey)
    if (definition?.kind !== "active") throw new Error(`${cardKey} is not an active skill`)
    return {
      id: toSkillCardId(cardKey),
      cardKey,
      title: definition.title,
      description: definition.levelDescriptions[0],
      rarity: definition.rarity,
      effect: { kind: "active-skill", skillId: definition.cardKey, level: 1 },
      weight: definition.weight,
      level: 1,
      maxLevel: 5,
      isMega: false,
      skillKind: "active",
    }
  })
  phaserBridge.emit("run:levelup-offer", {
    cards,
    build: { actives: [], passives: [], basicCardKey: null },
  })
  await nextTick()
  return cards
}

describe("LevelUpModal entrance delay", () => {
  it("waits 250 ms before the cards can be used", async () => {
    expect(LEVEL_UP_FLASH_MS).toBe(250)
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    const selectSpy = spyOnBridge("cmd:select-levelup-card")
    const cards = await offerCards()
    const cardSelector = `[data-testid="levelup-card-${cards[0].cardKey}"]`

    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS - 1)
    await nextTick()
    expect(mountedWrapper.find(cardSelector).exists()).toBe(false)
    expect(selectSpy).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    await nextTick()
    const card = mountedWrapper.get(cardSelector)
    await card.trigger("click")

    // feature 030: the run stays paused until the pick animation ends (FR-020)
    vi.advanceTimersByTime(PICK_ANIM_MS)
    expect(selectSpy).toHaveBeenCalledWith({ cardKey: cards[0].cardKey })
  })

  it("restarts the delay for a newer offer and leaves no timer behind on unmount", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    await offerCards()
    vi.advanceTimersByTime(100)
    await offerCards()
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS - 1)
    await nextTick()
    expect(mountedWrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)

    mountedWrapper.unmount()
    mountedWrapper = null
    expect(vi.getTimerCount()).toBe(0)
  })
})

// Feature 028 T024 (FR-022; research R12): the skill chest screen. It shows the 3 applied upgrades
// without a pick, with its own test ids, and one Continue button.
describe("LevelUpModal skill chest mode", () => {
  const upgradeCard = (cardKey: string, level: number, isMega = false): SkillCard => {
    const definition = getSkillDefinitionByKey(cardKey)
    if (!definition || definition.kind === "fallback" || definition.kind === "basic")
      throw new Error(`${cardKey} is not a skill`)
    return {
      id: toSkillCardId(`${cardKey}-${level}`),
      cardKey,
      title: definition.title,
      description: definition.description,
      rarity: definition.rarity,
      effect:
        definition.kind === "active"
          ? { kind: "active-skill", skillId: definition.cardKey, level }
          : { kind: "passive-skill", skillId: definition.cardKey, level },
      weight: definition.weight,
      level,
      maxLevel: 5,
      isMega,
      skillKind: definition.kind,
    }
  }
  const UPGRADES = [
    upgradeCard("fireball", 3),
    upgradeCard("might", 2),
    upgradeCard("twin_fang", 5, true),
  ]

  const openChest = async () => {
    phaserBridge.emit("run:skill-chest-opened", {
      upgrades: UPGRADES,
      build: { actives: [], passives: [], basicCardKey: null },
    })
    await nextTick()
  }

  it("shows the chest header and the 3 cards without click handlers", async () => {
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    const selectSpy = spyOnBridge("cmd:select-levelup-card")

    await openChest()

    const modal = wrapper.get('[data-testid="skill-chest-modal"]')
    // feature 030: the chest title is "Skill chest" (FR-002)
    expect(modal.text()).toContain("Skill chest")
    expect(modal.get('[data-testid="levelup-title"]').text()).toBe("Skill chest")
    expect(modal.get('[data-testid="levelup-title"] > span').text()).toBe("Skill chest")
    expect(modal.get('[data-testid="levelup-title"]').attributes("data-animated-border")).toBe(
      "true"
    )
    expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)
    UPGRADES.forEach((card, index) => {
      const cardElement = wrapper.get(`[data-testid="skill-chest-card-${card.cardKey}-${index}"]`)
      expect(cardElement.text()).toContain(card.title)
      expect(cardElement.element.tagName).not.toBe("BUTTON")
    })
    expect(
      wrapper.findAll('[data-testid^="levelup-card-"]:not([data-testid="levelup-card-row"])')
    ).toHaveLength(0)
    await wrapper.get(`[data-testid="skill-chest-card-fireball-0"]`).trigger("click")
    expect(selectSpy).not.toHaveBeenCalled()
  })

  it("shows the chest at once, with no entrance delay", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)

    await openChest()

    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(true)
  })

  // feature 030: FR-018 exit animation: the command goes out after the exit fade
  it("Continue emits cmd:close-skill-chest and hides the modal", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    const closeSpy = spyOnBridge("cmd:close-skill-chest")
    await openChest()

    await mountedWrapper.get('[data-testid="skill-chest-continue"]').trigger("click")
    vi.advanceTimersByTime(CHEST_EXIT_MS)
    await nextTick()

    expect(closeSpy).toHaveBeenCalledTimes(1)
    expect(closeSpy).toHaveBeenCalledWith({})
    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
  })

  // feature 030: FR-018 exit animation: the later offer comes after the exit
  it("a later level-up offer shows the normal pick mode", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    await openChest()
    await mountedWrapper.get('[data-testid="skill-chest-continue"]').trigger("click")
    vi.advanceTimersByTime(CHEST_EXIT_MS)
    await nextTick()

    await offerCards()
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()

    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="levelup-modal"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="levelup-card-twin_fang"]').exists()).toBe(true)
  })

  // Feature 036 (FR-007, FR-008): XP collected while the chest was open makes a level-up due, so
  // the director sends the offer from inside the close command, synchronously.
  it("an offer sent from inside the close command shows its cards after the flash", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    const offered = [upgradeCard("shuriken", 1), upgradeCard("haste", 1)]
    phaserBridge.on("cmd:close-skill-chest", () => {
      phaserBridge.emit("run:levelup-offer", {
        cards: offered,
        build: { actives: [], passives: [], basicCardKey: null },
      })
    })
    await openChest()
    await mountedWrapper.get('[data-testid="skill-chest-continue"]').trigger("click")

    vi.advanceTimersByTime(CHEST_EXIT_MS)
    await nextTick()
    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)

    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()
    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="levelup-modal"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="levelup-card-shuriken"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="levelup-card-haste"]').exists()).toBe(true)
  })

  // Feature 030 T015 (FR-017, FR-018; data-model.md section 6)
  describe("chest pops and exit", () => {
    it("gives each chest card its look and a gained pip with the card's pop index", async () => {
      mountedWrapper = mount(LevelUpModal)
      phaserBridge.emit("run:skill-chest-opened", {
        upgrades: [
          upgradeCard("might", 2),
          upgradeCard("focus", 1),
          upgradeCard("fireball", 5, true),
        ],
        build: { actives: [{ cardKey: "fireball", level: 5 }], passives: [], basicCardKey: null },
      })
      await nextTick()

      const cardsInRow = [
        mountedWrapper.get('[data-testid="skill-chest-card-might-0"]'),
        mountedWrapper.get('[data-testid="skill-chest-card-focus-1"]'),
        mountedWrapper.get('[data-testid="skill-chest-card-fireball-2"]'),
      ]
      expect(cardsInRow.map((card) => card.attributes("data-look"))).toEqual([
        "skill",
        "skill",
        "mega",
      ])
      expect(cardsInRow[2].get('[data-testid="card-name"]').text()).toBe("Meteor Strike")
      cardsInRow.forEach((card, index) => {
        const pips = card.findAll('[data-testid="card-pip"]')
        const gained = pips.filter((pip) => pip.attributes("data-state") === "gained")
        expect(gained).toHaveLength(1)
        expect(gained[0].attributes("data-pop-index")).toBe(String(index))
        expect(pips.filter((pip) => pip.attributes("data-state") === "offered")).toHaveLength(0)
      })
    })

    it("emits the close command only after CHEST_EXIT_MS, once, and the screen is gone", async () => {
      vi.useFakeTimers()
      const wrapper = mount(LevelUpModal)
      mountedWrapper = wrapper
      const closeSpy = spyOnBridge("cmd:close-skill-chest")
      await openChest()
      const continueButton = () => wrapper.get('[data-testid="skill-chest-continue"]')

      await continueButton().trigger("click")
      expect(closeSpy).not.toHaveBeenCalled()
      expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(true)

      vi.advanceTimersByTime(CHEST_EXIT_MS - 1)
      await continueButton().trigger("click")
      expect(closeSpy).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)
      await nextTick()
      expect(closeSpy).toHaveBeenCalledTimes(1)
      expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
      vi.advanceTimersByTime(CHEST_EXIT_MS * 2)
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })

    it("marks the closing screen with data-closing during the exit", async () => {
      vi.useFakeTimers()
      const wrapper = mount(LevelUpModal)
      mountedWrapper = wrapper
      await openChest()
      const modal = () => wrapper.get('[data-testid="skill-chest-modal"]')
      expect(modal().attributes("data-closing")).toBeUndefined()
      await mountedWrapper.get('[data-testid="skill-chest-continue"]').trigger("click")
      expect(modal().attributes("data-closing")).toBe("true")
    })

    it("emits nothing and leaves no timer when unmounted during the exit", async () => {
      vi.useFakeTimers()
      const wrapper = mount(LevelUpModal)
      const closeSpy = spyOnBridge("cmd:close-skill-chest")
      mountedWrapper = wrapper
      await openChest()
      await wrapper.get('[data-testid="skill-chest-continue"]').trigger("click")

      wrapper.unmount()
      mountedWrapper = null

      expect(vi.getTimerCount()).toBe(0)
      vi.advanceTimersByTime(CHEST_EXIT_MS * 2)
      expect(closeSpy).not.toHaveBeenCalled()
    })

    it("a level-up offer during the exit does not cancel the close", async () => {
      vi.useFakeTimers()
      mountedWrapper = mount(LevelUpModal)
      const closeSpy = spyOnBridge("cmd:close-skill-chest")
      await openChest()
      await mountedWrapper.get('[data-testid="skill-chest-continue"]').trigger("click")

      await offerCards()
      vi.advanceTimersByTime(CHEST_EXIT_MS)
      await nextTick()

      expect(closeSpy).toHaveBeenCalledTimes(1)
    })
  })

  it("removes every bridge listener on unmount", () => {
    const originalOn = phaserBridge.on.bind(phaserBridge)
    const subscribed: string[] = []
    const unsubscribers: Array<ReturnType<typeof vi.fn>> = []
    vi.spyOn(phaserBridge, "on").mockImplementation(((event: string, handler: never) => {
      subscribed.push(event)
      const unsubscribe = vi.fn(originalOn(event as "run:paused", handler))
      unsubscribers.push(unsubscribe)
      return unsubscribe
    }) as typeof phaserBridge.on)

    mountedWrapper = mount(LevelUpModal)
    // feature 030: run:started warms the icon sheet (research R3)
    // feature 033: onRunOver listens to run:ended
    expect(subscribed.sort()).toEqual([
      "run:ended",
      "run:levelup-offer",
      "run:skill-chest-opened",
      "run:started",
    ])

    mountedWrapper.unmount()
    mountedWrapper = null

    for (const unsubscribe of unsubscribers) expect(unsubscribe).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })
})

// Feature 028 T025 (FR-026; research R12): the card data of the normal level-up offer.
describe("LevelUpModal card data (feature 028)", () => {
  const skillCard = (cardKey: string, level: number, isMega = false): SkillCard => {
    const definition = getSkillDefinitionByKey(cardKey)
    if (!definition || definition.kind === "fallback" || definition.kind === "basic")
      throw new Error(`${cardKey} is not a skill`)
    return {
      id: toSkillCardId(`${cardKey}-${level}`),
      cardKey,
      title: definition.kind === "active" && isMega ? definition.megaName : definition.title,
      description: definition.description,
      rarity: definition.rarity,
      effect:
        definition.kind === "active"
          ? { kind: "active-skill", skillId: definition.cardKey, level }
          : { kind: "passive-skill", skillId: definition.cardKey, level },
      weight: definition.weight,
      level,
      maxLevel: 5,
      isMega,
      skillKind: definition.kind,
    }
  }

  // The fallback cards as the director builds them: level 1 / maxLevel 1, id per card.
  const fallbackCard = (cardKey: "fallback_heal" | "fallback_gold", id: string): SkillCard => {
    const definition = getSkillDefinitionByKey(cardKey)
    if (definition?.kind !== "fallback") throw new Error(`${cardKey} is not a fallback`)
    return {
      id: toSkillCardId(id),
      cardKey,
      title: definition.title,
      description: definition.description,
      rarity: definition.rarity,
      effect: { kind: "fallback", reward: cardKey === "fallback_heal" ? "heal" : "gold" },
      weight: 0,
      level: 1,
      maxLevel: 1,
      isMega: false,
      skillKind: "fallback",
    }
  }

  const openOffer = async (cards: SkillCard[]) => {
    vi.useFakeTimers()
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    phaserBridge.emit("run:levelup-offer", {
      cards,
      build: { actives: [], passives: [], basicCardKey: null },
    })
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()
    return wrapper
  }

  it("shows 5 pips with `level` filled on an active and on a passive card", async () => {
    const wrapper = await openOffer([skillCard("fireball", 3), skillCard("might", 2)])

    const fireball = wrapper.get('[data-testid="levelup-card-fireball"]')
    const fireballPips = fireball.findAll('[data-testid="card-pip"]')
    expect(fireballPips).toHaveLength(5)
    expect(fireballPips.filter((pip) => pip.attributes("data-filled") === "true")).toHaveLength(3)

    const might = wrapper.get('[data-testid="levelup-card-might"]')
    const mightPips = might.findAll('[data-testid="card-pip"]')
    expect(mightPips).toHaveLength(5)
    expect(mightPips.filter((pip) => pip.attributes("data-filled") === "true")).toHaveLength(2)
  })

  // Feature 030 T014 (FR-016): the fallback look in the row
  it("renders a fallback card with the fallback look and a Reward footer", async () => {
    const wrapper = await openOffer([fallbackCard("fallback_heal", "h1")])
    const card = wrapper.get('[data-testid="levelup-card-fallback_heal"]')
    expect(card.attributes("data-look")).toBe("fallback")
    expect(card.get('[data-testid="card-reward-footer"]').text()).toBe("Reward")
    expect(card.find('[data-testid="card-new-tag"]').exists()).toBe(false)
  })

  it("shows no pips and no level text on a fallback card", async () => {
    const wrapper = await openOffer([fallbackCard("fallback_heal", "h1")])

    const card = wrapper.get('[data-testid="levelup-card-fallback_heal"]')
    expect(card.findAll('[data-testid="card-pip"]')).toHaveLength(0)
    expect(card.text()).not.toMatch(/Lv/)
  })

  // feature 030: the spec removes the emoji/gradient banner (FR-014, FR-022); a Mega card shows
  // the Mega look with the sub-line "<active> evolves"
  it("shows the Mega name, the sub-line and the Mega look on a Mega card", async () => {
    const wrapper = await openOffer([skillCard("twin_fang", 5, true)])

    const card = wrapper.get('[data-testid="levelup-card-twin_fang"]')
    expect(card.text()).toContain("Blade Fury")
    expect(card.get('[data-testid="card-subline"]').text()).toBe("Twin Fang evolves")
    expect(card.attributes("data-look")).toBe("mega")
    expect(card.text()).not.toContain("MEGA EVOLUTION")
    expect(card.findAll('[data-filled="true"]')).toHaveLength(5)
  })

  // feature 030 (FR-001, FR-002): title plate, the hint below the cards, one row of cards
  it("shows the title plate, the hint 'Choose Your Power' and one card row", async () => {
    const wrapper = await openOffer([skillCard("fireball", 1), skillCard("might", 1)])

    expect(wrapper.get('[data-testid="levelup-title"]').text()).toBe("Level up")
    expect(wrapper.get('[data-testid="levelup-title"] > span').text()).toBe("Level up")
    // Revision 1 (FR-026): the title plate carries the animated border
    expect(wrapper.get('[data-testid="levelup-title"]').attributes("data-animated-border")).toBe(
      "true"
    )
    expect(wrapper.get('[data-testid="levelup-hint"]').text()).toBe("Choose Your Power")
    const row = wrapper.get('[data-testid="levelup-card-row"]')
    expect(row.attributes("data-card-count")).toBe("2")
    expect(
      row.findAll('[data-testid^="levelup-card-"]:not([data-testid="levelup-card-row"])')
    ).toHaveLength(2)
  })

  // feature 030: the hint is "Choose Your Power" (FR-001, wording kept per the user 2026-11-08)
  it("uses the same hint for every hero, with no class name", async () => {
    const wrapper = await openOffer([skillCard("fireball", 1)])

    expect(wrapper.text()).toContain("Choose Your Power")
    expect(wrapper.text()).not.toMatch(/warrior/i)
  })

  it("sets data-card-count to 1, 2 and 3 and a data-look on every card", async () => {
    for (const cards of [
      [skillCard("fireball", 1)],
      [skillCard("fireball", 1), fallbackCard("fallback_gold", "g1")],
      [
        skillCard("fireball", 1),
        skillCard("twin_fang", 5, true),
        fallbackCard("fallback_heal", "h1"),
      ],
    ]) {
      const wrapper = await openOffer(cards)
      const row = wrapper.get('[data-testid="levelup-card-row"]')
      expect(row.attributes("data-card-count")).toBe(String(cards.length))
      const looks = row.findAll("[data-look]").map((element) => element.attributes("data-look"))
      expect(looks).toHaveLength(cards.length)
      wrapper.unmount()
      mountedWrapper = null
    }
  })

  it("renders [heal, gold, heal] as 3 cards keyed by card id; picking the second heal sends fallback_heal", async () => {
    const wrapper = await openOffer([
      fallbackCard("fallback_heal", "heal-a"),
      fallbackCard("fallback_gold", "gold-a"),
      fallbackCard("fallback_heal", "heal-b"),
    ])
    const selectSpy = spyOnBridge("cmd:select-levelup-card")

    const cardElements = wrapper.findAll(
      '[data-testid^="levelup-card-"]:not([data-testid="levelup-card-row"])'
    )
    expect(cardElements).toHaveLength(3)
    const testIds = cardElements.map((element) => element.attributes("data-testid"))
    expect(testIds).toEqual([
      "levelup-card-fallback_heal",
      "levelup-card-fallback_gold",
      "levelup-card-fallback_heal-2",
    ])

    await cardElements[2].trigger("click")
    // feature 030: the run stays paused until the pick animation ends (FR-020)
    vi.advanceTimersByTime(PICK_ANIM_MS)
    expect(selectSpy).toHaveBeenCalledWith({ cardKey: "fallback_heal" })
  })

  // feature 030 (FR-011, FR-025): the pair is a small socket with an accessible name, no visible
  // "Pairs with" text, now also on active cards; Focus and fallbacks have none
  it("shows the pair socket on paired actives and passives only, with no visible text", async () => {
    vi.useFakeTimers()
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    phaserBridge.emit("run:levelup-offer", {
      cards: [
        skillCard("might", 2),
        skillCard("focus", 1),
        skillCard("fireball", 3),
        skillCard("twin_fang", 5, true),
        fallbackCard("fallback_heal", "heal-a"),
      ],
      build: {
        actives: [{ cardKey: "fireball", level: 2 }],
        passives: [{ cardKey: "might", level: 1 }],
        basicCardKey: null,
      },
    })
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()

    const socketOf = (key: string) =>
      wrapper.get(`[data-testid="levelup-card-${key}"]`).find('[data-testid="card-pairs-with"]')
    const might = socketOf("might")
    expect(might.attributes("aria-label")).toBe("Pairs with Fireball")
    expect(might.attributes("data-owned")).toBe("true")
    expect(might.get("[data-icon-key]").attributes("data-icon-key")).toBe("fireball")
    expect(wrapper.text()).not.toContain("Pairs with")
    expect(socketOf("fireball").attributes("aria-label")).toBe("Pairs with Might")
    expect(socketOf("twin_fang").exists()).toBe(true)
    for (const key of ["focus", "fallback_heal"]) expect(socketOf(key).exists()).toBe(false)
  })

  it("shows the same socket on the skill chest screen", async () => {
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    phaserBridge.emit("run:skill-chest-opened", {
      upgrades: [skillCard("might", 2), skillCard("focus", 1), skillCard("fireball", 3)],
      build: { actives: [{ cardKey: "fireball", level: 3 }], passives: [], basicCardKey: null },
    })
    await nextTick()

    const might = wrapper
      .get('[data-testid="skill-chest-card-might-0"]')
      .get('[data-testid="card-pairs-with"]')
    expect(might.attributes("aria-label")).toBe("Pairs with Fireball")
    expect(might.attributes("data-owned")).toBe("true")
    expect(
      wrapper
        .get('[data-testid="skill-chest-card-focus-1"]')
        .find('[data-testid="card-pairs-with"]')
        .exists()
    ).toBe(false)
    expect(
      wrapper
        .get('[data-testid="skill-chest-card-fireball-2"]')
        .find('[data-testid="card-pairs-with"]')
        .exists()
    ).toBe(true)
    expect(wrapper.text()).not.toContain("Pairs with")
    expect(wrapper.get('[data-testid="levelup-card-row"]').attributes("data-card-count")).toBe("3")
  })

  // Feature 030 T012 (FR-004, FR-005, FR-007): the build strip on both screens.
  it("shows the build strip from the offer's build, outlining the offered owned skills", async () => {
    vi.useFakeTimers()
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    phaserBridge.emit("run:levelup-offer", {
      cards: [skillCard("fireball", 2), skillCard("might", 2), skillCard("shuriken", 1)],
      build: {
        actives: [
          { cardKey: "fireball", level: 1 },
          { cardKey: "twin_fang", level: 3 },
          { cardKey: "shuriken", level: 2 },
        ],
        passives: [
          { cardKey: "might", level: 1 },
          { cardKey: "golden_ward", level: 2 },
          { cardKey: "swift_feet", level: 1 },
        ],
        basicCardKey: null,
      },
    })
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()

    expect(wrapper.find('[data-testid="build-strip"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid^="build-slot-"]')).toHaveLength(12)
    const slots = wrapper.findAll('[data-testid^="build-slot-"]')
    const filled = slots.filter((slot) => slot.attributes("data-card-key") !== "")
    // US2-1: 3 actives + 3 passives = 6 filled and 6 empty slots
    expect(filled).toHaveLength(6)
    expect(slots.length - filled.length).toBe(6)
    const offered = wrapper
      .findAll('[data-testid^="build-slot-"][data-offered="true"]')
      .map((slot) => slot.attributes("data-card-key"))
    // twin_fang, golden_ward and swift_feet are owned but not offered
    expect(offered).toEqual(["fireball", "shuriken", "might"])
  })

  it("shows an empty strip when the build is empty", async () => {
    const wrapper = await openOffer([skillCard("fireball", 1), skillCard("might", 1)])
    expect(wrapper.findAll('[data-testid^="build-slot-"]')).toHaveLength(12)
    const filled = wrapper
      .findAll('[data-testid^="build-slot-"]')
      .filter((slot) => slot.attributes("data-card-key") !== "")
    expect(filled).toHaveLength(0)
    expect(wrapper.findAll('[data-testid^="build-slot-"][data-offered="true"]')).toHaveLength(0)
  })

  it("shows the strip on the chest screen with the upgraded slots outlined", async () => {
    vi.useFakeTimers()
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    // An earlier offer with lower levels: the chest build must replace it
    phaserBridge.emit("run:levelup-offer", {
      cards: [skillCard("fireball", 2)],
      build: {
        actives: [{ cardKey: "fireball", level: 1 }],
        passives: [{ cardKey: "might", level: 1 }],
        basicCardKey: null,
      },
    })
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()
    phaserBridge.emit("run:skill-chest-opened", {
      upgrades: [skillCard("might", 2), skillCard("fireball", 3)],
      build: {
        actives: [
          { cardKey: "fireball", level: 3 },
          { cardKey: "twin_fang", level: 1 },
        ],
        passives: [{ cardKey: "might", level: 2 }],
        basicCardKey: null,
      },
    })
    await nextTick()
    expect(
      wrapper.get('[data-testid="skill-chest-modal"]').find('[data-testid="build-strip"]').exists()
    ).toBe(true)
    const offered = wrapper
      .findAll('[data-testid^="build-slot-"][data-offered="true"]')
      .map((slot) => slot.attributes("data-card-key"))
    expect(offered).toEqual(["fireball", "might"])
    expect(wrapper.get('[data-testid="build-slot-active-1"]').attributes("data-offered")).toBe(
      "false"
    )
    // FR-007: the slot levels come from the chest event's build
    expect(wrapper.get('[data-testid="build-slot-active-0"]').attributes("data-level")).toBe("3")
    expect(wrapper.get('[data-testid="build-slot-passive-0"]').attributes("data-level")).toBe("2")
  })

  // Feature 030 T009 (FR-020, research R5): the pick command is sent when the pick animation ends.
  describe("pick sequence", () => {
    const pickOffer = () => [
      skillCard("fireball", 1),
      skillCard("might", 1),
      skillCard("shuriken", 1),
    ]

    it("locks on the first tap and emits once, after PICK_ANIM_MS", async () => {
      const wrapper = await openOffer(pickOffer())
      const selectSpy = spyOnBridge("cmd:select-levelup-card")
      expect(
        wrapper.get('[data-testid="levelup-modal"]').attributes("data-picking")
      ).toBeUndefined()

      await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")
      expect(selectSpy).not.toHaveBeenCalled()
      expect(wrapper.get('[data-testid="levelup-modal"]').attributes("data-picking")).toBe("true")

      // a second tap on any card during the animation does nothing
      await wrapper.get('[data-testid="levelup-card-might"]').trigger("click")
      await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")
      vi.advanceTimersByTime(PICK_ANIM_MS - 1)
      await nextTick()
      expect(selectSpy).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)
      await nextTick()
      expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)
      expect(selectSpy).toHaveBeenCalledTimes(1)
      expect(selectSpy).toHaveBeenCalledWith({ cardKey: "fireball" })
    })

    it("a newer offer during the pick cancels the pending emit and replays the entry", async () => {
      const wrapper = await openOffer(pickOffer())
      const selectSpy = spyOnBridge("cmd:select-levelup-card")
      await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")
      vi.advanceTimersByTime(100)

      phaserBridge.emit("run:levelup-offer", {
        cards: [skillCard("twin_fang", 1), skillCard("haste", 1)],
        build: { actives: [], passives: [], basicCardKey: null },
      })
      vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
      await nextTick()
      expect(wrapper.find('[data-testid="levelup-card-twin_fang"]').exists()).toBe(true)
      expect(
        wrapper.get('[data-testid="levelup-modal"]').attributes("data-picking")
      ).toBeUndefined()

      vi.advanceTimersByTime(PICK_ANIM_MS * 2)
      await nextTick()
      expect(selectSpy).not.toHaveBeenCalled()

      await wrapper.get('[data-testid="levelup-card-twin_fang"]').trigger("click")
      vi.advanceTimersByTime(PICK_ANIM_MS)
      await nextTick()
      expect(selectSpy).toHaveBeenCalledTimes(1)
      expect(selectSpy).toHaveBeenCalledWith({ cardKey: "twin_fang" })
    })

    // Feature 036 (FR-008, US2 AS3): carried XP that fills the next level makes the director send
    // the next offer from inside the pick command, synchronously.
    it("a chained offer sent from inside the pick command shows its cards after the flash", async () => {
      const wrapper = await openOffer(pickOffer())
      const selectSpy = spyOnBridge("cmd:select-levelup-card")
      phaserBridge.on("cmd:select-levelup-card", () => {
        phaserBridge.emit("run:levelup-offer", {
          cards: [skillCard("twin_fang", 1), skillCard("haste", 1)],
          build: { actives: [{ cardKey: "fireball", level: 1 }], passives: [], basicCardKey: null },
        })
      })
      await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")

      vi.advanceTimersByTime(PICK_ANIM_MS)
      await nextTick()
      expect(selectSpy).toHaveBeenCalledTimes(1)
      expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)

      vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
      await nextTick()
      expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="levelup-card-twin_fang"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="levelup-card-fireball"]').exists()).toBe(false)
      expect(
        wrapper.get('[data-testid="levelup-modal"]').attributes("data-picking")
      ).toBeUndefined()

      // The chained offer takes a pick of its own.
      await wrapper.get('[data-testid="levelup-card-haste"]').trigger("click")
      vi.advanceTimersByTime(PICK_ANIM_MS)
      await nextTick()
      expect(selectSpy).toHaveBeenCalledTimes(2)
      expect(selectSpy).toHaveBeenLastCalledWith({ cardKey: "haste" })
    })

    it("a chest opening during the pick cancels the pending emit", async () => {
      const wrapper = await openOffer(pickOffer())
      const selectSpy = spyOnBridge("cmd:select-levelup-card")
      await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")

      phaserBridge.emit("run:skill-chest-opened", {
        upgrades: [skillCard("fireball", 2)],
        build: { actives: [], passives: [], basicCardKey: null },
      })
      vi.advanceTimersByTime(PICK_ANIM_MS * 2)
      await nextTick()

      expect(selectSpy).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(true)
      expect(
        wrapper.get('[data-testid="skill-chest-modal"]').attributes("data-picking")
      ).toBeUndefined()
    })

    it("emits nothing and leaves no timer when unmounted during the pick", async () => {
      const wrapper = await openOffer(pickOffer())
      const selectSpy = spyOnBridge("cmd:select-levelup-card")
      await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")

      wrapper.unmount()
      mountedWrapper = null
      expect(vi.getTimerCount()).toBe(0)
      vi.advanceTimersByTime(PICK_ANIM_MS)
      expect(selectSpy).not.toHaveBeenCalled()
    })

    it("marks only the tapped card picked when two cards share a key", async () => {
      const wrapper = await openOffer([
        fallbackCard("fallback_heal", "heal-a"),
        fallbackCard("fallback_gold", "gold-a"),
        fallbackCard("fallback_heal", "heal-b"),
      ])
      const cardElements = wrapper.findAll(
        '[data-testid^="levelup-card-"]:not([data-testid="levelup-card-row"])'
      )

      await cardElements[2].trigger("click")

      expect(cardElements.map((element) => element.attributes("data-pick"))).toEqual([
        "dropped",
        "dropped",
        "picked",
      ])
    })

    it("warms the icon sheet on every run:started", () => {
      mountedWrapper = mount(LevelUpModal)
      vi.mocked(warmCardIconSheet).mockClear()
      phaserBridge.emit("run:started", {})
      phaserBridge.emit("run:started", {})
      expect(warmCardIconSheet).toHaveBeenCalledTimes(2)
    })
  })
})

// Feature 030 (US4-2, FR-013): 1 and 2 cards use the same column size as 3 cards
describe("card row column size", () => {
  const columnsOf = (count: number): string => {
    const className = cardRowStyle(count)
    const css = Array.from(document.head.querySelectorAll("style"))
      .map(
        (tag) =>
          (tag.textContent ?? "") +
          Array.from(tag.sheet?.cssRules ?? [])
            .map((rule) => rule.cssText)
            .join("")
      )
      .join("\n")
    const match = css.match(
      new RegExp(`\\.${className}\\s*\\{[^}]*grid-template-columns:\\s*([^;}]*)`)
    )
    if (!match) throw new Error(`no grid-template-columns for ${className}`)
    return match[1]
  }

  it("repeats the 3-card column N times for N = 1, 2 and 3", () => {
    const column = columnsOf(3)
      .replace(/^repeat\(3,\s*/, "")
      .replace(/\)$/, "")
    expect(column).toContain("8.5rem")
    expect(column).toContain("/ 3)")
    expect(column).not.toMatch(/minmax|fr|auto/)
    expect(column.replace(/\s+/g, "")).toBe("min(8.5rem,calc((100%-2*0.5rem)/3))")
    expect(columnsOf(1)).toBe(`repeat(1, ${column})`)
    expect(columnsOf(2)).toBe(`repeat(2, ${column})`)
    expect(columnsOf(3)).toBe(`repeat(3, ${column})`)
  })
})

// Feature 033 (FR-009, research R5, contract C6): a run that ends closes the offer and the skill chest,
// and a command still waiting on a timer is never sent into the next run.
describe("LevelUpModal closes on run over (feature 033)", () => {
  const RUN_ENDED: BridgeEventMap["run:ended"] = {
    stageTimeMs: 1000,
    bossesKilled: 0,
    kills: 0,
    rewards: { currency: {}, items: [], xp: 0 },
    outcome: "death",
    stageId: null,
    killGold: 0,
    deathAnimMs: 0,
  }

  const runOvers: Array<[string, () => void]> = [
    ["run:ended", () => phaserBridge.emit("run:ended", RUN_ENDED)],
    ["inRun going false", () => useRunSession().endRun()],
  ]

  const openShownOffer = async (): Promise<VueWrapper> => {
    useRunSession().startRun()
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    await offerCards()
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()
    return mountedWrapper
  }

  afterEach(() => {
    useRunSession().endRun()
  })

  it.each(runOvers)("an open offer closes on %s", async (_name, endTheRun) => {
    const wrapper = await openShownOffer()
    expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(true)

    endTheRun()
    await nextTick()

    expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)
  })

  it.each(runOvers)(
    "an offer still in its entrance delay never shows after %s",
    async (_name, endTheRun) => {
      useRunSession().startRun()
      vi.useFakeTimers()
      const wrapper = mount(LevelUpModal)
      mountedWrapper = wrapper
      await offerCards()

      endTheRun()
      // The inRun watcher runs on the next flush; a timer is a later macrotask.
      await nextTick()
      vi.advanceTimersByTime(LEVEL_UP_FLASH_MS * 2)
      await nextTick()

      expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)
      expect(vi.getTimerCount()).toBe(0)
    }
  )

  it.each(runOvers)(
    "a pick mid-animation closes on %s and sends no command",
    async (_name, endTheRun) => {
      const wrapper = await openShownOffer()
      const selectSpy = spyOnBridge("cmd:select-levelup-card")
      await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")
      vi.advanceTimersByTime(PICK_ANIM_MS / 2)

      endTheRun()
      // The inRun watcher runs on the next flush; a timer is a later macrotask.
      await nextTick()
      vi.advanceTimersByTime(PICK_ANIM_MS * 2)
      await nextTick()

      expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)
      expect(selectSpy).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    }
  )

  it.each(runOvers)(
    "a chest mid-Continue closes on %s and sends no command",
    async (_name, endTheRun) => {
      useRunSession().startRun()
      vi.useFakeTimers()
      const wrapper = mount(LevelUpModal)
      mountedWrapper = wrapper
      const closeSpy = spyOnBridge("cmd:close-skill-chest")
      const cards = await offerCards()
      phaserBridge.emit("run:skill-chest-opened", {
        upgrades: cards,
        build: { actives: [], passives: [], basicCardKey: null },
      })
      await nextTick()
      await wrapper.get('[data-testid="skill-chest-continue"]').trigger("click")
      vi.advanceTimersByTime(CHEST_EXIT_MS / 2)

      endTheRun()
      // The inRun watcher runs on the next flush; a timer is a later macrotask.
      await nextTick()
      vi.advanceTimersByTime(CHEST_EXIT_MS * 2)
      await nextTick()

      expect(wrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
      expect(closeSpy).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    }
  )

  it("the next run's offer shows normally after a run over", async () => {
    const wrapper = await openShownOffer()
    await wrapper.get('[data-testid="levelup-card-fireball"]').trigger("click")
    useRunSession().endRun()
    await nextTick()

    useRunSession().startRun()
    await offerCards()
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()

    const picking = wrapper.get('[data-testid="levelup-modal"]').attributes("data-picking")
    expect(picking).toBeUndefined()
  })
})
