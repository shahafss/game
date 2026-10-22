import { describe, it, expect } from "vitest"
import { Preferences } from "@capacitor/preferences"
import { loadOrCreateDeviceRecord } from "@/composables/usePersistence"
import { isUuid } from "@/api/uuid"

// Feature 007 T018 (data-model.md "Client local records"): the install's device key. Made once,
// sent only as the X-Device-Key header, never used for identity.

const DEVICE_KEY = "gem-survivor.device.v1"

const setRaw = (key: string, value: string) => Preferences.set({ key, value })
const getRaw = async (key: string) => (await Preferences.get({ key })).value

describe("loadOrCreateDeviceRecord", () => {
  it("creates a record with a UUID on first use and stores it", async () => {
    await Preferences.remove({ key: DEVICE_KEY })

    const record = await loadOrCreateDeviceRecord()

    expect(record.version).toBe(1)
    expect(isUuid(record.deviceKey)).toBe(true)
    expect(JSON.parse((await getRaw(DEVICE_KEY)) ?? "null")).toEqual(record)
  })

  it("returns the stored record on later calls", async () => {
    await Preferences.remove({ key: DEVICE_KEY })
    const first = await loadOrCreateDeviceRecord()

    const second = await loadOrCreateDeviceRecord()

    expect(second).toEqual(first)
  })

  it("keeps an existing valid record untouched", async () => {
    const stored = { version: 1, deviceKey: "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c" }
    await setRaw(DEVICE_KEY, JSON.stringify(stored))

    expect(await loadOrCreateDeviceRecord()).toEqual(stored)
    expect(JSON.parse((await getRaw(DEVICE_KEY)) ?? "null")).toEqual(stored)
  })

  it("makes one key when called twice at the same time", async () => {
    await Preferences.remove({ key: DEVICE_KEY })

    const [first, second] = await Promise.all([
      loadOrCreateDeviceRecord(),
      loadOrCreateDeviceRecord(),
    ])

    expect(second).toEqual(first)
    expect(JSON.parse((await getRaw(DEVICE_KEY)) ?? "null")).toEqual(first)
  })

  it.each([
    ["corrupt JSON", "NOT_JSON{"],
    ["a non-object", JSON.stringify("hello")],
    [
      "an unknown version",
      JSON.stringify({ version: 2, deviceKey: "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c" }),
    ],
    ["a missing key", JSON.stringify({ version: 1 })],
    ["a key that is not a UUID", JSON.stringify({ version: 1, deviceKey: "device-1" })],
  ])("makes a new record when the stored one is %s", async (_label, raw) => {
    await setRaw(DEVICE_KEY, raw)

    const record = await loadOrCreateDeviceRecord()

    expect(record.version).toBe(1)
    expect(isUuid(record.deviceKey)).toBe(true)
    expect(JSON.parse((await getRaw(DEVICE_KEY)) ?? "null")).toEqual(record)
  })

  it("is a record of only version and deviceKey", async () => {
    await Preferences.remove({ key: DEVICE_KEY })
    const record = await loadOrCreateDeviceRecord()
    expect(Object.keys(record).sort()).toEqual(["deviceKey", "version"])
  })
})
