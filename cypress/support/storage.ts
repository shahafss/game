// Storage helpers for E2E specs (research R7b, R14). The player's progress lives on the server
// (feature 007); the browser keeps only the session, the device key and the active-run record.
// On the web, @capacitor/preferences stores keys under a "CapacitorStorage." prefix.
// Only `import type` from src/ is allowed here: the Cypress bundler does not resolve the "@/"
// alias at run time.
import type { ActiveRunRecordV1, MidRunSnapshot } from "../../src/types/save"
import type { Item } from "../../src/types/item"
import type { ItemId, StageId } from "../../src/types/ids"
import type { AuthRecordV1, TokenSetV1 } from "../../src/types/auth"

export const DEVICE_STORAGE_KEY = "CapacitorStorage.gem-survivor.device.v1"
export const ACTIVE_RUN_STORAGE_KEY = "CapacitorStorage.gem-survivor.active-run.v1"
/** Left by versions before feature 007; its presence shows the fresh-start notice. */
export const LEGACY_SAVE_STORAGE_KEY = "CapacitorStorage.gem-survivor.save.v1"
export const AUTH_STORAGE_KEY = "CapacitorStorage.gem-survivor.auth.v1"
export const TOKENS_STORAGE_KEY = "CapacitorStorage.gem-survivor.tokens.v1"

/** The active-run record the app keeps in the browser, or null (missing or unreadable). */
export const readActiveRunRecord = (win: Window): ActiveRunRecordV1 | null => {
  try {
    const raw = win.localStorage.getItem(ACTIVE_RUN_STORAGE_KEY)
    return raw === null ? null : (JSON.parse(raw) as ActiveRunRecordV1)
  } catch {
    return null
  }
}

const SEED_STAGE_ID = "stage_1" as StageId
const SEED_ACCOUNT_ID = "00000000-0000-4000-8000-000000000001"

/** Builds a minimal mid-run snapshot literal, merged with overrides. */
export const buildSeedRunSnapshot = (overrides: Partial<MidRunSnapshot> = {}): MidRunSnapshot => ({
  stageId: SEED_STAGE_ID,
  difficulty: "normal",
  elapsedTime: 60000,
  heroPosition: { x: 400, y: 300 },
  currentHp: 70,
  currentXp: 50,
  currentLevel: 2,
  collectedGold: 100,
  activeUpgrades: ["sharper_strikes"],
  // 0 keeps the seed consistent with spawnedRegular: 0. A later stage time with no spawns recorded
  // makes the resumed run catch up with hundreds of due enemies on top of the hero at once.
  stageTimeMs: 0,
  phase: { kind: "playing" },
  bossIndex: 0,
  bossesKilled: 0,
  kills: 0,
  firedEventCount: 0,
  spawnedRegular: 0,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  rngState: {
    spawn: [11, 12, 13, 14],
    combat: [21, 22, 23, 24],
    levelup: [31, 32, 33, 34],
    skills: [41, 42, 43, 44],
    dropChance: [51, 52, 53, 54],
  },
  nextGearDropIndex: 0,
  nextMiniChestIndex: 0,
  nextChestIndex: 0,
  ...overrides,
})

/** Builds a full weapon item literal; `baseId` is `dex_<weaponType>`. */
export const buildWeaponItem = (
  weaponType: "sword" | "bow" | "staff",
  overrides: Partial<Item> = {}
): Item => ({
  id: `test-${weaponType}` as ItemId,
  baseId: `dex_${weaponType}`,
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 12, attackSpeed: 0.25 },
  investedDiamonds: 0,
  weaponType,
  ...overrides,
})

/** Catalog entries mirrored as literals (no runtime import from src/); one per distinct name. */
const GEAR_TEMPLATES: ReadonlyArray<Pick<Item, "baseId" | "slot" | "baseStats" | "weaponType">> = [
  {
    baseId: "dex_sword",
    slot: "weapon",
    baseStats: { atk: 12, attackSpeed: 0.25 },
    weaponType: "sword",
  },
  { baseId: "dex_vest", slot: "armor", baseStats: { hp: 40, def: 4, attackSpeed: 0.1 } },
  { baseId: "dex_amulet", slot: "amulet", baseStats: { moveSpeed: 15, attackSpeed: 0.15 } },
  { baseId: "dex_ring", slot: "ring", baseStats: { critChance: 0.1, attackSpeed: 0.1 } },
  {
    baseId: "dex_bow",
    slot: "weapon",
    baseStats: { atk: 12, attackSpeed: 0.25 },
    weaponType: "bow",
  },
  {
    baseId: "dex_staff",
    slot: "weapon",
    baseStats: { atk: 12, attackSpeed: 0.25 },
    weaponType: "staff",
  },
]

const gearTemplateIndexById = new Map<string, number>()

/**
 * Builds a common gear item with the given id. Each new id (in order of first use) gets the next
 * catalog base, so up to six ids show different names on screen; match items by `id`, not by name.
 */
export const buildGearItem = (id: string): Item => {
  const knownIndex = gearTemplateIndexById.get(id)
  const templateIndex = knownIndex ?? gearTemplateIndexById.size % GEAR_TEMPLATES.length
  if (knownIndex === undefined) gearTemplateIndexById.set(id, templateIndex)
  return {
    id: id as ItemId,
    rarity: "common",
    level: 1,
    investedDiamonds: 0,
    ...GEAR_TEMPLATES[templateIndex],
  }
}

/** Builds an auth record literal (no account cached), merged with overrides. */
export const buildSeedAuthRecord = (overrides: Partial<AuthRecordV1> = {}): AuthRecordV1 => ({
  version: 1,
  guestReminderSeen: false,
  account: null,
  endedReason: null,
  ...overrides,
})

/** Builds a token set literal; the tokens are opaque to the client. Real sessions come from `cy.newGuestSession()`. */
export const buildSeedTokenSet = (overrides: Partial<TokenSetV1> = {}): TokenSetV1 => ({
  version: 1,
  accessToken: "seed-access-token",
  accessTokenExpiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  refreshToken: "seed-refresh-token",
  accountId: SEED_ACCOUNT_ID,
  ...overrides,
})

/**
 * Returns an `onBeforeLoad` callback that writes the auth record and/or the token set before the
 * app boots.
 */
export const seedAuth =
  (seed: { record?: AuthRecordV1; tokens?: TokenSetV1 }): ((win: Window) => void) =>
  (win: Window): void => {
    if (seed.record) win.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(seed.record))
    if (seed.tokens) win.localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(seed.tokens))
  }
