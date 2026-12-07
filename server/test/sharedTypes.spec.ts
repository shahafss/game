import { describe, expectTypeOf, it } from "vitest"
import type { ItemId, StageId } from "@/types/ids"
import type { MidRunSnapshot } from "@/types/save"
import type { BestStageTimes } from "@/types/stages"
import type { TutorialEvent, TutorialStep, TutorialTour } from "@/types/tutorial"
import type {
  AccountDto,
  ActionResultDto,
  ApiErrorBody,
  ApiErrorCode,
  ApiErrorDetails,
  ApiErrorDetailsByCode,
  EndRunRequest,
  PlayerAction,
  PlayerStateDto,
  RunClaim,
  RunResultDto,
} from "@/types/api"

// Compile-time check (FR-030): the server can type its code with the client's shared types.
// The real assertions run in `npm run typecheck`; at run time this only has to not throw.
describe("shared client types", () => {
  // SaveFileV1 is retired (T026); the run snapshot is what stays in src/types/save.ts.
  it("MidRunSnapshot is usable from the server project", () => {
    expectTypeOf<MidRunSnapshot>().toHaveProperty("stageTimeMs").toEqualTypeOf<number>()
    expectTypeOf<MidRunSnapshot>().toHaveProperty("bossesKilled").toEqualTypeOf<number>()
    expectTypeOf<MidRunSnapshot>().toHaveProperty("nextMiniChestIndex").toEqualTypeOf<number>()
    expectTypeOf<MidRunSnapshot>().not.toHaveProperty("currentWave")
    expectTypeOf<MidRunSnapshot>().toHaveProperty("enemies")
    expectTypeOf<MidRunSnapshot>().toHaveProperty("pendingLevelUpChoices").toBeNullable()
  })

  it("the stage-time run types are usable from the server project (feature 015)", () => {
    expectTypeOf<RunClaim["kind"]>().toEqualTypeOf<
      "gear" | "chest" | "miniChest" | "stone" | "purity" | "scroll"
    >()
    expectTypeOf<RunClaim>().toHaveProperty("stageTimeMs").toEqualTypeOf<number>()
    expectTypeOf<EndRunRequest>().toHaveProperty("stageTimeMs").toEqualTypeOf<number>()
    expectTypeOf<EndRunRequest>().toHaveProperty("bossesKilled").toEqualTypeOf<number>()
    expectTypeOf<RunResultDto>().toHaveProperty("stageTimeMs").toEqualTypeOf<number>()
    expectTypeOf<RunResultDto>().not.toHaveProperty("survivedWaves")
    // Feature 035: the per-stage best times replace the single best time.
    expectTypeOf<PlayerStateDto>().toHaveProperty("bestStageTimes").toEqualTypeOf<BestStageTimes>()
    // Feature 042: the Normal-wins list.
    expectTypeOf<PlayerStateDto>().toHaveProperty("normalWonStages").toEqualTypeOf<StageId[]>()
    expectTypeOf<PlayerStateDto>().not.toHaveProperty("bestStageTimeMs")
    expectTypeOf<PlayerStateDto>().not.toHaveProperty("highestWave")
  })

  it("AccountDto is usable from the server project", () => {
    const account: AccountDto = {
      id: "00000000-0000-0000-0000-000000000000",
      kind: "guest",
      email: null,
      emailVerified: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      hasProgress: false,
    }
    expectTypeOf(account.kind).toEqualTypeOf<"guest" | "email">()
    expectTypeOf(account.email).toEqualTypeOf<string | null>()
    expectTypeOf(account.hasProgress).toEqualTypeOf<boolean>()
  })

  it("the player state, action and result types are usable from the server project", () => {
    expectTypeOf<PlayerStateDto>().toHaveProperty("activeRunRef")
    expectTypeOf<NonNullable<PlayerStateDto["activeRunRef"]>["lockedItemIds"]>().toEqualTypeOf<
      ItemId[]
    >()
    expectTypeOf<"ITEM_IN_RUN">().toMatchTypeOf<ApiErrorCode>()
    expectTypeOf<"ITEM_WRONG_CLASS">().toMatchTypeOf<ApiErrorCode>()
    expectTypeOf<PlayerStateDto>().toHaveProperty("hasProgress").toEqualTypeOf<boolean>()
    expectTypeOf<PlayerStateDto>().toHaveProperty("version").toEqualTypeOf<number>()
    expectTypeOf<PlayerStateDto>().toHaveProperty("gold").toEqualTypeOf<number>()
    expectTypeOf<PlayerAction["type"]>().toEqualTypeOf<
      | "equip"
      | "unequip"
      | "selectHero"
      | "selectStage"
      | "selectDifficulty"
      | "rankUpSkillNode"
      | "upgradeItem"
      | "dismantleItem"
      // Feature 011 T007 added the enhance action and its result.
      | "enhanceItem"
      // T019 added the reset action and its result.
      | "resetItemOptions"
      // feature 044 adds the tutorial step/action.
      | "tutorial"
    >()
    // feature 044 adds the tutorial step/action.
    expectTypeOf<PlayerStateDto>().toHaveProperty("tutorialStep").toEqualTypeOf<TutorialStep>()
    // Revision 1 (feature 044) adds the done side tours.
    expectTypeOf<PlayerStateDto>()
      .toHaveProperty("tutorialToursDone")
      .toEqualTypeOf<TutorialTour[]>()
    expectTypeOf<
      Extract<PlayerAction, { type: "tutorial" }>["event"]
    >().toEqualTypeOf<TutorialEvent>()
    expectTypeOf<ActionResultDto["kind"]>().toEqualTypeOf<
      "ok" | "upgrade" | "dismantle" | "enhance" | "resetOptions"
    >()
  })

  it("the typed error details are usable from the server project (T067)", () => {
    expectTypeOf<ApiErrorBody["details"]>().toEqualTypeOf<ApiErrorDetails | undefined>()
    expectTypeOf<ApiErrorDetails>().toEqualTypeOf<
      ApiErrorDetailsByCode[keyof ApiErrorDetailsByCode]
    >()
    // Feature 024 adds BALANCE_TOO_LOW/HIGH details.
    expectTypeOf<keyof ApiErrorDetailsByCode>().toEqualTypeOf<
      "RUN_ACTIVE" | "RUN_NOT_RESUMABLE" | "RUN_NOT_ACTIVE" | "BALANCE_TOO_LOW" | "BALANCE_TOO_HIGH"
    >()
    expectTypeOf<ApiErrorDetailsByCode["RUN_ACTIVE"]>().toEqualTypeOf<{
      runId: string
      sameDevice: boolean
    }>()
    expectTypeOf<ApiErrorDetailsByCode["RUN_NOT_RESUMABLE"]["reason"]>().toEqualTypeOf<
      "ended" | "abandoned" | "expired" | "other_device"
    >()
    expectTypeOf<ApiErrorDetailsByCode["RUN_NOT_ACTIVE"]>().toEqualTypeOf<{
      reason?: "victory" | "death" | "surrender" | "abandoned" | "expired"
    }>()
  })
})
