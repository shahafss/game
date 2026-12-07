import { computed, reactive, readonly, ref, toRaw, watch } from "vue"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId, StageId } from "@/types/ids"
import { toStageId } from "@/types/ids"
import type { CurrencyDelta } from "@/types/currency"
import type { CharacterStats, RunEffects } from "@/types/character"
import type { HeroProgressionEntry, MidRunSnapshot } from "@/types/save"
import { DEFAULT_STAGE_ID, DEFAULT_DIFFICULTY } from "@/types/save"
import type { ActiveRunRefDto, PlayerStateDto } from "@/types/api"
import type { BestStageTimes, Difficulty } from "@/types/stages"
import type { TutorialStep, TutorialTour } from "@/types/tutorial"
import { isTutorialStep, toursDoneFromDto, TUTORIAL_TOURS } from "@/data/tutorial.rules"
import type { MaterialCounts, MaterialId } from "@/types/material"
import { MATERIAL_IDS } from "@/data/materials.config"
import { ITEM_CATALOG } from "@/data/items.catalog"
import type { HeroEquipment } from "@/data/equipment.rules"
import { getHeroConfig, heroLevelBonusFromXp, DEFAULT_HERO_ID } from "@/data/heroes.config"
import { getPlayerState } from "@/api/player"
import { computeCharacterStats } from "@/composables/useCharacterStats"
import { computeItemOptionTotals, computeRunEffects } from "@/data/itemOptions.rules"
import { useConnection } from "@/composables/useConnection"

// The in-memory copy of the player's server-owned state (feature 007, research R8, Principle II).
// Nothing is saved on the device: the server fills this copy (`applyServerState`, `refresh`) and
// the lobby changes it only through `usePlayerActions`. The run-side writers further down are
// temporary, in-memory only, and go away when the server takes over the run (T040).

interface GameStateContainer {
  gold: number
  diamonds: number
  /** Scrolls by rank and the two stones; all six keys are always present (feature 012). */
  materials: Record<MaterialId, number>
  inventory: Item[]
  /** heroId → slot → itemId. Inventory is global; loadouts are per-hero. */
  heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>
  selectedHeroId: string
  heroProgression: Record<string, HeroProgressionEntry>
  /** heroId → nodeId → rank (feature 014) */
  skillTree: Record<string, Record<string, number>>
  /** Best time per stage and difficulty in ms; `{}` = none (feature 035). */
  bestStageTimes: BestStageTimes
  unlockedStages: StageId[]
  /** Stages won on Normal; Hard opens on them (feature 042). */
  normalWonStages: StageId[]
  selectedStage: StageId
  selectedDifficulty: Difficulty
  /** How far the new-player tutorial got (feature 044); "finished" until the server says. */
  tutorialStep: TutorialStep
  /** Side tours already done (Revision 1); both until the server says, so none shows before the first load. */
  tutorialToursDone: TutorialTour[]
  /** The in-memory copy of the current run's snapshot (the client's own, not the server's). */
  activeRun: MidRunSnapshot | null
  /** The server's active run for this account, with whether this device started it. */
  activeRunRef: ActiveRunRefDto | null
  hasProgress: boolean
}

interface GameStateSnapshot {
  gold: number
  diamonds: number
  materials: Record<MaterialId, number>
  inventory: Item[]
  /** Current hero's equipped slots — kept flat for Phaser/bridge consumers. */
  equipped: Partial<Record<EquipSlot, ItemId>>
  heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>>
  selectedHeroId: string
  heroProgression: Record<string, HeroProgressionEntry>
  skillTree: Record<string, Record<string, number>>
  stats: CharacterStats
  unlockedStages: StageId[]
  normalWonStages: StageId[]
  selectedStage: StageId
  selectedDifficulty: Difficulty
  /** What the selected hero's item options do in a run (feature 011). */
  effects: RunEffects
}

type Listener = (snapshot: GameStateSnapshot) => void

/** All six materials at 0. */
const blankMaterials = (): Record<MaterialId, number> => {
  const counts = {} as Record<MaterialId, number>
  for (const material of MATERIAL_IDS) counts[material] = 0
  return counts
}

/** A new account's state, before the server has said anything. */
const createBlankState = (): GameStateContainer => ({
  gold: 0,
  diamonds: 0,
  materials: blankMaterials(),
  inventory: [],
  heroEquipment: {},
  selectedHeroId: DEFAULT_HERO_ID,
  heroProgression: {},
  skillTree: {},
  bestStageTimes: {},
  unlockedStages: [DEFAULT_STAGE_ID],
  normalWonStages: [],
  selectedStage: DEFAULT_STAGE_ID,
  selectedDifficulty: DEFAULT_DIFFICULTY,
  tutorialStep: "finished",
  tutorialToursDone: [...TUTORIAL_TOURS],
  activeRun: null,
  activeRunRef: null,
  hasProgress: false,
})

const state = reactive<GameStateContainer>(createBlankState())
/** True once the server's state for the signed-in account has been applied. */
const isReady = ref(false)
/** True after a state fetch failed and until the next fetch starts (the connection screen's Retry). */
const loadFailed = ref(false)
const listeners = new Set<Listener>()

/**
 * Bumped by `clearState`. A request that started under an older epoch belongs to an account that
 * is gone, so its answer is dropped (FR-021, FR-023).
 */
let stateEpoch = 0
/**
 * The version of the last state applied (-1: none yet). A state is applied only when its version is
 * higher, from any source, so the newest state wins whatever the order of requests and answers
 * (spec Clarifications "newest state wins").
 */
let lastAppliedVersion = -1
/** For usePlayerActions only: not part of what `useGameState()` hands out. */
export const getStateEpoch = (): number => stateEpoch

const clearHandlers = new Set<() => void>()

/**
 * For usePlayerActions and useStageManager. Calls `handler` whenever the state is cleared, so a
 * caller that tracks requests in flight can forget them: their answers will be dropped anyway
 * (or, for useStageManager, forget the stage shown in the carousel). The handlers
 * live for the whole app (module-level registrations), so there is no way to remove one.
 */
export const onStateCleared = (handler: () => void): void => {
  clearHandlers.add(handler)
}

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
    materials: { ...state.materials },
    inventory,
    equipped,
    heroEquipment: { ...state.heroEquipment },
    selectedHeroId: state.selectedHeroId,
    heroProgression: { ...state.heroProgression },
    skillTree: { ...state.skillTree },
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
    normalWonStages: [...state.normalWonStages],
    selectedStage: state.selectedStage,
    selectedDifficulty: state.selectedDifficulty,
    effects: computeRunEffects(computeItemOptionTotals(inventory, equipped)),
  }
}

const notifyListeners = (): void => {
  if (listeners.size === 0) return
  const snap = toSnapshot()
  for (const listener of listeners) listener(snap)
}

/**
 * IMPORTANT — Reactivity contract:
 *
 * Watch the reactive `state` object directly with `deep: true`. Vue then traverses every nested
 * reactive node (state.heroEquipment, state.inventory[i].*, …) and registers a dependency on each,
 * so any change, including a single key of a hero's slot map, notifies the subscribers that drive
 * `Player.updateAppearance()` and the loadout push to Phaser.
 *
 * Nobody is notified before the first state arrives (`isReady`): the blank state is not the
 * player's. useGameplaySync subscribes for the app's lifetime, so there is always one subscriber;
 * the dev PerformanceOverlay "SUB" counter therefore rests at 1 in the lobby (not a leak).
 */
watch(
  state,
  () => {
    if (!isReady.value) return
    notifyListeners()
  },
  { deep: true }
)

// A new account whose state equals the blank one changes nothing in `state`, but the previous
// account's loadout must still leave the subscribers.
watch(isReady, (ready) => {
  if (ready) notifyListeners()
})

// ─── Applying the server's state ─────────────────────────────────────────────

const definedKeys = (value: object): string[] =>
  Object.keys(value).filter((key) => (value as Record<string, unknown>)[key] !== undefined)

const isDeepEqual = (left: unknown, right: unknown): boolean => {
  if (left === right) return true
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false
  }
  if (Array.isArray(left) !== Array.isArray(right)) return false
  const leftKeys = definedKeys(left)
  if (leftKeys.length !== definedKeys(right).length) return false
  return leftKeys.every((key) =>
    isDeepEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key])
  )
}

/** The lobby selections the player can change; the three that are last-intent-wins (R7). */
export type SelectionField = "hero" | "stage" | "difficulty"
const SELECTION_FIELDS: readonly SelectionField[] = ["hero", "stage", "difficulty"]

/** A selection the player made that the server hasn't confirmed yet. */
const selectionIntents: Partial<Record<SelectionField, string>> = {}
/** What the server last said, for rolling a refused selection back. */
let serverSelections: Record<SelectionField, string> = {
  hero: DEFAULT_HERO_ID,
  stage: DEFAULT_STAGE_ID,
  difficulty: DEFAULT_DIFFICULTY,
}
/** The equipment the server last said, for rolling a refused equip back. */
let serverEquipment: HeroEquipment = {}

const writeSelection = (field: SelectionField, value: string): void => {
  switch (field) {
    case "hero":
      if (state.selectedHeroId !== value) state.selectedHeroId = value
      return
    case "stage":
      if (state.selectedStage !== value) state.selectedStage = toStageId(value)
      return
    case "difficulty":
      if (state.selectedDifficulty !== value) state.selectedDifficulty = value as Difficulty
  }
}

/** Replaces an array's items in place, only when they differ. */
const replaceArrayIfChanged = <Entry>(target: Entry[], next: readonly Entry[]): void => {
  if (isDeepEqual(toRaw(target), next)) return
  target.splice(0, target.length, ...next)
}

/**
 * Brings `target` to `next` key by key, so entries that did not change keep their identity and
 * their readers are not notified.
 */
const reconcileRecord = <Value>(
  target: Record<string, Value>,
  next: Readonly<Record<string, Value>>
): void => {
  for (const key of Object.keys(target)) {
    if (!(key in next)) delete target[key]
  }
  for (const [key, value] of Object.entries(next)) {
    if (!isDeepEqual(toRaw(target[key]), value)) target[key] = structuredClone(value)
  }
}

const reconcileInventory = (next: readonly Item[]): void => {
  const existingById = new Map(state.inventory.map((item) => [item.id, item]))
  const merged = next.map((item) => {
    const existing = existingById.get(item.id)
    if (existing && isDeepEqual(toRaw(existing), item)) return existing
    return { ...item, baseStats: { ...item.baseStats } }
  })
  const unchanged =
    merged.length === state.inventory.length &&
    merged.every((item, index) => item === state.inventory[index])
  if (!unchanged) state.inventory.splice(0, state.inventory.length, ...merged)
}

/**
 * Writes `next` (an equipment layout) into the reactive `heroEquipment` slot by slot, so only the
 * slots that actually changed notify their readers. The `heroEquipment` object and the hero slot
 * maps keep their identity, which keeps `currentHeroEquipped` and the components' slot-map
 * computeds from handing out a new object on every change.
 */
const writeEquipmentChanges = (next: Readonly<HeroEquipment>): void => {
  const heroIds = new Set([...Object.keys(state.heroEquipment), ...Object.keys(next)])
  for (const heroId of heroIds) {
    const nextSlots = next[heroId] ?? {}
    const currentSlots = state.heroEquipment[heroId]
    if (!currentSlots) {
      if (Object.keys(nextSlots).length > 0) state.heroEquipment[heroId] = { ...nextSlots }
      continue
    }
    for (const slot of Object.keys(currentSlots) as EquipSlot[]) {
      if (nextSlots[slot] === undefined) delete currentSlots[slot]
    }
    for (const slot of Object.keys(nextSlots) as EquipSlot[]) {
      if (currentSlots[slot] !== nextSlots[slot]) currentSlots[slot] = nextSlots[slot]
    }
  }
}

/**
 * Replaces the state with what the server says. The DTO's names are mapped onto the state's
 * (`selectedStageId` → `selectedStage`). Anything that did not change is left alone, so a repeat
 * of the same state notifies nobody. A selection with a newer pending intent keeps the intent's
 * value (R7): an older answer never overwrites it. A state whose version is not higher than the
 * last applied one is ignored. Returns whether the state was applied.
 */
export const applyServerState = (dto: PlayerStateDto): boolean => {
  if (dto.version <= lastAppliedVersion) return false
  lastAppliedVersion = dto.version
  state.gold = dto.gold
  state.diamonds = dto.diamonds
  for (const material of MATERIAL_IDS) {
    const count = dto.materials[material] ?? 0
    // Idempotent: a repeat of the same state touches nothing (Reactivity Hygiene).
    if (state.materials[material] !== count) state.materials[material] = count
  }
  state.hasProgress = dto.hasProgress
  // A missing or unknown step (an older server) reads as finished: no tutorial (feature 044).
  const tutorialStep = isTutorialStep(dto.tutorialStep) ? dto.tutorialStep : "finished"
  if (state.tutorialStep !== tutorialStep) state.tutorialStep = tutorialStep
  // Revision 1: a missing or malformed list reads as every tour done; an equal list is not rewritten.
  const toursDone = toursDoneFromDto(dto.tutorialToursDone)
  const currentTours = state.tutorialToursDone
  if (
    currentTours.length !== toursDone.length ||
    currentTours.some((tour, index) => tour !== toursDone[index])
  ) {
    state.tutorialToursDone = toursDone
  }

  serverSelections = {
    hero: dto.selectedHeroId,
    stage: dto.selectedStageId,
    difficulty: dto.selectedDifficulty,
  }
  for (const field of SELECTION_FIELDS) {
    if (selectionIntents[field] === undefined) writeSelection(field, serverSelections[field])
  }

  replaceArrayIfChanged(state.unlockedStages, dto.unlockedStages)
  // `?? []`: a client deployed before the server has no such field yet (feature 042).
  replaceArrayIfChanged(state.normalWonStages, dto.normalWonStages ?? [])
  reconcileRecord(state.heroProgression, dto.heroProgression)
  reconcileRecord(state.skillTree, dto.skillTree)
  reconcileRecord(state.bestStageTimes, dto.bestStageTimes)
  reconcileInventory(dto.inventory)
  serverEquipment = structuredClone(dto.heroEquipment)
  writeEquipmentChanges(dto.heroEquipment)

  if (!isDeepEqual(toRaw(state.activeRunRef), dto.activeRunRef)) {
    state.activeRunRef = dto.activeRunRef ? { ...dto.activeRunRef } : null
  }
  isReady.value = true
  return true
}

/**
 * Forgets everything, for an account change (FR-021, FR-023). The state is not ready again until
 * the new account's state is applied, and answers to requests sent before this call are dropped.
 */
export const clearState = (): void => {
  stateEpoch += 1
  lastAppliedVersion = -1
  selectionIntents.hero = undefined
  selectionIntents.stage = undefined
  selectionIntents.difficulty = undefined
  Object.assign(state, createBlankState())
  serverSelections = {
    hero: DEFAULT_HERO_ID,
    stage: DEFAULT_STAGE_ID,
    difficulty: DEFAULT_DIFFICULTY,
  }
  serverEquipment = {}
  isReady.value = false
  loadFailed.value = false
  displayedHeroId.value = null
  for (const handler of clearHandlers) handler()
}

/**
 * Fetches `GET /player/state` and applies it. Returns false when the request fails or when the
 * account changed while it was in flight (the late answer is dropped). A background refresh (the
 * lobby catching up) never touches `loadFailed`, which the launch screen reads.
 */
export const refresh = async (options: { background?: boolean } = {}): Promise<boolean> => {
  const epoch = stateEpoch
  const isBackground = options.background === true
  if (!isBackground) loadFailed.value = false
  const result = await getPlayerState()
  useConnection().reportResult(result)
  if (epoch !== stateEpoch) return false
  if (!result.ok) {
    if (!isBackground) loadFailed.value = true
    return false
  }
  applyServerState(result.data)
  return true
}

// ─── Optimistic changes (usePlayerActions only; not on the object useGameState() returns) ──

/** Shows a selection at once and keeps it against older server answers until it is finished. */
export const setSelectionIntent = (field: SelectionField, value: string): void => {
  selectionIntents[field] = value
  writeSelection(field, value)
}

/**
 * Ends a selection's pending intent. `restore` goes back to the value the server last confirmed
 * (the selection was refused); otherwise the intent's value is what the server has now.
 */
export const finishSelectionIntent = (
  field: SelectionField,
  options: { restore?: boolean } = {}
): void => {
  selectionIntents[field] = undefined
  if (options.restore) writeSelection(field, serverSelections[field])
}

/** Shows an equipment change before the server confirms it. */
export const writeOptimisticEquipment = (next: Readonly<HeroEquipment>): void => {
  writeEquipmentChanges(next)
}

/** Goes back to the equipment the server last confirmed (the change was refused). */
export const restoreServerEquipment = (): void => {
  writeEquipmentChanges(serverEquipment)
}

// ─── Reads ────────────────────────────────────────────────────────────────────

export const findItem = (itemId: ItemId): Item | undefined =>
  state.inventory.find((item) => item.id === itemId)

export const canAfford = (delta: CurrencyDelta, materials: MaterialCounts = {}): boolean => {
  const goldCost = delta.gold ?? 0
  const diamondCost = delta.diamonds ?? 0
  if (state.gold < goldCost || state.diamonds < diamondCost) return false
  return MATERIAL_IDS.every((material) => state.materials[material] >= (materials[material] ?? 0))
}

export const findItemOwner = (itemId: ItemId): string | null => {
  for (const [heroId, heroSlots] of Object.entries(state.heroEquipment)) {
    for (const id of Object.values(heroSlots)) {
      if (id === itemId) return heroId
    }
  }
  return null
}

// ─── Run state (useRunSync only; not on the object useGameState() returns) ────────────────
// Nothing here grants anything on its own: a run's grants are the server's answers.

const clampAtZero = (n: number): number => (n < 0 ? 0 : n)

/**
 * Merges what the server granted for one loot claim (useRunSync only; stays after T040). Items are
 * de-duplicated by id, and a new item joins the active run's locked items (FR-010a) until the
 * server's next state says so itself. The next server state replaces all of it.
 */
export const mergeRunGrant = (
  items: Item[],
  gold: number,
  diamonds: number,
  materials: MaterialCounts
): void => {
  for (const item of items) {
    if (state.inventory.some((owned) => owned.id === item.id)) continue
    state.inventory.push(item)
    if (state.activeRunRef !== null && !state.activeRunRef.lockedItemIds.includes(item.id)) {
      state.activeRunRef.lockedItemIds.push(item.id)
    }
  }
  state.gold = clampAtZero(state.gold + gold)
  state.diamonds = clampAtZero(state.diamonds + diamonds)
  for (const material of MATERIAL_IDS) {
    state.materials[material] = clampAtZero(state.materials[material] + (materials[material] ?? 0))
  }
}

/** The run snapshot the lobby offers to resume (kept in step with the local run record). */
export const setActiveRun = (snapshot: MidRunSnapshot): void => {
  state.activeRun = snapshot
}

export const clearActiveRun = (): void => {
  state.activeRun = null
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

/**
 * The items the account's running run granted (FR-010a). They can't be equipped, upgraded or
 * dismantled until the run ends; the set is rebuilt only when the server's list changes.
 */
const lockedItemIds = computed<ReadonlySet<ItemId>>(
  () => new Set(state.activeRunRef?.lockedItemIds ?? [])
)

const isItemLocked = (itemId: ItemId): boolean => lockedItemIds.value.has(itemId)

/**
 * A hero's progression with the defaults of a hero the server has no entry for: XP 0, level 1,
 * 0 passive points, no stage cleared (contracts/player-api.md).
 */
const heroProgressOf = (heroId: string): HeroProgressionEntry =>
  state.heroProgression[heroId] ?? {
    xp: 0,
    level: 1,
    passivePoints: 0,
    highestClearedStage: 0,
  }

/**
 * True while an active run belongs to another device (FR-014b, R17): the lobby is view-only, every
 * action is refused locally and Start run is refused.
 */
const runElsewhere = computed<boolean>(
  () => state.activeRunRef !== null && !state.activeRunRef.sameDevice
)

/**
 * The hero the lobby shows while view-only (R17): the one browsed in the hero carousel. Local
 * only, never sent. It is non-null only while view-only.
 */
const displayedHeroId = ref<string | null>(null)

/** The hero the display readers show. Structural: a usable lobby always shows the server's hero. */
const shownHeroId = computed<string>(() =>
  runElsewhere.value ? (displayedHeroId.value ?? state.selectedHeroId) : state.selectedHeroId
)

watch(
  runElsewhere,
  (isViewOnly) => {
    if (!isViewOnly) displayedHeroId.value = null
  },
  { flush: "sync" }
)

/** Called by the hero carousel while view-only. Ignored otherwise. */
const browseHero = (heroId: string): void => {
  if (!runElsewhere.value) return
  if (displayedHeroId.value !== heroId) displayedHeroId.value = heroId
}

export const useGameState = () => ({
  state: readonly(state),
  shownHeroId,
  heroProgressOf,
  browseHero,
  isReady,
  loadFailed,
  snapshot: toSnapshot,
  catalogBaseIds,
  currentHeroEquipped,
  lockedItemIds,
  isItemLocked,
  runElsewhere,
  findItem,
  findItemOwner,
  canAfford,
  applyServerState,
  clearState,
  refresh,
  subscribe,
  getSubscriberCount,
  setActiveRun,
  clearActiveRun,
})

export type UseGameStateApi = ReturnType<typeof useGameState>
