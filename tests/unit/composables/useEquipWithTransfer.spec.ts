import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ApiResult } from "@/api/client"
import { useEquipWithTransfer } from "@/composables/useEquipWithTransfer"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"
import { toItemId } from "@/types/ids"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T024: equipping goes through the server. The transfer prompt (an item another hero
// wears) stays in the client, because the server's rules always move the item.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

const sword: Item = {
  id: toItemId("sword-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
}

// Feature 031: a sword cannot move between heroes (class lock), so the transfer cases use a ring.
const ring: Item = {
  ...sword,
  id: toItemId("ring-1"),
  baseId: "might_ring",
  slot: "ring",
  weaponType: undefined,
}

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

describe("useEquipWithTransfer", () => {
  it("equips a free item on the selected hero through the server", async () => {
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(
      answer({ inventory: [sword], heroEquipment: { warrior: { weapon: sword.id } } })
    )

    const equipped = await useEquipWithTransfer().requestEquip(sword.id)

    expect(equipped).toBe(true)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "equip",
      itemId: "sword-1",
      heroId: "warrior",
    })
    expect(useGameState().currentHeroEquipped.value.weapon).toBe("sword-1")
  })

  it("asks before taking an item another hero wears, and sends nothing yet", async () => {
    seedPlayerState({ inventory: [ring], heroEquipment: { mage: { ring: ring.id } } })
    const transfer = useEquipWithTransfer()

    const equipped = await transfer.requestEquip(ring.id)

    expect(equipped).toBe(false)
    expect(transfer.pendingTransfer.value).toEqual({ itemId: "ring-1", ownerId: "mage" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("moves the item to the selected hero when the transfer is confirmed", async () => {
    seedPlayerState({ inventory: [ring], heroEquipment: { mage: { ring: ring.id } } })
    sendActionMock.mockResolvedValue(
      answer({ inventory: [ring], heroEquipment: { warrior: { ring: ring.id } } })
    )
    const transfer = useEquipWithTransfer()
    await transfer.requestEquip(ring.id)

    await transfer.confirmTransfer()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(transfer.pendingTransfer.value).toBeNull()
    expect(useGameState().state.heroEquipment.mage?.ring).toBeUndefined()
    expect(useGameState().currentHeroEquipped.value.ring).toBe("ring-1")
  })

  it("forgets the transfer when it is cancelled", async () => {
    seedPlayerState({ inventory: [ring], heroEquipment: { mage: { ring: ring.id } } })
    const transfer = useEquipWithTransfer()
    await transfer.requestEquip(ring.id)

    transfer.cancelTransfer()

    expect(transfer.pendingTransfer.value).toBeNull()
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("returns false when the server refuses", async () => {
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "ITEM_NOT_FOUND", message: "raw" } },
    })

    const equipped = await useEquipWithTransfer().requestEquip(sword.id)

    expect(equipped).toBe(false)
    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
  })
})

describe("useEquipWithTransfer with the class lock (feature 031)", () => {
  it("refuses a wrong-class item another hero wears with the class notice and no prompt", async () => {
    const bow: Item = { ...sword, id: toItemId("bow-1"), baseId: "dex_bow", weaponType: "bow" }
    seedPlayerState({ inventory: [bow], heroEquipment: { archer: { weapon: bow.id } } })
    const transfer = useEquipWithTransfer()

    const equipped = await transfer.requestEquip(bow.id)

    expect(equipped).toBe(false)
    expect(transfer.pendingTransfer.value).toBeNull()
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("equipment")).toBe("Only the Archer can wear this.")
  })

  it("still opens the prompt for an own-class-or-jewelry item another hero wears (a ring)", async () => {
    seedPlayerState({ inventory: [ring], heroEquipment: { mage: { ring: ring.id } } })
    const transfer = useEquipWithTransfer()

    const equipped = await transfer.requestEquip(ring.id)

    expect(equipped).toBe(false)
    expect(transfer.pendingTransfer.value).toEqual({ itemId: "ring-1", ownerId: "mage" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("useEquipWithTransfer with an item from a running run", () => {
  it("refuses a locked item worn by another hero without asking or sending", async () => {
    // sameDevice: true, the device that plays the run: on another device requestEquip answers
    // RUN_ELSEWHERE first (FR-014b, R17), tested below.
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { mage: { weapon: sword.id } },
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [sword.id] },
    })
    const transfer = useEquipWithTransfer()

    const equipped = await transfer.requestEquip(sword.id)

    expect(equipped).toBe(false)
    expect(transfer.pendingTransfer.value).toBeNull()
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

describe("useEquipWithTransfer while a run is on another device", () => {
  it("refuses at the first tap, before the transfer prompt, for every item", async () => {
    const worn: Item = { ...sword, id: toItemId("sword-2") }
    seedPlayerState({
      inventory: [sword, worn],
      heroEquipment: { mage: { weapon: worn.id } },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [sword.id] },
    })
    const transfer = useEquipWithTransfer()

    // An item another hero wears would open the prompt on the run's own device.
    expect(await transfer.requestEquip(worn.id)).toBe(false)
    expect(transfer.pendingTransfer.value).toBeNull()
    // The run's item and a free item answer the same way.
    expect(await transfer.requestEquip(sword.id)).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(usePlayerActions().noticeFor("equipment")).toBe(playerMessageFor("run-elsewhere"))
  })
})
