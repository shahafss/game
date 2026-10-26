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
describe("StageCard lock line", () => {
  it("shows 'Clear <previous stage name>' on a locked stage 7", () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id] })

    const text = mountCard(7, false).text()

    expect(STAGES[6].name).toBe("Ashen Forest II")
    expect(text).toContain("Clear Cursed Crypt II")
    expect(text).not.toContain("Reach wave")
  })
})

// Feature 013 T011 (FR-018, contracts/stage-select-ui.md "Stage card").
describe("StageCard stage number", () => {
  it("shows 'Stage 7' above the name 'Ashen Forest II' and a test id for the card", () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id] })

    const wrapper = mountCard(7, false)

    expect(wrapper.text()).toContain("Stage 7")
    expect(wrapper.text()).toContain("Ashen Forest II")
    expect(wrapper.find('[data-testid="stage-card-stage_7"]').exists()).toBe(true)
  })
})
