import type { ItemId } from "@/types/ids"
import type { MaterialId } from "@/types/material"
import { scrollMaterialFor, scrollRankLabel } from "@/data/materials.rules"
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
export type UpgradeMaterial = "gold" | "diamonds" | "scrolls"

export interface UpgradePreview {
  canAttempt: boolean
  reason?: UpgradeErrorReason
  currentLevel: number
  nextLevel: number
  gold: number
  diamonds: number
  /** How many scrolls of `scrollMaterial` the step costs (feature 012). */
  scrolls: number
  /** The scroll rank the item's rarity needs. */
  scrollMaterial: MaterialId
  /** How many of that rank the player owns. */
  ownedScrolls: number
  successChance: number
  levelDropChance: number
  /** Gold, diamonds and scrolls the player lacks. */
  missing: UpgradeMaterial[]
  /** What the player lacks as one sentence, for example "Needs a Highest scroll"; "" if nothing. */
  missingText: string
}

const MISSING_REASONS: Record<UpgradeMaterial, UpgradeErrorReason> = {
  gold: "insufficient-gold",
  diamonds: "insufficient-diamonds",
  scrolls: "insufficient-scrolls",
}

const formatAmount = (amount: number): string => amount.toLocaleString("en-US")

// "a Highest scroll" when the player has none and one is needed, otherwise "2 more High scrolls".
const scrollShortText = (material: MaterialId, needed: number, owned: number): string => {
  const rank = scrollRankLabel(material)
  const short = needed - owned
  if (owned === 0 && short === 1) return `a ${rank} scroll`
  return `${formatAmount(short)} more ${rank} ${short === 1 ? "scroll" : "scrolls"}`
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
        scrolls: 0,
        scrollMaterial: scrollMaterialFor(item.rarity),
        ownedScrolls: state.state.materials[scrollMaterialFor(item.rarity)] ?? 0,
        successChance: 0,
        levelDropChance: 0,
        missing: [],
        missingText: "",
      }
    }
    const missing: UpgradeMaterial[] = []
    const missingParts: string[] = []
    if (!state.canAfford({ gold: step.gold })) {
      missing.push("gold")
      missingParts.push(`${formatAmount(step.gold - state.state.gold)} more gold`)
    }
    if (!state.canAfford({ diamonds: step.diamonds })) {
      missing.push("diamonds")
      const short = step.diamonds - state.state.diamonds
      missingParts.push(`${formatAmount(short)} more ${short === 1 ? "diamond" : "diamonds"}`)
    }
    const scrollMaterial = scrollMaterialFor(item.rarity)
    const ownedScrolls = state.state.materials[scrollMaterial] ?? 0
    if (!state.canAfford({}, { [scrollMaterial]: step.scrolls })) {
      missing.push("scrolls")
      missingParts.push(scrollShortText(scrollMaterial, step.scrolls, ownedScrolls))
    }
    return {
      canAttempt: missing.length === 0,
      reason: missing.length === 0 ? undefined : MISSING_REASONS[missing[0]],
      currentLevel: item.level,
      nextLevel: step.targetLevel,
      gold: step.gold,
      diamonds: step.diamonds,
      scrolls: step.scrolls,
      scrollMaterial,
      ownedScrolls,
      successChance: step.successChance,
      levelDropChance: step.levelDropChance,
      missing,
      missingText: missingParts.length === 0 ? "" : `Needs ${missingParts.join(", ")}`,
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
