import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { useEnhancement } from "@/composables/useEnhancement"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { MAX_ITEM_LEVEL } from "@/types/item"
import { useConnection } from "@/composables/useConnection"
import { phaserBridge } from "@/game/PhaserBridge"
import { playerMessageFor } from "@/data/playerMessages"
import { toItemId } from "@/types/ids"
import type { ActionResultDto, ApiErrorCode, PlayerActionResponse, PlayerStateDto } from "@/types/api"
import type { Item } from "@/types/item"
import { buildPlayerStateDto, resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T024: upgrade and dismantle are server actions. The odds and the roll belong to the
// server (its specs cover them); here the composable must send the action, wait for the answer,
// show the server's state and report what happened. Replaces the T065 lock cases that ran the
// rules locally with a stubbed roll: "lobby state is server-owned (FR-002)".

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn(async () => ({ ok: true, data: buildPlayerStateDto() })) }))

const makeSword = (overrides: Partial<Item> = {}): Item => ({
  id: toItemId("sword-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 3,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
  ...overrides,
})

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

describe("useEnhancement().upgradeItem", () => {
  it("reports a successful upgrade from the server's result and shows its state", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(
      answer(buildPlayerStateDto({ diamonds: 8, inventory: [makeSword({ level: 4, investedDiamonds: 2 })] }), {
        kind: "upgrade",
        success: true,
        previousLevel: 3,
        newLevel: 4,
        leveledDown: false,
        diamondsSpent: 2,
      })
    )
    const emitSpy = vi.spyOn(phaserBridge, "emit")

    const result = await useEnhancement().upgradeItem(toItemId("sword-1"))

    // Nothing listens to bridge events about the lobby, so nothing is emitted (T070).
    expect(emitSpy).not.toHaveBeenCalled()
    expect(result).toEqual({
      kind: "success",
      itemId: "sword-1",
      previousLevel: 3,
      newLevel: 4,
      diamondsSpent: 2,
    })
    const game = useGameState()
    expect(game.state.diamonds).toBe(8)
    expect(game.findItem(toItemId("sword-1"))?.level).toBe(4)
  })

  it("reports a failed upgrade that demoted the item", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(
      answer(buildPlayerStateDto({ diamonds: 8, inventory: [makeSword({ level: 2, investedDiamonds: 2 })] }), {
        kind: "upgrade",
        success: false,
        previousLevel: 3,
        newLevel: 2,
        leveledDown: true,
        diamondsSpent: 2,
      })
    )
    const result = await useEnhancement().upgradeItem(toItemId("sword-1"))

    expect(result).toEqual({
      kind: "failure",
      itemId: "sword-1",
      previousLevel: 3,
      newLevel: 2,
      leveledDown: true,
      diamondsSpent: 2,
    })
    expect(useGameState().findItem(toItemId("sword-1"))?.level).toBe(2)
  })

  it.each([
    ["NOT_ENOUGH_DIAMONDS", "insufficient-diamonds"],
    ["MAX_LEVEL", "max-level"],
    ["ITEM_NOT_FOUND", "item-not-found"],
  ] as const)("maps the server's %s refusal to the %s reason", async (code, reason) => {
    seedPlayerState({ diamonds: 1, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(refused(code))
    const result = await useEnhancement().upgradeItem(toItemId("sword-1"))

    expect(result).toEqual({ kind: "error", reason, message: playerMessageFor(code) })
    expect(useGameState().state.diamonds).toBe(1)
  })

  it("reports a request that could not be delivered", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    const result = await useEnhancement().upgradeItem(toItemId("sword-1"))

    expect(result).toEqual({
      kind: "error",
      reason: "unavailable",
      message: playerMessageFor("unreachable"),
    })
    expect(useGameState().state.diamonds).toBe(10)
  })

  it("refuses an item at the maximum level and an unknown item without a request", async () => {
    seedPlayerState({ diamonds: 50, inventory: [makeSword({ level: 10 })] })
    const enhancement = useEnhancement()

    expect(await enhancement.upgradeItem(toItemId("sword-1"))).toMatchObject({
      kind: "error",
      reason: "max-level",
    })
    expect(await enhancement.upgradeItem(toItemId("missing"))).toMatchObject({
      kind: "error",
      reason: "item-not-found",
    })
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("useEnhancement().dismantleItem", () => {
  it("reports the server's refund and shows its state", async () => {
    seedPlayerState({ inventory: [makeSword({ level: 2, investedDiamonds: 4 })] })
    sendActionMock.mockResolvedValue(
      answer(buildPlayerStateDto({ gold: 74, diamonds: 3 }), {
        kind: "dismantle",
        refund: { gold: 74, diamonds: 3 },
      })
    )
    const emitSpy = vi.spyOn(phaserBridge, "emit")

    const result = await useEnhancement().dismantleItem(toItemId("sword-1"))

    expect(emitSpy).not.toHaveBeenCalled()

    expect(result).toEqual({
      kind: "success",
      itemId: "sword-1",
      refund: { gold: 74, diamonds: 3 },
    })
    const game = useGameState()
    expect(game.state.gold).toBe(74)
    expect(game.findItem(toItemId("sword-1"))).toBeUndefined()
  })

  it("sends the item to the server even when a hero wears it (the server unequips it)", async () => {
    seedPlayerState({
      inventory: [makeSword()],
      heroEquipment: { warrior: { weapon: toItemId("sword-1") } },
    })
    sendActionMock.mockResolvedValue(
      answer(buildPlayerStateDto(), { kind: "dismantle", refund: { gold: 5, diamonds: 0 } })
    )

    await useEnhancement().dismantleItem(toItemId("sword-1"))

    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "dismantleItem", itemId: "sword-1" })
    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
  })

  it("refuses an unknown item without paying anything or sending a request", async () => {
    const result = await useEnhancement().dismantleItem(toItemId("missing"))

    expect(result).toMatchObject({ kind: "error", reason: "item-not-found" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("maps the server's refusal and keeps the item", async () => {
    seedPlayerState({ inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(refused("ITEM_NOT_FOUND"))

    const result = await useEnhancement().dismantleItem(toItemId("sword-1"))

    expect(result).toMatchObject({ kind: "error", reason: "item-not-found" })
    expect(useGameState().findItem(toItemId("sword-1"))).toBeDefined()
  })
})

describe("useEnhancement().previewUpgrade", () => {
  it("shows the odds from the shared brackets before confirming (FR-005)", () => {
    seedPlayerState({ diamonds: 10, inventory: [makeSword()] })

    const preview = useEnhancement().previewUpgrade(toItemId("sword-1"))

    expect(preview).toMatchObject({
      canAttempt: true,
      diamondCost: 2,
      successChance: 0.9,
      demoteOnFailure: true,
      currentLevel: 3,
      nextLevel: 4,
    })
  })

  it("says the player can't afford it", () => {
    seedPlayerState({ diamonds: 1, inventory: [makeSword()] })

    expect(useEnhancement().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: false,
      reason: "insufficient-diamonds",
    })
  })
})

describe("useEnhancement while a run is on another device", () => {
  const seedViewOnly = (inventory: Item[]): void => {
    seedPlayerState({
      diamonds: 100,
      inventory,
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
  }
  const text = playerMessageFor("run-elsewhere")

  it("refuses upgrade and dismantle, sends nothing and sets the enhancement notice", async () => {
    seedViewOnly([makeSword()])
    const enhancement = useEnhancement()

    expect(await enhancement.upgradeItem(toItemId("sword-1"))).toMatchObject({
      kind: "error",
      reason: "unavailable",
      message: text,
    })
    expect(await enhancement.dismantleItem(toItemId("sword-1"))).toMatchObject({
      kind: "error",
      reason: "unavailable",
      message: text,
    })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("enhancement")).toBe(text)
  })

  it("answers RUN_ELSEWHERE before its own not-found and max-level refusals", async () => {
    seedViewOnly([makeSword({ id: toItemId("maxed"), level: MAX_ITEM_LEVEL })])
    const enhancement = useEnhancement()

    expect(await enhancement.upgradeItem(toItemId("maxed"))).toMatchObject({ message: text })
    expect(await enhancement.upgradeItem(toItemId("missing"))).toMatchObject({ message: text })
    expect(await enhancement.dismantleItem(toItemId("missing"))).toMatchObject({ message: text })
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})
