import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { useUpgrade } from "@/composables/useUpgrade"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { MAX_ITEM_LEVEL } from "@/types/item"
import { useConnection } from "@/composables/useConnection"
import { phaserBridge } from "@/game/PhaserBridge"
import { playerMessageFor } from "@/data/playerMessages"
import { toItemId } from "@/types/ids"
import type {
  ActionResultDto,
  ApiErrorCode,
  PlayerActionResponse,
  PlayerStateDto,
} from "@/types/api"
import type { Item, Rarity } from "@/types/item"
import { scrollMaterialFor } from "@/data/materials.rules"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T024: upgrade and dismantle are server actions. The odds and the roll belong to the
// server (its specs cover them); here the composable must send the action, wait for the answer,
// show the server's state and report what happened. Replaces the T065 lock cases that ran the
// rules locally with a stubbed roll: "lobby state is server-owned (FR-002)".

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({
  sendAction: sendActionMock,
  getPlayerState: vi.fn(async () => ({ ok: true, data: buildPlayerStateDto() })),
}))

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

describe("useUpgrade().upgradeItem", () => {
  it("reports a successful upgrade from the server's result and shows its state", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(
      answer(
        buildPlayerStateDto({
          diamonds: 8,
          inventory: [makeSword({ level: 4, investedDiamonds: 2 })],
        }),
        {
          kind: "upgrade",
          success: true,
          previousLevel: 3,
          newLevel: 4,
          leveledDown: false,
          spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
        }
      )
    )
    const emitSpy = vi.spyOn(phaserBridge, "emit")

    const result = await useUpgrade().upgradeItem(toItemId("sword-1"))

    // Nothing listens to bridge events about the lobby, so nothing is emitted (T070).
    expect(emitSpy).not.toHaveBeenCalled()
    expect(result).toEqual({
      kind: "success",
      itemId: "sword-1",
      previousLevel: 3,
      newLevel: 4,
      spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
    })
    const game = useGameState()
    expect(game.state.diamonds).toBe(8)
    expect(game.findItem(toItemId("sword-1"))?.level).toBe(4)
  })

  it("reports a failed upgrade that demoted the item", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(
      answer(
        buildPlayerStateDto({
          diamonds: 8,
          inventory: [makeSword({ level: 2, investedDiamonds: 2 })],
        }),
        {
          kind: "upgrade",
          success: false,
          previousLevel: 3,
          newLevel: 2,
          leveledDown: true,
          spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
        }
      )
    )
    const result = await useUpgrade().upgradeItem(toItemId("sword-1"))

    expect(result).toEqual({
      kind: "failure",
      itemId: "sword-1",
      previousLevel: 3,
      newLevel: 2,
      leveledDown: true,
      spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
    })
    expect(useGameState().findItem(toItemId("sword-1"))?.level).toBe(2)
  })

  it.each([
    ["NOT_ENOUGH_GOLD", "insufficient-gold"],
    ["NOT_ENOUGH_DIAMONDS", "insufficient-diamonds"],
    ["NOT_ENOUGH_SCROLLS", "insufficient-scrolls"],
    ["MAX_LEVEL", "max-level"],
    ["ITEM_NOT_FOUND", "item-not-found"],
  ] as const)("maps the server's %s refusal to the %s reason", async (code, reason) => {
    seedPlayerState({ diamonds: 1, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(refused(code))
    const result = await useUpgrade().upgradeItem(toItemId("sword-1"))

    expect(result).toEqual({ kind: "error", reason, message: playerMessageFor(code) })
    expect(useGameState().state.diamonds).toBe(1)
  })

  it("reports a request that could not be delivered", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeSword()] })
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    const result = await useUpgrade().upgradeItem(toItemId("sword-1"))

    expect(result).toEqual({
      kind: "error",
      reason: "unavailable",
      message: playerMessageFor("unreachable"),
    })
    expect(useGameState().state.diamonds).toBe(10)
  })

  // Feature 010 T003 raised the cap from +10 to +15, so "the maximum" is MAX_ITEM_LEVEL, not 10.
  it("refuses an item at the maximum level and an unknown item without a request", async () => {
    seedPlayerState({ diamonds: 50, inventory: [makeSword({ level: MAX_ITEM_LEVEL })] })
    const upgrades = useUpgrade()

    expect(await upgrades.upgradeItem(toItemId("sword-1"))).toMatchObject({
      kind: "error",
      reason: "max-level",
    })
    expect(await upgrades.upgradeItem(toItemId("missing"))).toMatchObject({
      kind: "error",
      reason: "item-not-found",
    })
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("useUpgrade().dismantleItem", () => {
  it("reports the server's refund and shows its state", async () => {
    seedPlayerState({ inventory: [makeSword({ level: 2, investedDiamonds: 4 })] })
    sendActionMock.mockResolvedValue(
      answer(buildPlayerStateDto({ gold: 74, diamonds: 3 }), {
        kind: "dismantle",
        // FR-019a (feature 011) removed the dismantle scroll chance: the refund has no scrolls.
        refund: { gold: 74, diamonds: 3 },
      })
    )
    const emitSpy = vi.spyOn(phaserBridge, "emit")

    const result = await useUpgrade().dismantleItem(toItemId("sword-1"))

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

    await useUpgrade().dismantleItem(toItemId("sword-1"))

    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "dismantleItem", itemId: "sword-1" })
    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
  })

  it("refuses an unknown item without paying anything or sending a request", async () => {
    const result = await useUpgrade().dismantleItem(toItemId("missing"))

    expect(result).toMatchObject({ kind: "error", reason: "item-not-found" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("maps the server's refusal and keeps the item", async () => {
    seedPlayerState({ inventory: [makeSword()] })
    sendActionMock.mockResolvedValue(refused("ITEM_NOT_FOUND"))

    const result = await useUpgrade().dismantleItem(toItemId("sword-1"))

    expect(result).toMatchObject({ kind: "error", reason: "item-not-found" })
    expect(useGameState().findItem(toItemId("sword-1"))).toBeDefined()
  })
})

// Feature 010 T007: the preview reads the per-level table (gold, diamonds, scrolls of the item's rank, success
// chance, level-drop chance) and names every missing material. It replaces the diamond-only
// bracket preview ({ diamondCost, demoteOnFailure }).
describe("useUpgrade().previewUpgrade", () => {
  it("shows the step's cost and odds before confirming (FR-005)", () => {
    seedPlayerState({
      gold: 910,
      diamonds: 6,
      materials: { scroll_low: 2 },
      inventory: [makeSword({ level: 7 })],
    })

    const preview = useUpgrade().previewUpgrade(toItemId("sword-1"))

    expect(preview).toMatchObject({
      canAttempt: true,
      currentLevel: 7,
      nextLevel: 8,
      gold: 910,
      diamonds: 6,
      scrolls: 2,
      scrollMaterial: "scroll_low",
      ownedScrolls: 2,
      successChance: 0.55,
      levelDropChance: 0.15,
      missing: [],
    })
  })

  it("names the one missing material", () => {
    seedPlayerState({
      gold: 900,
      diamonds: 6,
      materials: { scroll_low: 2 },
      inventory: [makeSword({ level: 7 })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: false,
      reason: "insufficient-gold",
      missing: ["gold"],
    })
  })

  it("names gold, diamonds and scrolls with nothing, every step needing scrolls (feature 012 FR-003)", () => {
    seedPlayerState({ inventory: [makeSword({ level: 7 })] })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: false,
      missing: ["gold", "diamonds", "scrolls"],
    })
  })

  it("lists the scrolls of a +11 attempt when they are short", () => {
    seedPlayerState({ gold: 1750, diamonds: 14, inventory: [makeSword({ level: 10 })] })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: false,
      reason: "insufficient-scrolls",
      scrolls: 3,
      scrollMaterial: "scroll_low",
      ownedScrolls: 0,
      missing: ["scrolls"],
    })
  })

  // Feature 012 T006 (FR-002): only scrolls of the item's own rank count.
  it("does not count scrolls of another rank", () => {
    seedPlayerState({
      gold: 1750,
      diamonds: 14,
      materials: { scroll_medium: 5, scroll_high: 5, scroll_highest: 5 },
      inventory: [makeSword({ level: 10 })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: false,
      missing: ["scrolls"],
      ownedScrolls: 0,
    })
  })

  it("counts the scrolls of a rare item's rank", () => {
    seedPlayerState({
      gold: 1750,
      diamonds: 14,
      materials: { scroll_medium: 3 },
      inventory: [makeSword({ level: 10, rarity: "rare" })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: true,
      scrollMaterial: "scroll_medium",
      ownedScrolls: 3,
      missing: [],
    })
  })

  it("can attempt +11 with all three materials", () => {
    seedPlayerState({
      gold: 1750,
      diamonds: 14,
      materials: { scroll_low: 3 },
      inventory: [makeSword({ level: 10 })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: true,
      missing: [],
    })
  })

  it("reports the diamonds as the reason when only they are short", () => {
    seedPlayerState({
      gold: 910,
      diamonds: 1,
      materials: { scroll_low: 2 },
      inventory: [makeSword({ level: 7 })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      reason: "insufficient-diamonds",
      missing: ["diamonds"],
    })
  })

  // Feature 012 T009 (FR-004, US1 AC1, AC3, AC5, AC6): guarding. The missing text names the rank.
  it.each<[string, Rarity, number, number, string]>([
    ["1 short with some owned", "rare", 10, 2, "Needs 1 more Medium scroll"],
    ["none owned, 1 needed", "legendary", 4, 0, "Needs a Highest scroll"],
    ["none owned, 2 needed", "epic", 9, 0, "Needs 2 more High scrolls"],
    ["none owned, 3 needed", "common", 14, 0, "Needs 3 more Low scrolls"],
  ])("names the rank of a short scroll: %s", (_label, rarity, level, owned, text) => {
    const material = scrollMaterialFor(rarity)
    seedPlayerState({
      gold: 100_000,
      diamonds: 1_000,
      materials: owned > 0 ? { [material]: owned } : {},
      inventory: [makeSword({ level, rarity })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: false,
      reason: "insufficient-scrolls",
      scrollMaterial: material,
      ownedScrolls: owned,
      missingText: text,
    })
  })

  it("joins every missing material in one text", () => {
    seedPlayerState({ gold: 100, diamonds: 0, inventory: [makeSword({ level: 7 })] })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))?.missingText).toBe(
      "Needs 810 more gold, 6 more diamonds, 2 more Low scrolls"
    )
  })

  it("has no missing text when the attempt is affordable", () => {
    seedPlayerState({
      gold: 70,
      materials: { scroll_low: 1 },
      inventory: [makeSword({ level: 0 })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: true,
      missingText: "",
    })
  })

  it("a common item at +0 can attempt with 1 Low scroll and cannot with 0 (AC5)", () => {
    seedPlayerState({
      gold: 70,
      materials: { scroll_low: 1 },
      inventory: [makeSword({ level: 0 })],
    })
    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))?.canAttempt).toBe(true)

    seedPlayerState({ gold: 70, inventory: [makeSword({ level: 0 })] })
    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))?.canAttempt).toBe(false)
  })

  it("costs 1, 2 and 3 scrolls at +4, +9 and +14 (AC6)", () => {
    for (const [level, cost] of [
      [4, 1],
      [9, 2],
      [14, 3],
    ] as const) {
      seedPlayerState({ inventory: [makeSword({ level })] })
      expect(useUpgrade().previewUpgrade(toItemId("sword-1"))?.scrolls).toBe(cost)
    }
  })

  it("says max-level at +15", () => {
    seedPlayerState({
      gold: 9999,
      diamonds: 99,
      materials: { scroll_low: 9 },
      inventory: [makeSword({ level: 15 })],
    })

    expect(useUpgrade().previewUpgrade(toItemId("sword-1"))).toMatchObject({
      canAttempt: false,
      reason: "max-level",
      missing: [],
    })
  })
})

describe("useUpgrade while a run is on another device", () => {
  const seedViewOnly = (inventory: Item[]): void => {
    seedPlayerState({
      diamonds: 100,
      inventory,
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
  }
  const text = playerMessageFor("run-elsewhere")

  it("refuses upgrade and dismantle, sends nothing and sets the upgrade notice", async () => {
    seedViewOnly([makeSword()])
    const upgrades = useUpgrade()

    expect(await upgrades.upgradeItem(toItemId("sword-1"))).toMatchObject({
      kind: "error",
      reason: "unavailable",
      message: text,
    })
    expect(await upgrades.dismantleItem(toItemId("sword-1"))).toMatchObject({
      kind: "error",
      reason: "unavailable",
      message: text,
    })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("upgrade")).toBe(text)
  })

  it("answers RUN_ELSEWHERE before its own not-found and max-level refusals", async () => {
    seedViewOnly([makeSword({ id: toItemId("maxed"), level: MAX_ITEM_LEVEL })])
    const upgrades = useUpgrade()

    expect(await upgrades.upgradeItem(toItemId("maxed"))).toMatchObject({ message: text })
    expect(await upgrades.upgradeItem(toItemId("missing"))).toMatchObject({ message: text })
    expect(await upgrades.dismantleItem(toItemId("missing"))).toMatchObject({ message: text })
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})
