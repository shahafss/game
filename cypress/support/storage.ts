// Save storage helpers for E2E specs (research R7b).
// On the web, @capacitor/preferences stores keys under a "CapacitorStorage." prefix,
// so the app's real save lives under SAVE_STORAGE_KEY. Only `import type` from src/ is
// allowed here: the Cypress bundler does not resolve the "@/" alias at run time.
import type { SaveFileV1, MidRunSnapshot } from "../../src/types/save"
import type { Item } from "../../src/types/item"
import type { ItemId, StageId } from "../../src/types/ids"
import type { AuthRecordV1, TokenSetV1 } from "../../src/types/auth"

export const SAVE_STORAGE_KEY = "CapacitorStorage.gem-survivor.save.v1"
export const AUTH_STORAGE_KEY = "CapacitorStorage.gem-survivor.auth.v1"
export const TOKENS_STORAGE_KEY = "CapacitorStorage.gem-survivor.tokens.v1"

const SEED_STAGE_ID = "stage_1" as StageId

/** Reads and parses the persisted save, or null when absent or unparsable. */
export const readSave = (win: Window): SaveFileV1 | null => {
  const raw = win.localStorage.getItem(SAVE_STORAGE_KEY)
  if (raw === null) return null
  try {
    return JSON.parse(raw) as SaveFileV1
  } catch {
    return null
  }
}

/**
 * Returns an `onBeforeLoad` callback that writes the save before the app boots.
 * Always seed this way: writing after cy.visit races the app's debounced save.
 * Contains no `cy` calls, so it is safe inside `cy.visit(..., { onBeforeLoad })`.
 */
export const seedSave =
  (save: SaveFileV1): ((win: Window) => void) =>
  (win: Window): void => {
    win.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save))
  }

/** Builds a valid V1 save literal (no runtime import from src/), merged with overrides. */
export const buildSeedSave = (overrides: Partial<SaveFileV1> = {}): SaveFileV1 => ({
  version: 1,
  gold: 0,
  diamonds: 0,
  passivePoints: 0,
  inventory: [],
  heroEquipment: {},
  selectedHeroId: "warrior",
  heroProgression: {},
  skillTree: {},
  highestWave: 0,
  updatedAt: Date.now(),
  unlockedStages: [SEED_STAGE_ID],
  selectedStage: SEED_STAGE_ID,
  selectedDifficulty: "normal",
  activeRun: null,
  ...overrides,
})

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
  currentWave: 2,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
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

/** Builds an auth record literal (welcome screen already seen, no account), merged with overrides. */
export const buildSeedAuthRecord = (overrides: Partial<AuthRecordV1> = {}): AuthRecordV1 => ({
  version: 1,
  welcomeSeen: true,
  account: null,
  endedReason: null,
  ...overrides,
})

/** Builds a token set literal; the values are opaque to the client, so any strings work. */
export const buildSeedTokenSet = (overrides: Partial<TokenSetV1> = {}): TokenSetV1 => ({
  version: 1,
  accessToken: "seed-access-token",
  accessTokenExpiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  refreshToken: "seed-refresh-token",
  accountId: null,
  ...overrides,
})

/**
 * Returns an `onBeforeLoad` callback that writes the auth record and/or the token set before the
 * app boots. It runs after the global hook in e2e.ts, so it overwrites the default record.
 */
export const seedAuth =
  (seed: { record?: AuthRecordV1; tokens?: TokenSetV1 }): ((win: Window) => void) =>
  (win: Window): void => {
    if (seed.record) win.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(seed.record))
    if (seed.tokens) win.localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(seed.tokens))
  }
