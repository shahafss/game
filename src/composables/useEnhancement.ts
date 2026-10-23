import type { ItemId } from "@/types/ids"
import type { ItemOption } from "@/types/item"
import { ITEM_OPTIONS, OPTION_COUNT_CHANCES } from "@/data/itemOptions.config"
import type { ItemOptionDefinition } from "@/data/itemOptions.config"
import { hasOptions, isEnhanceable } from "@/data/itemOptions.rules"
import { useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { ActionFailure } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"

// The Enhancement Stone side of the Blacksmith (feature 011). The +level code is `useUpgrade`.

export type EnhanceErrorReason =
  | "item-not-found"
  /** amulets and rings can't be enhanced */
  | "jewelry"
  /** the item already has options; reset it first */
  | "has-options"
  | "no-stone"
  /** the server couldn't be reached, another action is still running, or the lobby is view-only */
  | "unavailable"

export interface EnhancePreview {
  canEnhance: boolean
  reason?: EnhanceErrorReason
  stones: number
  purityStones: number
  /** The chances of rolling 1, 2 or 3 options. */
  countChances: readonly number[]
  /** Every option with its range, for the anvil's list. */
  options: readonly ItemOptionDefinition[]
}

export interface EnhanceSuccess {
  kind: "success"
  /** The options the server rolled, in the order it drew them. */
  options: ItemOption[]
}

export interface EnhanceError {
  kind: "error"
  reason: EnhanceErrorReason
  /** Player-facing text (src/data/playerMessages.ts). */
  message: string
}

export type EnhanceResult = EnhanceSuccess | EnhanceError

export type ResetErrorReason =
  | "item-not-found"
  | "jewelry"
  /** the item has no options to remove */
  | "no-options"
  | "no-purity-stone"
  /** the server couldn't be reached, another action is still running, or the lobby is view-only */
  | "unavailable"

export interface ResetPreview {
  canReset: boolean
  reason?: ResetErrorReason
  purityStones: number
}

export type ResetResult =
  | { kind: "success" }
  | { kind: "error"; reason: ResetErrorReason; message: string }

const enhanceErrorReason = (failure: ActionFailure): EnhanceErrorReason => {
  if (failure.kind !== "refused") return "unavailable"
  switch (failure.code) {
    case "ITEM_NOT_FOUND":
      return "item-not-found"
    case "ITEM_NOT_ENHANCEABLE":
      return "jewelry"
    case "ITEM_ALREADY_ENHANCED":
      return "has-options"
    case "NOT_ENOUGH_STONES":
      return "no-stone"
    default:
      return "unavailable"
  }
}

const resetErrorReason = (failure: ActionFailure): ResetErrorReason => {
  if (failure.kind !== "refused") return "unavailable"
  switch (failure.code) {
    case "ITEM_NOT_FOUND":
      return "item-not-found"
    case "ITEM_NOT_ENHANCEABLE":
      return "jewelry"
    case "ITEM_NOT_ENHANCED":
      return "no-options"
    case "NOT_ENOUGH_PURITY_STONES":
      return "no-purity-stone"
    default:
      return "unavailable"
  }
}

/**
 * Enhancing goes through the server, which rolls the options and decides (FR-006).
 * `previewEnhance` stays local: it reads the shared option table, so the player sees the odds and
 * ranges before spending a stone.
 */
export const useEnhancement = () => {
  const state = useGameState()
  const actions = usePlayerActions()

  const previewEnhance = (itemId: ItemId): EnhancePreview => {
    const item = state.findItem(itemId)
    // The same order as the server's checks, so the reason shown is the one it would answer.
    let reason: EnhanceErrorReason | undefined
    if (!item) reason = "item-not-found"
    else if (!isEnhanceable(item)) reason = "jewelry"
    else if (hasOptions(item)) reason = "has-options"
    else if (!state.canAfford({}, { enhancement_stone: 1 })) reason = "no-stone"
    return {
      canEnhance: reason === undefined,
      ...(reason ? { reason } : {}),
      stones: state.state.materials.enhancement_stone,
      purityStones: state.state.materials.purity_stone,
      countChances: OPTION_COUNT_CHANCES,
      options: ITEM_OPTIONS,
    }
  }

  const enhanceItem = async (itemId: ItemId): Promise<EnhanceResult> => {
    // The view-only check comes first, before the not-found refusal.
    const viewOnly = refuseWhileRunElsewhere("enhancement")
    if (viewOnly) return { kind: "error", reason: "unavailable", message: viewOnly.message }
    if (!state.findItem(itemId)) {
      return {
        kind: "error",
        reason: "item-not-found",
        message: playerMessageFor("ITEM_NOT_FOUND"),
      }
    }

    const outcome = await actions.enhanceItem(itemId)
    if (!outcome.ok) {
      return { kind: "error", reason: enhanceErrorReason(outcome), message: outcome.message }
    }
    const { result } = outcome
    if (result.kind !== "enhance") {
      return { kind: "error", reason: "unavailable", message: playerMessageFor("INTERNAL") }
    }
    return { kind: "success", options: result.options }
  }

  const previewReset = (itemId: ItemId): ResetPreview => {
    const item = state.findItem(itemId)
    // The same order as the server's checks, so the reason shown is the one it would answer.
    let reason: ResetErrorReason | undefined
    if (!item) reason = "item-not-found"
    else if (!isEnhanceable(item)) reason = "jewelry"
    else if (!hasOptions(item)) reason = "no-options"
    else if (!state.canAfford({}, { purity_stone: 1 })) reason = "no-purity-stone"
    return {
      canReset: reason === undefined,
      ...(reason ? { reason } : {}),
      purityStones: state.state.materials.purity_stone,
    }
  }

  const resetItemOptions = async (itemId: ItemId): Promise<ResetResult> => {
    // The view-only check comes first, before the not-found refusal.
    const viewOnly = refuseWhileRunElsewhere("enhancement")
    if (viewOnly) return { kind: "error", reason: "unavailable", message: viewOnly.message }
    if (!state.findItem(itemId)) {
      return {
        kind: "error",
        reason: "item-not-found",
        message: playerMessageFor("ITEM_NOT_FOUND"),
      }
    }

    const outcome = await actions.resetItemOptions(itemId)
    if (!outcome.ok) {
      return { kind: "error", reason: resetErrorReason(outcome), message: outcome.message }
    }
    if (outcome.result.kind !== "resetOptions") {
      return { kind: "error", reason: "unavailable", message: playerMessageFor("INTERNAL") }
    }
    return { kind: "success" }
  }

  return { previewEnhance, enhanceItem, previewReset, resetItemOptions }
}

export type UseEnhancementApi = ReturnType<typeof useEnhancement>
