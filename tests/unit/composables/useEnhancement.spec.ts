import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { useEnhancement } from "@/composables/useEnhancement"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useConnection } from "@/composables/useConnection"
import { phaserBridge } from "@/game/PhaserBridge"
import { ITEM_OPTIONS, OPTION_COUNT_CHANCES } from "@/data/itemOptions.config"
import { playerMessageFor } from "@/data/playerMessages"
import { toItemId } from "@/types/ids"
import type {
  ActionResultDto,
  ApiErrorCode,
  PlayerActionResponse,
  PlayerStateDto,
} from "@/types/api"
import type { Item, ItemOption } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 011 T009 (research R11, contracts/player-api.md "enhanceItem"): the composable for the
// Enhancement Stone. The roll belongs to the server (its specs cover it); here the composable
// previews what the anvil may do, sends the action, and reports what the server answered.
// useEnhancement means stone code only since T003 (the +level code is useUpgrade).
// T020 adds the Purity Stone side: previewReset and resetItemOptions (contracts/player-api.md
// "resetItemOptions").

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({
  sendAction: sendActionMock,
  getPlayerState: vi.fn(async () => ({ ok: true, data: buildPlayerStateDto() })),
}))

const makeHelmet = (overrides: Partial<Item> = {}): Item => ({
  id: toItemId("helmet-1"),
  baseId: "plate_helm",
  slot: "helmet",
  rarity: "common",
  level: 0,
  baseStats: { hp: 30, def: 2 },
  investedDiamonds: 0,
  ...overrides,
})

const ROLLED: ItemOption[] = [
  { kind: "atkPct", value: 7 },
  { kind: "lifesteal", value: 0.8 },
]

const answer = (
  state: PlayerStateDto,
  result: ActionResultDto
): ApiResult<PlayerActionResponse> => ({ ok: true, data: { state, result } })

const refused = (code: ApiErrorCode): ApiResult<PlayerActionResponse> => ({
  ok: false,
  error: { kind: "api", status: 409, body: { code, message: "raw" } },
})

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
  // An earlier test may have left the connection down, which refuses every action locally.
  useConnection().reportResult({ ok: true, data: {} })
})

describe("useEnhancement().previewEnhance", () => {
  it("lets an un-enhanced armor piece be enhanced and shows the odds and the option table", () => {
    seedPlayerState({
      materials: { enhancement_stone: 3, purity_stone: 1 },
      inventory: [makeHelmet()],
    })

    const preview = useEnhancement().previewEnhance(toItemId("helmet-1"))

    expect(preview).toEqual({
      canEnhance: true,
      stones: 3,
      purityStones: 1,
      countChances: [0.65, 0.27, 0.08],
      options: ITEM_OPTIONS,
    })
    expect(preview?.countChances).toEqual(OPTION_COUNT_CHANCES)
  })

  it("says no-stone with no Enhancement Stone", () => {
    seedPlayerState({ inventory: [makeHelmet()] })

    expect(useEnhancement().previewEnhance(toItemId("helmet-1"))).toMatchObject({
      canEnhance: false,
      reason: "no-stone",
      stones: 0,
    })
  })

  it.each([
    ["amulet", "dex_amulet"],
    ["ring", "dex_ring"],
  ] as const)("says jewelry for a %s, before it checks the stones", (slot, baseId) => {
    seedPlayerState({
      materials: { enhancement_stone: 2 },
      inventory: [makeHelmet({ slot, baseId, options: [{ kind: "hpPct", value: 5 }] })],
    })

    expect(useEnhancement().previewEnhance(toItemId("helmet-1"))).toMatchObject({
      canEnhance: false,
      reason: "jewelry",
    })
  })

  it("says has-options for an item that already has options", () => {
    seedPlayerState({
      materials: { enhancement_stone: 2 },
      inventory: [makeHelmet({ options: [{ kind: "hpPct", value: 5 }] })],
    })

    expect(useEnhancement().previewEnhance(toItemId("helmet-1"))).toMatchObject({
      canEnhance: false,
      reason: "has-options",
    })
  })

  it("says item-not-found for an unknown item and still reports the balances", () => {
    seedPlayerState({ materials: { enhancement_stone: 2, purity_stone: 4 } })

    expect(useEnhancement().previewEnhance(toItemId("missing"))).toMatchObject({
      canEnhance: false,
      reason: "item-not-found",
      stones: 2,
      purityStones: 4,
    })
  })
})

describe("useEnhancement().enhanceItem", () => {
  it("sends enhanceItem, shows the server's state and returns the rolled options", async () => {
    seedPlayerState({ materials: { enhancement_stone: 2 }, inventory: [makeHelmet()] })
    sendActionMock.mockResolvedValue(
      answer(
        buildPlayerStateDto({
          materials: { enhancement_stone: 1 },
          inventory: [makeHelmet({ options: ROLLED })],
        }),
        { kind: "enhance", options: ROLLED }
      )
    )
    const emitSpy = vi.spyOn(phaserBridge, "emit")

    const result = await useEnhancement().enhanceItem(toItemId("helmet-1"))

    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "enhanceItem", itemId: "helmet-1" })
    expect(result).toEqual({ kind: "success", options: ROLLED })
    const game = useGameState()
    expect(game.state.materials.enhancement_stone).toBe(1)
    expect(game.findItem(toItemId("helmet-1"))?.options).toEqual(ROLLED)
    // Nothing listens to bridge events about the lobby, so nothing is emitted.
    expect(emitSpy).not.toHaveBeenCalled()
  })

  it.each([
    ["ITEM_NOT_FOUND", "item-not-found"],
    ["ITEM_NOT_ENHANCEABLE", "jewelry"],
    ["ITEM_ALREADY_ENHANCED", "has-options"],
    ["NOT_ENOUGH_STONES", "no-stone"],
  ] as const)(
    "maps the server's %s refusal to the %s reason and its message",
    async (code, reason) => {
      seedPlayerState({ materials: { enhancement_stone: 1 }, inventory: [makeHelmet()] })
      sendActionMock.mockResolvedValue(refused(code))

      const result = await useEnhancement().enhanceItem(toItemId("helmet-1"))

      expect(result).toEqual({ kind: "error", reason, message: playerMessageFor(code) })
      expect(useGameState().state.materials.enhancement_stone).toBe(1)
      expect(useGameState().findItem(toItemId("helmet-1"))?.options).toBeUndefined()
    }
  )

  it("reports a request that could not be delivered as unavailable", async () => {
    seedPlayerState({ materials: { enhancement_stone: 1 }, inventory: [makeHelmet()] })
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    const result = await useEnhancement().enhanceItem(toItemId("helmet-1"))

    expect(result).toEqual({
      kind: "error",
      reason: "unavailable",
      message: playerMessageFor("unreachable"),
    })
    expect(useGameState().state.materials.enhancement_stone).toBe(1)
  })

  it("refuses an unknown item without a request", async () => {
    seedPlayerState({ materials: { enhancement_stone: 1 } })

    expect(await useEnhancement().enhanceItem(toItemId("missing"))).toMatchObject({
      kind: "error",
      reason: "item-not-found",
    })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("refuses a locked item locally with the server's text and sends nothing", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 1 },
      inventory: [makeHelmet()],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [toItemId("helmet-1")] },
    })

    const result = await useEnhancement().enhanceItem(toItemId("helmet-1"))

    expect(result).toEqual({
      kind: "error",
      reason: "unavailable",
      message: playerMessageFor("ITEM_IN_RUN"),
    })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("enhancement")).toBe(playerMessageFor("ITEM_IN_RUN"))
  })
})

describe("useEnhancement while a run is on another device", () => {
  const text = playerMessageFor("run-elsewhere")

  it("refuses locally, sends nothing and sets the enhancement notice", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 1 },
      inventory: [makeHelmet()],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const enhancement = useEnhancement()

    expect(await enhancement.enhanceItem(toItemId("helmet-1"))).toEqual({
      kind: "error",
      reason: "unavailable",
      message: text,
    })
    // The view-only check comes before the not-found refusal.
    expect(await enhancement.enhanceItem(toItemId("missing"))).toMatchObject({ message: text })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("enhancement")).toBe(text)
  })
})

// ─── Reset with a Purity Stone (feature 011 T020) ────────────────────────────

const ENHANCED_OPTIONS: ItemOption[] = [{ kind: "atkPct", value: 7 }]

describe("useEnhancement().previewReset", () => {
  it("lets an enhanced armor piece be reset when there is a Purity Stone", () => {
    seedPlayerState({
      materials: { purity_stone: 1 },
      inventory: [makeHelmet({ options: ENHANCED_OPTIONS })],
    })

    expect(useEnhancement().previewReset(toItemId("helmet-1"))).toEqual({
      canReset: true,
      purityStones: 1,
    })
  })

  it("says no-options for an item without options, before it checks the Purity Stones", () => {
    seedPlayerState({ inventory: [makeHelmet()] })

    expect(useEnhancement().previewReset(toItemId("helmet-1"))).toEqual({
      canReset: false,
      reason: "no-options",
      purityStones: 0,
    })
  })

  it("says no-purity-stone for an enhanced item with no Purity Stone", () => {
    seedPlayerState({ inventory: [makeHelmet({ options: ENHANCED_OPTIONS })] })

    expect(useEnhancement().previewReset(toItemId("helmet-1"))).toMatchObject({
      canReset: false,
      reason: "no-purity-stone",
    })
  })

  it("says jewelry for a ring before it checks the options", () => {
    seedPlayerState({
      materials: { purity_stone: 1 },
      inventory: [makeHelmet({ slot: "ring", baseId: "dex_ring" })],
    })

    expect(useEnhancement().previewReset(toItemId("helmet-1"))).toMatchObject({
      canReset: false,
      reason: "jewelry",
    })
  })

  it("says item-not-found for an unknown item", () => {
    seedPlayerState({ materials: { purity_stone: 3 } })

    expect(useEnhancement().previewReset(toItemId("missing"))).toEqual({
      canReset: false,
      reason: "item-not-found",
      purityStones: 3,
    })
  })
})

describe("useEnhancement().resetItemOptions", () => {
  it("sends resetItemOptions and shows the server's state", async () => {
    seedPlayerState({
      materials: { purity_stone: 2 },
      inventory: [makeHelmet({ options: ENHANCED_OPTIONS })],
    })
    sendActionMock.mockResolvedValue(
      answer(buildPlayerStateDto({ materials: { purity_stone: 1 }, inventory: [makeHelmet()] }), {
        kind: "resetOptions",
      })
    )

    const result = await useEnhancement().resetItemOptions(toItemId("helmet-1"))

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "resetItemOptions",
      itemId: "helmet-1",
    })
    expect(result).toEqual({ kind: "success" })
    const game = useGameState()
    expect(game.state.materials.purity_stone).toBe(1)
    expect(game.findItem(toItemId("helmet-1"))?.options).toBeUndefined()
  })

  it.each([
    ["ITEM_NOT_FOUND", "item-not-found"],
    ["ITEM_NOT_ENHANCEABLE", "jewelry"],
    ["ITEM_NOT_ENHANCED", "no-options"],
    ["NOT_ENOUGH_PURITY_STONES", "no-purity-stone"],
  ] as const)(
    "maps the server's %s refusal to the %s reason and its message",
    async (code, reason) => {
      seedPlayerState({
        materials: { purity_stone: 1 },
        inventory: [makeHelmet({ options: ENHANCED_OPTIONS })],
      })
      sendActionMock.mockResolvedValue(refused(code))

      const result = await useEnhancement().resetItemOptions(toItemId("helmet-1"))

      expect(result).toEqual({ kind: "error", reason, message: playerMessageFor(code) })
      expect(useGameState().state.materials.purity_stone).toBe(1)
      expect(useGameState().findItem(toItemId("helmet-1"))?.options).toEqual(ENHANCED_OPTIONS)
    }
  )

  it("reports a request that could not be delivered as unavailable", async () => {
    seedPlayerState({
      materials: { purity_stone: 1 },
      inventory: [makeHelmet({ options: ENHANCED_OPTIONS })],
    })
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    const result = await useEnhancement().resetItemOptions(toItemId("helmet-1"))

    expect(result).toEqual({
      kind: "error",
      reason: "unavailable",
      message: playerMessageFor("unreachable"),
    })
    expect(useGameState().state.materials.purity_stone).toBe(1)
  })

  it("refuses an unknown item without a request", async () => {
    seedPlayerState({ materials: { purity_stone: 1 } })

    expect(await useEnhancement().resetItemOptions(toItemId("missing"))).toMatchObject({
      kind: "error",
      reason: "item-not-found",
    })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("refuses a locked item locally in the enhancement scope and sends nothing", async () => {
    seedPlayerState({
      materials: { purity_stone: 1 },
      inventory: [makeHelmet({ options: ENHANCED_OPTIONS })],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [toItemId("helmet-1")] },
    })

    const result = await useEnhancement().resetItemOptions(toItemId("helmet-1"))

    expect(result).toEqual({
      kind: "error",
      reason: "unavailable",
      message: playerMessageFor("ITEM_IN_RUN"),
    })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("enhancement")).toBe(playerMessageFor("ITEM_IN_RUN"))
  })

  it("refuses locally while a run is on another device", async () => {
    seedPlayerState({
      materials: { purity_stone: 1 },
      inventory: [makeHelmet({ options: ENHANCED_OPTIONS })],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const text = playerMessageFor("run-elsewhere")

    expect(await useEnhancement().resetItemOptions(toItemId("helmet-1"))).toEqual({
      kind: "error",
      reason: "unavailable",
      message: text,
    })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("enhancement")).toBe(text)
  })
})
