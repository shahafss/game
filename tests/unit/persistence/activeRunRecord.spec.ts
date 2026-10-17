import { describe, it, expect } from "vitest"
import { Preferences } from "@capacitor/preferences"
import {
  clearActiveRunRecord,
  loadActiveRunRecord,
  saveActiveRunRecord,
} from "@/composables/usePersistence"
import { toStageId } from "@/types/ids"
import type { ActiveRunRecordV1, MidRunSnapshot } from "@/types/save"
import { buildRunRandomFields, TEST_RUN_SEED } from "../../helpers/runRandomFixture"

// Feature 007 T039 (data-model.md "Client local records", research R6): the one local run record.
// An invalid record is deleted and nothing is resumed; `status` and the pending fields round-trip.

const ACTIVE_RUN_KEY = "gem-survivor.active-run.v1"

const setRaw = (value: string) => Preferences.set({ key: ACTIVE_RUN_KEY, value })
const getRaw = async () => (await Preferences.get({ key: ACTIVE_RUN_KEY })).value

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 12000,
  heroPosition: { x: 5, y: 7 },
  currentHp: 80,
  currentXp: 3,
  currentLevel: 2,
  collectedGold: 15,
  activeUpgrades: [],
  currentWave: 2,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
})

const makeRecord = (overrides: Partial<ActiveRunRecordV1> = {}): ActiveRunRecordV1 => ({
  version: 1,
  accountId: "account-1",
  runId: "run-1",
  seed: TEST_RUN_SEED,
  status: "running",
  snapshot: makeSnapshot(),
  pendingClaims: [],
  confirmedClaimKeys: [],
  pendingEnd: null,
  ...overrides,
})

const storeRaw = async (value: unknown): Promise<void> => {
  await setRaw(JSON.stringify(value))
}

describe("ActiveRunRecordV1 storage", () => {
  it("loads nothing when no record is stored", async () => {
    expect(await loadActiveRunRecord()).toBeNull()
  })

  it("round-trips a running record with pending claims and confirmed keys", async () => {
    const record = makeRecord({
      pendingClaims: [
        { kind: "gear", index: 3, wave: 2 },
        { kind: "chest", index: 0, wave: 5 },
      ],
      confirmedClaimKeys: ["gear:0", "elite:1"],
    })

    await saveActiveRunRecord(record)

    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("round-trips an ending record with its end report", async () => {
    const record = makeRecord({
      status: "ending",
      pendingClaims: [{ kind: "elite", index: 1, wave: 4 }],
      pendingEnd: { requestId: "request-9", outcome: "death", survivedWaves: 4, killGold: 120 },
    })

    await saveActiveRunRecord(record)

    const loaded = await loadActiveRunRecord()
    expect(loaded).toEqual(record)
    expect(loaded?.status).toBe("ending")
    expect(loaded?.pendingEnd?.requestId).toBe("request-9")
  })

  it("accepts a record with no snapshot yet (a run that has not sent a heartbeat)", async () => {
    const record = makeRecord({ snapshot: null })
    await saveActiveRunRecord(record)
    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("accepts an ending record whose end report was delivered but that still holds claims", async () => {
    const record = makeRecord({
      status: "ending",
      pendingClaims: [{ kind: "gear", index: 7, wave: 3 }],
      pendingEnd: null,
    })
    await saveActiveRunRecord(record)
    expect(await loadActiveRunRecord()).toEqual(record)
  })

  it("clears the record", async () => {
    await saveActiveRunRecord(makeRecord())

    await clearActiveRunRecord()

    expect(await getRaw()).toBeNull()
    expect(await loadActiveRunRecord()).toBeNull()
  })
})

describe("ActiveRunRecordV1 validator: an invalid record is deleted and nothing is resumed", () => {
  const damaged: Array<[string, () => unknown]> = [
    ["a non-object", () => "hello"],
    ["an unknown version", () => ({ ...makeRecord(), version: 2 })],
    ["no account id", () => ({ ...makeRecord(), accountId: undefined })],
    ["an empty run id", () => ({ ...makeRecord(), runId: "" })],
    ["no seed", () => ({ ...makeRecord(), seed: undefined })],
    ["an unknown status", () => ({ ...makeRecord(), status: "paused" })],
    ["pending claims that are not a list", () => ({ ...makeRecord(), pendingClaims: "none" })],
    [
      "a claim of an unknown kind",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "weapon", index: 0, wave: 1 }] }),
    ],
    [
      "a claim with a negative index",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "gear", index: -1, wave: 1 }] }),
    ],
    [
      "a claim with a fractional wave",
      () => ({ ...makeRecord(), pendingClaims: [{ kind: "gear", index: 0, wave: 1.5 }] }),
    ],
    ["confirmed keys that are not strings", () => ({ ...makeRecord(), confirmedClaimKeys: [1, 2] })],
    [
      "an end report with an unknown outcome",
      () => ({
        ...makeRecord({ status: "ending" }),
        pendingEnd: { requestId: "r", outcome: "quit", survivedWaves: 1, killGold: 0 },
      }),
    ],
    [
      "an end report with no request id",
      () => ({
        ...makeRecord({ status: "ending" }),
        pendingEnd: { outcome: "death", survivedWaves: 1, killGold: 0 },
      }),
    ],
    ["a snapshot that is not an object", () => ({ ...makeRecord(), snapshot: 5 })],
    [
      "a snapshot without rngState",
      () => {
        const { rngState: _omitted, ...withoutRng } = makeSnapshot()
        return { ...makeRecord(), snapshot: withoutRng }
      },
    ],
    [
      "a snapshot with an incomplete rngState",
      () => {
        const snapshot = makeSnapshot()
        const [firstStream] = Object.keys(snapshot.rngState)
        const incomplete = { ...snapshot.rngState } as Record<string, unknown>
        delete incomplete[firstStream]
        return { ...makeRecord(), snapshot: { ...snapshot, rngState: incomplete } }
      },
    ],
    [
      "a snapshot without nextGearDropIndex",
      () => {
        const { nextGearDropIndex: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: rest }
      },
    ],
    [
      "a snapshot without nextEliteDropIndex",
      () => {
        const { nextEliteDropIndex: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: rest }
      },
    ],
    [
      "a snapshot without nextChestIndex",
      () => {
        const { nextChestIndex: _omitted, ...rest } = makeSnapshot()
        return { ...makeRecord(), snapshot: rest }
      },
    ],
    [
      "a snapshot with a negative drop counter",
      () => ({ ...makeRecord(), snapshot: { ...makeSnapshot(), nextChestIndex: -1 } }),
    ],
  ]

  it.each(damaged)("deletes the record with %s", async (_label, build) => {
    await storeRaw(build())

    expect(await loadActiveRunRecord()).toBeNull()
    expect(await getRaw()).toBeNull()
  })

  it("deletes a record that is not JSON", async () => {
    await setRaw("NOT_JSON{")

    expect(await loadActiveRunRecord()).toBeNull()
    expect(await getRaw()).toBeNull()
  })
})
