import { computed, reactive, readonly, ref, toRaw, watch } from "vue"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId, StageId } from "@/types/ids"
import type { CurrencyDelta } from "@/types/currency"
import type { CharacterStats } from "@/types/character"
import type { SaveFileV1, HeroProgressionEntry, MidRunSnapshot } from "@/types/save"
import { createEmptySave, DEFAULT_STAGE_ID, DEFAULT_DIFFICULTY } from "@/types/save"
import type { Difficulty } from "@/types/stages"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { createItem, type CreateItemOptions } from "@/data/itemFactory"
import {
  getHeroConfig,
  heroLevelFromXp,
  heroLevelBonusFromXp,
  DEFAULT_HERO_ID,
} from "@/data/heroes.config"
import { loadSave, persistSave, wipeSave, createDebouncedSaver } from "@/composables/usePersistence"
import { computeCharacterStats } from "@/composables/useCharacterStats"

// ─── Hero quick-sync ──────────────────────────────────────────────────────────
// A dedicated synchronous localStorage key for selectedHeroId only.
// The full save uses Capacitor Preferences (async), which means components
// that mount before hydration completes always saw DEFAULT_HERO_ID.
// This key is written on every hero change and read synchronously at module
// init, so the initial reactive state is correct before any component mounts.

const HERO_SYNC_KEY = "gem-survivor.hero"

function readHeroSync(): string {
  if (typeof window === "undefined") return DEFAULT_HERO_ID
  try {
    return window.localStorage?.getItem(HERO_SYNC_KEY) ?? DEFAULT_HERO_ID
  } catch {
    return DEFAULT_HERO_ID
  }
}

interface GameStateContainer {
  gold: number
  diamonds: number
  passivePoints: number
  inventory: Item[]
  /** heroId → slot → itemId. Inventory is global; loadouts are per-hero. */
  heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>
  selectedHeroId: string
  heroProgression: Record<string, HeroProgressionEntry>
  /** heroId → nodeId → unlocked */
  skillTree: Record<string, Record<string, boolean>>
  highestWave: number
  updatedAt: number
  unlockedStages: StageId[]
  selectedStage: StageId
  selectedDifficulty: Difficulty
  activeRun: MidRunSnapshot | null
}

interface GameStateSnapshot {
  gold: number
  diamonds: number
  passivePoints: number
  inventory: Item[]
  /** Current hero's equipped slots — kept flat for Phaser/bridge consumers. */
  equipped: Partial<Record<EquipSlot, ItemId>>
  heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>
  selectedHeroId: string
  heroProgression: Record<string, HeroProgressionEntry>
  skillTree: Record<string, Record<string, boolean>>
  highestWave: number
  stats: CharacterStats
  unlockedStages: StageId[]
  selectedStage: StageId
  selectedDifficulty: Difficulty
}

type Listener = (snapshot: GameStateSnapshot) => void

const initial: GameStateContainer = {
  ...createEmptySave(),
  passivePoints: 0,
  selectedHeroId: readHeroSync(),
  heroProgression: {},
  skillTree: {},
  unlockedStages: [DEFAULT_STAGE_ID],
  selectedStage: DEFAULT_STAGE_ID,
  selectedDifficulty: DEFAULT_DIFFICULTY,
  activeRun: null,
}

const state = reactive<GameStateContainer>(initial)
const isReady = ref(false)
const listeners = new Set<Listener>()
const saver = createDebouncedSaver(250)

const toSnapshot = (): GameStateSnapshot => {
  const inventory = state.inventory.map((item) => ({
    ...item,
    baseStats: { ...item.baseStats },
  }))
  const equipped = { ...(state.heroEquipment[state.selectedHeroId] ?? {}) }
  const heroSkillTree = state.skillTree[state.selectedHeroId] ?? {}
  const heroConfig = getHeroConfig(state.selectedHeroId)
  return {
    gold: state.gold,
    diamonds: state.diamonds,
    passivePoints: state.passivePoints,
    inventory,
    equipped,
    heroEquipment: { ...state.heroEquipment },
    selectedHeroId: state.selectedHeroId,
    heroProgression: { ...state.heroProgression },
    skillTree: { ...state.skillTree },
    highestWave: state.highestWave,
    stats: computeCharacterStats({
      inventory,
      equipped,
      skillTree: heroSkillTree,
      heroBaseStats: heroConfig?.baseStats,
      heroLevelBonus: heroLevelBonusFromXp(
        state.selectedHeroId,
        state.heroProgression[state.selectedHeroId]?.xp ?? 0
      ),
    }),
    unlockedStages: [...state.unlockedStages],
    selectedStage: state.selectedStage,
    selectedDifficulty: state.selectedDifficulty,
  }
}

const toSaveFile = (): SaveFileV1 => ({
  version: 1,
  gold: state.gold,
  diamonds: state.diamonds,
  passivePoints: state.passivePoints,
  inventory: toRaw(state.inventory).map((item) => ({
    ...toRaw(item),
    baseStats: { ...toRaw(item.baseStats) },
  })),
  heroEquipment: Object.fromEntries(
    Object.entries(toRaw(state.heroEquipment)).map(([heroId, slots]) => [heroId, { ...slots }])
  ),
  selectedHeroId: state.selectedHeroId,
  heroProgression: { ...toRaw(state.heroProgression) },
  skillTree: { ...toRaw(state.skillTree) },
  highestWave: state.highestWave,
  updatedAt: Date.now(),
  unlockedStages: [...toRaw(state.unlockedStages)],
  selectedStage: state.selectedStage,
  selectedDifficulty: state.selectedDifficulty,
  activeRun: state.activeRun
    ? { ...state.activeRun, heroPosition: { ...state.activeRun.heroPosition } }
    : null,
})

const notifyListeners = (): void => {
  if (listeners.size === 0) return
  const snap = toSnapshot()
  for (const listener of listeners) listener(snap)
}

/**
 * IMPORTANT — Reactivity contract:
 *
 * The previous version watched `() => toSaveFile()`, but `toSaveFile()`
 * uses `toRaw(state.equipped)` / `toRaw(state.inventory)` to build the
 * snapshot. `toRaw` strips the Proxy, so Vue never *tracks* per-key
 * property accesses on the reactive sources. The result: inner
 * mutations like `state.equipped[slot] = id` (i.e. equip/unequip) did
 * NOT re-fire the watcher, so subscribed Phaser systems never learned
 * about gear changes.
 *
 * Fix: watch the reactive `state` object directly with `deep: true`.
 * Vue then traverses every nested reactive node (state.equipped,
 * state.inventory[i].*, …) and registers a dependency on each. Now any
 * mutation — including a single key on `state.equipped` — triggers the
 * subscriber notification path that drives `Player.updateAppearance()`.
 */
/**
 * Single deep-reactive watcher that schedules the save and pings listeners
 * on any state mutation. We pass a thunk to `saver.schedule()` so the (O(N)
 * inventory) `toSaveFile()` snapshot is only built once at flush time —
 * a rapid burst of equip/unequip clicks no longer pays for N copies of the
 * full save object inside the 250 ms debounce window. notifyListeners()
 * short-circuits when the subscriber set is empty, but that no longer
 * happens in the app: useGameplaySync subscribes for the app's lifetime to
 * push the hero loadout to Phaser, so there is always at least one subscriber.
 * The dev PerformanceOverlay "SUB" counter therefore rests at 1 in the lobby;
 * that is the sync, not a leak.
 */
watch(
  state,
  () => {
    if (!isReady.value) return
    saver.schedule(toSaveFile)
    notifyListeners()
  },
  { deep: true }
)

// Write hero selection synchronously on every change — no debounce.
// This ensures the next reload has the correct hero before async hydration resolves.
watch(
  () => state.selectedHeroId,
  (heroId) => {
    try {
      window?.localStorage?.setItem(HERO_SYNC_KEY, heroId)
    } catch {
      // ignore (SSR or storage quota exceeded)
    }
  }
)

const hydrate = async (): Promise<void> => {
  const save = await loadSave()
  state.gold = save.gold
  state.diamonds = save.diamonds
  state.passivePoints = save.passivePoints ?? 0
  state.inventory.splice(0, state.inventory.length, ...save.inventory)
  state.heroEquipment = { ...save.heroEquipment }
  state.selectedHeroId = save.selectedHeroId ?? DEFAULT_HERO_ID
  state.heroProgression = { ...save.heroProgression }
  state.skillTree = { ...save.skillTree }
  state.highestWave = save.highestWave
  state.updatedAt = save.updatedAt
  state.unlockedStages =
    save.unlockedStages.length > 0 ? [...save.unlockedStages] : [DEFAULT_STAGE_ID]
  state.selectedStage = save.selectedStage ?? DEFAULT_STAGE_ID
  state.selectedDifficulty = save.selectedDifficulty ?? DEFAULT_DIFFICULTY
  state.activeRun = save.activeRun ?? null
  isReady.value = true
}

let hydratePromise: Promise<void> | null = null
const ensureHydrated = (): Promise<void> => {
  if (!hydratePromise) hydratePromise = hydrate()
  return hydratePromise
}

void ensureHydrated()

export const findItem = (itemId: ItemId): Item | undefined =>
  state.inventory.find((item) => item.id === itemId)

export const canAfford = (delta: CurrencyDelta): boolean => {
  const goldCost = delta.gold ?? 0
  const diamondCost = delta.diamonds ?? 0
  return state.gold >= goldCost && state.diamonds >= diamondCost
}

const clampAtZero = (n: number): number => (n < 0 ? 0 : n)

export const addCurrency = (delta: CurrencyDelta): void => {
  state.gold = clampAtZero(state.gold + (delta.gold ?? 0))
  state.diamonds = clampAtZero(state.diamonds + (delta.diamonds ?? 0))
}

export const spendCurrency = (cost: CurrencyDelta): boolean => {
  if (!canAfford(cost)) return false
  addCurrency({
    gold: -(cost.gold ?? 0),
    diamonds: -(cost.diamonds ?? 0),
  })
  return true
}

export const addItem = (item: Item): void => {
  state.inventory.push(item)
}

export const addNewItem = (options: CreateItemOptions): Item => {
  const item = createItem(options)
  addItem(item)
  return item
}

export const removeItem = (itemId: ItemId): Item | undefined => {
  const index = state.inventory.findIndex((candidate) => candidate.id === itemId)
  if (index < 0) return undefined
  for (const heroSlots of Object.values(state.heroEquipment)) {
    for (const slot of Object.keys(heroSlots) as EquipSlot[]) {
      if (heroSlots[slot] === itemId) {
        delete heroSlots[slot]
      }
    }
  }
  const [removed] = state.inventory.splice(index, 1)
  return removed
}

export const updateItem = (
  itemId: ItemId,
  patch: Partial<Pick<Item, "level" | "investedDiamonds">>
): Item | undefined => {
  const item = state.inventory.find((candidate) => candidate.id === itemId)
  if (!item) return undefined
  if (patch.level !== undefined) item.level = patch.level
  if (patch.investedDiamonds !== undefined) item.investedDiamonds = patch.investedDiamonds
  return item
}

export type EquipResult =
  | { success: true }
  | { success: false; conflict: false }
  | { success: false; conflict: true; ownerId: string }

export const findItemOwner = (itemId: ItemId): string | null => {
  for (const [heroId, heroSlots] of Object.entries(state.heroEquipment)) {
    for (const id of Object.values(heroSlots)) {
      if (id === itemId) return heroId
    }
  }
  return null
}

export const equipItem = (itemId: ItemId, force = false): EquipResult => {
  const item = findItem(itemId)
  if (!item) return { success: false, conflict: false }

  const ownerId = findItemOwner(itemId)
  if (ownerId !== null && ownerId !== state.selectedHeroId) {
    if (!force) return { success: false, conflict: true, ownerId }
    const ownerSlots = state.heroEquipment[ownerId]
    if (ownerSlots && ownerSlots[item.slot] === itemId) {
      delete ownerSlots[item.slot]
    }
  }

  const heroId = state.selectedHeroId
  if (!state.heroEquipment[heroId]) {
    state.heroEquipment[heroId] = {}
  }
  // Idempotency guard: skip mutation if already equipped in the same slot.
  if (state.heroEquipment[heroId][item.slot] === itemId) return { success: true }
  state.heroEquipment[heroId][item.slot] = itemId
  return { success: true }
}

export const unequipSlot = (slot: EquipSlot): void => {
  const heroSlots = state.heroEquipment[state.selectedHeroId]
  // Idempotency guard: skip mutation if slot is already empty.
  if (!heroSlots || heroSlots[slot] === undefined) return
  delete heroSlots[slot]
}

export const recordHighestWave = (wave: number): void => {
  if (wave > state.highestWave) state.highestWave = wave
}

/**
 * Apply loot rewards earned during a run directly to persistent state.
 * Applied by useGameplaySync when it receives a `run:loot-collected` bridge event, in the same
 * synchronous handler that stores the run snapshot.
 * Items are appended to inventory; currency is added (never goes below 0).
 */
export const grantLoot = (items: Item[], gold: number, diamonds: number): void => {
  for (const item of items) {
    state.inventory.push(item)
  }
  state.gold = clampAtZero(state.gold + gold)
  state.diamonds = clampAtZero(state.diamonds + diamonds)
}

export const grantPassivePoints = (amount: number): void => {
  if (amount <= 0) return
  state.passivePoints = clampAtZero(state.passivePoints + amount)
}

export const spendPassivePoints = (amount: number): boolean => {
  if (state.passivePoints < amount) return false
  state.passivePoints = clampAtZero(state.passivePoints - amount)
  return true
}

export const setSkillNodeUnlocked = (heroId: string, nodeId: string): void => {
  if (!state.skillTree[heroId]) {
    state.skillTree[heroId] = {}
  }
  state.skillTree[heroId][nodeId] = true
}

export const setSelectedHero = (heroId: string): void => {
  state.selectedHeroId = heroId
}

export const addHeroXp = (heroId: string, amount: number): void => {
  if (!Number.isFinite(amount) || amount <= 0) return
  const current = state.heroProgression[heroId] ?? { xp: 0, level: 1 }
  const newXp = current.xp + amount
  state.heroProgression[heroId] = {
    xp: newXp,
    level: heroLevelFromXp(newXp),
  }
}

export const setSelectedStage = (stageId: StageId): void => {
  state.selectedStage = stageId
}

export const setSelectedDifficulty = (difficulty: Difficulty): void => {
  state.selectedDifficulty = difficulty
}

export const unlockStage = (stageId: StageId): void => {
  if (!state.unlockedStages.includes(stageId)) {
    state.unlockedStages.push(stageId)
  }
}

export const resetProgress = async (): Promise<void> => {
  state.gold = 0
  state.diamonds = 0
  state.passivePoints = 0
  state.inventory.splice(0, state.inventory.length)
  state.heroEquipment = {}
  state.selectedHeroId = DEFAULT_HERO_ID
  state.heroProgression = {}
  state.skillTree = {}
  state.highestWave = 0
  state.updatedAt = Date.now()
  state.unlockedStages = [DEFAULT_STAGE_ID]
  state.selectedStage = DEFAULT_STAGE_ID
  state.selectedDifficulty = DEFAULT_DIFFICULTY
  state.activeRun = null
  await wipeSave()
}

export const setActiveRun = (snapshot: MidRunSnapshot): void => {
  state.activeRun = snapshot
}

export const clearActiveRun = (): void => {
  state.activeRun = null
}

export const flushSave = async (): Promise<void> => {
  await saver.flush()
  await persistSave(toSaveFile())
}

/**
 * Flush the pending save when the page is hidden or closed (FR-025). Does nothing
 * before hydration so a not-yet-loaded save is never overwritten with defaults.
 * Returns a disposer that removes both listeners.
 */
export const installSaveOnHide = (target: Window = window): (() => void) => {
  const handlePageHide = (): void => {
    if (!isReady.value) return
    void flushSave()
  }
  const handleVisibilityChange = (): void => {
    if (target.document.visibilityState !== "hidden") return
    if (!isReady.value) return
    void flushSave()
  }
  target.addEventListener("pagehide", handlePageHide)
  target.addEventListener("visibilitychange", handleVisibilityChange)
  return () => {
    target.removeEventListener("pagehide", handlePageHide)
    target.removeEventListener("visibilitychange", handleVisibilityChange)
  }
}

/**
 * Dev-only subscriber-count probe. If the printed count keeps climbing
 * without dropping back when the user switches tabs or returns to the
 * lobby, a caller is leaking a subscription. Each subscribe / unsubscribe
 * also goes through `console.count` so the cumulative totals are visible
 * in the same DevTools call group.
 */
const logSubscribers = (op: "subscribe" | "unsubscribe"): void => {
  if (!import.meta.env.DEV) return
  console.count(`[gameState] ${op}`)
  console.log(`[gameState] active subscribers:`, listeners.size)
}

/** Read the current subscriber count — used by dev overlays to confirm stability. */
export const getSubscriberCount = (): number => listeners.size

export const subscribe = (listener: Listener): (() => void) => {
  listeners.add(listener)
  logSubscribers("subscribe")
  listener(toSnapshot())
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    listeners.delete(listener)
    logSubscribers("unsubscribe")
  }
}

const catalogBaseIds = computed(() => Object.keys(ITEM_CATALOG))

const currentHeroEquipped = computed<Partial<Record<EquipSlot, ItemId>>>(
  () => state.heroEquipment[state.selectedHeroId] ?? {}
)

export const useGameState = () => ({
  state: readonly(state),
  isReady,
  snapshot: toSnapshot,
  catalogBaseIds,
  currentHeroEquipped,
  findItem,
  findItemOwner,
  canAfford,
  addCurrency,
  spendCurrency,
  addItem,
  addNewItem,
  removeItem,
  updateItem,
  equipItem,
  unequipSlot,
  grantLoot,
  recordHighestWave,
  grantPassivePoints,
  spendPassivePoints,
  setSkillNodeUnlocked,
  setSelectedHero,
  addHeroXp,
  setSelectedStage,
  setSelectedDifficulty,
  unlockStage,
  resetProgress,
  flushSave,
  installSaveOnHide,
  subscribe,
  getSubscriberCount,
  awaitHydration: ensureHydrated,
  setActiveRun,
  clearActiveRun,
})

export type UseGameStateApi = ReturnType<typeof useGameState>
