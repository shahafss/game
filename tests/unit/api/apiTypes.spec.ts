import { describe, expect, expectTypeOf, it } from "vitest"
import type {
  AbandonRunRequest,
  AccountDto,
  ActionResultDto,
  ApiErrorBody,
  ApiErrorCode,
  ApiErrorDetails,
  ApiErrorDetailsByCode,
  EndRunRequest,
  PlayerAction,
  PlayerStateDto,
  ResumeRunResponse,
  RunClaim,
  RunClaimResponse,
  RunResultDto,
  StartRunRequest,
  StartRunResponse,
} from "@/types/api"
import type { AdminCurrency } from "@/types/admin"
import type { HeroLoadout } from "@/types/events"
import type { Item } from "@/types/item"
import type { MaterialCounts, MaterialId } from "@/types/material"
import type { BestStageTimes } from "@/types/stages"
import type { TutorialEvent, TutorialStep, TutorialTour } from "@/types/tutorial"
import { toItemId, toStageId } from "@/types/ids"
import type { ItemId, StageId } from "@/types/ids"

// Feature 007 T012: compile-time fixtures for the shared player and run types (data-model.md,
// "Shared types"). The assertions are checked by `npm run typecheck:tests`; at run time the
// fixtures only have to be well-formed.

const STAGE_1 = toStageId("stage_1")

const sword: Item = {
  id: toItemId("item-1"),
  baseId: "dex_sword",
  slot: "weapon",
  rarity: "common",
  level: 0,
  baseStats: { atk: 12, attackSpeed: 0.25 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const playerState: PlayerStateDto = {
  gold: 10,
  materials: {},
  diamonds: 2,
  bestStageTimes: { stage_1: { normal: 312_000 } },
  selectedHeroId: "warrior",
  selectedStageId: STAGE_1,
  selectedDifficulty: "normal",
  unlockedStages: [STAGE_1],
  normalWonStages: [],
  heroProgression: { warrior: { xp: 120, level: 2, passivePoints: 0, highestClearedStage: 0 } },
  skillTree: { warrior: { vitality: 1 } },
  inventory: [sword],
  heroEquipment: { warrior: { weapon: sword.id } },
  activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [sword.id] },
  hasProgress: true,
  tutorialStep: "tourDone",
  tutorialToursDone: ["skills"],
  version: 7,
}

describe("PlayerStateDto", () => {
  it("has the API field names from the data model", () => {
    expectTypeOf(playerState.selectedStageId).toEqualTypeOf<typeof STAGE_1>()
    expectTypeOf(playerState.inventory).toEqualTypeOf<Item[]>()
    expectTypeOf(playerState.hasProgress).toEqualTypeOf<boolean>()
    expectTypeOf(playerState.version).toEqualTypeOf<number>()
    expectTypeOf(playerState.heroProgression).toEqualTypeOf<
      Record<
        string,
        { xp: number; level: number; passivePoints: number; highestClearedStage: number }
      >
    >()
    expectTypeOf(playerState.activeRunRef).toEqualTypeOf<{
      runId: string
      sameDevice: boolean
      lockedItemIds: ItemId[]
    } | null>()
    expect(playerState.activeRunRef?.sameDevice).toBe(true)
  })

  it("has the per-stage best times and no single best time (feature 035)", () => {
    expectTypeOf<PlayerStateDto>().toHaveProperty("bestStageTimes").toEqualTypeOf<BestStageTimes>()
    expectTypeOf<PlayerStateDto>().not.toHaveProperty("bestStageTimeMs")
    expect(playerState.bestStageTimes.stage_1?.normal).toBe(312_000)
  })

  it("has the Normal-wins list (feature 042)", () => {
    expectTypeOf<PlayerStateDto>().toHaveProperty("normalWonStages").toEqualTypeOf<StageId[]>()
    expect(playerState.normalWonStages).toEqual([])
  })

  it("has the tutorial step (feature 044)", () => {
    expectTypeOf<PlayerStateDto>().toHaveProperty("tutorialStep").toEqualTypeOf<TutorialStep>()
    expect(playerState.tutorialStep).toBe("tourDone")
  })

  it("has the done side tours (feature 044 Revision 1)", () => {
    expectTypeOf<PlayerStateDto>()
      .toHaveProperty("tutorialToursDone")
      .toEqualTypeOf<TutorialTour[]>()
    expect(playerState.tutorialToursDone).toEqual(["skills"])
  })

  it("has activeRunRef and no activeRun (the client keeps its own activeRun snapshot)", () => {
    expectTypeOf<PlayerStateDto>().toHaveProperty("activeRunRef")
    expectTypeOf<PlayerStateDto>().not.toHaveProperty("activeRun")
  })
})

describe("PlayerAction", () => {
  it("is the union of the eleven action types (feature 011 added enhanceItem in T007, resetItemOptions in T019; feature 044 added tutorial)", () => {
    expectTypeOf<PlayerAction["type"]>().toEqualTypeOf<
      | "equip"
      | "unequip"
      | "selectHero"
      | "selectStage"
      | "selectDifficulty"
      | "rankUpSkillNode"
      | "upgradeItem"
      | "dismantleItem"
      | "enhanceItem"
      | "resetItemOptions"
      | "tutorial"
    >()
  })

  it("carries each action's own fields", () => {
    const actions: PlayerAction[] = [
      { type: "equip", itemId: sword.id, heroId: "warrior" },
      { type: "unequip", heroId: "warrior", slot: "weapon" },
      { type: "selectHero", heroId: "mage" },
      { type: "selectStage", stageId: STAGE_1 },
      { type: "selectDifficulty", difficulty: "hard" },
      { type: "rankUpSkillNode", heroId: "warrior", nodeId: "vitality" },
      { type: "upgradeItem", itemId: sword.id },
      { type: "dismantleItem", itemId: sword.id },
      { type: "enhanceItem", itemId: sword.id },
      { type: "resetItemOptions", itemId: sword.id },
      { type: "tutorial", event: "tourDone" },
    ]
    expect(actions).toHaveLength(11)
    // Feature 044: the tutorial action carries one of the three events, never a step.
    expectTypeOf<
      Extract<PlayerAction, { type: "tutorial" }>["event"]
    >().toEqualTypeOf<TutorialEvent>()
    // Feature 008 widens the slot list from four to seven slots (Constitution III).
    expectTypeOf<Extract<PlayerAction, { type: "unequip" }>["slot"]>().toEqualTypeOf<
      "weapon" | "armor" | "helmet" | "gloves" | "boots" | "amulet" | "ring"
    >()
  })

  it("rejects an unknown action type", () => {
    // @ts-expect-error "sellItem" is not a player action
    const unknownAction: PlayerAction = { type: "sellItem", itemId: sword.id }
    expect(unknownAction.type).toBe("sellItem")
  })
})

describe("ActionResultDto", () => {
  it("narrows by kind", () => {
    const results: ActionResultDto[] = [
      { kind: "ok" },
      {
        kind: "upgrade",
        success: false,
        previousLevel: 4,
        newLevel: 3,
        leveledDown: true,
        spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
      },
      { kind: "dismantle", refund: { gold: 74, diamonds: 3 } },
    ]
    for (const result of results) {
      if (result.kind === "upgrade") {
        expectTypeOf(result.leveledDown).toEqualTypeOf<boolean>()
        expectTypeOf(result.spent).toEqualTypeOf<{
          gold: number
          diamonds: number
          scrolls: number
          scrollMaterial: MaterialId
        }>()
      } else if (result.kind === "dismantle") {
        // FR-019a (feature 011) removed the dismantle scroll chance, so the refund has no scrolls.
        expectTypeOf(result.refund).toEqualTypeOf<{ gold: number; diamonds: number }>()
      }
    }
    expect(results.map((result) => result.kind)).toEqual(["ok", "upgrade", "dismantle"])
  })
})

describe("run types", () => {
  it("StartRunRequest takes an optional dev flag; StartRunResponse carries the loadout and state", () => {
    const request: StartRunRequest = {
      requestId: "r-1",
      stageId: STAGE_1,
      difficulty: "normal",
    }
    const devRequest: StartRunRequest = { ...request, dev: true }
    expectTypeOf(devRequest.dev).toEqualTypeOf<boolean | undefined>()

    expectTypeOf<StartRunResponse>().toHaveProperty("runId").toEqualTypeOf<string>()
    expectTypeOf<StartRunResponse>().toHaveProperty("seed").toEqualTypeOf<string>()
    expectTypeOf<StartRunResponse>().toHaveProperty("loadout").toEqualTypeOf<HeroLoadout>()
    expectTypeOf<StartRunResponse>().toHaveProperty("state").toEqualTypeOf<PlayerStateDto>()
  })

  it("RunClaim has a kind, an index and a stage time; RunClaimResponse says if it was a repeat", () => {
    // Feature 037 T003: a chest claim names its piece (optional in the type, absent on other kinds).
    const claim: RunClaim = { kind: "chest", index: 0, piece: 0, stageTimeMs: 300_000 }
    expectTypeOf(claim.kind).toEqualTypeOf<
      "gear" | "chest" | "miniChest" | "stone" | "purity" | "scroll"
    >()
    expectTypeOf<RunClaim>().toHaveProperty("piece").toEqualTypeOf<number | undefined>()
    expectTypeOf<RunClaimResponse>().toEqualTypeOf<{
      items: Item[]
      gold: number
      diamonds: number
      materials: MaterialCounts
      repeat: boolean
    }>()
  })

  it("EndRunRequest and RunResultDto have the end-report fields", () => {
    const request: EndRunRequest = {
      requestId: "r-2",
      outcome: "victory",
      stageTimeMs: 900_000,
      bossesKilled: 3,
      killGold: 500,
    }
    expectTypeOf(request.outcome).toEqualTypeOf<"victory" | "death" | "surrender">()

    const result: RunResultDto = {
      outcome: "death",
      stageTimeMs: 240_000,
      bossesKilled: 0,
      heroXp: 40,
      xpFactor: 1,
      killGold: 90,
      passivePointsEarned: 0,
      levelBefore: 1,
      levelAfter: 1,
      newlyUnlockedStageIds: [],
      loot: { items: [], gold: 0, diamonds: 0, materials: {} },
      capped: false,
    }
    expectTypeOf(result.loot).toEqualTypeOf<{
      items: Item[]
      gold: number
      diamonds: number
      materials: MaterialCounts
    }>()
    expectTypeOf(result.capped).toEqualTypeOf<boolean>()
    expect(result.loot.items).toEqual([])
  })

  it("AbandonRunRequest and ResumeRunResponse", () => {
    const abandon: AbandonRunRequest = { requestId: "r-3" }
    const resume: ResumeRunResponse = {
      runId: "run-1",
      seed: "00112233445566778899aabbccddeeff",
      materialFactor: 0.75,
    }
    expect(abandon.requestId).toBe("r-3")
    expect(resume.runId).toBe("run-1")
    expect(resume.materialFactor).toBe(0.75)
  })
})

describe("ApiErrorCode", () => {
  it("includes the 007 codes", () => {
    const codes: ApiErrorCode[] = [
      "RUN_ACTIVE",
      "RUN_NOT_RESUMABLE",
      "RUN_NOT_ACTIVE",
      "RUN_OTHER_DEVICE",
      "CLAIM_REFUSED",
      "NOT_ENOUGH_DIAMONDS",
      "NOT_ENOUGH_POINTS",
      "ITEM_NOT_FOUND",
      "ITEM_IN_RUN",
      "NODE_LOCKED",
      // feature 014
      "NODE_MAXED",
      "NODE_FORK_LOCKED",
      "STAGE_LOCKED",
      // feature 042
      "HARD_LOCKED",
      "MAX_LEVEL",
      "INVALID_ACTION",
    ]
    const body: ApiErrorBody = { code: codes[0], message: "A run is already active." }
    expect(codes).toHaveLength(16)
    expect(body.code).toBe("RUN_ACTIVE")
  })

  it("carries typed details for the three RUN_* codes and the two BALANCE_* codes only (T067, T082)", () => {
    // Feature 024 adds BALANCE_TOO_LOW/HIGH details.
    expectTypeOf<ApiErrorDetailsByCode>().toEqualTypeOf<{
      RUN_ACTIVE: { runId: string; sameDevice: boolean }
      RUN_NOT_RESUMABLE: { reason: "ended" | "abandoned" | "expired" | "other_device" }
      RUN_NOT_ACTIVE: { reason?: "victory" | "death" | "surrender" | "abandoned" | "expired" }
      BALANCE_TOO_LOW: { currency: AdminCurrency; owned: number; requested: number }
      BALANCE_TOO_HIGH: { currency: AdminCurrency; owned: number; max: number }
    }>()
    expectTypeOf<ApiErrorBody["details"]>().toEqualTypeOf<ApiErrorDetails | undefined>()
    const active: ApiErrorBody = {
      code: "RUN_ACTIVE",
      message: "A run is already active.",
      details: { runId: "run-1", sameDevice: false },
    }
    const notResumable: ApiErrorBody = {
      code: "RUN_NOT_RESUMABLE",
      message: "The run cannot be resumed.",
      details: { reason: "expired" },
    }
    const unknownReason: ApiErrorBody = {
      code: "RUN_NOT_RESUMABLE",
      message: "x",
      // @ts-expect-error "stale" is not a reason a run can be not resumable for
      details: { reason: "stale" },
    }
    expect(active.details).toEqual({ runId: "run-1", sameDevice: false })
    expect(notResumable.details).toEqual({ reason: "expired" })
    expect(unknownReason.code).toBe("RUN_NOT_RESUMABLE")
  })
})

describe("ApiErrorCode (feature 031)", () => {
  it("includes ITEM_WRONG_CLASS", () => {
    const code: ApiErrorCode = "ITEM_WRONG_CLASS"
    expect(code).toBe("ITEM_WRONG_CLASS")
  })
})

describe("AccountDto", () => {
  it("has hasProgress", () => {
    expectTypeOf<AccountDto>().toHaveProperty("hasProgress").toEqualTypeOf<boolean>()
  })
})
