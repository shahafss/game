import { beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import { flushPromises } from "@vue/test-utils"
import type { ApiResult } from "@/api/client"
import { clearState, useGameState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { sendTutorialEvent, usePlayerActions } from "@/composables/usePlayerActions"
import { xpForLevel } from "@/data/heroes.config"
import { playerMessageFor, wrongClassMessage } from "@/data/playerMessages"
import { toItemId, toStageId } from "@/types/ids"
import type {
  ActionResultDto,
  ApiErrorCode,
  PlayerActionResponse,
  PlayerStateDto,
} from "@/types/api"
import type { Item } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T023 and T025 (research R7, contracts/client-state.md): every lobby action is a
// server action. Equip and select show their change at once and roll back on a refusal; upgrade,
// dismantle and unlock wait for the server. Selections are last-intent-wins.
// Feature 011 T003 (FR-017 rename): the notice scope of upgradeItem and dismantleItem is "upgrade"
// (it was "enhancement"; that name is re-added for stone actions in T009). Expectations updated for
// that reason only.
// Feature 011 T009: enhanceItem (Enhancement Stone) is a server action with notice scope "enhancement".

const sendActionMock = vi.hoisted(() => vi.fn())
const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: getPlayerStateMock }))

// A local refusal probes GET /health to find out when the server is back; no real request is made.
vi.mock("@/api/client", () => ({
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))

let uuidCounter = 0
vi.mock("@/api/uuid", () => ({
  randomUuid: () => `request-${++uuidCounter}`,
  isUuid: () => true,
}))

// ─── Fixtures ────────────────────────────────────────────────────────────────

const makeItem = (id: string, slot: Item["slot"] = "weapon"): Item => ({
  id: toItemId(id),
  // Feature 031: the armor is Plate gear (Warrior), because these specs equip it on the Warrior.
  baseId: slot === "weapon" ? "iron_sword" : "plate_cuirass",
  slot,
  rarity: "common",
  level: 2,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
})

const OK_RESULT: ActionResultDto = { kind: "ok" }

const success = (
  state: PlayerStateDto,
  result: ActionResultDto = OK_RESULT
): ApiResult<PlayerActionResponse> => ({ ok: true, data: { state, result } })

const refused = (status: number, code: ApiErrorCode): ApiResult<PlayerActionResponse> => ({
  ok: false,
  error: { kind: "api", status, body: { code, message: "raw server text" } },
})

const unreachable = (): ApiResult<PlayerActionResponse> => ({
  ok: false,
  error: { kind: "unreachable" },
})

/** A request the test answers by hand, so it can look at the state while the request is in flight. */
const deferred = () => {
  let resolve: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
  const promise = new Promise<ApiResult<PlayerActionResponse>>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const calls = () => sendActionMock.mock.calls.map(([requestId, action]) => ({ requestId, action }))

beforeEach(async () => {
  uuidCounter = 0
  sendActionMock.mockReset()
  getPlayerStateMock.mockReset()
  // Reset the connection status left by an earlier test. Coming back online refreshes the state
  // (FR-018), so let that settle before the test's own default is installed.
  getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
  useConnection().reportResult({ ok: true, data: {} })
  await flushPromises()
  getPlayerStateMock.mockReset()
  // A rolled-back equip or select looks at the server once; by default it can't be reached.
  getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
  resetPlayerState()
})

// ─── Request ids and retries ─────────────────────────────────────────────────

describe("request ids", () => {
  it("makes one request id per attempt and sends it with the action", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue(success(buildPlayerStateDto({ diamonds: 8 })))
    const actions = usePlayerActions()

    await actions.upgradeItem(toItemId("sword"))
    await actions.upgradeItem(toItemId("sword"))

    expect(calls()).toEqual([
      { requestId: "request-1", action: { type: "upgradeItem", itemId: "sword" } },
      { requestId: "request-2", action: { type: "upgradeItem", itemId: "sword" } },
    ])
  })

  it("retries once after a network error with the same request id", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    sendActionMock
      .mockResolvedValueOnce(unreachable())
      .mockResolvedValueOnce(success(buildPlayerStateDto({ gold: 40 })))
    const actions = usePlayerActions()

    const outcome = await actions.dismantleItem(toItemId("sword"))

    expect(outcome.ok).toBe(true)
    expect(calls().map((call) => call.requestId)).toEqual(["request-1", "request-1"])
    expect(useGameState().state.gold).toBe(40)
  })

  it("retries a timeout too, and gives up after one retry", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "timeout" } })
    const actions = usePlayerActions()

    const outcome = await actions.dismantleItem(toItemId("sword"))

    expect(calls()).toHaveLength(2)
    expect(outcome).toMatchObject({ ok: false, kind: "network" })
    expect(outcome.ok ? "" : outcome.message).toBe(playerMessageFor("timeout"))
  })

  it("does not retry a refusal, and a new attempt gets a new request id", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue(refused(409, "ITEM_NOT_FOUND"))
    const actions = usePlayerActions()

    await actions.dismantleItem(toItemId("sword"))
    await actions.dismantleItem(toItemId("sword"))

    expect(calls().map((call) => call.requestId)).toEqual(["request-1", "request-2"])
  })

  it("does not retry while the browser is offline", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "offline" } })

    const outcome = await usePlayerActions().dismantleItem(toItemId("sword"))

    expect(calls()).toHaveLength(1)
    expect(outcome.ok ? "" : outcome.message).toBe(playerMessageFor("offline"))
  })
})

// ─── Actions that wait for the server ────────────────────────────────────────

describe("upgrade, dismantle and unlock", () => {
  it("upgrade changes nothing until the server answers, then shows the server's state", async () => {
    seedPlayerState({ diamonds: 10, inventory: [makeItem("sword")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const game = useGameState()

    const pendingOutcome = usePlayerActions().upgradeItem(toItemId("sword"))

    expect(game.state.diamonds).toBe(10)
    expect(game.state.inventory[0].level).toBe(2)
    reply.resolve(
      success(
        buildPlayerStateDto({ diamonds: 8, inventory: [{ ...makeItem("sword"), level: 3 }] }),
        {
          kind: "upgrade",
          success: true,
          previousLevel: 2,
          newLevel: 3,
          leveledDown: false,
          spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
        }
      )
    )
    const outcome = await pendingOutcome

    expect(outcome).toMatchObject({ ok: true, result: { kind: "upgrade", newLevel: 3 } })
    expect(game.state.diamonds).toBe(8)
    expect(game.state.inventory[0].level).toBe(3)
  })

  it("dismantle keeps the item until the server answers", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const game = useGameState()

    const pendingOutcome = usePlayerActions().dismantleItem(toItemId("sword"))
    expect(game.state.inventory).toHaveLength(1)
    reply.resolve(
      success(buildPlayerStateDto({ gold: 12 }), {
        kind: "dismantle",
        refund: { gold: 12, diamonds: 0 },
      })
    )
    await pendingOutcome

    expect(game.state.inventory).toHaveLength(0)
    expect(game.state.gold).toBe(12)
  })

  it("rankUpSkillNode sends the selected hero and the node, and waits", async () => {
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: xpForLevel(4) } })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const game = useGameState()

    const pendingOutcome = usePlayerActions().rankUpSkillNode("vitality")
    expect(game.state.skillTree.mage?.vitality).toBeUndefined()
    reply.resolve(
      success(
        buildPlayerStateDto({
          selectedHeroId: "mage",
          heroXp: { mage: xpForLevel(4) },
          skillTree: { mage: { vitality: 1 } },
        })
      )
    )
    await pendingOutcome

    expect(calls()[0].action).toEqual({
      type: "rankUpSkillNode",
      heroId: "mage",
      nodeId: "vitality",
    })
    expect(game.state.skillTree.mage?.vitality).toBe(1)
    expect(game.state.heroProgression.mage.passivePoints).toBe(2)
  })

  it("keeps the state and returns the refusal's text when the server refuses", async () => {
    seedPlayerState({ diamonds: 1, inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue(refused(409, "NOT_ENOUGH_DIAMONDS"))
    const actions = usePlayerActions()

    const outcome = await actions.upgradeItem(toItemId("sword"))

    expect(outcome).toMatchObject({
      ok: false,
      kind: "refused",
      code: "NOT_ENOUGH_DIAMONDS",
      message: playerMessageFor("NOT_ENOUGH_DIAMONDS"),
    })
    expect(useGameState().state.diamonds).toBe(1)
    expect(actions.noticeFor("upgrade")).toBe(playerMessageFor("NOT_ENOUGH_DIAMONDS"))
  })
})

// ─── enhanceItem (feature 011 T009) ──────────────────────────────────────────

describe("enhanceItem", () => {
  const rolled = [{ kind: "atkPct" as const, value: 7 }]

  it("sends the action and shows the server's state", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 2 },
      inventory: [makeItem("helmet", "helmet")],
    })
    sendActionMock.mockResolvedValue(
      success(buildPlayerStateDto({ materials: { enhancement_stone: 1 } }), {
        kind: "enhance",
        options: rolled,
      })
    )

    const outcome = await usePlayerActions().enhanceItem(toItemId("helmet"))

    expect(outcome).toEqual({ ok: true, result: { kind: "enhance", options: rolled } })
    expect(calls()[0].action).toEqual({ type: "enhanceItem", itemId: "helmet" })
    expect(useGameState().state.materials.enhancement_stone).toBe(1)
  })

  it("shows a refusal in the enhancement scope and keeps the state", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 0 },
      inventory: [makeItem("helmet", "helmet")],
    })
    sendActionMock.mockResolvedValue(refused(409, "NOT_ENOUGH_STONES"))
    const actions = usePlayerActions()

    const outcome = await actions.enhanceItem(toItemId("helmet"))

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "NOT_ENOUGH_STONES" })
    expect(actions.noticeFor("enhancement")).toBe(playerMessageFor("NOT_ENOUGH_STONES"))
    expect(actions.noticeFor("upgrade")).toBeNull()
  })

  it("is pending in the enhancement scope while in flight", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 1 },
      inventory: [makeItem("helmet", "helmet")],
    })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()

    const pendingOutcome = actions.enhanceItem(toItemId("helmet"))
    expect(actions.pending.value.has("enhanceItem")).toBe(true)
    expect(actions.isPending("enhancement")).toBe(true)
    expect(actions.isPending("upgrade")).toBe(false)

    reply.resolve(success(buildPlayerStateDto(), { kind: "enhance", options: rolled }))
    await pendingOutcome
    expect(actions.isPending("enhancement")).toBe(false)
  })

  it("refuses a locked item locally in the enhancement scope", async () => {
    seedPlayerState({
      inventory: [makeItem("helmet", "helmet")],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [toItemId("helmet")] },
    })
    const actions = usePlayerActions()

    const outcome = await actions.enhanceItem(toItemId("helmet"))

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "ITEM_IN_RUN" })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(actions.noticeFor("enhancement")).toBe(playerMessageFor("ITEM_IN_RUN"))
  })

  it("is refused locally while a run is on another device", async () => {
    seedPlayerState({
      inventory: [makeItem("helmet", "helmet")],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const actions = usePlayerActions()

    const outcome = await actions.enhanceItem(toItemId("helmet"))

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(actions.noticeFor("enhancement")).toBe(playerMessageFor("run-elsewhere"))
  })
})

// ─── resetItemOptions (feature 011 T020) ─────────────────────────────────────

describe("resetItemOptions", () => {
  const enhancedHelmet = () =>
    ({ ...makeItem("helmet", "helmet"), options: [{ kind: "atkPct", value: 7 }] }) as Item

  it("sends the action and shows the server's state", async () => {
    seedPlayerState({ materials: { purity_stone: 2 }, inventory: [enhancedHelmet()] })
    sendActionMock.mockResolvedValue(
      success(buildPlayerStateDto({ materials: { purity_stone: 1 } }), { kind: "resetOptions" })
    )

    const outcome = await usePlayerActions().resetItemOptions(toItemId("helmet"))

    expect(outcome).toEqual({ ok: true, result: { kind: "resetOptions" } })
    expect(calls()[0].action).toEqual({ type: "resetItemOptions", itemId: "helmet" })
    expect(useGameState().state.materials.purity_stone).toBe(1)
  })

  it("shows a refusal in the enhancement scope", async () => {
    seedPlayerState({ materials: { purity_stone: 0 }, inventory: [enhancedHelmet()] })
    sendActionMock.mockResolvedValue(refused(409, "NOT_ENOUGH_PURITY_STONES"))
    const actions = usePlayerActions()

    const outcome = await actions.resetItemOptions(toItemId("helmet"))

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "NOT_ENOUGH_PURITY_STONES" })
    expect(actions.noticeFor("enhancement")).toBe(playerMessageFor("NOT_ENOUGH_PURITY_STONES"))
    expect(actions.noticeFor("upgrade")).toBeNull()
  })

  it("is pending in the enhancement scope while in flight", async () => {
    seedPlayerState({ materials: { purity_stone: 1 }, inventory: [enhancedHelmet()] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()

    const pendingOutcome = actions.resetItemOptions(toItemId("helmet"))
    expect(actions.pending.value.has("resetItemOptions")).toBe(true)
    expect(actions.isPending("enhancement")).toBe(true)

    reply.resolve(success(buildPlayerStateDto(), { kind: "resetOptions" }))
    await pendingOutcome
    expect(actions.isPending("enhancement")).toBe(false)
  })

  it("refuses a locked item locally in the enhancement scope", async () => {
    seedPlayerState({
      inventory: [enhancedHelmet()],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [toItemId("helmet")] },
    })
    const actions = usePlayerActions()

    const outcome = await actions.resetItemOptions(toItemId("helmet"))

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "ITEM_IN_RUN" })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(actions.noticeFor("enhancement")).toBe(playerMessageFor("ITEM_IN_RUN"))
  })

  it("is refused locally while a run is on another device", async () => {
    seedPlayerState({
      inventory: [enhancedHelmet()],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const actions = usePlayerActions()

    const outcome = await actions.resetItemOptions(toItemId("helmet"))

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(actions.noticeFor("enhancement")).toBe(playerMessageFor("run-elsewhere"))
  })
})

// ─── Pending ─────────────────────────────────────────────────────────────────

describe("pending", () => {
  it("lists the action while it is in flight and clears it afterwards", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()

    const pendingOutcome = actions.upgradeItem(toItemId("sword"))
    expect(actions.pending.value.has("upgradeItem")).toBe(true)
    expect(actions.isPending("upgrade")).toBe(true)

    reply.resolve(success(buildPlayerStateDto()))
    await pendingOutcome
    expect(actions.pending.value.has("upgradeItem")).toBe(false)
    expect(actions.isPending("upgrade")).toBe(false)
  })

  it("clears it after a refusal too", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue(refused(409, "ITEM_NOT_FOUND"))
    const actions = usePlayerActions()

    await actions.dismantleItem(toItemId("sword"))

    expect(actions.pending.value.size).toBe(0)
  })

  it("refuses a repeat of the same action while it is pending, with no second request", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()

    const first = actions.upgradeItem(toItemId("sword"))
    const second = await actions.upgradeItem(toItemId("sword"))

    expect(second).toMatchObject({ ok: false, kind: "busy" })
    expect(calls()).toHaveLength(1)
    reply.resolve(success(buildPlayerStateDto()))
    await first
  })

  it("refuses another non-select action too, so responses can't cross", async () => {
    seedPlayerState({ inventory: [makeItem("sword"), makeItem("vest", "armor")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()

    const first = actions.upgradeItem(toItemId("sword"))
    const second = await actions.equip(toItemId("vest"), "warrior")

    expect(second).toMatchObject({ ok: false, kind: "busy" })
    expect(calls()).toHaveLength(1)
    reply.resolve(success(buildPlayerStateDto()))
    await first
  })
})

// ─── Class lock (feature 031, T006) ──────────────────────────────────────────

describe("class lock", () => {
  const makeBased = (id: string, baseId: string, slot: Item["slot"] = "weapon"): Item => ({
    ...makeItem(id, slot),
    baseId,
  })

  it("equip of a wrong-class item is refused locally with the class message and sends nothing", async () => {
    const bow = makeBased("bow", "dex_bow")
    seedPlayerState({ inventory: [bow] })
    const actions = usePlayerActions()

    const outcome = await actions.equip(bow.id, "warrior")

    const text = "Only the Archer can wear this."
    expect(text).toBe(wrongClassMessage("Archer"))
    expect(outcome).toEqual({ ok: false, kind: "refused", code: "ITEM_WRONG_CLASS", message: text })
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(useGameState().state.heroEquipment).toEqual({})
    expect(actions.noticeFor("equipment")).toBe(text)
    expect(actions.isPending("equipment")).toBe(false)
  })

  it("a server ITEM_WRONG_CLASS for an equip the client let through rolls back and shows the item's class message", async () => {
    // Artificial: the client mirror would refuse a real wrong-class equip first. This only proves
    // the message override and the rollback of the optimistic change.
    const sword = makeBased("sword", "dex_sword")
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(refused(409, "ITEM_WRONG_CLASS"))
    const actions = usePlayerActions()

    const outcome = await actions.equip(sword.id, "warrior")

    expect(outcome).toMatchObject({
      ok: false,
      kind: "refused",
      code: "ITEM_WRONG_CLASS",
      message: "Only the Warrior can wear this.",
    })
    expect(useGameState().state.heroEquipment.warrior?.weapon).toBeUndefined()
    expect(actions.noticeFor("equipment")).toBe("Only the Warrior can wear this.")
  })

  it("jewelry and own-class equips are unchanged", async () => {
    const ring = makeBased("ring", "might_ring", "ring")
    const helm = makeBased("helm", "plate_helm", "helmet")
    seedPlayerState({ inventory: [ring, helm] })
    sendActionMock.mockResolvedValue(success(buildPlayerStateDto({ inventory: [ring, helm] })))
    const actions = usePlayerActions()

    expect((await actions.equip(ring.id, "mage")).ok).toBe(true)
    expect((await actions.equip(helm.id, "warrior")).ok).toBe(true)

    expect(calls().map((call) => call.action)).toEqual([
      { type: "equip", itemId: "ring", heroId: "mage" },
      { type: "equip", itemId: "helm", heroId: "warrior" },
    ])
  })

  it("unequip of a legacy wrong-class item is sent normally", async () => {
    const robe = makeBased("robe", "cloth_robe", "armor")
    seedPlayerState({ inventory: [robe], heroEquipment: { warrior: { armor: robe.id } } })
    sendActionMock.mockResolvedValue(success(buildPlayerStateDto({ inventory: [robe] })))

    const outcome = await usePlayerActions().unequip("warrior", "armor")

    expect(outcome.ok).toBe(true)
    expect(calls().map((call) => call.action)).toEqual([
      { type: "unequip", heroId: "warrior", slot: "armor" },
    ])
  })
})

// ─── Optimistic equip ────────────────────────────────────────────────────────

describe("equip and unequip", () => {
  it("equip shows the item on the hero at once and then takes the server's state", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const game = useGameState()

    const pendingOutcome = usePlayerActions().equip(sword.id, "warrior")

    expect(game.state.heroEquipment.warrior?.weapon).toBe("sword")
    expect(calls()[0].action).toEqual({ type: "equip", itemId: "sword", heroId: "warrior" })
    reply.resolve(
      success(
        buildPlayerStateDto({
          inventory: [sword],
          heroEquipment: { warrior: { weapon: sword.id } },
        })
      )
    )
    await pendingOutcome
    expect(game.state.heroEquipment.warrior?.weapon).toBe("sword")
  })

  it("equip moves the item off another hero at once, as the rules do", async () => {
    // Jewelry: a weapon or armor piece cannot move between heroes (feature 031 class lock).
    const ring: Item = { ...makeItem("ring", "ring"), baseId: "might_ring" }
    seedPlayerState({ inventory: [ring], heroEquipment: { mage: { ring: ring.id } } })
    sendActionMock.mockReturnValue(deferred().promise)
    const game = useGameState()

    void usePlayerActions().equip(ring.id, "warrior")

    expect(game.state.heroEquipment.warrior?.ring).toBe("ring")
    expect(game.state.heroEquipment.mage?.ring).toBeUndefined()
  })

  it("equip rolls back when the server refuses, and shows the refusal text", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(refused(409, "ITEM_NOT_FOUND"))
    const actions = usePlayerActions()

    const outcome = await actions.equip(sword.id, "warrior")

    expect(outcome.ok).toBe(false)
    expect(useGameState().state.heroEquipment.warrior?.weapon).toBeUndefined()
    expect(actions.noticeFor("equipment")).toBe(playerMessageFor("ITEM_NOT_FOUND"))
  })

  it("equip rolls back when the request can't be delivered", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(unreachable())

    await usePlayerActions().equip(sword.id, "warrior")

    expect(useGameState().state.heroEquipment.warrior?.weapon).toBeUndefined()
  })

  it("unequip empties the slot at once and restores it on a refusal", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword], heroEquipment: { warrior: { weapon: sword.id } } })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const game = useGameState()

    const pendingOutcome = usePlayerActions().unequip("warrior", "weapon")
    expect(game.state.heroEquipment.warrior?.weapon).toBeUndefined()

    reply.resolve(refused(400, "INVALID_ACTION"))
    await pendingOutcome
    expect(game.state.heroEquipment.warrior?.weapon).toBe("sword")
  })

  it("sends nothing for an item the game doesn't have", async () => {
    seedPlayerState()

    const outcome = await usePlayerActions().equip(toItemId("ghost"), "warrior")

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "ITEM_NOT_FOUND" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sends nothing when unequipping an empty slot", async () => {
    seedPlayerState()

    const outcome = await usePlayerActions().unequip("warrior", "weapon")

    expect(outcome.ok).toBe(true)
    expect(sendActionMock).not.toHaveBeenCalled()
  })
})

// ─── Busy is visible (FR-028) ────────────────────────────────────────────────

describe("busy", () => {
  it("shows the busy text in the scope of the refused action", async () => {
    seedPlayerState({ inventory: [makeItem("sword"), makeItem("vest", "armor")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()

    const first = actions.upgradeItem(toItemId("sword"))
    await actions.equip(toItemId("vest"), "warrior")

    expect(actions.noticeFor("equipment")).toBe(playerMessageFor("busy"))
    reply.resolve(success(buildPlayerStateDto()))
    await first
  })

  it("takes the busy notice away when the action it waited for is done (FR-028)", async () => {
    seedPlayerState({ inventory: [makeItem("sword"), makeItem("vest", "armor")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()

    const first = actions.upgradeItem(toItemId("sword"))
    await actions.equip(toItemId("vest"), "warrior")
    await actions.dismantleItem(toItemId("sword"))
    expect(actions.noticeFor("equipment")).toBe(playerMessageFor("busy"))
    expect(actions.noticeFor("upgrade")).toBe(playerMessageFor("busy"))

    reply.resolve(success(buildPlayerStateDto()))
    await first

    expect(actions.noticeFor("equipment")).toBeNull()
    expect(actions.noticeFor("upgrade")).toBeNull()
  })

  it("keeps a refusal's text that replaced a busy notice", async () => {
    seedPlayerState({ inventory: [makeItem("sword"), makeItem("vest", "armor")] })
    const reply = deferred()
    sendActionMock.mockReturnValueOnce(reply.promise)
    const actions = usePlayerActions()

    const first = actions.upgradeItem(toItemId("sword"))
    await actions.dismantleItem(toItemId("sword"))
    reply.resolve(refused(409, "NOT_ENOUGH_DIAMONDS"))
    await first

    // The first action's own refusal is shown in its scope; the busy text is gone.
    expect(actions.noticeFor("upgrade")).toBe(playerMessageFor("NOT_ENOUGH_DIAMONDS"))
  })
})

// ─── A lost answer: roll back, then look at the server (T070, note 2) ────────

describe("rollback after a lost answer", () => {
  it("refreshes once after rolling back an equip whose answer was lost", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(unreachable())
    getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    await usePlayerActions().equip(sword.id, "warrior")

    expect(useGameState().state.heroEquipment.warrior?.weapon).toBeUndefined()
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
  })

  it("applies the server's newer state when the refresh finds the equip was made", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword], version: 1 })
    sendActionMock.mockResolvedValue(unreachable())
    getPlayerStateMock.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({
        inventory: [sword],
        heroEquipment: { warrior: { weapon: sword.id } },
        version: 2,
      }),
    })

    await usePlayerActions().equip(sword.id, "warrior")
    await vi.waitFor(() => expect(useGameState().state.heroEquipment.warrior?.weapon).toBe("sword"))
  })

  it("refreshes once after rolling back a selection whose answer was lost", async () => {
    seedPlayerState()
    sendActionMock.mockResolvedValue(unreachable())
    getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    await usePlayerActions().selectHero("mage")

    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
  })

  it("does not refresh after a refusal, which says the server was reached", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(refused(409, "ITEM_NOT_FOUND"))

    await usePlayerActions().equip(sword.id, "warrior")

    expect(getPlayerStateMock).not.toHaveBeenCalled()
  })

  it("does not refresh after a lost upgrade, which has no optimistic change to undo", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue(unreachable())

    await usePlayerActions().upgradeItem(toItemId("sword"))

    expect(getPlayerStateMock).not.toHaveBeenCalled()
  })
})

// ─── Connection status ───────────────────────────────────────────────────────

describe("connection status", () => {
  it("reports an unreachable server to useConnection", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const connection = useConnection()
    sendActionMock.mockResolvedValue(unreachable())

    await usePlayerActions().dismantleItem(toItemId("sword"))

    expect(connection.status.value).toBe("server-unreachable")
  })

  it("reports a working server after a network error that the retry got past", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const connection = useConnection()
    getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    sendActionMock
      .mockResolvedValueOnce(unreachable())
      .mockResolvedValueOnce(success(buildPlayerStateDto()))

    await usePlayerActions().dismantleItem(toItemId("sword"))

    expect(connection.status.value).toBe("online")
  })

  it("treats a refusal as proof that the server is reachable", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const connection = useConnection()
    getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    sendActionMock
      .mockResolvedValueOnce(unreachable())
      .mockResolvedValueOnce(refused(409, "ITEM_NOT_FOUND"))

    await usePlayerActions().dismantleItem(toItemId("sword"))
    await flushPromises()

    expect(connection.status.value).toBe("online")
  })
})

// ─── Offline guard (feature 007 T041, FR-018) ────────────────────────────────

describe("while not online", () => {
  const goOffline = (): void => {
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })
  }

  it("refuses every kind of action locally with the connection message and sends nothing", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    goOffline()
    const actions = usePlayerActions()
    const message = playerMessageFor("connection-required")

    const outcomes = await Promise.all([
      actions.upgradeItem(toItemId("sword")),
      actions.dismantleItem(toItemId("sword")),
      actions.rankUpSkillNode("node-1"),
      actions.equip(toItemId("sword"), "warrior"),
      actions.selectHero("mage"),
      actions.selectStage(toStageId("stage_2")),
      actions.selectDifficulty("hard"),
    ])

    for (const outcome of outcomes) {
      expect(outcome).toMatchObject({ ok: false, kind: "offline", message })
    }
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("shows the connection message in the action's scope, and changes nothing optimistically", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    goOffline()
    const actions = usePlayerActions()
    const heroBefore = useGameState().state.selectedHeroId

    await actions.selectHero("mage")
    await actions.dismantleItem(toItemId("sword"))

    expect(actions.noticeFor("hero")).toBe(playerMessageFor("connection-required"))
    expect(actions.noticeFor("upgrade")).toBe(playerMessageFor("connection-required"))
    expect(useGameState().state.selectedHeroId).toBe(heroBefore)
    expect(actions.isPending("hero")).toBe(false)
  })

  it("refreshes the player state when the connection comes back", async () => {
    seedPlayerState({ gold: 1 })
    goOffline()
    await nextTick()
    getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 99 }) })

    useConnection().reportResult({ ok: true, data: {} })
    await flushPromises()

    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
    expect(useGameState().state.gold).toBe(99)
  })

  it("does not refresh while the status stays online", async () => {
    seedPlayerState({ gold: 1 })

    useConnection().reportResult({ ok: true, data: {} })
    await flushPromises()

    expect(getPlayerStateMock).not.toHaveBeenCalled()
  })
})

// ─── Before the state is loaded, and after the account changed ───────────────

describe("state lifecycle", () => {
  it("refuses an action before the player state is loaded", async () => {
    clearState()

    const outcome = await usePlayerActions().selectHero("mage")

    expect(outcome).toMatchObject({ ok: false, kind: "not-ready" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("drops the answer of a request that was sent for an account that was cleared meanwhile (FR-023)", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const pendingOutcome = usePlayerActions().dismantleItem(toItemId("sword"))

    clearState()
    reply.resolve(success(buildPlayerStateDto({ gold: 999 })))
    const outcome = await pendingOutcome

    expect(outcome).toMatchObject({ ok: false, kind: "stale" })
    expect(useGameState().state.gold).toBe(0)
    expect(useGameState().isReady.value).toBe(false)
  })

  // T069 (spec Clarifications "newest state wins"): answers are ordered by the version the server
  // put in them, never by the order the requests were sent or the answers arrived.
  it("does not apply an older answer after a newer one (responses cross)", async () => {
    seedPlayerState({ inventory: [makeItem("sword")], version: 5 })
    const game = useGameState()
    const slowSelect = deferred()
    const fastDismantle = deferred()
    sendActionMock
      .mockReturnValueOnce(slowSelect.promise)
      .mockReturnValueOnce(fastDismantle.promise)
    const actions = usePlayerActions()

    const select = actions.selectHero("mage")
    const dismantle = actions.dismantleItem(toItemId("sword"))
    fastDismantle.resolve(
      success(buildPlayerStateDto({ gold: 30, selectedHeroId: "mage", version: 7 }))
    )
    await dismantle
    slowSelect.resolve(
      success(buildPlayerStateDto({ gold: 0, selectedHeroId: "mage", version: 6 }))
    )
    await select

    expect(game.state.gold).toBe(30)
  })

  it("applies the answer with the higher version even when its request was sent first", async () => {
    seedPlayerState({ inventory: [makeItem("sword")], version: 5 })
    const game = useGameState()
    const firstSentSelect = deferred()
    const laterSentDismantle = deferred()
    sendActionMock
      .mockReturnValueOnce(firstSentSelect.promise)
      .mockReturnValueOnce(laterSentDismantle.promise)
    const actions = usePlayerActions()

    const select = actions.selectHero("mage")
    const dismantle = actions.dismantleItem(toItemId("sword"))
    // The server handled the dismantle first (version 6) and the select second (version 7).
    laterSentDismantle.resolve(
      success(buildPlayerStateDto({ gold: 30, selectedHeroId: "warrior", version: 6 }))
    )
    await dismantle
    firstSentSelect.resolve(
      success(buildPlayerStateDto({ gold: 35, selectedHeroId: "mage", version: 7 }))
    )
    await select

    expect(game.state.gold).toBe(35)
    expect(game.state.selectedHeroId).toBe("mage")
  })

  it("a retried equip answered after a later select does not undo the select's newer state", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword], version: 5 })
    const game = useGameState()
    const retryAnswer = deferred()
    const selectAnswer = deferred()
    sendActionMock
      .mockResolvedValueOnce(unreachable())
      .mockReturnValueOnce(retryAnswer.promise)
      .mockReturnValueOnce(selectAnswer.promise)
    const actions = usePlayerActions()

    const equip = actions.equip(sword.id, "warrior")
    await vi.waitFor(() => expect(sendActionMock).toHaveBeenCalledTimes(2))
    // The failed first attempt marked the server unreachable; this scenario is about the order of
    // the answers, so the select must go out: the connection is back.
    useConnection().reportResult({ ok: true, data: {} })
    const select = actions.selectHero("mage")
    // The server applied the equip (version 6) and then the select (version 7).
    selectAnswer.resolve(
      success(
        buildPlayerStateDto({
          inventory: [sword],
          heroEquipment: { warrior: { weapon: sword.id } },
          selectedHeroId: "mage",
          version: 7,
        })
      )
    )
    await select
    retryAnswer.resolve(
      success(
        buildPlayerStateDto({
          inventory: [sword],
          heroEquipment: { warrior: { weapon: sword.id } },
          version: 6,
        })
      )
    )
    await equip

    expect(game.state.selectedHeroId).toBe("mage")
    expect(game.state.heroEquipment.warrior?.weapon).toBe("sword")
  })

  it("a retried equip answered after a later select: the equip's newer version is applied", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword], version: 5 })
    const game = useGameState()
    const retryAnswer = deferred()
    const selectAnswer = deferred()
    sendActionMock
      .mockResolvedValueOnce(unreachable())
      .mockReturnValueOnce(retryAnswer.promise)
      .mockReturnValueOnce(selectAnswer.promise)
    const actions = usePlayerActions()

    const equip = actions.equip(sword.id, "warrior")
    await vi.waitFor(() => expect(sendActionMock).toHaveBeenCalledTimes(2))
    // The failed first attempt marked the server unreachable; this scenario is about the order of
    // the answers, so the select must go out: the connection is back.
    useConnection().reportResult({ ok: true, data: {} })
    const select = actions.selectHero("mage")
    // The select was handled first (version 6, no equip yet); the retried equip is handled
    // after it (version 7) and answers later, with the newer version.
    selectAnswer.resolve(
      success(buildPlayerStateDto({ inventory: [sword], selectedHeroId: "mage", version: 6 }))
    )
    await select
    retryAnswer.resolve(
      success(
        buildPlayerStateDto({
          inventory: [sword],
          heroEquipment: { warrior: { weapon: sword.id } },
          selectedHeroId: "mage",
          version: 7,
        })
      )
    )
    await equip

    expect(game.state.heroEquipment.warrior?.weapon).toBe("sword")
    expect(game.state.selectedHeroId).toBe("mage")
  })

  it("a refresh answer older than an action answer is not applied", async () => {
    seedPlayerState({ inventory: [makeItem("sword")], version: 5 })
    const game = useGameState()
    let answerRefresh: (value: ApiResult<PlayerStateDto>) => void = () => undefined
    getPlayerStateMock.mockReturnValue(
      new Promise<ApiResult<PlayerStateDto>>((resolve) => {
        answerRefresh = resolve
      })
    )
    sendActionMock.mockResolvedValue(success(buildPlayerStateDto({ gold: 20, version: 7 })))
    const refreshing = game.refresh()

    await usePlayerActions().dismantleItem(toItemId("sword"))
    answerRefresh({ ok: true, data: buildPlayerStateDto({ gold: 10, version: 6 }) })
    await refreshing

    expect(game.state.gold).toBe(20)
  })
})

// ─── Selections: last intent wins (T025, R7) ─────────────────────────────────

describe("selections", () => {
  it("shows the selected hero at once and sends the request", async () => {
    seedPlayerState()
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const game = useGameState()

    const pendingOutcome = usePlayerActions().selectHero("mage")

    expect(game.state.selectedHeroId).toBe("mage")
    expect(calls()[0].action).toEqual({ type: "selectHero", heroId: "mage" })
    reply.resolve(success(buildPlayerStateDto({ selectedHeroId: "mage" })))
    expect(await pendingOutcome).toMatchObject({ ok: true })
    expect(game.state.selectedHeroId).toBe("mage")
  })

  it("rolls the hero back when the server refuses", async () => {
    seedPlayerState()
    sendActionMock.mockResolvedValue(refused(400, "INVALID_ACTION"))
    const actions = usePlayerActions()

    const outcome = await actions.selectHero("mage")

    expect(outcome.ok).toBe(false)
    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(actions.noticeFor("hero")).toBe(playerMessageFor("INVALID_ACTION"))
  })

  it("sends nothing for the hero that is already selected", async () => {
    seedPlayerState({ selectedHeroId: "mage" })

    const outcome = await usePlayerActions().selectHero("mage")

    expect(outcome.ok).toBe(true)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sends at most two requests when swiping through five heroes, and ends on the last", async () => {
    seedPlayerState()
    const first = deferred()
    sendActionMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(success(buildPlayerStateDto({ selectedHeroId: "archer" })))
    const game = useGameState()
    const actions = usePlayerActions()
    const swipes = ["mage", "archer", "warrior", "mage", "archer"]

    const outcomes = swipes.map((heroId) => actions.selectHero(heroId))
    expect(game.state.selectedHeroId).toBe("archer")
    expect(sendActionMock).toHaveBeenCalledTimes(1)

    first.resolve(success(buildPlayerStateDto({ selectedHeroId: "mage" })))
    const settled = await Promise.all(outcomes)

    expect(sendActionMock).toHaveBeenCalledTimes(2)
    expect(calls().map((call) => call.action)).toEqual([
      { type: "selectHero", heroId: "mage" },
      { type: "selectHero", heroId: "archer" },
    ])
    expect(calls()[0].requestId).not.toBe(calls()[1].requestId)
    expect(settled.every((outcome) => outcome.ok)).toBe(true)
    expect(game.state.selectedHeroId).toBe("archer")
  })

  it("never lets an older response overwrite a newer pending selection", async () => {
    seedPlayerState()
    const first = deferred()
    const second = deferred()
    sendActionMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const game = useGameState()
    const actions = usePlayerActions()

    void actions.selectHero("mage")
    void actions.selectHero("archer")
    first.resolve(success(buildPlayerStateDto({ selectedHeroId: "mage", gold: 5 })))
    await vi.waitFor(() => expect(sendActionMock).toHaveBeenCalledTimes(2))

    // The first answer is applied (the gold arrived), but the hero stays on the newer intent.
    expect(game.state.gold).toBe(5)
    expect(game.state.selectedHeroId).toBe("archer")
    second.resolve(success(buildPlayerStateDto({ selectedHeroId: "archer", gold: 5 })))
    await actions.settleSelections()
    expect(game.state.selectedHeroId).toBe("archer")
  })

  it("keeps the newest intent after a non-select answer carrying an older hero", async () => {
    seedPlayerState({ inventory: [makeItem("sword")] })
    const select = deferred()
    sendActionMock
      .mockReturnValueOnce(select.promise)
      .mockResolvedValueOnce(success(buildPlayerStateDto({ gold: 9 })))
    const game = useGameState()
    const actions = usePlayerActions()

    const selecting = actions.selectHero("mage")
    await actions.dismantleItem(toItemId("sword"))

    expect(game.state.gold).toBe(9)
    expect(game.state.selectedHeroId).toBe("mage")
    select.resolve(success(buildPlayerStateDto({ selectedHeroId: "mage", gold: 9 })))
    await selecting
  })

  it("goes on with the newest intent when an older one is refused", async () => {
    seedPlayerState()
    const first = deferred()
    sendActionMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(success(buildPlayerStateDto({ selectedHeroId: "archer" })))
    const game = useGameState()
    const actions = usePlayerActions()

    const older = actions.selectHero("mage")
    const newer = actions.selectHero("archer")
    first.resolve(refused(400, "INVALID_ACTION"))
    await Promise.all([older, newer])

    expect(calls().map((call) => call.action)).toEqual([
      { type: "selectHero", heroId: "mage" },
      { type: "selectHero", heroId: "archer" },
    ])
    expect(game.state.selectedHeroId).toBe("archer")
  })

  it("rolls back to the server's hero when the last request fails", async () => {
    seedPlayerState({ selectedHeroId: "mage" })
    const first = deferred()
    sendActionMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(refused(400, "INVALID_ACTION"))
    const game = useGameState()
    const actions = usePlayerActions()

    void actions.selectHero("archer")
    void actions.selectHero("warrior")
    first.resolve(success(buildPlayerStateDto({ selectedHeroId: "archer" })))
    await actions.settleSelections()

    expect(game.state.selectedHeroId).toBe("archer")
  })

  it("applies the same rule to the stage", async () => {
    const stage2 = toStageId("stage_2")
    const stage3 = toStageId("stage_3")
    seedPlayerState({ unlockedStages: [toStageId("stage_1"), stage2, stage3] })
    const first = deferred()
    sendActionMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(success(buildPlayerStateDto({ selectedStageId: stage3 })))
    const game = useGameState()
    const actions = usePlayerActions()

    void actions.selectStage(stage2)
    void actions.selectStage(toStageId("stage_1"))
    void actions.selectStage(stage3)
    expect(game.state.selectedStage).toBe(stage3)
    first.resolve(success(buildPlayerStateDto({ selectedStageId: stage2 })))
    await actions.settleSelections()

    expect(sendActionMock).toHaveBeenCalledTimes(2)
    expect(calls()[1].action).toEqual({ type: "selectStage", stageId: stage3 })
    expect(game.state.selectedStage).toBe(stage3)
  })

  it("applies the same rule to the difficulty", async () => {
    seedPlayerState()
    const first = deferred()
    sendActionMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(success(buildPlayerStateDto({ selectedDifficulty: "normal" })))
    const game = useGameState()
    const actions = usePlayerActions()

    void actions.selectDifficulty("hard")
    void actions.selectDifficulty("normal")
    void actions.selectDifficulty("hard")
    void actions.selectDifficulty("normal")
    first.resolve(success(buildPlayerStateDto({ selectedDifficulty: "hard" })))
    await actions.settleSelections()

    expect(game.state.selectedDifficulty).toBe("normal")
    expect(sendActionMock.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it("settleSelections resolves at once when nothing is pending", async () => {
    seedPlayerState()

    await expect(usePlayerActions().settleSelections()).resolves.toBeUndefined()
  })

  it("settleSelections waits for the selection in flight", async () => {
    seedPlayerState()
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const actions = usePlayerActions()
    void actions.selectHero("mage")
    let settled = false

    const settling = actions.settleSelections().then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)

    reply.resolve(success(buildPlayerStateDto({ selectedHeroId: "mage" })))
    await settling
    expect(settled).toBe(true)
  })

  it("drops the answer of a selection sent for an account that was cleared meanwhile", async () => {
    seedPlayerState()
    const reply = deferred()
    sendActionMock.mockReturnValue(reply.promise)
    const pendingOutcome = usePlayerActions().selectHero("mage")

    clearState()
    reply.resolve(success(buildPlayerStateDto({ selectedHeroId: "mage" })))
    await pendingOutcome

    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(useGameState().isReady.value).toBe(false)
  })
})

// ─── Items granted by a running run (FR-010a, T074) ──────────────────────────

describe("items in a running run", () => {
  // sameDevice: true because this is the device that plays the run. On another device every
  // action answers RUN_ELSEWHERE before the item check (FR-014b), covered further down.
  const seedLocked = (item: Item): void => {
    seedPlayerState({
      inventory: [item],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [item.id] },
    })
  }

  it("refuses equip, upgrade and dismantle of a locked item locally and sends nothing", async () => {
    const sword = makeItem("sword")
    seedLocked(sword)
    const actions = usePlayerActions()
    const text = playerMessageFor("ITEM_IN_RUN")
    expect(text).not.toBe(playerMessageFor("INTERNAL"))

    const equipOutcome = await actions.equip(sword.id, "warrior")
    expect(equipOutcome).toMatchObject({
      ok: false,
      kind: "refused",
      code: "ITEM_IN_RUN",
      message: text,
    })
    expect(actions.noticeFor("equipment")).toBe(text)
    expect(useGameState().state.heroEquipment.warrior?.weapon).toBeUndefined()

    const upgradeOutcome = await actions.upgradeItem(sword.id)
    expect(upgradeOutcome).toMatchObject({ ok: false, kind: "refused", code: "ITEM_IN_RUN" })
    expect(actions.noticeFor("upgrade")).toBe(text)

    const dismantleOutcome = await actions.dismantleItem(sword.id)
    expect(dismantleOutcome).toMatchObject({ ok: false, kind: "refused", code: "ITEM_IN_RUN" })

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(getPlayerStateMock).not.toHaveBeenCalled()
    expect(actions.isPending("equipment")).toBe(false)
  })

  it("still lets a locked item's neighbours and unequip through", async () => {
    const locked = makeItem("locked")
    const free = makeItem("free", "armor")
    seedPlayerState({
      inventory: [locked, free],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [locked.id] },
    })
    sendActionMock.mockResolvedValue(
      success(
        buildPlayerStateDto({
          inventory: [locked, free],
          heroEquipment: { warrior: { armor: free.id } },
        })
      )
    )

    const outcome = await usePlayerActions().equip(free.id, "warrior")

    expect(outcome.ok).toBe(true)
    expect(calls()).toHaveLength(1)
  })

  it("shows the same text on a server refusal and refreshes once", async () => {
    const sword = makeItem("sword")
    // The state is stale: it doesn't know the item is locked.
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(refused(409, "ITEM_IN_RUN"))
    getPlayerStateMock.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({
        inventory: [sword],
        // The device that plays the run (sameDevice: true) is the one that gets ITEM_IN_RUN.
        activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [sword.id] },
      }),
    })
    const actions = usePlayerActions()

    const outcome = await actions.dismantleItem(sword.id)

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "ITEM_IN_RUN" })
    expect(actions.noticeFor("upgrade")).toBe(playerMessageFor("ITEM_IN_RUN"))
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(useGameState().isItemLocked(sword.id)).toBe(true))
  })

  it("rolls an optimistic equip back on a server ITEM_IN_RUN and refreshes once", async () => {
    const sword = makeItem("sword")
    seedPlayerState({ inventory: [sword] })
    sendActionMock.mockResolvedValue(refused(409, "ITEM_IN_RUN"))

    await usePlayerActions().equip(sword.id, "warrior")

    expect(useGameState().state.heroEquipment.warrior?.weapon).toBeUndefined()
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
  })
})

// ─── A run on another device (FR-014b, R17, T083) ────────────────────────────

describe("a run on another device", () => {
  const seedViewOnly = (overrides: Parameters<typeof seedPlayerState>[0] = {}): void => {
    seedPlayerState({
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
      ...overrides,
    })
  }
  const text = playerMessageFor("run-elsewhere")

  it("has its own text, different from the generic one", () => {
    expect(text).toBe("A run is in progress on another device. Changes are paused until it ends.")
    expect(playerMessageFor("RUN_ACTIVE")).toBe(text)
  })

  it("refuses every action locally and sends nothing", async () => {
    const sword = makeItem("sword")
    seedViewOnly({ inventory: [sword], heroEquipment: { warrior: { weapon: sword.id } } })
    const actions = usePlayerActions()

    const outcomes = await Promise.all([
      actions.equip(sword.id, "warrior"),
      actions.unequip("warrior", "weapon"),
      actions.selectHero("mage"),
      actions.selectStage(toStageId("stage_2")),
      actions.selectDifficulty("hard"),
      actions.rankUpSkillNode("node-1"),
      actions.upgradeItem(sword.id),
      actions.dismantleItem(sword.id),
    ])

    for (const outcome of outcomes) {
      expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere", message: text })
    }
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(getPlayerStateMock).not.toHaveBeenCalled()
  })

  it("shows the text in each action's scope notice", async () => {
    seedViewOnly({ inventory: [makeItem("sword")] })
    const actions = usePlayerActions()

    await actions.equip(toItemId("sword"), "warrior")
    await actions.selectHero("mage")
    await actions.selectStage(toStageId("stage_2"))
    await actions.rankUpSkillNode("node-1")
    await actions.upgradeItem(toItemId("sword"))

    for (const scope of ["equipment", "hero", "stage", "skills", "upgrade"] as const) {
      expect(actions.noticeFor(scope)).toBe(text)
    }
  })

  it("clears the view-only notices when the lobby is usable again, and only those", async () => {
    seedPlayerState()
    const actions = usePlayerActions()
    sendActionMock.mockResolvedValue(refused(409, "STAGE_LOCKED"))
    await actions.selectStage(toStageId("stage_2"))
    const stageNotice = playerMessageFor("STAGE_LOCKED")
    expect(actions.noticeFor("stage")).toBe(stageNotice)
    seedPlayerState({
      version: 1000,
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    await actions.selectHero("mage")
    expect(actions.noticeFor("hero")).toBe(text)

    seedPlayerState({ version: 1001, activeRunRef: null })
    await nextTick()

    expect(useGameState().runElsewhere.value).toBe(false)
    expect(actions.noticeFor("hero")).toBeNull()
    expect(actions.noticeFor("stage")).toBe(stageNotice)
  })

  it("refuses unequip of an empty slot instead of reporting success", async () => {
    seedViewOnly()

    const outcome = await usePlayerActions().unequip("warrior", "weapon")

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere", message: text })
  })

  it("answers RUN_ELSEWHERE, not ITEM_NOT_FOUND, for an item the lobby doesn't know", async () => {
    seedViewOnly()

    const outcome = await usePlayerActions().equip(toItemId("missing"), "warrior")

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
  })

  it("answers RUN_ELSEWHERE, not ITEM_IN_RUN, for the run's own items", async () => {
    const sword = makeItem("sword")
    seedViewOnly({
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [sword.id] },
    })
    const actions = usePlayerActions()

    for (const outcome of [
      await actions.equip(sword.id, "warrior"),
      await actions.upgradeItem(sword.id),
      await actions.dismantleItem(sword.id),
    ]) {
      expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere", message: text })
    }
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("applies no optimistic change and leaves no pending intent", async () => {
    const sword = makeItem("sword")
    seedViewOnly({ inventory: [sword], version: 5 })
    const actions = usePlayerActions()

    await actions.equip(sword.id, "warrior")
    await actions.selectHero("mage")

    expect(useGameState().state.heroEquipment.warrior?.weapon).toBeUndefined()
    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(actions.isPending("hero")).toBe(false)
    expect(actions.isPending("equipment")).toBe(false)
    // No intent is left, so the server's selection shows when the next state arrives.
    useGameState().applyServerState(buildPlayerStateDto({ selectedHeroId: "mage", version: 6 }))
    expect(useGameState().state.selectedHeroId).toBe("mage")
  })

  it("checks the view-only flag before the connection", async () => {
    seedViewOnly()
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })

    const outcome = await usePlayerActions().selectHero("mage")

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
  })

  it("on the run's own device, checks not ready, then offline, then the run's item lock", async () => {
    const sword = makeItem("sword")
    seedPlayerState({
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [sword.id] },
    })
    const actions = usePlayerActions()

    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })
    expect(await actions.equip(sword.id, "warrior")).toMatchObject({ kind: "offline" })
    expect(await actions.upgradeItem(sword.id)).toMatchObject({ kind: "offline" })
    expect(await actions.dismantleItem(sword.id)).toMatchObject({ kind: "offline" })

    clearState()
    expect(await actions.equip(sword.id, "warrior")).toMatchObject({ kind: "not-ready" })
    expect(await actions.upgradeItem(sword.id)).toMatchObject({ kind: "not-ready" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("shows the same text on a server RUN_ACTIVE and refreshes once", async () => {
    // A stale lobby: it doesn't know yet that a run started elsewhere.
    seedPlayerState({ inventory: [makeItem("sword")] })
    sendActionMock.mockResolvedValue(refused(409, "RUN_ACTIVE"))
    getPlayerStateMock.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
      }),
    })
    const actions = usePlayerActions()

    const outcome = await actions.dismantleItem(toItemId("sword"))

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "RUN_ACTIVE", message: text })
    expect(actions.noticeFor("upgrade")).toBe(text)
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(useGameState().runElsewhere.value).toBe(true))
  })

  it("shows the same text on a server RUN_ACTIVE for a selection, rolls it back and refreshes", async () => {
    seedPlayerState()
    sendActionMock.mockResolvedValue(refused(409, "RUN_ACTIVE"))
    getPlayerStateMock.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
      }),
    })
    const actions = usePlayerActions()

    const outcome = await actions.selectHero("mage")

    expect(outcome).toMatchObject({ ok: false, kind: "refused", code: "RUN_ACTIVE", message: text })
    expect(actions.noticeFor("hero")).toBe(text)
    expect(useGameState().state.selectedHeroId).toBe("warrior")
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
  })
})

// ─── Tutorial event (feature 044 T003, research R5) ──────────────────────────

describe("sendTutorialEvent", () => {
  it("posts a tour event once and applies the answer's done tours (Revision 1)", async () => {
    seedPlayerState({ tutorialToursDone: [] })
    sendActionMock.mockResolvedValue(
      success(buildPlayerStateDto({ tutorialToursDone: ["skills"] }))
    )

    const outcome = await sendTutorialEvent("skillsTourDone")

    expect(outcome.ok).toBe(true)
    expect(calls()).toEqual([
      { requestId: "request-1", action: { type: "tutorial", event: "skillsTourDone" } },
    ])
    expect(useGameState().state.tutorialToursDone).toEqual(["skills"])
  })

  it("posts the event once with a request id and applies the answer's state", async () => {
    seedPlayerState({ tutorialStep: "tourDone" })
    sendActionMock.mockResolvedValue(success(buildPlayerStateDto({ tutorialStep: "finished" })))

    const outcome = await sendTutorialEvent("finish")

    expect(outcome.ok).toBe(true)
    expect(calls()).toEqual([
      { requestId: "request-1", action: { type: "tutorial", event: "finish" } },
    ])
    expect(useGameState().state.tutorialStep).toBe("finished")
  })

  it("is also handed out by usePlayerActions()", async () => {
    seedPlayerState({ tutorialStep: "notStarted" })
    sendActionMock.mockResolvedValue(success(buildPlayerStateDto({ tutorialStep: "tourDone" })))

    await usePlayerActions().sendTutorialEvent("tourDone")

    expect(calls()[0].action).toEqual({ type: "tutorial", event: "tourDone" })
  })

  it("retries once after a network error with the same request id", async () => {
    seedPlayerState({ tutorialStep: "notStarted" })
    sendActionMock
      .mockResolvedValueOnce(unreachable())
      .mockResolvedValueOnce(success(buildPlayerStateDto({ tutorialStep: "tourDone" })))

    const outcome = await sendTutorialEvent("tourDone")

    expect(outcome.ok).toBe(true)
    expect(calls().map((call) => call.requestId)).toEqual(["request-1", "request-1"])
  })

  it("is refused locally while the lobby is view-only, and sends nothing", async () => {
    seedPlayerState({
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })

    const outcome = await sendTutorialEvent("finish")

    expect(outcome).toMatchObject({ ok: false, kind: "run-elsewhere" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("is refused locally while offline, and sends nothing", async () => {
    seedPlayerState({})
    useConnection().reportResult({ ok: false, error: { kind: "unreachable" } })

    const outcome = await sendTutorialEvent("finish")

    expect(outcome).toMatchObject({ ok: false, kind: "offline" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("is refused locally before the state is loaded, and sends nothing", async () => {
    clearState()

    const outcome = await sendTutorialEvent("finish")

    expect(outcome).toMatchObject({ ok: false, kind: "not-ready" })
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sets the tutorial notice when the server refuses", async () => {
    seedPlayerState({})
    sendActionMock.mockResolvedValue(refused(400, "INVALID_ACTION"))

    const outcome = await sendTutorialEvent("restart")

    expect(outcome).toMatchObject({ ok: false, kind: "refused" })
    expect(usePlayerActions().noticeFor("tutorial")).toBe(playerMessageFor("INVALID_ACTION"))
  })
})
