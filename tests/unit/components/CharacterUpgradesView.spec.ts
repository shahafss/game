import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { CharacterUpgradesView } from "@/components/meta/CharacterUpgradesView"
import { useGameState } from "@/composables/useGameState"
import { PASSIVE_SKILL_NODES } from "@/data/passiveSkills.config"
import { playerMessageFor } from "@/data/playerMessages"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import { buildPlayerStateDto, resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T024: unlocking a passive node is a server action; the button waits for the server
// and a refusal shows its text.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
  seedPlayerState({ passivePoints: 3 })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const openUnlockPanel = async (): Promise<VueWrapper> => {
  mountedWrapper = mount(CharacterUpgradesView)
  // Select the first node (vitality_1, no prerequisite): its unlock button appears.
  const firstNode = PASSIVE_SKILL_NODES.find((node) => node.id === "vitality_1")
  await mountedWrapper.get(`[aria-label="${firstNode?.name}: available"]`).trigger("click")
  return mountedWrapper
}

const unlockButton = (wrapper: VueWrapper) =>
  wrapper.findAll("button").find((button) => button.text().startsWith("Unlock"))

describe("CharacterUpgradesView unlock", () => {
  it("disables the button and marks it pending while the request is in flight", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = await openUnlockPanel()

    await unlockButton(wrapper)?.trigger("click")
    expect(unlockButton(wrapper)?.attributes("data-pending")).toBe("true")
    expect(unlockButton(wrapper)?.attributes("disabled")).toBeDefined()
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "unlockSkillNode",
      heroId: "warrior",
      nodeId: "vitality_1",
    })

    answerRequest({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          passivePoints: 2,
          skillTree: { warrior: { vitality_1: true } },
        }),
        result: { kind: "ok" },
      },
    })
    await flushPromises()
    expect(useGameState().state.skillTree.warrior?.vitality_1).toBe(true)
  })

  it("shows the refusal text when the server refuses", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_ENOUGH_POINTS", message: "raw" } },
    })
    const wrapper = await openUnlockPanel()

    await unlockButton(wrapper)?.trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="action-notice-skills"]').text()).toBe(
      playerMessageFor("NOT_ENOUGH_POINTS")
    )
    expect(useGameState().state.passivePoints).toBe(3)
  })
})
