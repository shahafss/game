import { ref, watch } from "vue"
import { sendAction } from "@/api/player"
import type { ApiResult } from "@/api/client"
import { randomUuid } from "@/api/uuid"
import {
  applyServerState,
  finishSelectionIntent,
  getStateEpoch,
  onStateCleared,
  refresh,
  restoreServerEquipment,
  setSelectionIntent,
  useGameState,
  writeOptimisticEquipment,
} from "@/composables/useGameState"
import type { SelectionField } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { applyEquip, applyUnequip, canHeroEquip } from "@/data/equipment.rules"
import type { HeroEquipment } from "@/data/equipment.rules"
import { getHeroConfig } from "@/data/heroes.config"
import { getItemClassHero } from "@/data/items.catalog"
import { playerMessageFor, wrongClassMessage } from "@/data/playerMessages"
import type { StageId, ItemId } from "@/types/ids"
import type { ActionResultDto, ApiErrorCode, PlayerAction, PlayerActionResponse } from "@/types/api"
import type { EquipSlot, Item } from "@/types/item"
import type { Difficulty } from "@/types/stages"
import type { TutorialEvent } from "@/types/tutorial"

// Every lobby action is a server action (feature 007, research R7, contracts/client-state.md).
// Equip, unequip and the three selections show their change at once and roll it back on a refusal.
// Upgrade, dismantle, enhance and unlock wait for the server. Each user attempt has its own request id,
// which a single network retry reuses, so the server never applies it twice.

/** Where a refusal is shown: the screens that own the action read their own scope. */
export type NoticeScope =
  "hero" | "stage" | "equipment" | "upgrade" | "enhancement" | "skills" | "tutorial"

export type ActionFailure =
  /** the server said no (or the game knew it would) */
  | { ok: false; kind: "refused"; code: ApiErrorCode; message: string }
  /** the request could not be delivered or answered */
  | { ok: false; kind: "network"; message: string }
  /** another action is still in flight */
  | { ok: false; kind: "busy"; message: string }
  /** the player state isn't loaded yet */
  | { ok: false; kind: "not-ready"; message: string }
  /** the connection is down: refused locally, nothing was sent */
  | { ok: false; kind: "offline"; message: string }
  /** a run is in progress on another device: the lobby is view-only, nothing was sent (FR-014b) */
  | { ok: false; kind: "run-elsewhere"; message: string }
  /** the account changed while the request was in flight; the answer was dropped */
  | { ok: false; kind: "stale"; message: string }

export type ActionOutcome = { ok: true; result: ActionResultDto } | ActionFailure

const OK_RESULT: ActionResultDto = { kind: "ok" }
const SELECTION_ACTION_TYPES: Record<SelectionField, PlayerAction["type"]> = {
  hero: "selectHero",
  stage: "selectStage",
  difficulty: "selectDifficulty",
}
const SELECTION_SCOPES: Record<SelectionField, NoticeScope> = {
  hero: "hero",
  stage: "stage",
  difficulty: "stage",
}
const ACTION_SCOPES: Record<PlayerAction["type"], NoticeScope> = {
  equip: "equipment",
  unequip: "equipment",
  selectHero: "hero",
  selectStage: "stage",
  selectDifficulty: "stage",
  rankUpSkillNode: "skills",
  upgradeItem: "upgrade",
  dismantleItem: "upgrade",
  enhanceItem: "enhancement",
  resetItemOptions: "enhancement",
  tutorial: "tutorial",
}

// ─── Shared state (one per page, like useGameState) ──────────────────────────

/** The types of the actions in flight; buttons disable themselves from it. */
const pending = ref<Set<string>>(new Set())
const notices = ref<Partial<Record<NoticeScope, string>>>({})
/** The non-select request in flight, or null. Identity tells a request from a later one. */
let nonSelectToken: object | null = null
/** Scopes that got the "please wait" notice from the request in flight; cleared when it ends. */
const busyNoticeScopes = new Set<NoticeScope>()

interface SelectionChain {
  /** The value in the request now in flight. */
  sent: string
  /** The newest intent that arrived meanwhile; only this one is sent next. */
  queued: string | undefined
  waiters: Array<(outcome: ActionOutcome) => void>
}
const selectionChains = new Map<SelectionField, SelectionChain>()

// App-lifetime registration, made once when this module loads (it is never removed): an account
// change drops the answers of everything in flight (FR-023), so none of it may keep blocking the
// next account's actions.
onStateCleared(() => {
  nonSelectToken = null
  busyNoticeScopes.clear()
  pending.value = new Set()
  notices.value = {}
  const chains = [...selectionChains.values()]
  selectionChains.clear()
  for (const chain of chains) {
    for (const resolve of chain.waiters) resolve(localFailure("stale"))
  }
})

/** A locked item (FR-010a) is refused here, with the server's text, and nothing is sent. */
const refuseLockedItem = (scope: NoticeScope): ActionOutcome => {
  const refusal = refusedFailure("ITEM_IN_RUN")
  setNotice(scope, refusal.message)
  return refusal
}

/** The class message of an item ("Only the Archer can wear this."), or the generic text. */
const wrongClassTextFor = (baseId: string): string => {
  const classHeroName = getHeroConfig(getItemClassHero(baseId) ?? "")?.name
  return classHeroName ? wrongClassMessage(classHeroName) : playerMessageFor("ITEM_WRONG_CLASS")
}

/** A wrong-class equip (feature 031) is refused here, with the class text, and nothing is sent. */
const refuseWrongClass = (item: Item): ActionOutcome => {
  const refusal: ActionFailure = {
    ok: false,
    kind: "refused",
    code: "ITEM_WRONG_CLASS",
    message: wrongClassTextFor(item.baseId),
  }
  setNotice("equipment", refusal.message)
  return refusal
}

const refusedFailure = (code: ApiErrorCode): ActionFailure => ({
  ok: false,
  kind: "refused",
  code,
  message: playerMessageFor(code),
})

const networkFailure = (
  kind: "disabled" | "offline" | "timeout" | "unreachable"
): ActionFailure => ({
  ok: false,
  kind: "network",
  message: playerMessageFor(kind),
})

const localFailure = (
  kind: "busy" | "not-ready" | "stale" | "offline" | "run-elsewhere"
): ActionFailure => ({
  ok: false,
  kind,
  // A stale answer means the state is being loaded again, which "not-ready" says.
  message: playerMessageFor(
    kind === "stale" ? "not-ready" : kind === "offline" ? "connection-required" : kind
  ),
})

/**
 * The view-only check (FR-014b, R17), the first check of every action entry point, before any
 * shortcut. While a run is on another device the action is refused locally, the message shows in
 * the action's scope (so callers that ignore the result still show it) and nothing is sent.
 */
export const refuseWhileRunElsewhere = (scope: NoticeScope): ActionFailure | null => {
  if (!useGameState().runElsewhere.value) return null
  const refusal = localFailure("run-elsewhere")
  setNotice(scope, refusal.message)
  return refusal
}

let healthProbeRunning = false

/**
 * Refuses an action locally while the connection is down (FR-018): the message shows in the
 * action's scope and nothing is sent or shown optimistically. The status only heals through a
 * call, so a refusal also probes the server once (single-flight) to find out when it is back.
 */
const refuseWhileOffline = (scope: NoticeScope): ActionFailure | null => {
  const connection = useConnection()
  if (connection.status.value === "online") return null
  const refusal = localFailure("offline")
  setNotice(scope, refusal.message)
  if (!healthProbeRunning) {
    healthProbeRunning = true
    void connection.retry().finally(() => {
      healthProbeRunning = false
    })
  }
  return refusal
}

// App-lifetime registration, like onStateCleared above: when the connection comes back, show the
// server's current state (FR-018). Nothing to do before the first state has loaded: the
// connection screen fetches it.
watch(
  () => useConnection().status.value,
  (status, previous) => {
    if (status === "online" && previous !== "online" && useGameState().isReady.value) {
      void refresh()
    }
  }
)

// App-lifetime registration: when the lobby is usable again, the view-only text must not stay on
// screen. Only the scope notices that show it are cleared; other notices stay.
watch(
  () => useGameState().runElsewhere.value,
  (runElsewhere) => {
    if (runElsewhere) return
    const elsewhereText = playerMessageFor("run-elsewhere")
    const entries = Object.entries(notices.value) as Array<[NoticeScope, string]>
    for (const [scope, message] of entries) {
      if (message === elsewhereText) setNotice(scope, null)
    }
  }
)

const setNotice = (scope: NoticeScope, message: string | null): void => {
  const next = { ...notices.value }
  if (message === null) delete next[scope]
  else next[scope] = message
  notices.value = next
}

const isNetworkFailure = (result: ApiResult<unknown>): boolean =>
  !result.ok && (result.error.kind === "unreachable" || result.error.kind === "timeout")

/** Sends one attempt, and once more with the same request id after a network error. */
const sendWithRetry = async (
  requestId: string,
  action: PlayerAction
): Promise<ApiResult<PlayerActionResponse>> => {
  const connection = useConnection()
  let result = await sendAction(requestId, action)
  connection.reportResult(result)
  if (isNetworkFailure(result)) {
    result = await sendAction(requestId, action)
    connection.reportResult(result)
  }
  return result
}

const toFailure = (result: Extract<ApiResult<unknown>, { ok: false }>): ActionFailure => {
  const { error } = result
  if (error.kind === "api") return refusedFailure(error.body.code)
  return networkFailure(error.kind)
}

// ─── Actions that go through one request ─────────────────────────────────────

interface RunOptions {
  /** Shows the change at once; returns nothing. */
  optimistic?: () => void
  /** Puts the optimistic change back after a failure. */
  rollback?: () => void
  /** Replaces the text of a refusal with this code, in the outcome and in the notice. */
  refusalMessages?: Partial<Record<ApiErrorCode, string>>
}

const runAction = async (
  action: PlayerAction,
  options: RunOptions = {}
): Promise<ActionOutcome> => {
  const game = useGameState()
  const scope = ACTION_SCOPES[action.type]
  const viewOnly = refuseWhileRunElsewhere(scope)
  if (viewOnly) return viewOnly
  if (!game.isReady.value) return localFailure("not-ready")
  const offline = refuseWhileOffline(scope)
  if (offline) return offline
  if (nonSelectToken !== null) {
    // The player must see why nothing happened (FR-028).
    const busy = localFailure("busy")
    setNotice(scope, busy.message)
    busyNoticeScopes.add(scope)
    return busy
  }

  const token = {}
  nonSelectToken = token
  pending.value = new Set(pending.value).add(action.type)
  setNotice(scope, null)
  const epoch = getStateEpoch()
  options.optimistic?.()
  try {
    const result = await sendWithRetry(randomUuid(), action)
    if (epoch !== getStateEpoch()) return localFailure("stale")
    if (result.ok) {
      applyServerState(result.data.state)
      return { ok: true, result: result.data.result }
    }
    options.rollback?.()
    const failed = toFailure(result)
    if (failed.kind === "refused") {
      const override = options.refusalMessages?.[failed.code]
      if (override) failed.message = override
    }
    setNotice(scope, failed.message)
    // The answer may only have been lost: look at what the server really has, once. The version
    // makes a crossed answer harmless.
    if (options.rollback && failed.kind === "network") void refresh()
    // A stale lobby tried to use an item a run granted (FR-010a): look at what the server has.
    if (failed.kind === "refused" && failed.code === "ITEM_IN_RUN") void refresh()
    // A stale lobby acted while another device's run is going (FR-014b): the refresh brings the
    // view-only state and its notice.
    if (failed.kind === "refused" && failed.code === "RUN_ACTIVE") void refresh()
    return failed
  } finally {
    // After an account change the tracking was reset, and this request is no longer in it.
    if (nonSelectToken === token) {
      nonSelectToken = null
      // The wait is over: a "please wait" notice must not outlive it (FR-028). A notice that has
      // been replaced by a real result stays.
      for (const busyScope of busyNoticeScopes) {
        if (notices.value[busyScope] === playerMessageFor("busy")) setNotice(busyScope, null)
      }
      busyNoticeScopes.clear()
      const next = new Set(pending.value)
      next.delete(action.type)
      pending.value = next
    }
  }
}

/**
 * Sends a tutorial event (feature 044). Module-level, so `useTutorial` can call it outside a
 * component; it follows every rule of `runAction` (view-only, offline, one request at a time).
 */
export const sendTutorialEvent = (event: TutorialEvent): Promise<ActionOutcome> =>
  runAction({ type: "tutorial", event })

// ─── Selections: last intent wins ────────────────────────────────────────────

const currentSelection = (field: SelectionField): string => {
  const { state } = useGameState()
  switch (field) {
    case "hero":
      return state.selectedHeroId
    case "stage":
      return state.selectedStage
    case "difficulty":
      return state.selectedDifficulty
  }
}

const selectionAction = (field: SelectionField, value: string): PlayerAction => {
  switch (field) {
    case "hero":
      return { type: "selectHero", heroId: value }
    case "stage":
      return { type: "selectStage", stageId: value as StageId }
    case "difficulty":
      return { type: "selectDifficulty", difficulty: value as Difficulty }
  }
}

const markSelectionPending = (field: SelectionField, active: boolean): void => {
  const next = new Set(pending.value)
  if (active) next.add(SELECTION_ACTION_TYPES[field])
  else next.delete(SELECTION_ACTION_TYPES[field])
  pending.value = next
}

/**
 * Runs the requests of one selection field: only one is in flight, the newest intent replaces the
 * queued one, and an answer never overwrites a newer pending intent. Resolves every caller of the
 * chain with its last outcome.
 */
const runSelectionChain = async (
  field: SelectionField,
  chain: SelectionChain
): Promise<ActionOutcome> => {
  const scope = SELECTION_SCOPES[field]
  const epoch = getStateEpoch()
  let outcome: ActionOutcome = { ok: true, result: OK_RESULT }
  markSelectionPending(field, true)
  try {
    for (;;) {
      const result = await sendWithRetry(randomUuid(), selectionAction(field, chain.sent))
      if (epoch !== getStateEpoch()) {
        outcome = localFailure("stale")
        break
      }
      const newest = chain.queued
      chain.queued = undefined
      if (result.ok) {
        applyServerState(result.data.state)
        outcome = { ok: true, result: result.data.result }
      } else {
        outcome = toFailure(result)
        if (newest === undefined) {
          finishSelectionIntent(field, { restore: true })
          setNotice(scope, outcome.ok ? null : outcome.message)
          if (!outcome.ok && outcome.kind === "network") void refresh()
          if (!outcome.ok && outcome.kind === "refused" && outcome.code === "RUN_ACTIVE") {
            void refresh()
          }
          break
        }
      }
      if (newest === undefined || (result.ok && newest === chain.sent)) {
        finishSelectionIntent(field)
        break
      }
      chain.sent = newest
    }
    return outcome
  } finally {
    if (selectionChains.get(field) === chain) {
      markSelectionPending(field, false)
      selectionChains.delete(field)
    }
    for (const resolve of chain.waiters) resolve(outcome)
  }
}

const select = (field: SelectionField, value: string): Promise<ActionOutcome> => {
  const game = useGameState()
  const viewOnly = refuseWhileRunElsewhere(SELECTION_SCOPES[field])
  if (viewOnly) return Promise.resolve(viewOnly)
  if (!game.isReady.value) return Promise.resolve(localFailure("not-ready"))
  const offline = refuseWhileOffline(SELECTION_SCOPES[field])
  if (offline) return Promise.resolve(offline)

  const running = selectionChains.get(field)
  if (running) {
    running.queued = value
    setSelectionIntent(field, value)
    return new Promise((resolve) => running.waiters.push(resolve))
  }
  if (currentSelection(field) === value) return Promise.resolve({ ok: true, result: OK_RESULT })

  setNotice(SELECTION_SCOPES[field], null)
  const chain: SelectionChain = { sent: value, queued: undefined, waiters: [] }
  selectionChains.set(field, chain)
  setSelectionIntent(field, value)
  return runSelectionChain(field, chain)
}

// ─── The composable ──────────────────────────────────────────────────────────

export const usePlayerActions = () => {
  const game = useGameState()

  /**
   * The checks every item action makes before touching the item, in order (R17): view-only, then
   * not ready, then offline. The caller checks the item (found, FR-010a lock) after these.
   */
  const refuseBeforeItemChecks = (scope: NoticeScope): ActionFailure | null => {
    const viewOnly = refuseWhileRunElsewhere(scope)
    if (viewOnly) return viewOnly
    if (!game.isReady.value) return localFailure("not-ready")
    return refuseWhileOffline(scope)
  }

  const equip = (itemId: ItemId, heroId: string): Promise<ActionOutcome> => {
    const refusal = refuseBeforeItemChecks("equipment")
    if (refusal) return Promise.resolve(refusal)
    const item = game.findItem(itemId)
    if (!item) return Promise.resolve(refusedFailure("ITEM_NOT_FOUND"))
    if (game.isItemLocked(itemId)) return Promise.resolve(refuseLockedItem("equipment"))
    if (!canHeroEquip(heroId, item.baseId)) return Promise.resolve(refuseWrongClass(item))
    return runAction(
      { type: "equip", itemId, heroId },
      {
        refusalMessages: { ITEM_WRONG_CLASS: wrongClassTextFor(item.baseId) },
        optimistic: () =>
          writeOptimisticEquipment(
            applyEquip(game.state.heroEquipment as HeroEquipment, itemId, heroId, item.slot)
          ),
        rollback: restoreServerEquipment,
      }
    )
  }

  const unequip = (heroId: string, slot: EquipSlot): Promise<ActionOutcome> => {
    // Before the empty-slot shortcut: a view-only lobby refuses even a no-op.
    const viewOnly = refuseWhileRunElsewhere("equipment")
    if (viewOnly) return Promise.resolve(viewOnly)
    // An empty slot succeeds with no change, so nothing is sent.
    if (game.state.heroEquipment[heroId]?.[slot] === undefined) {
      return Promise.resolve({ ok: true, result: OK_RESULT })
    }
    return runAction(
      { type: "unequip", heroId, slot },
      {
        optimistic: () =>
          writeOptimisticEquipment(
            applyUnequip(game.state.heroEquipment as HeroEquipment, heroId, slot)
          ),
        rollback: restoreServerEquipment,
      }
    )
  }

  const selectHero = (heroId: string): Promise<ActionOutcome> => select("hero", heroId)
  const selectStage = (stageId: StageId): Promise<ActionOutcome> => select("stage", stageId)
  const selectDifficulty = (difficulty: Difficulty): Promise<ActionOutcome> =>
    select("difficulty", difficulty)

  const rankUpSkillNode = (nodeId: string): Promise<ActionOutcome> =>
    runAction({ type: "rankUpSkillNode", heroId: game.state.selectedHeroId, nodeId })

  const upgradeItem = (itemId: ItemId): Promise<ActionOutcome> => {
    const refusal = refuseBeforeItemChecks("upgrade")
    if (refusal) return Promise.resolve(refusal)
    if (game.isItemLocked(itemId)) return Promise.resolve(refuseLockedItem("upgrade"))
    return runAction({ type: "upgradeItem", itemId })
  }

  const dismantleItem = (itemId: ItemId): Promise<ActionOutcome> => {
    const refusal = refuseBeforeItemChecks("upgrade")
    if (refusal) return Promise.resolve(refusal)
    if (game.isItemLocked(itemId)) return Promise.resolve(refuseLockedItem("upgrade"))
    return runAction({ type: "dismantleItem", itemId })
  }

  /** Rolls the item's options with one Enhancement Stone (feature 011). */
  const enhanceItem = (itemId: ItemId): Promise<ActionOutcome> => {
    const refusal = refuseBeforeItemChecks("enhancement")
    if (refusal) return Promise.resolve(refusal)
    if (game.isItemLocked(itemId)) return Promise.resolve(refuseLockedItem("enhancement"))
    return runAction({ type: "enhanceItem", itemId })
  }

  /** Removes all of the item's options with one Purity Stone (feature 011). */
  const resetItemOptions = (itemId: ItemId): Promise<ActionOutcome> => {
    const refusal = refuseBeforeItemChecks("enhancement")
    if (refusal) return Promise.resolve(refusal)
    if (game.isItemLocked(itemId)) return Promise.resolve(refuseLockedItem("enhancement"))
    return runAction({ type: "resetItemOptions", itemId })
  }

  /** Resolves once no selection request is in flight (a run starts on the hero shown). */
  const settleSelections = async (): Promise<void> => {
    while (selectionChains.size > 0) {
      await Promise.all(
        [...selectionChains.values()].map(
          (chain) => new Promise<ActionOutcome>((resolve) => chain.waiters.push(resolve))
        )
      )
    }
  }

  /** The text of the last refusal shown in a scope, or null. Reactive when read while rendering. */
  const noticeFor = (scope: NoticeScope): string | null => notices.value[scope] ?? null

  const clearNotice = (scope: NoticeScope): void => setNotice(scope, null)

  /** True while an action that belongs to the scope is in flight. */
  const isPending = (scope: NoticeScope): boolean =>
    [...pending.value].some((type) => ACTION_SCOPES[type as PlayerAction["type"]] === scope)

  return {
    pending,
    isPending,
    noticeFor,
    clearNotice,
    settleSelections,
    equip,
    unequip,
    selectHero,
    selectStage,
    selectDifficulty,
    rankUpSkillNode,
    upgradeItem,
    dismantleItem,
    enhanceItem,
    resetItemOptions,
    sendTutorialEvent,
  }
}

export type UsePlayerActionsApi = ReturnType<typeof usePlayerActions>
