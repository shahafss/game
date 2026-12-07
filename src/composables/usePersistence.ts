import { MATERIAL_FACTOR_FLOOR } from "@/data/materialDrops.config"
import { Preferences } from "@capacitor/preferences"
import type { AccountDto } from "@/types/api"
import type { AuthRecordV1, DeviceRecordV1, TokenSetV1, TokenStore } from "@/types/auth"
import { isUuid, randomUuid } from "@/api/uuid"
import { ENEMY_ARCHETYPES } from "@/data/enemies.config"
import { assertValidRngState } from "@/data/rng"
import { BOSS_COUNT, STAGE_LENGTH_MS, getStageById } from "@/data/stages.config"
import { OPTIONAL_RUN_STREAM_NAMES, REQUIRED_RUN_STREAM_NAMES } from "@/data/runRandom"
import type { EndRunRequest, RunClaim, RunEndOutcome } from "@/types/api"
import { STAT_KEYS } from "@/types/character"
import type { RunEffects } from "@/types/character"
import type { HeroLoadout } from "@/types/events"
import type { ActiveRunRecordV1, EnemySnapshot, MidRunSnapshot, SnapshotPhase } from "@/types/save"

const AUTH_KEY = "gem-survivor.auth.v1"
const TOKENS_KEY = "gem-survivor.tokens.v1"
const PENDING_LOGOUT_KEY = "gem-survivor.pending-logout.v1"
const DEVICE_KEY = "gem-survivor.device.v1"
const ACTIVE_RUN_KEY = "gem-survivor.active-run.v1"
/**
 * DEV-only device switch (feature 044): "1" keeps the new-player tutorial off. The E2E suite seeds
 * it (`cypress/support/server.ts` repeats the key, as Cypress cannot import this file).
 */
export const DEV_TUTORIAL_OFF_KEY = "gem-survivor.dev.tutorial-off"
// Left by versions before feature 007. The save is never parsed or sent anywhere (FR-027): its
// presence only triggers the fresh-start notice. Nothing reads the hero key anymore.
const LEGACY_SAVE_KEY = "gem-survivor.save.v1"
const LEGACY_HERO_KEY = "gem-survivor.hero"

/** True in a DEV build when the device switch is set; always false in production. */
export const isDevTutorialOff = (): boolean => {
  if (!import.meta.env.DEV) return false
  try {
    return window.localStorage.getItem(DEV_TUTORIAL_OFF_KEY) === "1"
  } catch {
    return false
  }
}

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

// ─── Auth record and token store (feature 006, research R11) ─────────────────
// The auth record is non-secret UI state. The token set is secret and is only reached through
// the TokenStore interface, so M17 can replace this implementation with Keychain/Keystore.
// The player's progress is not stored here at all: it lives on the server (feature 007).

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const createDefaultAuthRecord = (): AuthRecordV1 => ({
  version: 1,
  guestReminderSeen: false,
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
    // Unknown counts as progress, so a guest is never mistaken for an unused account (R11).
    hasProgress: typeof value.hasProgress === "boolean" ? value.hasProgress : true,
  }
}

export const normalizeAuthRecord = (value: unknown): AuthRecordV1 => {
  if (!isRecord(value)) return createDefaultAuthRecord()
  return {
    version: 1,
    // A `welcomeSeen` left by feature 006 is ignored here, and so dropped on the next write.
    guestReminderSeen: value.guestReminderSeen === true,
    account: normalizeAccount(value.account),
    endedReason:
      value.endedReason === "expired" ||
      value.endedReason === "invalid" ||
      value.endedReason === "guest"
        ? value.endedReason
        : null,
  }
}

export const normalizeTokenSet = (value: unknown): TokenSetV1 | null => {
  if (!isRecord(value)) return null
  const { accessToken, accessTokenExpiresAt, refreshToken } = value
  if (!isNonEmptyString(accessToken) || !isNonEmptyString(refreshToken)) return null
  if (!isNonEmptyString(accessTokenExpiresAt)) return null
  if (Number.isNaN(Date.parse(accessTokenExpiresAt))) return null
  // A set saved before `accountId` existed loads as unknown and gains the id on its next refresh.
  const accountId = isNonEmptyString(value.accountId) ? value.accountId : null
  return { version: 1, accessToken, accessTokenExpiresAt, refreshToken, accountId }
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

// ─── Device record (feature 007, data-model.md) ──────────────────────────────
// Made once per install. It only tells this install's runs from another device's.

const normalizeDeviceRecord = (value: unknown): DeviceRecordV1 | null => {
  if (!isRecord(value) || value.version !== 1 || !isUuid(value.deviceKey)) return null
  return { version: 1, deviceKey: value.deviceKey }
}

let deviceRecordInFlight: Promise<DeviceRecordV1> | null = null

const readOrCreateDeviceRecord = async (): Promise<DeviceRecordV1> => {
  const stored = normalizeDeviceRecord(parseJson(await readRaw(DEVICE_KEY)))
  if (stored !== null) return stored
  const created: DeviceRecordV1 = { version: 1, deviceKey: randomUuid() }
  await writeRaw(DEVICE_KEY, JSON.stringify(created))
  return created
}

/**
 * The device record, created on first use. A missing or damaged record is replaced by a new one.
 * Calls made at the same time share one creation, so a tab never ends up with two keys.
 */
export const loadOrCreateDeviceRecord = (): Promise<DeviceRecordV1> => {
  if (deviceRecordInFlight === null) {
    deviceRecordInFlight = readOrCreateDeviceRecord().finally(() => {
      deviceRecordInFlight = null
    })
  }
  return deviceRecordInFlight
}

// ─── Active run record (feature 007, data-model.md, research R6 and R10) ─────
// The one run this device is playing, or still has to report. It is the only gameplay data kept on
// the device, and it holds nothing the server does not already own except what is not yet sent.

const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

/**
 * A whole stage time in 0..L, where L is the length of the snapshot's own stage (data-model.md).
 * A stage id the build does not know falls back to the common length.
 */
const isStageTimeOf = (stageTimeMs: unknown, stageId: unknown): stageTimeMs is number => {
  if (!isNonNegativeInteger(stageTimeMs)) return false
  const stageLengthMs =
    (typeof stageId === "string" ? getStageById(stageId)?.stageLengthMs : undefined) ??
    STAGE_LENGTH_MS
  return stageTimeMs <= stageLengthMs
}

/** A whole number of bosses, 0..BOSS_COUNT (feature 015). */
const isBossCount = (value: unknown): value is number =>
  isNonNegativeInteger(value) && value <= BOSS_COUNT

/**
 * An enemy of a known type with finite position and HP; the optional XP and gold shares (splitter
 * copies, feature 016) are finite numbers when present. An unknown type, such as the type
 * removed in feature 016, fails, so the record is discarded (FR-031: no migration).
 */
const isEnemySnapshot = (value: unknown): value is EnemySnapshot =>
  isRecord(value) &&
  typeof value.archetypeId === "string" &&
  (ENEMY_ARCHETYPES as readonly string[]).includes(value.archetypeId) &&
  typeof value.isElite === "boolean" &&
  isFiniteNumber(value.x) &&
  isFiniteNumber(value.y) &&
  isFiniteNumber(value.hp) &&
  (value.xpValue === undefined || isFiniteNumber(value.xpValue)) &&
  (value.goldValue === undefined || isFiniteNumber(value.goldValue))

/** `playing`, or `bossFight` with a boss index 1..3 and a finite arena centre (feature 015). */
const isSnapshotPhase = (value: unknown): value is SnapshotPhase => {
  if (!isRecord(value)) return false
  if (value.kind === "playing") return true
  return (
    value.kind === "bossFight" &&
    isNonNegativeInteger(value.bossIndex) &&
    value.bossIndex >= 1 &&
    value.bossIndex <= BOSS_COUNT &&
    isFiniteNumber(value.arenaX) &&
    isFiniteNumber(value.arenaY)
  )
}

/** A chest claim names its piece (an integer >= 0, feature 037); no other claim has one. */
const isRunClaim = (value: unknown): value is RunClaim => {
  if (!isRecord(value)) return false
  const isChest = value.kind === "chest" || value.kind === "miniChest"
  return (
    (isChest ||
      value.kind === "gear" ||
      value.kind === "stone" ||
      value.kind === "purity" ||
      value.kind === "scroll") &&
    isNonNegativeInteger(value.index) &&
    isNonNegativeInteger(value.stageTimeMs) &&
    (isChest ? isNonNegativeInteger(value.piece) : value.piece === undefined)
  )
}

const isRunEndOutcome = (value: unknown): value is RunEndOutcome =>
  value === "victory" || value === "death" || value === "surrender"

const isEndRunRequest = (value: unknown): value is EndRunRequest =>
  isRecord(value) &&
  isNonEmptyString(value.requestId) &&
  isRunEndOutcome(value.outcome) &&
  isNonNegativeInteger(value.stageTimeMs) &&
  isBossCount(value.bossesKilled) &&
  isFiniteNumber(value.killGold) &&
  value.killGold >= 0

const hasValidRngStreams = (value: unknown): boolean => {
  if (!isRecord(value)) return false
  try {
    for (const name of REQUIRED_RUN_STREAM_NAMES) assertValidRngState(value[name])
    // A snapshot saved before feature 011 lacks the newer streams; one that has them must be valid.
    for (const name of OPTIONAL_RUN_STREAM_NAMES) {
      if (value[name] !== undefined) assertValidRngState(value[name])
    }
    return true
  } catch {
    return false
  }
}

/**
 * Checks the parts of a snapshot a restore reads. The seeding fields are required: without them
 * `RunScene` could not continue the run's numbers, so such a record is not resumable.
 */
const isMidRunSnapshot = (value: unknown): value is MidRunSnapshot => {
  if (!isRecord(value)) return false
  const { heroPosition } = value
  return (
    isNonEmptyString(value.stageId) &&
    isNonEmptyString(value.difficulty) &&
    isFiniteNumber(value.elapsedTime) &&
    isRecord(heroPosition) &&
    isFiniteNumber(heroPosition.x) &&
    isFiniteNumber(heroPosition.y) &&
    isFiniteNumber(value.currentHp) &&
    isFiniteNumber(value.currentXp) &&
    isNonNegativeInteger(value.currentLevel) &&
    isFiniteNumber(value.collectedGold) &&
    // Feature 015: a snapshot without a stage time fails here, so the record is discarded.
    isStageTimeOf(value.stageTimeMs, value.stageId) &&
    isSnapshotPhase(value.phase) &&
    isBossCount(value.bossIndex) &&
    isBossCount(value.bossesKilled) &&
    isNonNegativeInteger(value.kills) &&
    isNonNegativeInteger(value.firedEventCount) &&
    isNonNegativeInteger(value.spawnedRegular) &&
    Array.isArray(value.activeUpgrades) &&
    // Feature 016: forcedEntryCount is required; every enemy has a known type.
    isNonNegativeInteger(value.forcedEntryCount) &&
    Array.isArray(value.enemies) &&
    value.enemies.every(isEnemySnapshot) &&
    Array.isArray(value.loot) &&
    (value.pendingLevelUpChoices === null || Array.isArray(value.pendingLevelUpChoices)) &&
    hasValidRngStreams(value.rngState) &&
    isNonNegativeInteger(value.nextGearDropIndex) &&
    isNonNegativeInteger(value.nextMiniChestIndex) &&
    isNonNegativeInteger(value.nextChestIndex) &&
    // Added by feature 011: a snapshot saved before it has neither counter.
    (value.nextStoneDropIndex === undefined || isNonNegativeInteger(value.nextStoneDropIndex)) &&
    (value.nextPurityDropIndex === undefined || isNonNegativeInteger(value.nextPurityDropIndex)) &&
    // Added by feature 012: a snapshot saved before it has no scroll counter.
    (value.nextScrollDropIndex === undefined || isNonNegativeInteger(value.nextScrollDropIndex))
  )
}

const readMaterialFactor = (value: unknown): number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= MATERIAL_FACTOR_FLOOR &&
  value <= 1
    ? value
    : 1

// A Record over every RunEffects key: the compiler rejects a missing or extra key.
const RUN_EFFECT_KEY_TABLE: Record<keyof RunEffects, true> = {
  lifesteal: true,
  freezeChance: true,
  goldBonus: true,
  skillCooldownReduction: true,
}

const RUN_EFFECT_KEYS = Object.keys(RUN_EFFECT_KEY_TABLE) as (keyof RunEffects)[]

/**
 * True when the value has the shape the run needs from a loadout (feature 038): used on the start
 * answer and on the stored record. Item contents beyond the id are not checked.
 */
export const isHeroLoadout = (value: unknown): value is HeroLoadout => {
  if (!isRecord(value)) return false
  const { heroId, stats, inventory, equipped, effects } = value
  return (
    isNonEmptyString(heroId) &&
    isRecord(stats) &&
    STAT_KEYS.every((key) => isFiniteNumber(stats[key])) &&
    Array.isArray(inventory) &&
    inventory.every((item) => isRecord(item) && typeof item.id === "string") &&
    isRecord(equipped) &&
    Object.values(equipped).every((id) => typeof id === "string") &&
    isRecord(effects) &&
    RUN_EFFECT_KEYS.every((key) => isFiniteNumber(effects[key]))
  )
}

const readXpFactor = (value: unknown): number | undefined =>
  isFiniteNumber(value) && value > 0 && value <= 1 ? value : undefined

/** The record if it is valid, otherwise null (the caller then deletes it and resumes nothing). */
export const normalizeActiveRunRecord = (value: unknown): ActiveRunRecordV1 | null => {
  if (!isRecord(value) || value.version !== 1) return null
  const {
    accountId,
    runId,
    seed,
    status,
    snapshot,
    pendingClaims,
    confirmedClaimKeys,
    pendingEnd,
  } = value
  if (!isNonEmptyString(accountId) || !isNonEmptyString(runId) || !isNonEmptyString(seed)) {
    return null
  }
  if (status !== "running" && status !== "ending") return null
  if (snapshot !== null && !isMidRunSnapshot(snapshot)) return null
  if (!Array.isArray(pendingClaims) || !pendingClaims.every(isRunClaim)) return null
  if (!Array.isArray(confirmedClaimKeys) || !confirmedClaimKeys.every(isNonEmptyString)) return null
  if (pendingEnd !== null && !isEndRunRequest(pendingEnd)) return null
  const xpFactor = readXpFactor(value.xpFactor)
  return {
    version: 1,
    accountId,
    runId,
    seed,
    // Added by feature 012: an older record, or a damaged value, reads 1.
    materialFactor: readMaterialFactor(value.materialFactor),
    // Added by feature 038: a malformed field is dropped, never the record (pending claims live here).
    ...(isHeroLoadout(value.loadout) ? { loadout: value.loadout } : {}),
    ...(xpFactor !== undefined ? { xpFactor } : {}),
    status,
    snapshot,
    pendingClaims,
    confirmedClaimKeys,
    pendingEnd,
  }
}

/** The stored record, or null when there is none or it is damaged (a damaged one is deleted). */
export const loadActiveRunRecord = async (): Promise<ActiveRunRecordV1 | null> => {
  const raw = await readRaw(ACTIVE_RUN_KEY)
  if (raw === null) return null
  const record = normalizeActiveRunRecord(parseJson(raw))
  if (record === null) await clearRaw(ACTIVE_RUN_KEY)
  return record
}

export const saveActiveRunRecord = (record: ActiveRunRecordV1): Promise<void> =>
  writeRaw(ACTIVE_RUN_KEY, JSON.stringify(record))

export const clearActiveRunRecord = (): Promise<void> => clearRaw(ACTIVE_RUN_KEY)

// ─── Legacy save (feature 007, FR-027, research R10) ─────────────────────────
// Storage can throw (private mode, blocked storage): every call here swallows that, so a broken
// store never blocks the launch. No flag is kept: the notice shows until the save is deleted.

export const hasLegacySave = async (): Promise<boolean> => {
  try {
    return (await readRaw(LEGACY_SAVE_KEY)) !== null
  } catch {
    return false
  }
}

/** Nothing reads this key after feature 007, so it goes at every launch. */
export const deleteLegacyHeroKey = async (): Promise<void> => {
  try {
    await clearRaw(LEGACY_HERO_KEY)
  } catch {
    // ignore: a key that cannot be removed is harmless
  }
}

export const deleteLegacySave = async (): Promise<void> => {
  try {
    await clearRaw(LEGACY_SAVE_KEY)
  } catch {
    // ignore: the notice shows again on the next launch
  }
  await deleteLegacyHeroKey()
}
