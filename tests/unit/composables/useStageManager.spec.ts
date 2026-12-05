import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { useStageManager } from "@/composables/useStageManager"
import { useGameState } from "@/composables/useGameState"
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
    // Feature 042, research R6: Hard goes out only on a stage won on Normal.
    seedPlayerState({ normalWonStages: [STAGE_1] })
    sendActionMock.mockResolvedValue(
      answer({ selectedDifficulty: "hard", normalWonStages: [STAGE_1] })
    )
    const game = useGameState()

    await useStageManager().selectDifficulty("hard")

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectDifficulty",
      difficulty: "hard",
    })
    expect(game.state.selectedDifficulty).toBe("hard")
  })
})

// Feature 042 (research R6): the client side of the Hard lock.
describe("useStageManager Hard lock", () => {
  it("returns null and sends nothing for Hard on a stage not won on Normal", async () => {
    const outcome = await useStageManager().selectDifficulty("hard")

    expect(outcome).toBeNull()
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("always sends Normal (from a stored Hard)", async () => {
    seedPlayerState({ selectedDifficulty: "hard" })
    sendActionMock.mockResolvedValue(answer({ selectedDifficulty: "normal" }))

    await useStageManager().selectDifficulty("normal")

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "selectDifficulty",
      difficulty: "normal",
    })
  })

  it("reports isHardUnlocked per stage from the Normal-wins list", () => {
    seedPlayerState({ unlockedStages: [STAGE_1, STAGE_2], normalWonStages: [STAGE_1] })
    const stages = useStageManager()

    expect(stages.isHardUnlocked(STAGE_1)).toBe(true)
    expect(stages.isHardUnlocked(STAGE_2)).toBe(false)
  })

  it("shows Normal when Hard is stored on an unwon stage, Hard when it is won", () => {
    seedPlayerState({ selectedDifficulty: "hard", normalWonStages: [] })
    const stages = useStageManager()
    expect(stages.shownDifficulty.value).toBe("normal")

    seedPlayerState({ selectedDifficulty: "hard", normalWonStages: [STAGE_1] })
    expect(stages.shownDifficulty.value).toBe("hard")
  })

  it("refuses Hard while a run is on another device, before the lock check", async () => {
    seedPlayerState({
      normalWonStages: [STAGE_1],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })

    const outcome = await useStageManager().selectDifficulty("hard")

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
    expect(sendActionMock).not.toHaveBeenCalled()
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

// Feature 042 (research R5): the lobby shows the selected stage only; the stage the old carousel
// had in view (viewedStageId, setViewedStage) is gone.
describe("useStageManager without a viewed stage", () => {
  it("no longer exposes a viewed stage", () => {
    const stages = useStageManager() as Record<string, unknown>

    expect(stages.viewedStageId).toBeUndefined()
    expect(stages.setViewedStage).toBeUndefined()
  })
})
