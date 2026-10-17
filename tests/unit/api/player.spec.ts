import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { configureApi } from "@/api/http"
import * as playerApi from "@/api/player"
import { toItemId, toStageId } from "@/types/ids"
import type { PlayerAction } from "@/types/api"
import {
  createFakeAdapter,
  createFakeTokenStore,
  buildTokenSet,
  authorizationOf,
  errorBody,
  reply,
} from "./apiTestKit"

// Feature 007 T018: one typed function per player endpoint (contracts/player-api.md).

const REQUEST_ID = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"

const setup = (handler = () => reply(200, {})) => {
  const fake = createFakeAdapter(handler)
  configureApi({
    tokenStore: createFakeTokenStore(buildTokenSet()),
    onSessionEnded: vi.fn(),
    adapter: fake.adapter,
  })
  return fake.calls
}

const ACTIONS: PlayerAction[] = [
  { type: "equip", itemId: toItemId("item-1"), heroId: "warrior" },
  { type: "unequip", heroId: "warrior", slot: "weapon" },
  { type: "selectHero", heroId: "mage" },
  { type: "selectStage", stageId: toStageId("stage_2") },
  { type: "selectDifficulty", difficulty: "hard" },
  { type: "unlockSkillNode", heroId: "warrior", nodeId: "vitality_1" },
  { type: "upgradeItem", itemId: toItemId("item-1") },
  { type: "dismantleItem", itemId: toItemId("item-1") },
]

describe("src/api/player", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("getPlayerState sends an authenticated GET /player/state", async () => {
    const calls = setup()

    await playerApi.getPlayerState()

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("get")
    expect(calls[0].url).toBe("/player/state")
    expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    expect(calls[0].data).toBeUndefined()
  })

  it.each(ACTIONS)("sendAction sends the %j action with its request id", async (action) => {
    const calls = setup()

    await playerApi.sendAction(REQUEST_ID, action)

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("post")
    expect(calls[0].url).toBe("/player/actions")
    expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    expect(JSON.parse(String(calls[0].data))).toEqual({ requestId: REQUEST_ID, action })
  })

  it("returns the response body as data", async () => {
    const body = { state: { gold: 5 }, result: { kind: "ok" } }
    setup(() => reply(200, body))

    const result = await playerApi.sendAction(REQUEST_ID, ACTIONS[2])

    expect(result).toEqual({ ok: true, data: body })
  })

  it("returns a refusal as a failure with the server's code", async () => {
    setup(() => reply(409, errorBody("NOT_ENOUGH_DIAMONDS")))

    const result = await playerApi.sendAction(REQUEST_ID, ACTIONS[6])

    expect(result).toMatchObject({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_ENOUGH_DIAMONDS" } },
    })
  })
})
