import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { HeroSelectCarousel } from "@/components/meta/HeroSelectCarousel"
import { addHeroXp, resetProgress } from "@/composables/useGameState"
import { HERO_CONFIGS } from "@/data/heroes.config"

let mountedWrapper: VueWrapper | null = null

beforeEach(async () => {
  await resetProgress()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountCarousel = (): VueWrapper => {
  mountedWrapper = mount(HeroSelectCarousel)
  return mountedWrapper
}

// The carousel renders every hero three times (loop illusion); all copies carry identical
// content, so the first match of a test id is enough.
const textOf = (wrapper: VueWrapper, testId: string): string =>
  wrapper.findAll(`[data-testid="${testId}"]`)[0]?.text() ?? ""

const existsIn = (wrapper: VueWrapper, testId: string): boolean =>
  wrapper.find(`[data-testid="${testId}"]`).exists()

// Stat chips were removed from the carousel cards (user decision 2026-10-12): stats live in the
// Character tab. These helpers assert that no stat markup is left on any card.
const hasNoStatChips = (wrapper: VueWrapper): boolean =>
  !wrapper.find('[data-testid^="hero-stat-"]').exists()

const STAT_TEXT_FRAGMENTS = ["HP +", "DEF +", "ATK +", "CRIT", "SPD +", "ASPD"]

const hasNoStatText = (wrapper: VueWrapper): boolean =>
  STAT_TEXT_FRAGMENTS.every((fragment) => !wrapper.text().includes(fragment))

const ratioOf = (wrapper: VueWrapper, testId: string): string | undefined =>
  wrapper.findAll(`[data-testid="${testId}"]`)[0]?.attributes("data-ratio")

describe("HeroSelectCarousel at level 1", () => {
  it("shows Lv.1 and an empty XP bar for a hero without XP", () => {
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.1")
    expect(ratioOf(wrapper, "hero-xp-fill-warrior")).toBe("0")
  })

  it("shows no stat chips on any hero card", () => {
    const wrapper = mountCarousel()

    expect(hasNoStatChips(wrapper)).toBe(true)
  })

  it("still shows each hero's special skill name", () => {
    const wrapper = mountCarousel()

    for (const hero of HERO_CONFIGS) {
      expect(wrapper.text(), `${hero.id} special skill`).toContain(hero.specialSkill.name)
    }
  })

  it("shows no MAX label below the cap", () => {
    const wrapper = mountCarousel()

    expect(wrapper.find('[data-testid^="hero-xp-max-"]').exists()).toBe(false)
  })
})

describe("HeroSelectCarousel with hero XP", () => {
  it("shows no stat chips for the Archer at level 2", () => {
    addHeroXp("archer", 1000)
    const wrapper = mountCarousel()

    expect(hasNoStatChips(wrapper)).toBe(true)
  })

  it("shows the Warrior at level 4 without stat chips", () => {
    addHeroXp("warrior", 3000)
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.4")
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(hasNoStatText(wrapper)).toBe(true)
  })

  it("shows the Mage at level 3 with the XP ratio and no stat chips", () => {
    addHeroXp("mage", 2400)
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-mage")).toBe("Lv.3")
    expect(ratioOf(wrapper, "hero-xp-fill-mage")).toBe("0.4")
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(hasNoStatText(wrapper)).toBe(true)
  })

  it("shows a full bar and the MAX label at the cap", () => {
    addHeroXp("archer", 60000)
    const wrapper = mountCarousel()

    expect(textOf(wrapper, "hero-level-archer")).toBe("Lv.50")
    expect(textOf(wrapper, "hero-xp-max-archer")).toBe("MAX")
    expect(ratioOf(wrapper, "hero-xp-fill-archer")).toBe("1")
    expect(hasNoStatChips(wrapper)).toBe(true)
    expect(existsIn(wrapper, "hero-xp-max-warrior")).toBe(false)
  })

  it("updates the badge without remounting when XP is awarded (FR-008)", async () => {
    const wrapper = mountCarousel()
    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.1")

    addHeroXp("warrior", 1000)
    await nextTick()

    expect(textOf(wrapper, "hero-level-warrior")).toBe("Lv.2")
  })
})
