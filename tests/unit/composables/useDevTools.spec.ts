import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useDevTools } from "@/composables/useDevTools"
import { clearState, useGameState } from "@/composables/useGameState"
import { toItemId } from "@/types/ids"
import type { RunClaimResponse } from "@/types/api"
import type { Item } from "@/types/item"
import { buildPlayerStateDto, resetPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T053 (research R13, contracts/client-state.md "useDevTools"): the development
// tools call the /dev/* API and apply what the server answers. `src/api` is mocked at the module
// boundary; the game state is real.

const runApi = vi.hoisted(() => ({
  devGrant: vi.fn(),
  devReset: vi.fn(),
  devClaimDebugItem: vi.fn(),
}))
vi.mock("@/api/runs", () => runApi)

const RUN_ID = "run-1"
const DEBUG_ITEM = { baseId: "iron_sword", rarity: "rare" as const }

const grantedItem: Item = {
  id: toItemId("granted-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "rare",
  level: 1,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const claimAnswer = (overrides: Partial<RunClaimResponse> = {}) => ({
  ok: true as const,
  data: { items: [grantedItem], gold: 0, diamonds: 0, repeat: false, ...overrides },
})

beforeEach(() => {
  runApi.devGrant.mockReset()
  runApi.devReset.mockReset()
  runApi.devClaimDebugItem.mockReset()
  resetPlayerState()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("useDevTools grant and reset", () => {
  it("sends the grant and applies the returned state", async () => {
    runApi.devGrant.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 500 }) })

    const applied = await useDevTools().grant({ gold: 500 })

    expect(runApi.devGrant).toHaveBeenCalledWith({ gold: 500 })
    expect(applied).toBe(true)
    expect(useGameState().state.gold).toBe(500)
  })

  // Feature 011 T006
  it("forwards a stone grant and applies the returned balances", async () => {
    runApi.devGrant.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({ materials: { enhancement_stone: 5, purity_stone: 2 } }),
    })

    const applied = await useDevTools().grant({
      materials: { enhancement_stone: 5, purity_stone: 2 },
    })

    expect(runApi.devGrant).toHaveBeenCalledWith({
      materials: { enhancement_stone: 5, purity_stone: 2 },
    })
    expect(applied).toBe(true)
    expect(useGameState().state.materials.enhancement_stone).toBe(5)
    expect(useGameState().state.materials.purity_stone).toBe(2)
  })

  it("applies the starting state a reset returns", async () => {
    resetPlayerState({ gold: 900 })
    runApi.devReset.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 0 }) })

    const applied = await useDevTools().reset()

    expect(applied).toBe(true)
    expect(useGameState().state.gold).toBe(0)
  })

  it("changes nothing and warns when the server refuses a grant", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    runApi.devGrant.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    const applied = await useDevTools().grant({ gold: 500 })

    expect(applied).toBe(false)
    expect(useGameState().state.gold).toBe(0)
    expect(warn).toHaveBeenCalled()
  })

  it("drops an answer that arrives after the account changed", async () => {
    let answer: (value: unknown) => void = () => undefined
    runApi.devGrant.mockReturnValue(new Promise((resolve) => (answer = resolve)))

    const pending = useDevTools().grant({ gold: 500 })
    clearState()
    answer({ ok: true, data: buildPlayerStateDto({ gold: 500 }) })

    expect(await pending).toBe(false)
    expect(useGameState().state.gold).toBe(0)
  })
})

describe("useDevTools claimDebugItem", () => {
  it("claims the item once and merges the granted item into the inventory", async () => {
    runApi.devClaimDebugItem.mockResolvedValue(claimAnswer())

    await useDevTools().claimDebugItem(RUN_ID, DEBUG_ITEM)

    expect(runApi.devClaimDebugItem).toHaveBeenCalledTimes(1)
    expect(runApi.devClaimDebugItem).toHaveBeenCalledWith(RUN_ID, DEBUG_ITEM)
    expect(useGameState().state.inventory.map((item) => item.id)).toEqual([grantedItem.id])
  })

  it("drops an answer that arrives after the account changed", async () => {
    let answer: (value: unknown) => void = () => undefined
    runApi.devClaimDebugItem.mockReturnValue(new Promise((resolve) => (answer = resolve)))

    const pending = useDevTools().claimDebugItem(RUN_ID, DEBUG_ITEM)
    clearState()
    answer(claimAnswer())
    await pending

    expect(useGameState().state.inventory).toEqual([])
  })

  it("does not retry a failed claim, and only warns", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    runApi.devClaimDebugItem.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    await expect(useDevTools().claimDebugItem(RUN_ID, DEBUG_ITEM)).resolves.toBeUndefined()
    await Promise.resolve()

    expect(runApi.devClaimDebugItem).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalled()
    expect(useGameState().state.inventory).toEqual([])
  })

  it("does not throw when the request itself throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined)
    runApi.devClaimDebugItem.mockRejectedValue(new Error("boom"))

    await expect(useDevTools().claimDebugItem(RUN_ID, DEBUG_ITEM)).resolves.toBeUndefined()
    expect(runApi.devClaimDebugItem).toHaveBeenCalledTimes(1)
  })

  it("ignores a repeat answer", async () => {
    runApi.devClaimDebugItem.mockResolvedValue(claimAnswer({ repeat: true }))

    await useDevTools().claimDebugItem(RUN_ID, DEBUG_ITEM)

    expect(useGameState().state.inventory).toEqual([])
  })
})
