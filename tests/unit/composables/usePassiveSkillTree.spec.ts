import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { usePassiveSkillTree } from "@/composables/usePassiveSkillTree"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"
import type { ApiErrorCode, PlayerActionResponse } from "@/types/api"
import { buildPlayerStateDto, resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T024: unlocking a node is a server action. The composable keeps its read API
// (isUnlocked, canUnlock, nodes) and `unlockNode` now waits for the server. Replaces the T065 lock
// cases that spent the points locally: "lobby state is server-owned (FR-002)".

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

const refused = (code: ApiErrorCode): ApiResult<PlayerActionResponse> => ({
  ok: false,
  error: { kind: "api", status: 409, body: { code, message: "raw" } },
})

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
})

describe("usePassiveSkillTree reads", () => {
  it("knows which nodes are unlocked for the selected hero only", () => {
    seedPlayerState({ selectedHeroId: "mage", skillTree: { mage: { vitality_1: true } } })
    const tree = usePassiveSkillTree()

    expect(tree.isUnlocked("vitality_1")).toBe(true)
    seedPlayerState({ selectedHeroId: "warrior", skillTree: { mage: { vitality_1: true } } })
    expect(tree.isUnlocked("vitality_1")).toBe(false)
  })

  it("says a node can be unlocked only with its prerequisites and enough points", () => {
    seedPlayerState({ passivePoints: 1 })
    const tree = usePassiveSkillTree()

    expect(tree.canUnlock("vitality_1")).toBe(true)
    expect(tree.canUnlock("iron_body")).toBe(false)
    seedPlayerState({ passivePoints: 0 })
    expect(tree.canUnlock("vitality_1")).toBe(false)
  })
})

describe("usePassiveSkillTree().unlockNode", () => {
  it("sends the unlock for the selected hero, waits, and shows the server's state", async () => {
    seedPlayerState({ passivePoints: 3 })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ passivePoints: 2, skillTree: { warrior: { vitality_1: true } } }),
        result: { kind: "ok" },
      },
    })
    const game = useGameState()
    const tree = usePassiveSkillTree()

    const unlocked = await tree.unlockNode("vitality_1")

    expect(unlocked).toBe(true)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "unlockSkillNode",
      heroId: "warrior",
      nodeId: "vitality_1",
    })
    expect(game.state.passivePoints).toBe(2)
    expect(tree.isUnlocked("vitality_1")).toBe(true)
  })

  it("returns false and changes nothing when the server refuses", async () => {
    seedPlayerState({ passivePoints: 3 })
    sendActionMock.mockResolvedValue(refused("NODE_LOCKED"))
    const game = useGameState()

    const unlocked = await usePassiveSkillTree().unlockNode("vitality_1")

    expect(unlocked).toBe(false)
    expect(game.state.passivePoints).toBe(3)
    expect(game.state.skillTree.warrior?.vitality_1).toBeUndefined()
  })

  it("sends nothing for a node it already knows can't be unlocked", async () => {
    seedPlayerState({ passivePoints: 5 })
    const tree = usePassiveSkillTree()

    expect(await tree.unlockNode("iron_body")).toBe(false)
    expect(await tree.unlockNode("no_such_node")).toBe(false)

    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("usePassiveSkillTree().unlockNode while a run is on another device", () => {
  it("refuses before its own check, sends nothing and sets the skills notice", async () => {
    // No passive points, so the node would be refused by the tree's own check on a usable lobby.
    seedPlayerState({
      passivePoints: 0,
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })

    const unlocked = await usePassiveSkillTree().unlockNode("vitality_1")

    expect(unlocked).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("skills")).toBe(playerMessageFor("run-elsewhere"))
  })

  it("refuses an affordable node too", async () => {
    seedPlayerState({
      passivePoints: 3,
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })

    expect(await usePassiveSkillTree().unlockNode("vitality_1")).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("usePassiveSkillTree while a run is on another device (view-only)", () => {
  it("reads the browsed hero's tree, while unlocking keeps the server's hero", () => {
    seedPlayerState({
      selectedHeroId: "warrior",
      skillTree: { mage: { vitality_1: true } },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const tree = usePassiveSkillTree()
    expect(tree.isUnlocked("vitality_1")).toBe(false)

    useGameState().browseHero("mage")

    expect(tree.isUnlocked("vitality_1")).toBe(true)
    expect(useGameState().state.selectedHeroId).toBe("warrior")
  })
})
