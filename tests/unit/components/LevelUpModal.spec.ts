import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { LevelUpModal, LEVEL_UP_FLASH_MS } from "@/components/game/LevelUpModal"
import { phaserBridge } from "@/game/PhaserBridge"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { toSkillCardId } from "@/types/ids"
import type { SkillCard } from "@/types/skills"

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
  phaserBridge.emit("run:levelup-offer", { cards })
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
    if (!definition || definition.kind === "fallback") throw new Error(`${cardKey} is not a skill`)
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
    phaserBridge.emit("run:skill-chest-opened", { upgrades: UPGRADES })
    await nextTick()
  }

  it("shows the chest header and the 3 cards without click handlers", async () => {
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    const selectSpy = spyOnBridge("cmd:select-levelup-card")

    await openChest()

    const modal = wrapper.get('[data-testid="skill-chest-modal"]')
    expect(modal.text()).toContain("Skill Chest")
    expect(wrapper.find('[data-testid="levelup-modal"]').exists()).toBe(false)
    UPGRADES.forEach((card, index) => {
      const cardElement = wrapper.get(`[data-testid="skill-chest-card-${card.cardKey}-${index}"]`)
      expect(cardElement.text()).toContain(card.title)
      expect(cardElement.element.tagName).not.toBe("BUTTON")
    })
    expect(wrapper.findAll('[data-testid^="levelup-card-"]')).toHaveLength(0)
    await wrapper.get(`[data-testid="skill-chest-card-fireball-0"]`).trigger("click")
    expect(selectSpy).not.toHaveBeenCalled()
  })

  it("shows the chest at once, with no entrance delay", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)

    await openChest()

    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(true)
  })

  it("Continue emits cmd:close-skill-chest and hides the modal", async () => {
    mountedWrapper = mount(LevelUpModal)
    const closeSpy = spyOnBridge("cmd:close-skill-chest")
    await openChest()

    await mountedWrapper.get('[data-testid="skill-chest-continue"]').trigger("click")

    expect(closeSpy).toHaveBeenCalledTimes(1)
    expect(closeSpy).toHaveBeenCalledWith({})
    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
  })

  it("a later level-up offer shows the normal pick mode", async () => {
    vi.useFakeTimers()
    mountedWrapper = mount(LevelUpModal)
    await openChest()
    await mountedWrapper.get('[data-testid="skill-chest-continue"]').trigger("click")

    await offerCards()
    vi.advanceTimersByTime(LEVEL_UP_FLASH_MS)
    await nextTick()

    expect(mountedWrapper.find('[data-testid="skill-chest-modal"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="levelup-modal"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="levelup-card-twin_fang"]').exists()).toBe(true)
  })

  it("removes both bridge listeners on unmount", () => {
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
    expect(subscribed.sort()).toEqual(["run:levelup-offer", "run:skill-chest-opened"])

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
    if (!definition || definition.kind === "fallback") throw new Error(`${cardKey} is not a skill`)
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
    phaserBridge.emit("run:levelup-offer", { cards })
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

  it("shows no pips and no level text on a fallback card", async () => {
    const wrapper = await openOffer([fallbackCard("fallback_heal", "h1")])

    const card = wrapper.get('[data-testid="levelup-card-fallback_heal"]')
    expect(card.findAll('[data-testid="card-pip"]')).toHaveLength(0)
    expect(card.text()).not.toMatch(/Lv/)
  })

  it("shows the Mega name and the Mega banner on a Mega card", async () => {
    const wrapper = await openOffer([skillCard("twin_fang", 5, true)])

    const card = wrapper.get('[data-testid="levelup-card-twin_fang"]')
    expect(card.text()).toContain("Blade Fury")
    expect(card.text()).toContain("MEGA EVOLUTION")
    expect(card.findAll('[data-filled="true"]')).toHaveLength(5)
  })

  it("uses the same subtitle for every hero, with no class name", async () => {
    const wrapper = await openOffer([skillCard("fireball", 1)])

    expect(wrapper.text()).toContain("Choose a skill to grow stronger")
    expect(wrapper.text()).not.toMatch(/warrior/i)
  })

  it("renders [heal, gold, heal] as 3 cards keyed by card id; picking the second heal sends fallback_heal", async () => {
    const wrapper = await openOffer([
      fallbackCard("fallback_heal", "heal-a"),
      fallbackCard("fallback_gold", "gold-a"),
      fallbackCard("fallback_heal", "heal-b"),
    ])
    const selectSpy = spyOnBridge("cmd:select-levelup-card")

    const cardElements = wrapper.findAll('[data-testid^="levelup-card-"]')
    expect(cardElements).toHaveLength(3)
    const testIds = cardElements.map((element) => element.attributes("data-testid"))
    expect(testIds).toEqual([
      "levelup-card-fallback_heal",
      "levelup-card-fallback_gold",
      "levelup-card-fallback_heal-2",
    ])

    await cardElements[2].trigger("click")
    expect(selectSpy).toHaveBeenCalledWith({ cardKey: "fallback_heal" })
  })

  // Revision 1 (T035, FR-026): a paired passive card names its active.
  it("shows 'Pairs with <active>' on a paired passive card only", async () => {
    const might = { ...skillCard("might", 2), pairedActiveTitle: "Fireball" }
    const wrapper = await openOffer([
      might,
      skillCard("focus", 1),
      skillCard("fireball", 3),
      skillCard("twin_fang", 5, true),
      fallbackCard("fallback_heal", "heal-a"),
    ])

    const pairs = wrapper
      .get('[data-testid="levelup-card-might"]')
      .get('[data-testid="card-pairs-with"]')
    expect(pairs.text()).toBe("Pairs with Fireball")
    for (const key of ["focus", "fireball", "twin_fang", "fallback_heal"]) {
      expect(
        wrapper
          .get(`[data-testid="levelup-card-${key}"]`)
          .find('[data-testid="card-pairs-with"]')
          .exists()
      ).toBe(false)
    }
  })

  it("shows the same line on the skill chest screen", async () => {
    const wrapper = mount(LevelUpModal)
    mountedWrapper = wrapper
    phaserBridge.emit("run:skill-chest-opened", {
      upgrades: [
        { ...skillCard("might", 2), pairedActiveTitle: "Fireball" },
        skillCard("focus", 1),
      ],
    })
    await nextTick()

    expect(wrapper.get('[data-testid="skill-chest-card-might-0"]').text()).toContain(
      "Pairs with Fireball"
    )
    expect(
      wrapper
        .get('[data-testid="skill-chest-card-focus-1"]')
        .find('[data-testid="card-pairs-with"]')
        .exists()
    ).toBe(false)
  })
})
