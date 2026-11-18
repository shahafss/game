import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { configureApi } from "@/api/http"
import * as runsApi from "@/api/runs"
import { toStageId } from "@/types/ids"
import {
  createFakeAdapter,
  createFakeTokenStore,
  buildTokenSet,
  authorizationOf,
  errorBody,
  reply,
} from "./apiTestKit"

// Feature 007 T018: one typed function per run endpoint (contracts/player-api.md, /dev/* too).

const setup = (handler = () => reply(200, {})) => {
  const fake = createFakeAdapter(handler)
  configureApi({
    tokenStore: createFakeTokenStore(buildTokenSet()),
    onSessionEnded: vi.fn(),
    adapter: fake.adapter,
  })
  return fake.calls
}

const RUN_ID = "9f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f"

interface EndpointCase {
  name: string
  call: () => Promise<unknown>
  method: string
  path: string
  body: unknown
}

const CASES: EndpointCase[] = [
  {
    name: "startRun",
    call: () =>
      runsApi.startRun({ requestId: "r-1", stageId: toStageId("stage_1"), difficulty: "normal" }),
    method: "post",
    path: "/runs",
    body: { requestId: "r-1", stageId: "stage_1", difficulty: "normal" },
  },
  {
    name: "startRun (dev run)",
    call: () =>
      runsApi.startRun({
        requestId: "r-1",
        stageId: toStageId("stage_1"),
        difficulty: "hard",
        dev: true,
      }),
    method: "post",
    path: "/runs",
    body: { requestId: "r-1", stageId: "stage_1", difficulty: "hard", dev: true },
  },
  // Feature 037 T003: the whole claim is the body, so a chest claim's piece reaches the server.
  {
    name: "claimLoot",
    call: () =>
      runsApi.claimLoot(RUN_ID, { kind: "chest", index: 2, piece: 3, stageTimeMs: 300_000 }),
    method: "post",
    path: `/runs/${RUN_ID}/claims`,
    body: { kind: "chest", index: 2, piece: 3, stageTimeMs: 300_000 },
  },
  {
    name: "pingRun",
    call: () => runsApi.pingRun(RUN_ID),
    method: "post",
    path: `/runs/${RUN_ID}/ping`,
    body: undefined,
  },
  {
    name: "resumeRun",
    call: () => runsApi.resumeRun(RUN_ID),
    method: "post",
    path: `/runs/${RUN_ID}/resume`,
    body: undefined,
  },
  {
    name: "endRun",
    call: () =>
      runsApi.endRun(RUN_ID, {
        requestId: "r-2",
        outcome: "victory",
        stageTimeMs: 900_000,
        bossesKilled: 3,
        killGold: 480,
      }),
    method: "post",
    path: `/runs/${RUN_ID}/end`,
    body: {
      requestId: "r-2",
      outcome: "victory",
      stageTimeMs: 900_000,
      bossesKilled: 3,
      killGold: 480,
    },
  },
  {
    name: "abandonRun",
    call: () => runsApi.abandonRun(RUN_ID, { requestId: "r-3" }),
    method: "post",
    path: `/runs/${RUN_ID}/abandon`,
    body: { requestId: "r-3" },
  },
  {
    name: "devGrant",
    call: () => runsApi.devGrant({ gold: 100, items: [{ baseId: "dex_sword", rarity: "rare" }] }),
    method: "post",
    path: "/dev/player/grant",
    body: { gold: 100, items: [{ baseId: "dex_sword", rarity: "rare" }] },
  },
  {
    name: "devReset",
    call: () => runsApi.devReset(),
    method: "post",
    path: "/dev/player/reset",
    body: undefined,
  },
  {
    name: "devClaimDebugItem",
    call: () => runsApi.devClaimDebugItem(RUN_ID, { baseId: "dex_bow", rarity: "epic" }),
    method: "post",
    path: `/dev/runs/${RUN_ID}/claim-debug-item`,
    body: { baseId: "dex_bow", rarity: "epic" },
  },
]

describe("src/api/runs", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(CASES)("$name sends the documented authenticated request", async (endpoint) => {
    const calls = setup()

    await endpoint.call()

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe(endpoint.method)
    expect(calls[0].url).toBe(endpoint.path)
    expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    const sentBody = calls[0].data === undefined ? undefined : JSON.parse(String(calls[0].data))
    expect(sentBody).toEqual(endpoint.body)
  })

  it("puts a run id with special characters into the path safely", async () => {
    const calls = setup()

    await runsApi.pingRun("a/b?c")

    expect(calls[0].url).toBe("/runs/a%2Fb%3Fc/ping")
  })

  it("pingRun resolves with no data on a 204", async () => {
    setup(() => reply(204))

    expect(await runsApi.pingRun(RUN_ID)).toEqual({ ok: true, data: undefined })
  })

  it("returns a refusal as a failure with the server's code", async () => {
    setup(() => reply(409, errorBody("RUN_ACTIVE")))

    const result = await runsApi.startRun({
      requestId: "r-1",
      stageId: toStageId("stage_1"),
      difficulty: "normal",
    })

    expect(result).toMatchObject({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "RUN_ACTIVE" } },
    })
  })
})
