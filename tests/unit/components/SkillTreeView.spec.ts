import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { SkillTreeView, formatPassiveEffect } from "@/components/meta/SkillTreeView"
import { useGameState } from "@/composables/useGameState"
import { TREE_CANVAS } from "@/data/passiveSkills.config"
import { xpForLevel } from "@/data/heroes.config"
import { playerMessageFor } from "@/data/playerMessages"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 014 T010: the ranked tree. Ranking up is a server action; the button waits for the
// server and a refusal shows its text. (Replaces the feature 007 T024 unlock cases:
// "feature 014: ranks, per-hero points, exclusive forks".)

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
  // Warrior level 4 = 3 points; Archer level 2 = 1 point; Mage nothing.
  seedPlayerState({ heroXp: { warrior: xpForLevel(4), archer: xpForLevel(2) } })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountTree = (): VueWrapper => {
  mountedWrapper = mount(SkillTreeView)
  return mountedWrapper
}

const nodeButton = (wrapper: VueWrapper, nodeId: string) =>
  wrapper.get(`[data-testid="skill-node-${nodeId}"]`)

const selectNode = async (wrapper: VueWrapper, nodeId: string): Promise<void> => {
  await nodeButton(wrapper, nodeId).trigger("click")
}

const rankUpButton = (wrapper: VueWrapper) => wrapper.find('[data-testid="skill-rank-up"]')

const okAnswer = (overrides: Parameters<typeof buildPlayerStateDto>[0]) => ({
  ok: true as const,
  data: { state: buildPlayerStateDto(overrides), result: { kind: "ok" as const } },
})

describe("SkillTreeView header and canvas", () => {
  it("shows the selected hero's points", () => {
    const wrapper = mountTree()
    expect(wrapper.get('[data-testid="hero-passive-points"]').text()).toBe("3 points")

    seedPlayerState({ selectedHeroId: "archer", heroXp: { archer: xpForLevel(2) } })
    return wrapper.vm.$nextTick().then(() => {
      expect(wrapper.get('[data-testid="hero-passive-points"]').text()).toBe("1 point")
    })
  })

  it("shows 0 points for a hero without levels", () => {
    seedPlayerState({ selectedHeroId: "mage" })
    const wrapper = mountTree()

    expect(wrapper.get('[data-testid="hero-passive-points"]').text()).toBe("0 points")
  })

  it("shows rank/max on every node with data-rank and data-max-rank", () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(8) },
      skillTree: { warrior: { vitality: 4, strength: 2 } },
    })
    const wrapper = mountTree()

    const strength = nodeButton(wrapper, "strength")
    expect(strength.attributes("data-rank")).toBe("2")
    expect(strength.attributes("data-max-rank")).toBe("5")
    expect(wrapper.get('[data-testid="skill-node-rank-strength"]').text()).toBe("2/5")
    expect(wrapper.get('[data-testid="skill-node-rank-fury"]').text()).toBe("0/10")
    expect(wrapper.findAll('[data-testid^="skill-node-rank-"]')).toHaveLength(28)
  })

  it("lays the 28 nodes out on a canvas taller than it is wide, with 2.75 rem node buttons", () => {
    const wrapper = mountTree()

    const canvas = wrapper.get('[data-testid="skill-tree-canvas"]')
    expect(TREE_CANVAS.height).toBeGreaterThan(TREE_CANVAS.width * 2)
    expect(canvas.attributes("style")).toContain(`width: ${TREE_CANVAS.width}px`)
    expect(parseFloat((canvas.element as HTMLElement).style.height)).toBeGreaterThanOrEqual(
      TREE_CANVAS.height
    )
    const buttons = wrapper.findAll('button[data-testid^="skill-node-"]')
    expect(buttons).toHaveLength(28)
    for (const button of buttons) {
      const buttonStyle = (button.element as HTMLElement).style
      expect(buttonStyle.width).toBe("2.75rem")
      expect(buttonStyle.height).toBe("2.75rem")
    }
  })

  it("names the branches and specializations above their columns", () => {
    const wrapper = mountTree()

    for (const branch of ["might", "guard", "swiftness", "berserker", "assassin", "juggernaut"]) {
      expect(wrapper.find(`[data-testid="skill-branch-${branch}"]`).exists()).toBe(true)
    }
  })
})

describe("SkillTreeView fork locks", () => {
  const chosenMight = () =>
    seedPlayerState({
      heroXp: { warrior: xpForLevel(8) },
      skillTree: { warrior: { vitality: 4, strength: 1 } },
    })

  it("greys out the other side of a fork with a lock and says what was chosen", async () => {
    chosenMight()
    const wrapper = mountTree()

    const toughness = nodeButton(wrapper, "toughness")
    expect(toughness.attributes("data-state")).toBe("forkLocked")
    expect(toughness.text()).toContain("🔒")
    expect(nodeButton(wrapper, "colossus").attributes("data-state")).toBe("forkLocked")
    expect(nodeButton(wrapper, "strength").text()).not.toContain("🔒")

    await selectNode(wrapper, "colossus")
    expect(wrapper.get('[data-testid="skill-locked-hint"]').text()).toBe("Locked: you chose Might")
    expect(rankUpButton(wrapper).exists()).toBe(false)
  })

  it("keeps other heroes free: the Mage can still choose Guard", () => {
    chosenMight()
    seedPlayerState({
      selectedHeroId: "mage",
      heroXp: { mage: xpForLevel(8), warrior: xpForLevel(8) },
      skillTree: { warrior: { vitality: 4, strength: 1 }, mage: { vitality: 4 } },
    })
    const wrapper = mountTree()

    expect(nodeButton(wrapper, "toughness").attributes("data-state")).toBe("available")
  })
})

describe("SkillTreeView detail and rank-up", () => {
  it("shows the per-rank effect, the current total and a +1 rank button", async () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(8) },
      skillTree: { warrior: { vitality: 4, strength: 2 } },
    })
    const wrapper = mountTree()

    await selectNode(wrapper, "strength")

    expect(wrapper.get('[data-testid="skill-detail-effect"]').text()).toBe("Per rank: +2 ATK")
    expect(wrapper.get('[data-testid="skill-detail-total"]').text()).toBe("Now: +4 ATK")
    expect(rankUpButton(wrapper).text()).toBe("+1 rank")
  })

  it("shows 'Now: none' before the first rank", async () => {
    const wrapper = mountTree()

    await selectNode(wrapper, "vitality")

    expect(wrapper.get('[data-testid="skill-detail-total"]').text()).toBe("Now: none")
  })

  it("disables the button and marks it pending while the request is in flight, then sends the rank-up", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = mountTree()
    await selectNode(wrapper, "vitality")

    await rankUpButton(wrapper).trigger("click")
    expect(rankUpButton(wrapper).attributes("data-pending")).toBe("true")
    expect(rankUpButton(wrapper).attributes("disabled")).toBeDefined()
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "rankUpSkillNode",
      heroId: "warrior",
      nodeId: "vitality",
    })

    answerRequest(
      okAnswer({
        heroXp: { warrior: xpForLevel(4), archer: xpForLevel(2) },
        skillTree: { warrior: { vitality: 1 } },
      })
    )
    await flushPromises()
    expect(useGameState().state.skillTree.warrior?.vitality).toBe(1)
    expect(wrapper.get('[data-testid="hero-passive-points"]').text()).toBe("2 points")
  })

  it("shows the refusal text when the server refuses", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_ENOUGH_POINTS", message: "raw" } },
    })
    const wrapper = mountTree()
    await selectNode(wrapper, "vitality")

    await rankUpButton(wrapper).trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="action-notice-skills"]').text()).toBe(
      playerMessageFor("NOT_ENOUGH_POINTS")
    )
    expect(useGameState().state.skillTree.warrior?.vitality).toBeUndefined()
  })

  it("explains a node that waits for its parent, and one without points", async () => {
    const wrapper = mountTree()

    await selectNode(wrapper, "precision")
    expect(wrapper.text()).toContain("Needs Strength at max rank (0/5)")
    expect(rankUpButton(wrapper).exists()).toBe(false)

    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: 0 } })
    await wrapper.vm.$nextTick()
    await selectNode(wrapper, "vitality")
    expect(wrapper.text()).toContain("No unspent points")
  })
})

describe("SkillTreeView fork confirmation", () => {
  const atFork = () =>
    seedPlayerState({
      heroXp: { warrior: xpForLevel(8) },
      skillTree: { warrior: { vitality: 4 } },
    })

  it("asks before the first rank of a fork side and sends nothing on cancel", async () => {
    atFork()
    const wrapper = mountTree()
    await selectNode(wrapper, "strength")

    await rankUpButton(wrapper).trigger("click")

    expect(wrapper.get('[data-testid="skill-fork-confirm"]').text()).toContain(
      "Choosing Might locks Guard and Swiftness for this hero. There is no reset."
    )
    expect(sendActionMock).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="skill-fork-confirm-cancel"]').trigger("click")

    expect(wrapper.find('[data-testid="skill-fork-confirm"]').exists()).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sends the rank-up after the player confirms", async () => {
    atFork()
    sendActionMock.mockResolvedValue(
      okAnswer({
        heroXp: { warrior: xpForLevel(8) },
        skillTree: { warrior: { vitality: 4, strength: 1 } },
      })
    )
    const wrapper = mountTree()
    await selectNode(wrapper, "strength")
    await rankUpButton(wrapper).trigger("click")

    await wrapper.get('[data-testid="skill-fork-confirm-yes"]').trigger("click")
    await flushPromises()

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "rankUpSkillNode",
      heroId: "warrior",
      nodeId: "strength",
    })
    expect(nodeButton(wrapper, "strength").attributes("data-rank")).toBe("1")
  })

  it("names the one side that a specialization choice locks", async () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(30) },
      skillTree: { warrior: { vitality: 4, strength: 5, precision: 5, ferocity: 5 } },
    })
    const wrapper = mountTree()
    await selectNode(wrapper, "fury")

    await rankUpButton(wrapper).trigger("click")

    expect(wrapper.get('[data-testid="skill-fork-confirm"]').text()).toContain(
      "Choosing Berserker locks Assassin for this hero."
    )
  })

  it("asks nothing for a node on a plain chain, and nothing again after the first rank", async () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(8) },
      skillTree: { warrior: { vitality: 4, strength: 1 } },
    })
    sendActionMock.mockResolvedValue(okAnswer({}))
    const wrapper = mountTree()
    await selectNode(wrapper, "strength")

    await rankUpButton(wrapper).trigger("click")

    expect(wrapper.find('[data-testid="skill-fork-confirm"]').exists()).toBe(false)
    expect(sendActionMock).toHaveBeenCalledTimes(1)
  })

  it("drops a pending confirmation when another node is selected", async () => {
    atFork()
    const wrapper = mountTree()
    await selectNode(wrapper, "strength")
    await rankUpButton(wrapper).trigger("click")

    await selectNode(wrapper, "vitality")

    expect(wrapper.find('[data-testid="skill-fork-confirm"]').exists()).toBe(false)
  })
})

// Feature 035 (FR-010): attack speed and crit damage read as percentages on node texts.
describe("formatPassiveEffect percent stats", () => {
  it("writes attack speed as a percentage", () => {
    expect(formatPassiveEffect({ attackSpeed: 0.05 })).toBe("+5% Atk Spd")
    expect(formatPassiveEffect({ attackSpeed: 0.025 })).toBe("+2.5% Atk Spd")
  })

  it("writes crit damage as a percentage", () => {
    expect(formatPassiveEffect({ critDmg: 0.1 })).toBe("+10% Crit Dmg")
  })

  it("keeps the other stats unchanged", () => {
    expect(formatPassiveEffect({ atk: 2, critChance: 0.01 })).toBe("+2 ATK  ·  +1% Crit")
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a)
describe("SkillTreeView tutorial markers", () => {
  it("has each target exactly once", async () => {
    mountedWrapper = mountTree()
    expect(
      mountedWrapper.findAll('[data-tutorial-target="skillsPoints"]'),
      "skillsPoints"
    ).toHaveLength(1)
    expect(
      mountedWrapper.findAll('[data-tutorial-target="skillsTree"]'),
      "skillsTree"
    ).toHaveLength(1)
  })
})
