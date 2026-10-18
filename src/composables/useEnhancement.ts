import type { ItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { CurrencyDelta } from "@/types/currency"
import { MAX_ITEM_LEVEL } from "@/types/item"
import { getUpgradeBracket } from "@/data/upgrade.config"
import { useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { ActionFailure } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"

export type UpgradeErrorReason =
  | "item-not-found"
  | "max-level"
  | "insufficient-diamonds"
  /** the server couldn't be reached, another action is still running, or the lobby is view-only */
  | "unavailable"

export interface UpgradeSuccess {
  kind: "success"
  itemId: ItemId
  previousLevel: number
  newLevel: number
  diamondsSpent: number
}

export interface UpgradeFailure {
  kind: "failure"
  itemId: ItemId
  previousLevel: number
  newLevel: number
  leveledDown: boolean
  diamondsSpent: number
}

export interface UpgradeError {
  kind: "error"
  reason: UpgradeErrorReason
  /** Player-facing text (src/data/playerMessages.ts). */
  message: string
}

export type UpgradeResult = UpgradeSuccess | UpgradeFailure | UpgradeError

export interface DismantleSuccess {
  kind: "success"
  itemId: ItemId
  refund: Required<CurrencyDelta>
}

export interface DismantleError {
  kind: "error"
  reason: "item-not-found" | "unavailable"
  message: string
}

export type DismantleResult = DismantleSuccess | DismantleError

export interface UpgradePreview {
  canAttempt: boolean
  reason?: UpgradeErrorReason
  diamondCost: number
  successChance: number
  demoteOnFailure: boolean
  currentLevel: number
  nextLevel: number
}

const upgradeErrorReason = (failure: ActionFailure): UpgradeErrorReason => {
  if (failure.kind !== "refused") return "unavailable"
  switch (failure.code) {
    case "MAX_LEVEL":
      return "max-level"
    case "NOT_ENOUGH_DIAMONDS":
      return "insufficient-diamonds"
    case "ITEM_NOT_FOUND":
      return "item-not-found"
    default:
      return "unavailable"
  }
}

/**
 * Upgrades and dismantles go through the server, which rolls the odds and decides (FR-005).
 * `previewUpgrade` stays local: it reads the shared brackets, so the player sees the odds before
 * confirming.
 */
export const useEnhancement = () => {
  const state = useGameState()
  const actions = usePlayerActions()

  const previewUpgrade = (itemId: ItemId): UpgradePreview | null => {
    const item = state.findItem(itemId)
    if (!item) return null
    const bracket = getUpgradeBracket(item.level)
    if (!bracket) {
      return {
        canAttempt: false,
        reason: "max-level",
        diamondCost: 0,
        successChance: 0,
        demoteOnFailure: false,
        currentLevel: item.level,
        nextLevel: item.level,
      }
    }
    const canAfford = state.canAfford({ diamonds: bracket.diamondCost })
    return {
      canAttempt: canAfford,
      reason: canAfford ? undefined : "insufficient-diamonds",
      diamondCost: bracket.diamondCost,
      successChance: bracket.successChance,
      demoteOnFailure: bracket.demoteOnFailure,
      currentLevel: item.level,
      nextLevel: item.level + 1,
    }
  }

  const upgradeItem = async (itemId: ItemId): Promise<UpgradeResult> => {
    // The view-only check comes first, before the not-found and max-level refusals (R17).
    const viewOnly = refuseWhileRunElsewhere("enhancement")
    if (viewOnly) return { kind: "error", reason: "unavailable", message: viewOnly.message }
    const item = state.findItem(itemId)
    if (!item) {
      return {
        kind: "error",
        reason: "item-not-found",
        message: playerMessageFor("ITEM_NOT_FOUND"),
      }
    }
    if (item.level >= MAX_ITEM_LEVEL) {
      return { kind: "error", reason: "max-level", message: playerMessageFor("MAX_LEVEL") }
    }

    const outcome = await actions.upgradeItem(itemId)
    if (!outcome.ok) {
      return { kind: "error", reason: upgradeErrorReason(outcome), message: outcome.message }
    }
    const { result } = outcome
    if (result.kind !== "upgrade") {
      return { kind: "error", reason: "unavailable", message: playerMessageFor("INTERNAL") }
    }

    if (result.success) {
      return {
        kind: "success",
        itemId,
        previousLevel: result.previousLevel,
        newLevel: result.newLevel,
        diamondsSpent: result.diamondsSpent,
      }
    }
    return {
      kind: "failure",
      itemId,
      previousLevel: result.previousLevel,
      newLevel: result.newLevel,
      leveledDown: result.leveledDown,
      diamondsSpent: result.diamondsSpent,
    }
  }

  const dismantleItem = async (itemId: ItemId): Promise<DismantleResult> => {
    const viewOnly = refuseWhileRunElsewhere("enhancement")
    if (viewOnly) return { kind: "error", reason: "unavailable", message: viewOnly.message }
    const item = state.findItem(itemId)
    if (!item) {
      return {
        kind: "error",
        reason: "item-not-found",
        message: playerMessageFor("ITEM_NOT_FOUND"),
      }
    }

    const outcome = await actions.dismantleItem(itemId)
    if (!outcome.ok) {
      const reason =
        outcome.kind === "refused" && outcome.code === "ITEM_NOT_FOUND"
          ? "item-not-found"
          : "unavailable"
      return { kind: "error", reason, message: outcome.message }
    }
    const { result } = outcome
    if (result.kind !== "dismantle") {
      return { kind: "error", reason: "unavailable", message: playerMessageFor("INTERNAL") }
    }

    return { kind: "success", itemId, refund: result.refund }
  }

  const simulate = (
    item: Item
  ): { bracket: ReturnType<typeof getUpgradeBracket>; maxedOut: boolean } => ({
    bracket: getUpgradeBracket(item.level),
    maxedOut: item.level >= MAX_ITEM_LEVEL,
  })

  return {
    previewUpgrade,
    upgradeItem,
    dismantleItem,
    simulate,
  }
}

export type UseEnhancementApi = ReturnType<typeof useEnhancement>
