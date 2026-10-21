import type { ItemId } from "@/types/ids"
import type { CurrencyDelta } from "@/types/currency"
import { MAX_ITEM_LEVEL } from "@/types/item"
import { getUpgradeStep } from "@/data/upgrade.config"
import type { UpgradeCost } from "@/data/upgrade.rules"
import { useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { ActionFailure } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"

export type UpgradeErrorReason =
  | "item-not-found"
  | "max-level"
  | "insufficient-gold"
  | "insufficient-diamonds"
  | "insufficient-scrolls"
  /** the server couldn't be reached, another action is still running, or the lobby is view-only */
  | "unavailable"

export interface UpgradeSuccess {
  kind: "success"
  itemId: ItemId
  previousLevel: number
  newLevel: number
  spent: UpgradeCost
}

export interface UpgradeFailure {
  kind: "failure"
  itemId: ItemId
  previousLevel: number
  newLevel: number
  leveledDown: boolean
  spent: UpgradeCost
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
  // A dismantle refunds gold and diamonds only (FR-019a): never scrolls or stones.
  refund: Required<Pick<CurrencyDelta, "gold" | "diamonds">>
}

export interface DismantleError {
  kind: "error"
  reason: "item-not-found" | "unavailable"
  message: string
}

export type DismantleResult = DismantleSuccess | DismantleError

/** A material the player is short of for the next attempt. */
export type UpgradeMaterial = "gold" | "diamonds" | "rareScrolls"

export interface UpgradePreview {
  canAttempt: boolean
  reason?: UpgradeErrorReason
  currentLevel: number
  nextLevel: number
  gold: number
  diamonds: number
  rareScrolls: number
  successChance: number
  levelDropChance: number
  /** Gold, diamonds and rare scrolls the player lacks; scrolls only when the step needs them. */
  missing: UpgradeMaterial[]
}

const MISSING_REASONS: Record<UpgradeMaterial, UpgradeErrorReason> = {
  gold: "insufficient-gold",
  diamonds: "insufficient-diamonds",
  rareScrolls: "insufficient-scrolls",
}

const upgradeErrorReason = (failure: ActionFailure): UpgradeErrorReason => {
  if (failure.kind !== "refused") return "unavailable"
  switch (failure.code) {
    case "MAX_LEVEL":
      return "max-level"
    case "NOT_ENOUGH_GOLD":
      return "insufficient-gold"
    case "NOT_ENOUGH_DIAMONDS":
      return "insufficient-diamonds"
    case "NOT_ENOUGH_SCROLLS":
      return "insufficient-scrolls"
    case "ITEM_NOT_FOUND":
      return "item-not-found"
    default:
      return "unavailable"
  }
}

/**
 * Upgrades and dismantles go through the server, which rolls the odds and decides (FR-005).
 * `previewUpgrade` stays local: it reads the shared upgrade table, so the player sees the odds before
 * confirming.
 */
export const useUpgrade = () => {
  const state = useGameState()
  const actions = usePlayerActions()

  const previewUpgrade = (itemId: ItemId): UpgradePreview | null => {
    const item = state.findItem(itemId)
    if (!item) return null
    const step = getUpgradeStep(item.level)
    if (!step) {
      return {
        canAttempt: false,
        reason: "max-level",
        currentLevel: item.level,
        nextLevel: item.level,
        gold: 0,
        diamonds: 0,
        rareScrolls: 0,
        successChance: 0,
        levelDropChance: 0,
        missing: [],
      }
    }
    const missing: UpgradeMaterial[] = []
    if (!state.canAfford({ gold: step.gold })) missing.push("gold")
    if (!state.canAfford({ diamonds: step.diamonds })) missing.push("diamonds")
    if (!state.canAfford({ rareScrolls: step.rareScrolls })) missing.push("rareScrolls")
    return {
      canAttempt: missing.length === 0,
      reason: missing.length === 0 ? undefined : MISSING_REASONS[missing[0]],
      currentLevel: item.level,
      nextLevel: step.targetLevel,
      gold: step.gold,
      diamonds: step.diamonds,
      rareScrolls: step.rareScrolls,
      successChance: step.successChance,
      levelDropChance: step.levelDropChance,
      missing,
    }
  }

  const upgradeItem = async (itemId: ItemId): Promise<UpgradeResult> => {
    // The view-only check comes first, before the not-found and max-level refusals (R17).
    const viewOnly = refuseWhileRunElsewhere("upgrade")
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
        spent: result.spent,
      }
    }
    return {
      kind: "failure",
      itemId,
      previousLevel: result.previousLevel,
      newLevel: result.newLevel,
      leveledDown: result.leveledDown,
      spent: result.spent,
    }
  }

  const dismantleItem = async (itemId: ItemId): Promise<DismantleResult> => {
    const viewOnly = refuseWhileRunElsewhere("upgrade")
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

  return {
    previewUpgrade,
    upgradeItem,
    dismantleItem,
  }
}

export type UseUpgradeApi = ReturnType<typeof useUpgrade>
