import { Preferences } from "@capacitor/preferences"
import type { SaveFile, SaveFileV1 } from "@/types/save"
import type { AccountDto } from "@/types/api"
import type { AuthRecordV1, TokenSetV1, TokenStore } from "@/types/auth"
import { createEmptySave, isSaveFileV1, normalizeSave } from "@/types/save"

const SAVE_KEY = "gem-survivor.save.v1"
const AUTH_KEY = "gem-survivor.auth.v1"
const TOKENS_KEY = "gem-survivor.tokens.v1"
const PENDING_LOGOUT_KEY = "gem-survivor.pending-logout.v1"

const hasLocalStorage = (): boolean => {
  try {
    return typeof window !== "undefined" && !!window.localStorage
  } catch {
    return false
  }
}

const readRaw = async (key: string): Promise<string | null> => {
  try {
    const result = await Preferences.get({ key })
    if (result.value !== null && result.value !== undefined) return result.value
  } catch {
    // fall through to localStorage
  }
  if (hasLocalStorage()) {
    return window.localStorage.getItem(key)
  }
  return null
}

const writeRaw = async (key: string, value: string): Promise<void> => {
  try {
    await Preferences.set({ key, value })
    return
  } catch {
    // fall through to localStorage
  }
  if (hasLocalStorage()) {
    window.localStorage.setItem(key, value)
  }
}

const clearRaw = async (key: string): Promise<void> => {
  try {
    await Preferences.remove({ key })
  } catch {
    // ignore
  }
  if (hasLocalStorage()) {
    window.localStorage.removeItem(key)
  }
}

export const loadSave = async (): Promise<SaveFileV1> => {
  const raw = await readRaw(SAVE_KEY)
  if (raw === null) return createEmptySave()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (isSaveFileV1(parsed)) return normalizeSave(parsed)
  } catch {
    // fall through to empty save
  }
  return createEmptySave()
}

export const persistSave = async (save: SaveFile): Promise<void> => {
  const serialized = JSON.stringify(save)
  await writeRaw(SAVE_KEY, serialized)
}

export const wipeSave = async (): Promise<void> => {
  await clearRaw(SAVE_KEY)
}

export interface DebouncedSaver {
  /**
   * Stage a save. Accepts a builder thunk so the (potentially expensive)
   * snapshot is only constructed once at flush time, even when schedule()
   * is called many times within the debounce window — e.g. during a flurry
   * of equip/unequip operations.
   */
  schedule: (build: () => SaveFile) => void
  flush: () => Promise<void>
  cancel: () => void
}

export const createDebouncedSaver = (delayMs = 250): DebouncedSaver => {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pendingBuild: (() => SaveFile) | null = null
  let flushing: Promise<void> | null = null

  const runFlush = async (): Promise<void> => {
    if (pendingBuild === null) return
    const build = pendingBuild
    pendingBuild = null
    await persistSave(build())
  }

  const schedule = (build: () => SaveFile): void => {
    pendingBuild = build
    if (timer !== null) return
    timer = setTimeout(() => {
      timer = null
      flushing = runFlush()
    }, delayMs)
  }

  const flush = async (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    if (flushing) await flushing
    await runFlush()
  }

  const cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    pendingBuild = null
  }

  return { schedule, flush, cancel }
}

// ─── Auth record and token store (feature 006, research R11) ─────────────────
// The auth record is non-secret UI state. The token set is secret and is only reached through
// the TokenStore interface, so M17 can replace this implementation with Keychain/Keystore.
// wipeSave() touches none of these keys.

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const createDefaultAuthRecord = (): AuthRecordV1 => ({
  version: 1,
  welcomeSeen: false,
  account: null,
  endedReason: null,
})

const normalizeAccount = (value: unknown): AccountDto | null => {
  if (!isRecord(value) || !isNonEmptyString(value.id)) return null
  if (value.kind !== "guest" && value.kind !== "email") return null
  return {
    id: value.id,
    kind: value.kind,
    email: typeof value.email === "string" ? value.email : null,
    emailVerified: value.emailVerified === true,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : "",
  }
}

export const normalizeAuthRecord = (value: unknown): AuthRecordV1 => {
  if (!isRecord(value)) return createDefaultAuthRecord()
  return {
    version: 1,
    welcomeSeen: value.welcomeSeen === true,
    account: normalizeAccount(value.account),
    endedReason: value.endedReason === "expired" ? "expired" : null,
  }
}

export const normalizeTokenSet = (value: unknown): TokenSetV1 | null => {
  if (!isRecord(value)) return null
  const { accessToken, accessTokenExpiresAt, refreshToken } = value
  if (!isNonEmptyString(accessToken) || !isNonEmptyString(refreshToken)) return null
  if (!isNonEmptyString(accessTokenExpiresAt)) return null
  if (Number.isNaN(Date.parse(accessTokenExpiresAt))) return null
  return { version: 1, accessToken, accessTokenExpiresAt, refreshToken }
}

const parseJson = (raw: string | null): unknown => {
  if (raw === null) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export const loadAuthRecord = async (): Promise<AuthRecordV1> =>
  normalizeAuthRecord(parseJson(await readRaw(AUTH_KEY)))

/** Read-modify-write: re-reads first so a stale tab cannot erase another tab's state. */
export const updateAuthRecord = async (change: Partial<AuthRecordV1>): Promise<AuthRecordV1> => {
  const current = await loadAuthRecord()
  const next: AuthRecordV1 = { ...current, ...change, version: 1 }
  await writeRaw(AUTH_KEY, JSON.stringify(next))
  return next
}

const readPendingRevocations = async (): Promise<string[]> => {
  const parsed = parseJson(await readRaw(PENDING_LOGOUT_KEY))
  return Array.isArray(parsed) ? parsed.filter(isNonEmptyString) : []
}

export const createPreferencesTokenStore = (): TokenStore => ({
  load: async () => normalizeTokenSet(parseJson(await readRaw(TOKENS_KEY))),
  save: (tokens) => writeRaw(TOKENS_KEY, JSON.stringify(tokens)),
  clear: () => clearRaw(TOKENS_KEY),
  addPendingRevocation: async (refreshToken) => {
    const pending = await readPendingRevocations()
    await writeRaw(PENDING_LOGOUT_KEY, JSON.stringify([...pending, refreshToken]))
  },
  takePendingRevocations: async () => {
    const pending = await readPendingRevocations()
    await clearRaw(PENDING_LOGOUT_KEY)
    return pending
  },
})
