import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { StageCard } from "@/components/meta/StageCard"
import { STAGES } from "@/data/stages.config"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 012 T018 (FR-005c, contracts/inventory-ui.md "StageCard"): an unlocked stage that is
// more than two stages below the best unlocked one shows how much of the material drops it keeps.

const FACTOR_TESTID = '[data-testid="stage-material-factor"]'
const ALL_FIVE = STAGES.slice(0, 5).map((stage) => stage.id)

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountCard = (stageNumber: number, unlocked = true): VueWrapper => {
  mountedWrapper = mount(StageCard, { props: { stage: STAGES[stageNumber - 1], unlocked } })
  return mountedWrapper
}

describe("StageCard material factor", () => {
  it("shows 'Material drops 75%' on stage 2 and 56% on stage 1 with stages 1-5 unlocked", () => {
    seedPlayerState({ unlockedStages: ALL_FIVE })

    expect(mountCard(2).get(FACTOR_TESTID).text()).toBe("Material drops 75%")
    mountedWrapper?.unmount()
    expect(mountCard(1).get(FACTOR_TESTID).text()).toBe("Material drops 56%")
  })

  it.each([3, 4, 5])("shows nothing on stage %i, within two stages of the best", (stageNumber) => {
    seedPlayerState({ unlockedStages: ALL_FIVE })

    expect(mountCard(stageNumber).find(FACTOR_TESTID).exists()).toBe(false)
  })

  it("shows nothing when only stage 1 is unlocked", () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id] })

    expect(mountCard(1).find(FACTOR_TESTID).exists()).toBe(false)
  })

  it("shows nothing on a locked stage", () => {
    seedPlayerState({ unlockedStages: ALL_FIVE.slice(0, 4) })

    expect(mountCard(5, false).find(FACTOR_TESTID).exists()).toBe(false)
  })
})

// Feature 013 T002 (FR-003): a locked stage names the stage to clear, not a wave to reach.
// feature 020: theme arc (the theme names changed; the lock line behaviour is unchanged).
describe("StageCard lock line", () => {
  it("shows 'Clear <previous stage name>' on a locked stage 7", () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id] })

    const text = mountCard(7, false).text()

    expect(STAGES[6].name).toBe("Autumn Forest II")
    expect(text).toContain("Clear Sunlit Meadow II")
    expect(text).not.toContain("Reach wave")
  })
})

// Feature 013 T011 (FR-018, contracts/stage-select-ui.md "Stage card").
// feature 020: theme arc (the theme names changed; the card layout is unchanged).
describe("StageCard stage number", () => {
  it("shows 'Stage 7' above the name 'Autumn Forest II' and a test id for the card", () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id] })

    const wrapper = mountCard(7, false)

    expect(wrapper.text()).toContain("Stage 7")
    expect(wrapper.text()).toContain("Autumn Forest II")
    expect(wrapper.find('[data-testid="stage-card-stage_7"]').exists()).toBe(true)
  })
})

// Feature 014 T014 (FR-010, contracts/ui.md "Stage card"): one row per hero with a cleared mark
// and the share of XP that hero would earn on this stage.
describe("StageCard hero XP rows", () => {
  const rowOf = (wrapper: VueWrapper, heroId: string) =>
    wrapper.get(`[data-testid="stage-hero-xp-${heroId}"]`)

  const seedCleared = (warrior: number, archer = 0, mage = 0): void => {
    seedPlayerState({
      unlockedStages: STAGES.slice(0, 12).map((stage) => stage.id),
      heroProgression: {
        warrior: { xp: 0, level: 1, passivePoints: 0, highestClearedStage: warrior },
        archer: { xp: 0, level: 1, passivePoints: 0, highestClearedStage: archer },
        mage: { xp: 0, level: 1, passivePoints: 0, highestClearedStage: mage },
      },
    })
  }

  it("shows the Warrior (cleared 12) on stage 8 with a mark and 56%, the others at 100% without", () => {
    seedCleared(12)

    const wrapper = mountCard(8)

    expect(rowOf(wrapper, "warrior").text()).toContain("✓")
    expect(rowOf(wrapper, "warrior").text()).toContain("XP 56%")
    expect(rowOf(wrapper, "archer").text()).toContain("XP 100%")
    expect(rowOf(wrapper, "archer").text()).not.toContain("✓")
    expect(rowOf(wrapper, "mage").text()).toContain("XP 100%")
    expect(rowOf(wrapper, "mage").text()).not.toContain("✓")
  })

  it("marks a hero that cleared exactly this stage and shows 100%", () => {
    seedCleared(0, 8)

    const wrapper = mountCard(8)

    expect(rowOf(wrapper, "archer").text()).toContain("✓")
    expect(rowOf(wrapper, "archer").text()).toContain("XP 100%")
  })

  it("lists the three heroes by name", () => {
    seedCleared(0)

    const wrapper = mountCard(1)

    expect(wrapper.findAll('[data-testid^="stage-hero-xp-"]')).toHaveLength(3)
    expect(rowOf(wrapper, "mage").text()).toContain("Mage")
  })

  it("leaves the material line as it was", () => {
    seedCleared(12)
    seedPlayerState({
      unlockedStages: ALL_FIVE,
      heroProgression: {
        warrior: { xp: 0, level: 1, passivePoints: 0, highestClearedStage: 12 },
      },
    })

    expect(mountCard(2).get(FACTOR_TESTID).text()).toBe("Material drops 75%")
  })
})

// Feature 015 T020 (FR-004): the card shows the stage length and the best stage time, not waves.
describe("StageCard stage time", () => {
  const mountWithBest = (bestStageTimeMs: number, unlocked = true): VueWrapper => {
    mountedWrapper = mount(StageCard, {
      props: { stage: STAGES[0], unlocked, bestStageTimeMs },
    })
    return mountedWrapper
  }

  it("shows the stage length as 15:00 and no wave count", () => {
    const text = mountCard(1).text()

    expect(text).toContain("15:00")
    expect(text).not.toMatch(/wave/i)
  })

  it("shows 'Best: 07:12' from the best stage time", () => {
    expect(mountWithBest(432_000).text()).toContain("Best: 07:12")
  })

  it("hides the best time at 0", () => {
    expect(mountWithBest(0).text()).not.toContain("Best:")
  })

  it("hides the best time on a locked stage", () => {
    expect(mountWithBest(432_000, false).text()).not.toContain("Best:")
  })
})

// Feature 042 (contract U2): the Hard button of a card whose stage is not won on Normal.
describe("StageCard Hard lock", () => {
  const mountWith = (props: Record<string, unknown>): VueWrapper => {
    mountedWrapper = mount(StageCard, {
      props: { stage: STAGES[0], unlocked: true, selectedDifficulty: "normal", ...props },
    })
    return mountedWrapper
  }

  it("locks Hard by default: aria-disabled, lock icon, hint, and a tap emits nothing", async () => {
    const wrapper = mountWith({})
    const hardButton = wrapper.get('[data-testid="difficulty-hard"]')

    expect(hardButton.attributes("aria-disabled")).toBe("true")
    expect(hardButton.attributes("data-locked")).toBe("true")
    expect(hardButton.text()).toContain("🔒")
    expect(wrapper.get('[data-testid="hard-locked-hint"]').text()).toBe("Win on Normal first")

    await hardButton.trigger("click")
    expect(wrapper.emitted("difficulty")).toBeUndefined()
  })

  it("opens Hard when hardUnlocked: no hint, no lock mark, a tap emits hard", async () => {
    const wrapper = mountWith({ hardUnlocked: true })
    const hardButton = wrapper.get('[data-testid="difficulty-hard"]')

    expect(hardButton.attributes("data-locked")).toBeUndefined()
    expect(hardButton.text()).toContain("💀")
    expect(wrapper.find('[data-testid="hard-locked-hint"]').exists()).toBe(false)

    await hardButton.trigger("click")
    expect(wrapper.emitted("difficulty")).toEqual([["hard"]])
  })

  it("shows Normal pressed, not Hard, when Hard is passed as selected but locked", () => {
    const wrapper = mountWith({ selectedDifficulty: "hard", hardUnlocked: false })

    expect(wrapper.get('[data-testid="difficulty-normal"]').attributes("aria-pressed")).toBe("true")
    expect(wrapper.get('[data-testid="difficulty-hard"]').attributes("aria-pressed")).toBe("false")
  })

  it("shows Hard pressed when Hard is selected and open", () => {
    const wrapper = mountWith({ selectedDifficulty: "hard", hardUnlocked: true })

    expect(wrapper.get('[data-testid="difficulty-hard"]').attributes("aria-pressed")).toBe("true")
    expect(wrapper.get('[data-testid="difficulty-normal"]').attributes("aria-pressed")).toBe(
      "false"
    )
  })

  it("always lets Normal through", async () => {
    const wrapper = mountWith({})

    await wrapper.get('[data-testid="difficulty-normal"]').trigger("click")

    expect(wrapper.emitted("difficulty")).toEqual([["normal"]])
  })
})

// Feature 042 (contract U2, research R5): the card in the picker has no difficulty row; the lobby
// card opens the picker.
describe("StageCard picker and lobby modes", () => {
  const mountWith = (props: Record<string, unknown>): VueWrapper => {
    mountedWrapper = mount(StageCard, {
      props: { stage: STAGES[0], unlocked: true, selectedDifficulty: "normal", ...props },
    })
    return mountedWrapper
  }

  it("shows the difficulty row by default and no row with showDifficulty false", () => {
    expect(mountWith({}).find('[data-testid="difficulty-normal"]').exists()).toBe(true)
    mountedWrapper?.unmount()

    const wrapper = mountWith({ showDifficulty: false })
    expect(wrapper.find('[data-testid="difficulty-normal"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="difficulty-hard"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="hard-locked-hint"]').exists()).toBe(false)
  })

  it("is not a button and has no hint by default", async () => {
    const wrapper = mountWith({})

    expect(wrapper.get('[data-testid="stage-card-stage_1"]').attributes("role")).toBeUndefined()
    expect(wrapper.find('[data-testid="stage-change-hint"]').exists()).toBe(false)
    await wrapper.get('[data-testid="stage-card-stage_1"]').trigger("click")
    expect(wrapper.emitted("open")).toBeUndefined()
  })

  it("when openable: role button, focusable, hint, and emits open on click, Enter and Space", async () => {
    const wrapper = mountWith({ openable: true })
    const root = wrapper.get('[data-testid="stage-card-stage_1"]')

    expect(root.attributes("role")).toBe("button")
    expect(root.attributes("tabindex")).toBe("0")
    expect(wrapper.get('[data-testid="stage-change-hint"]').text()).toContain("Change stage")

    await root.trigger("click")
    await root.trigger("keydown", { key: "Enter" })
    await root.trigger("keydown", { key: " " })
    await root.trigger("keydown", { key: "a" })
    expect(wrapper.emitted("open")).toHaveLength(3)
  })

  it("a difficulty click never opens the picker", async () => {
    const wrapper = mountWith({ openable: true, hardUnlocked: true })

    await wrapper.get('[data-testid="difficulty-hard"]').trigger("click")
    await wrapper.get('[data-testid="difficulty-normal"]').trigger("click")

    expect(wrapper.emitted("open")).toBeUndefined()
    expect(wrapper.emitted("difficulty")).toEqual([["hard"], ["normal"]])
  })

  it("a locked Hard click does not open the picker either", async () => {
    const wrapper = mountWith({ openable: true })

    await wrapper.get('[data-testid="difficulty-hard"]').trigger("click")

    expect(wrapper.emitted("open")).toBeUndefined()
  })
})
