// Singleton state of the admin panel (feature 024, research R12, contracts/admin-ui.md).
// Module-level refs like useAuth. Nothing here is persisted: the admin flag is asked of the server
// whenever the account screen opens, so a stale flag never survives on the device.
import { computed, reactive, readonly, ref } from "vue"
import * as adminApi from "@/api/admin"
import type { ApiFailure } from "@/api/client"
import { randomUuid } from "@/api/uuid"
import { useGameState } from "@/composables/useGameState"
import {
  ADMIN_CURRENCIES,
  ADMIN_MAX_AMOUNT,
  ADMIN_MAX_GRANT_LINES,
  ADMIN_MAX_REMOVALS,
  ADMIN_NOTE_MAX_LENGTH,
} from "@/data/admin.config"
import { ADMIN_TEXTS } from "@/data/adminMessages"
import type {
  AdminChangeDto,
  AdminChangeRequest,
  AdminCurrency,
  AdminCurrencyChange,
  AdminDirection,
  AdminHistoryResponse,
  AdminItemGrant,
  AdminPlayerView,
} from "@/types/admin"

/** One currency row of the draft: the switch and the amount as typed. */
export interface AdminCurrencyDraft {
  direction: AdminDirection
  /** The text of the field; an empty one means the row is not part of the change. */
  amount: string
}

/** The change being drafted. `requestId` is kept until an attempt gets an answer (US2-6). */
export interface AdminDraft {
  requestId: string
  note: string
  currencies: Record<AdminCurrency, AdminCurrencyDraft>
  /** The item grant lines added so far, in the order they were added. */
  grants: AdminItemGrant[]
  /** Ids of the viewed player's items marked for removal, in the order they were marked. */
  removeItemIds: string[]
}

const WHOLE_NUMBER = /^\d+$/

const isAdmin = ref(false)
const adminViewOpen = ref(false)
const view = ref<AdminPlayerView | null>(null)
// The last find answered "no such account" (the panel shows its own text for it).
const notFound = ref(false)
const lastError = ref<ApiFailure | null>(null)
// Which part of the panel the last error belongs to: a failed find shows next to the find field,
// a refused change next to the change form.
const errorSource = ref<"find" | "apply" | null>(null)
const busy = ref(false)

// The viewed player's admin changes, newest first, loaded a page at a time (T015). They belong to
// the viewed player: every path that drops or replaces the view clears them.
const history = ref<AdminChangeDto[]>([])
const historyNextBefore = ref<number | null>(null)
const historyLoading = ref(false)
const historyError = ref<ApiFailure | null>(null)
// Bumped when the history is cleared or a new load starts: an older answer is dropped.
let historyRound = 0

const createDraft = (): AdminDraft => ({
  requestId: randomUuid(),
  note: "",
  currencies: Object.fromEntries(
    ADMIN_CURRENCIES.map((currency) => [currency, { direction: "grant", amount: "" }])
  ) as Record<AdminCurrency, AdminCurrencyDraft>,
  grants: [],
  removeItemIds: [],
})

const draft = reactive<AdminDraft>(createDraft())
// The answer to the last attempt may have been lost: the draft is locked and a retry sends the
// identical request (same id, same body) to the same account.
const locked = ref(false)
const notice = ref<string | null>(null)
interface Attempt {
  accountId: string
  request: AdminChangeRequest
}
let sentAttempt: Attempt | null = null

// Bumped when the signed-in account changes. An answer to a call that started under an older
// generation belongs to the previous account and is dropped.
let generation = 0

// What the draft says about one amount field.
type ParsedAmount = { kind: "empty" } | { kind: "invalid" } | { kind: "valid"; amount: number }

const parseAmount = (currency: AdminCurrency, text: string): ParsedAmount => {
  const trimmedText = text.trim()
  if (trimmedText === "") return { kind: "empty" }
  if (!WHOLE_NUMBER.test(trimmedText)) return { kind: "invalid" }
  const amount = Number(trimmedText)
  if (amount < 1 || amount > ADMIN_MAX_AMOUNT[currency]) return { kind: "invalid" }
  return { kind: "valid", amount }
}

/** The filled rows of the draft that are valid, in display order. */
const draftParts = computed<AdminCurrencyChange[]>(() => {
  const parts: AdminCurrencyChange[] = []
  for (const currency of ADMIN_CURRENCIES) {
    const row = draft.currencies[currency]
    const parsed = parseAmount(currency, row.amount)
    if (parsed.kind === "valid") {
      parts.push({ currency, direction: row.direction, amount: parsed.amount })
    }
  }
  return parts
})

/** The rows whose amount is filled but not a whole number from 1 to the currency's maximum. */
const invalidCurrencies = computed<AdminCurrency[]>(() =>
  ADMIN_CURRENCIES.filter(
    (currency) => parseAmount(currency, draft.currencies[currency].amount).kind === "invalid"
  )
)

/** Whether the draft holds any part: a valid currency row, an item grant line or a removal. */
const hasParts = computed(
  () =>
    draftParts.value.length > 0 || draft.grants.length > 0 || draft.removeItemIds.length > 0
)

/** The reason as typed, in characters (the counter). */
const noteLength = computed(() => draft.note.length)
const noteValid = computed(() => {
  const trimmedLength = draft.note.trim().length
  return trimmedLength >= 1 && trimmedLength <= ADMIN_NOTE_MAX_LENGTH
})

/** The request the draft makes, or null while it is not ready to review (FR-008, FR-013). */
const request = computed<AdminChangeRequest | null>(() => {
  if (!hasParts.value || invalidCurrencies.value.length > 0 || !noteValid.value) {
    return null
  }
  return {
    requestId: draft.requestId,
    note: draft.note.trim(),
    // Empty lists are left out, so the body holds only what the admin drafted.
    ...(draftParts.value.length > 0 ? { currencies: draftParts.value } : {}),
    ...(draft.grants.length > 0 ? { grantItems: draft.grants.map((grant) => ({ ...grant })) } : {}),
    ...(draft.removeItemIds.length > 0 ? { removeItemIds: [...draft.removeItemIds] } : {}),
  }
})

const canReview = computed(
  () => request.value !== null && view.value !== null && !locked.value && !busy.value
)

const ADMIN_NOTICE_APPLIED = ADMIN_TEXTS.applied

const isApiCode = (failure: ApiFailure, code: string): boolean =>
  failure.kind === "api" && failure.body.code === code

const askIfAdmin = async (): Promise<boolean> => {
  try {
    const result = await adminApi.getAdminStatus()
    return result.ok && result.data.isAdmin
  } catch {
    return false
  }
}

/**
 * Asks the server whether the signed-in account is an admin. Any failure leaves the flag false, so
 * the entry stays hidden (FR-003).
 */
const refreshStatus = async (): Promise<void> => {
  const startedIn = generation
  const allowed = await askIfAdmin()
  if (startedIn !== generation) return
  isAdmin.value = allowed
}

const openAdminView = (): void => {
  adminViewOpen.value = true
}

const closeAdminView = (): void => {
  adminViewOpen.value = false
}

const resetDraft = (): void => {
  Object.assign(draft, createDraft())
}

const clearHistory = (): void => {
  historyRound += 1
  history.value = []
  historyNextBefore.value = null
  historyLoading.value = false
  historyError.value = null
}

// Any ADMIN_ONLY answer ends the admin's rights on the screen at once (FR-003).
const endAdminRights = (): void => {
  isAdmin.value = false
  view.value = null
  notFound.value = false
  clearHistory()
  resetDraft()
}

/** Reads one page for the viewed player; null when nobody is viewed or the round went stale. */
const fetchHistoryPage = async (
  before: number | undefined
): Promise<AdminHistoryResponse | null> => {
  const accountId = view.value?.account.id
  if (accountId === undefined) return null
  historyRound += 1
  const round = historyRound
  const startedIn = generation
  historyLoading.value = true
  historyError.value = null
  try {
    const result =
      before === undefined
        ? await adminApi.getAdminHistory(accountId)
        : await adminApi.getAdminHistory(accountId, before)
    if (startedIn !== generation || round !== historyRound) return null
    if (result.ok) return result.data
    historyError.value = result.error
    if (isApiCode(result.error, "ADMIN_ONLY")) endAdminRights()
    return null
  } finally {
    // A newer round (or a clear) owns the flag by now.
    if (startedIn === generation && round === historyRound) historyLoading.value = false
  }
}

/** Loads the first page of the viewed player's history, replacing what is listed. */
const loadHistory = async (): Promise<void> => {
  const page = await fetchHistoryPage(undefined)
  if (page === null) return
  history.value = page.changes
  historyNextBefore.value = page.nextBefore
}

/** Appends the next older page. Does nothing on the last page or while a page loads. */
const loadOlderHistory = async (): Promise<void> => {
  const before = historyNextBefore.value
  if (before === null || historyLoading.value) return
  const page = await fetchHistoryPage(before)
  if (page === null) return
  const listed = new Set(history.value.map((change) => change.requestId))
  history.value = [...history.value, ...page.changes.filter((change) => !listed.has(change.requestId))]
  historyNextBefore.value = page.nextBefore
}

// Editing the draft clears the last refusal and the "Change applied." notice. Nothing can change
// while the draft is locked or a change is being sent: a retried id must never carry a different
// body (research R12). Returns whether the edit was made.
const edit = (change: () => void): boolean => {
  if (locked.value || busy.value) return false
  change()
  lastError.value = null
  notice.value = null
  return true
}

const setCurrencyAmount = (currency: AdminCurrency, amount: string): void => {
  edit(() => {
    draft.currencies[currency].amount = amount
  })
}

const setCurrencyDirection = (currency: AdminCurrency, direction: AdminDirection): void => {
  edit(() => {
    draft.currencies[currency].direction = direction
  })
}

const setNote = (note: string): void => {
  edit(() => {
    draft.note = note
  })
}

/** Adds a copy of the line to the draft. False when the draft is locked or already full. */
const addGrant = (grant: AdminItemGrant): boolean => {
  if (draft.grants.length >= ADMIN_MAX_GRANT_LINES) return false
  return edit(() => {
    draft.grants.push({ ...grant })
  })
}

const removeGrant = (index: number): void => {
  if (index < 0 || index >= draft.grants.length) return
  edit(() => {
    draft.grants.splice(index, 1)
  })
}

/**
 * Marks an item of the viewed player for removal, or unmarks it. An id the viewed player does not
 * own is ignored, and so is a 51st mark.
 */
const toggleRemoval = (itemId: string): void => {
  const position = draft.removeItemIds.indexOf(itemId)
  if (position === -1) {
    const owned = view.value?.items.some((item) => item.id === itemId) ?? false
    if (!owned || draft.removeItemIds.length >= ADMIN_MAX_REMOVALS) return
  }
  edit(() => {
    if (position === -1) draft.removeItemIds.push(itemId)
    else draft.removeItemIds.splice(position, 1)
  })
}

// An answer that may never have reached the client: the change could have been applied.
const mayBeLost = (failure: ApiFailure): boolean =>
  failure.kind === "offline" ||
  failure.kind === "timeout" ||
  failure.kind === "unreachable" ||
  (failure.kind === "api" && failure.status >= 500)

/**
 * Sends the draft as one change to the viewed player. While the draft is locked after a lost
 * answer this resends the identical request instead ("Apply again"). Returns whether it was
 * applied. `ownAccountId` is the signed-in account (the caller passes it in, so this file never
 * imports `useAuth`): a change to it also reloads the admin's own player state.
 */
const applyChange = async (ownAccountId: string | null): Promise<boolean> => {
  if (busy.value) return false
  let attempt: Attempt | null = null
  if (locked.value) {
    attempt = sentAttempt
  } else if (view.value !== null && request.value !== null) {
    attempt = { accountId: view.value.account.id, request: request.value }
  }
  if (attempt === null) return false

  sentAttempt = attempt
  const startedIn = generation
  busy.value = true
  try {
    const result = await adminApi.applyAdminChange(attempt.accountId, attempt.request)
    if (startedIn !== generation) return false
    if (result.ok) {
      view.value = result.data
      notFound.value = false
      lastError.value = null
      notice.value = ADMIN_NOTICE_APPLIED
      locked.value = false
      sentAttempt = null
      resetDraft()
      void loadHistory()
      if (ownAccountId !== null && attempt.accountId.toLowerCase() === ownAccountId.toLowerCase()) {
        // The existing state-load path; failures are ignored (the lobby catches up later).
        void useGameState()
          .refresh({ background: true })
          .catch(() => false)
      }
      return true
    }
    lastError.value = result.error
    errorSource.value = "apply"
    if (mayBeLost(result.error)) {
      locked.value = true
      return false
    }
    // A refusal means nothing was applied: the draft stays, with a new id for the next attempt.
    locked.value = false
    sentAttempt = null
    if (isApiCode(result.error, "ADMIN_ONLY")) {
      endAdminRights()
    } else if (isApiCode(result.error, "PLAYER_NOT_FOUND")) {
      view.value = null
      notFound.value = true
      lastError.value = null
      clearHistory()
      resetDraft()
    } else {
      draft.requestId = randomUuid()
    }
    return false
  } finally {
    if (startedIn === generation) busy.value = false
  }
}

/**
 * "Discard" after a lost answer: drops the draft and the player view. The first attempt may have
 * been applied, so the admin finds the player again to see the real state.
 */
const discardDraft = (): void => {
  if (busy.value) return
  locked.value = false
  sentAttempt = null
  resetDraft()
  clearHistory()
  view.value = null
  notFound.value = false
  lastError.value = null
  notice.value = null
}

/**
 * Finds a player by account id or email and stores the view. Returns whether a player was found.
 * One request at a time: a call while another runs returns false and sends nothing. While a
 * change waits for a retry (locked) no other player can be loaded: Apply again or Discard first.
 */
const find = async (query: string): Promise<boolean> => {
  if (busy.value || locked.value) return false
  const startedIn = generation
  busy.value = true
  try {
    const result = await adminApi.findPlayer(query)
    if (startedIn !== generation) return false
    if (result.ok) {
      // A draft belongs to the player it was made for.
      if (view.value !== null && view.value.account.id !== result.data.account.id) {
        resetDraft()
        clearHistory()
      }
      view.value = result.data
      // A marked item that is no longer in the player's inventory can't be removed.
      const ownedIds = new Set(result.data.items.map((item) => item.id as string))
      draft.removeItemIds = draft.removeItemIds.filter((itemId) => ownedIds.has(itemId))
      notFound.value = false
      lastError.value = null
      notice.value = null
      void loadHistory()
      return true
    }
    if (isApiCode(result.error, "PLAYER_NOT_FOUND")) {
      view.value = null
      notFound.value = true
      lastError.value = null
      clearHistory()
      resetDraft()
      return false
    }
    // Any ADMIN_ONLY answer ends the admin's rights on the screen at once (FR-003).
    if (isApiCode(result.error, "ADMIN_ONLY")) endAdminRights()
    lastError.value = result.error
    errorSource.value = "find"
    return false
  } finally {
    if (startedIn === generation) busy.value = false
  }
}

/**
 * Clears every admin ref (panel closed, flag false, view and errors gone). Called when the
 * signed-in account changes or signs out, from the place `useAuth` clears the game state. With
 * `refresh` the status of the new account is asked for again.
 */
export const resetAdmin = (options: { refresh?: boolean } = {}): void => {
  generation += 1
  isAdmin.value = false
  adminViewOpen.value = false
  view.value = null
  notFound.value = false
  lastError.value = null
  errorSource.value = null
  busy.value = false
  locked.value = false
  notice.value = null
  sentAttempt = null
  resetDraft()
  clearHistory()
  if (options.refresh) void refreshStatus()
}

export const useAdmin = () => ({
  isAdmin: readonly(isAdmin),
  adminViewOpen: readonly(adminViewOpen),
  view: readonly(view),
  notFound: readonly(notFound),
  lastError: readonly(lastError),
  errorSource: readonly(errorSource),
  busy: readonly(busy),
  history: readonly(history),
  historyNextBefore: readonly(historyNextBefore),
  historyLoading: readonly(historyLoading),
  historyError: readonly(historyError),
  draft: readonly(draft),
  locked: readonly(locked),
  notice: readonly(notice),
  request,
  hasParts,
  canReview,
  invalidCurrencies,
  noteLength,
  noteValid,
  refreshStatus,
  openAdminView,
  closeAdminView,
  find,
  setCurrencyAmount,
  setCurrencyDirection,
  setNote,
  addGrant,
  removeGrant,
  toggleRemoval,
  applyChange,
  discardDraft,
  loadHistory,
  loadOlderHistory,
})
