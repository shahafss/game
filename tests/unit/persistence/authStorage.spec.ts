import { describe, it, expect } from "vitest"
import { Preferences } from "@capacitor/preferences"
import {
  loadAuthRecord,
  updateAuthRecord,
  createPreferencesTokenStore,
} from "@/composables/usePersistence"
import type { AccountDto } from "@/types/api"
import type { TokenSetV1 } from "@/types/auth"

const AUTH_KEY = "gem-survivor.auth.v1"
const TOKENS_KEY = "gem-survivor.tokens.v1"
const PENDING_KEY = "gem-survivor.pending-logout.v1"

const DEFAULT_RECORD = { version: 1, guestReminderSeen: false, account: null, endedReason: null }

const guestAccount: AccountDto = {
  id: "account-1",
  kind: "guest",
  email: null,
  emailVerified: false,
  createdAt: "2026-10-13T10:00:00.000Z",
  hasProgress: false,
}

const tokenSet: TokenSetV1 = {
  version: 1,
  accessToken: "access-1",
  accessTokenExpiresAt: "2026-10-13T10:10:00.000Z",
  refreshToken: "refresh-1",
  accountId: "account-1",
}

const setRaw = (key: string, value: string) => Preferences.set({ key, value })
const getRaw = async (key: string) => (await Preferences.get({ key })).value

describe("loadAuthRecord", () => {
  it("returns the defaults for an empty store", async () => {
    expect(await loadAuthRecord()).toEqual(DEFAULT_RECORD)
  })

  it("returns the defaults for corrupt JSON", async () => {
    await setRaw(AUTH_KEY, "NOT_JSON{")
    expect(await loadAuthRecord()).toEqual(DEFAULT_RECORD)
  })

  it("keeps hasProgress, and treats a missing or invalid value as true (research R11)", async () => {
    await setRaw(
      AUTH_KEY,
      JSON.stringify({ ...DEFAULT_RECORD, account: { ...guestAccount, hasProgress: true } })
    )
    expect((await loadAuthRecord()).account?.hasProgress).toBe(true)

    await setRaw(
      AUTH_KEY,
      JSON.stringify({ ...DEFAULT_RECORD, account: { ...guestAccount, hasProgress: false } })
    )
    expect((await loadAuthRecord()).account?.hasProgress).toBe(false)

    const { hasProgress: _omitted, ...legacyAccount } = guestAccount
    await setRaw(AUTH_KEY, JSON.stringify({ ...DEFAULT_RECORD, account: legacyAccount }))
    expect((await loadAuthRecord()).account?.hasProgress).toBe(true)

    await setRaw(
      AUTH_KEY,
      JSON.stringify({ ...DEFAULT_RECORD, account: { ...guestAccount, hasProgress: "no" } })
    )
    expect((await loadAuthRecord()).account?.hasProgress).toBe(true)
  })

  it("drops an account with an empty id but keeps the other fields", async () => {
    await setRaw(
      AUTH_KEY,
      JSON.stringify({
        version: 1,
        guestReminderSeen: true,
        account: { ...guestAccount, id: "" },
        endedReason: "expired",
      })
    )
    expect(await loadAuthRecord()).toEqual({
      version: 1,
      guestReminderSeen: true,
      account: null,
      endedReason: "expired",
    })
  })

  it.each([
    ["expired", "expired"],
    ["invalid", "invalid"],
    ["guest", "guest"],
    ["revoked", null],
    [42, null],
    [null, null],
  ])("normalizes endedReason %j to %j", async (stored, expected) => {
    await setRaw(AUTH_KEY, JSON.stringify({ ...DEFAULT_RECORD, endedReason: stored }))
    expect((await loadAuthRecord()).endedReason).toBe(expected)
  })

  it("reads from the documented key", async () => {
    await setRaw(AUTH_KEY, JSON.stringify({ ...DEFAULT_RECORD, guestReminderSeen: true }))
    expect((await loadAuthRecord()).guestReminderSeen).toBe(true)
  })

  // Feature 007 T045 (FR-019, research R11): the welcome screen is gone with its flag.
  it("defaults guestReminderSeen to false, and to false for a value that is not true", async () => {
    expect((await loadAuthRecord()).guestReminderSeen).toBe(false)
    await setRaw(AUTH_KEY, JSON.stringify({ ...DEFAULT_RECORD, guestReminderSeen: "yes" }))
    expect((await loadAuthRecord()).guestReminderSeen).toBe(false)
  })

  it("ignores a welcomeSeen left by feature 006, and drops it on the next write", async () => {
    await setRaw(AUTH_KEY, JSON.stringify({ ...DEFAULT_RECORD, welcomeSeen: true }))
    expect(await loadAuthRecord()).toEqual(DEFAULT_RECORD)
    expect("welcomeSeen" in (await loadAuthRecord())).toBe(false)

    await updateAuthRecord({ guestReminderSeen: true })
    expect(JSON.parse((await getRaw(AUTH_KEY)) ?? "null")).toEqual({
      ...DEFAULT_RECORD,
      guestReminderSeen: true,
    })
  })
})

describe("updateAuthRecord", () => {
  it("writes under the documented key", async () => {
    await updateAuthRecord({ guestReminderSeen: true })
    expect(JSON.parse((await getRaw(AUTH_KEY)) ?? "null")).toEqual({
      ...DEFAULT_RECORD,
      guestReminderSeen: true,
    })
  })

  it("re-reads before writing, so another tab's change is kept", async () => {
    await setRaw(
      AUTH_KEY,
      JSON.stringify({ ...DEFAULT_RECORD, guestReminderSeen: false, account: guestAccount })
    )
    const result = await updateAuthRecord({ guestReminderSeen: true })
    expect(result).toEqual({ ...DEFAULT_RECORD, guestReminderSeen: true, account: guestAccount })
    expect(await loadAuthRecord()).toEqual(result)
  })
})

describe("createPreferencesTokenStore", () => {
  it("round-trips a token set", async () => {
    const store = createPreferencesTokenStore()
    await store.save(tokenSet)
    expect(await store.load()).toEqual(tokenSet)
    expect(JSON.parse((await getRaw(TOKENS_KEY)) ?? "null")).toEqual(tokenSet)
  })

  it("loads null when empty", async () => {
    expect(await createPreferencesTokenStore().load()).toBeNull()
  })

  it("loads a legacy set without an account id as unknown", async () => {
    const { accountId: _dropped, ...legacy } = tokenSet
    await setRaw(TOKENS_KEY, JSON.stringify(legacy))
    expect(await createPreferencesTokenStore().load()).toEqual({ ...tokenSet, accountId: null })
  })

  it.each([42, "", null, {}])("loads a set with an invalid account id (%j) as unknown", async (bad) => {
    await setRaw(TOKENS_KEY, JSON.stringify({ ...tokenSet, accountId: bad }))
    expect(await createPreferencesTokenStore().load()).toEqual({ ...tokenSet, accountId: null })
  })

  it.each(["accessToken", "accessTokenExpiresAt", "refreshToken"] as const)(
    "loads null when %s is empty",
    async (field) => {
      await setRaw(TOKENS_KEY, JSON.stringify({ ...tokenSet, [field]: "" }))
      expect(await createPreferencesTokenStore().load()).toBeNull()
    }
  )

  it("loads null when the expiry does not parse", async () => {
    await setRaw(TOKENS_KEY, JSON.stringify({ ...tokenSet, accessTokenExpiresAt: "soon" }))
    expect(await createPreferencesTokenStore().load()).toBeNull()
  })

  it("loads null for corrupt JSON", async () => {
    await setRaw(TOKENS_KEY, "{oops")
    expect(await createPreferencesTokenStore().load()).toBeNull()
  })

  it("clear removes the key", async () => {
    const store = createPreferencesTokenStore()
    await store.save(tokenSet)
    await store.clear()
    expect(await getRaw(TOKENS_KEY)).toBeNull()
    expect(await store.load()).toBeNull()
  })

  it("takes pending revocations in order and empties the list", async () => {
    const store = createPreferencesTokenStore()
    await store.addPendingRevocation("r1")
    await store.addPendingRevocation("r2")
    expect(await getRaw(PENDING_KEY)).not.toBeNull()
    expect(await store.takePendingRevocations()).toEqual(["r1", "r2"])
    expect(await store.takePendingRevocations()).toEqual([])
  })

  it("treats a corrupt pending list as empty", async () => {
    await setRaw(PENDING_KEY, "not json")
    expect(await createPreferencesTokenStore().takePendingRevocations()).toEqual([])
  })
})

// Feature 007 T026: there is no save to isolate from anymore (SaveFileV1 is retired); the old
// "save isolation" cases that called persistSave, loadSave and wipeSave are deleted. What is left to
// guard is that the auth writes leave the legacy save key (read only by T050) alone.
describe("legacy save isolation", () => {
  it("auth writes leave the legacy save key as it was", async () => {
    const legacySave = JSON.stringify({ version: 1, gold: 321, diamonds: 7 })
    await setRaw("gem-survivor.save.v1", legacySave)

    const store = createPreferencesTokenStore()
    await store.save(tokenSet)
    await store.addPendingRevocation("r1")
    await updateAuthRecord({ guestReminderSeen: true, account: guestAccount })
    await store.clear()

    expect(await getRaw("gem-survivor.save.v1")).toBe(legacySave)
  })
})
