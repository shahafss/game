import { randomUUID } from "node:crypto"
import { expect } from "vitest"
import type { Test } from "supertest"
import { AccessTokensService } from "../../src/auth/access-tokens.service"
import type { TestApp, TestSession } from "./testApp"
import type {
  EndRunRequest,
  EndRunResponse,
  RunClaim,
  RunClaimResponse,
  StartRunResponse,
} from "@/types/api"
import { toStageId } from "@/types/ids"

// Run flow helpers shared by several specs (feature 024 T009). They take everything as arguments,
// so a spec never needs another spec's closures. `runEnd.spec.ts` keeps its own copies.

/** A device key the helpers use when a test names none. */
export const DEFAULT_DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"

// A fresh access token for every call: tests move the clock by minutes, and the token of the
// session lives only 10 minutes of the test clock. `kind` is informational.
function authorized(
  testApp: TestApp,
  request: Test,
  session: TestSession,
  deviceKey: string
): Test {
  const { token } = testApp.app.get(AccessTokensService).issue({
    accountId: session.accountId,
    sessionId: session.sessionId,
    kind: "guest",
  })
  return request.set("Authorization", `Bearer ${token}`).set("X-Device-Key", deviceKey)
}

/**
 * Starts a run on stage 1 (normal) unless told otherwise. `POST /runs` takes no hero: the run is
 * for the player's selected hero and snapshots what that hero wears. To start a run with a worn
 * item, call `equipItem` for the selected hero first.
 */
export async function startRun(
  testApp: TestApp,
  session: TestSession,
  options: { stageId?: string; deviceKey?: string } = {}
): Promise<{ runId: string; deviceKey: string; response: StartRunResponse }> {
  const deviceKey = options.deviceKey ?? DEFAULT_DEVICE_KEY
  const response = await authorized(
    testApp,
    testApp.http.post("/runs").send({
      requestId: randomUUID(),
      stageId: toStageId(options.stageId ?? "stage_1"),
      difficulty: "normal",
    }),
    session,
    deviceKey
  )
  expect(response.status, JSON.stringify(response.body)).toBe(201)
  const body = response.body as StartRunResponse
  return { runId: body.runId, deviceKey, response: body }
}

/** Equips an item on a hero with the player's own `equip` action (before a run starts). */
export async function equipItem(
  testApp: TestApp,
  session: TestSession,
  itemId: string,
  heroId: string,
  deviceKey: string = DEFAULT_DEVICE_KEY
): Promise<void> {
  const response = await authorized(
    testApp,
    testApp.http.post("/player/actions").send({
      requestId: randomUUID(),
      action: { type: "equip", itemId, heroId },
    }),
    session,
    deviceKey
  )
  expect(response.status, JSON.stringify(response.body)).toBe(200)
}

/** Sends one claim of a run and expects it to be granted. */
export async function claimRun(
  testApp: TestApp,
  session: TestSession,
  runId: string,
  deviceKey: string,
  claims: RunClaim[]
): Promise<RunClaimResponse> {
  let last: RunClaimResponse | undefined
  for (const claim of claims) {
    const response = await authorized(
      testApp,
      testApp.http.post(`/runs/${runId}/claims`).send(claim),
      session,
      deviceKey
    )
    expect(response.status, JSON.stringify(response.body)).toBe(200)
    last = response.body as RunClaimResponse
  }
  if (!last) throw new Error("claimRun needs at least one claim")
  return last
}

/** Ends a run with the given report and expects the end to succeed. */
export async function endRun(
  testApp: TestApp,
  session: TestSession,
  runId: string,
  deviceKey: string,
  report: Omit<EndRunRequest, "requestId"> & { requestId?: string }
): Promise<EndRunResponse> {
  const response = await authorized(
    testApp,
    testApp.http.post(`/runs/${runId}/end`).send({ requestId: randomUUID(), ...report }),
    session,
    deviceKey
  )
  expect(response.status, JSON.stringify(response.body)).toBe(200)
  return response.body as EndRunResponse
}
