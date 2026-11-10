import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { usePassiveSkillTree } from "@/composables/usePassiveSkillTree"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { xpForLevel } from "@/data/heroes.config"
import { playerMessageFor } from "@/data/playerMessages"
import type { ApiErrorCode, PlayerActionResponse } from "@/types/api"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 014 T009: ranking up a node is a server action; points belong to the hero. Replaces the
// feature 007 T024 cases for the boolean tree ("feature 014: ranked tree, per-hero points").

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
  it("reads rank and max rank of the shown hero only", () => {
    seedPlayerState({ selectedHeroId: "mage", skillTree: { mage: { vitality: 3 } } })
    const tree = usePassiveSkillTree()

    expect(tree.rankOf("vitality")).toBe(3)
    const vitality = tree.nodeViews.value.find((view) => view.node.id === "vitality")
    expect(vitality).toMatchObject({ rank: 3, maxRank: 4 })
    seedPlayerState({ selectedHeroId: "warrior", skillTree: { mage: { vitality: 3 } } })
    expect(tree.rankOf("vitality")).toBe(0)
  })

  it("shows the selected hero's own points", () => {
    seedPlayerState({
      selectedHeroId: "archer",
      heroXp: { archer: xpForLevel(4), warrior: xpForLevel(2) },
    })
    const tree = usePassiveSkillTree()

    expect(tree.passivePoints.value).toBe(3)
    seedPlayerState({ selectedHeroId: "mage" })
    expect(tree.passivePoints.value).toBe(0)
  })

  it("gives each node one of the five states", () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(8) },
      skillTree: { warrior: { vitality: 4, strength: 2 } },
    })
    const tree = usePassiveSkillTree()

    expect(tree.stateOf("vitality")).toBe("maxed")
    expect(tree.stateOf("strength")).toBe("available")
    expect(tree.stateOf("precision")).toBe("waiting")
    expect(tree.stateOf("toughness")).toBe("forkLocked")
    expect(tree.stateOf("colossus")).toBe("forkLocked")
    seedPlayerState({ heroXp: { warrior: xpForLevel(5) }, skillTree: { warrior: { vitality: 4 } } })
    expect(tree.stateOf("strength")).toBe("noPoints")
  })

  it("says which branch the hero chose for a locked node, and what a first rank would give up", () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(7) },
      skillTree: { warrior: { vitality: 4, strength: 1 } },
    })
    const tree = usePassiveSkillTree()

    expect(tree.lockedByBranch("toughness")).toBe("Might")
    expect(tree.lockedByBranch("colossus")).toBe("Might")
    expect(tree.lockedByBranch("strength")).toBeNull()
    expect(tree.forkChoiceFor("quickstep")).toEqual({
      chosenBranch: "Swiftness",
      lockedBranches: ["Might", "Guard"],
    })
    // Already chosen, or a plain chain node: no confirmation.
    expect(tree.forkChoiceFor("strength")).toBeNull()
    expect(tree.forkChoiceFor("precision")).toBeNull()
  })

  it("view-only: reads the browsed hero's tree while ranking up keeps the server's hero", () => {
    seedPlayerState({
      selectedHeroId: "warrior",
      skillTree: { mage: { vitality: 2 } },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const tree = usePassiveSkillTree()
    expect(tree.rankOf("vitality")).toBe(0)

    useGameState().browseHero("mage")

    expect(tree.rankOf("vitality")).toBe(2)
    expect(useGameState().state.selectedHeroId).toBe("warrior")
  })
})

describe("usePassiveSkillTree().rankUpNode", () => {
  it("sends the rank-up for the selected hero, waits, and shows the server's state", async () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(4) } })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          heroXp: { warrior: xpForLevel(4) },
          skillTree: { warrior: { vitality: 1 } },
        }),
        result: { kind: "ok" },
      },
    })
    const game = useGameState()
    const tree = usePassiveSkillTree()

    const ranked = await tree.rankUpNode("vitality")

    expect(ranked).toBe(true)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "rankUpSkillNode",
      heroId: "warrior",
      nodeId: "vitality",
    })
    expect(game.heroProgressOf("warrior").passivePoints).toBe(2)
    expect(tree.rankOf("vitality")).toBe(1)
  })

  it("returns false and changes nothing when the server refuses", async () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(4) } })
    sendActionMock.mockResolvedValue(refused("NODE_FORK_LOCKED"))
    const game = useGameState()

    const ranked = await usePassiveSkillTree().rankUpNode("vitality")

    expect(ranked).toBe(false)
    expect(game.heroProgressOf("warrior").passivePoints).toBe(3)
    expect(game.state.skillTree.warrior?.vitality).toBeUndefined()
  })

  it("sends nothing for a node it already knows can't be ranked up", async () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(6) } })
    const tree = usePassiveSkillTree()

    expect(await tree.rankUpNode("strength")).toBe(false)
    expect(await tree.rankUpNode("no_such_node")).toBe(false)

    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("usePassiveSkillTree().rankUpNode while a run is on another device", () => {
  it("refuses before its own check, sends nothing and sets the skills notice", async () => {
    // No points, so the node would be refused by the tree's own check on a usable lobby.
    seedPlayerState({
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })

    const ranked = await usePassiveSkillTree().rankUpNode("vitality")

    expect(ranked).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("skills")).toBe(playerMessageFor("run-elsewhere"))
  })

  it("refuses an affordable node too", async () => {
    seedPlayerState({
      heroXp: { warrior: xpForLevel(4) },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })

    expect(await usePassiveSkillTree().rankUpNode("vitality")).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})
