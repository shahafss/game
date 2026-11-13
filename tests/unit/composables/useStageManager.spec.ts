import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { useStageManager } from "@/composables/useStageManager"
import { clearState, useGameState } from "@/composables/useGameState"
import { toStageId } from "@/types/ids"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"
import type { PlayerActionResponse } from "@/types/api"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T024: choosing a stage or a difficulty is a server action (`selectStage`,
// `selectDifficulty`). Unlocking a stage is the server's, at the end of a run (T040).

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

const STAGE_1 = toStageId("stage_1")
const STAGE_2 = toStageId("stage_2")
const STAGE_3 = toStageId("stage_3")

const answer = (
  overrides: Parameters<typeof buildPlayerStateDto>[0]
): ApiResult<PlayerActionResponse> => ({
  ok: true,
  data: { state: buildPlayerStateDto(overrides), result: { kind: "ok" } },
})

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
})

describe("useStageManager selection", () => {
  it("selects an unlocked stage through the server", async () => {
    seedPlayerState({ unlockedStages: [STAGE_1, STAGE_2] })
    sendActionMock.mockResolvedValue(
      answer({ unlockedStages: [STAGE_1, STAGE_2], selectedStageId: STAGE_2 })
    )
    const game = useGameState()

    await useStageManager().selectStage(STAGE_2)

    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "selectStage", stageId: STAGE_2 })
    expect(game.state.selectedStage).toBe(STAGE_2)
  })

  it("ignores a locked stage without a request", async () => {
    const game = useGameState()

    await useStageManager().selectStage(STAGE_3)

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(game.state.selectedStage).toBe(STAGE_1)
  })

  it("selects a difficulty through the server", async () => {
    sendActionMock.mockResolvedValue(answer({ selectedDifficulty: "hard" }))
    const game = useGameState()

    await useStageManager().selectDifficulty("hard")

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectDifficulty",
      difficulty: "hard",
    })
    expect(game.state.selectedDifficulty).toBe("hard")
  })
})

describe("useStageManager has no local unlock writes (T040)", () => {
  it("leaves unlocking to the server's end-of-run state", () => {
    const stages = useStageManager()

    expect(stages).not.toHaveProperty("evaluateUnlocks")
    expect(stages).not.toHaveProperty("markStageCompleted")
  })
})

describe("useStageManager while a run is on another device", () => {
  const seedViewOnly = (): void => {
    seedPlayerState({
      unlockedStages: [STAGE_1, STAGE_2],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
  }

  it("refuses selectStage with RUN_ELSEWHERE, sends nothing and sets the stage notice", async () => {
    seedViewOnly()

    const outcome = await useStageManager().selectStage(STAGE_2)

    expect(outcome).toMatchObject({
      ok: false,
      kind: "run-elsewhere",
      message: playerMessageFor("run-elsewhere"),
    })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("stage")).toBe(playerMessageFor("run-elsewhere"))
  })

  it("answers RUN_ELSEWHERE even for a locked stage, before the lock check", async () => {
    seedViewOnly()

    const outcome = await useStageManager().selectStage(STAGE_3)

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

// Feature 013 T010 (contracts/stage-select-ui.md): the data behind the stage jump bar.
describe("useStageManager frontier and blocks", () => {
  const unlockedUpTo = (lastStageNumber: number) =>
    Array.from({ length: lastStageNumber }, (_, index) => toStageId(`stage_${index + 1}`))

  it("has stage_1 as the frontier for a new account", () => {
    expect(useStageManager().frontierStageId.value).toBe(STAGE_1)
  })

  it("has the highest unlocked stage as the frontier, whatever the list's order", () => {
    seedPlayerState({ unlockedStages: unlockedUpTo(21).reverse() })

    expect(useStageManager().frontierStageId.value).toBe(toStageId("stage_21"))
  })

  it("lists five blocks for a new account, only the first with an unlocked stage", () => {
    expect(useStageManager().stageBlocks.value).toEqual([
      { label: "1–10", firstStageId: "stage_1", hasUnlocked: true },
      { label: "11–20", firstStageId: "stage_11", hasUnlocked: false },
      { label: "21–30", firstStageId: "stage_21", hasUnlocked: false },
      { label: "31–40", firstStageId: "stage_31", hasUnlocked: false },
      { label: "41–50", firstStageId: "stage_41", hasUnlocked: false },
    ])
  })

  it("marks every block that holds an unlocked stage", () => {
    seedPlayerState({ unlockedStages: unlockedUpTo(21) })

    expect(useStageManager().stageBlocks.value.map((block) => block.hasUnlocked)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ])
  })
})

// Feature 032 T013 (FR-011, research R8): the stage the carousel shows is kept in one shared value.
describe("useStageManager viewedStageId", () => {
  it("starts null and holds the stage set by setViewedStage, shared between callers", () => {
    const first = useStageManager()
    const second = useStageManager()
    expect(first.viewedStageId.value).toBeNull()

    first.setViewedStage(STAGE_3)

    expect(first.viewedStageId.value).toBe(STAGE_3)
    expect(second.viewedStageId.value).toBe(STAGE_3)
  })

  it("is cleared when the player state is cleared", () => {
    const stages = useStageManager()
    stages.setViewedStage(STAGE_3)

    clearState()

    expect(stages.viewedStageId.value).toBeNull()
  })
})
