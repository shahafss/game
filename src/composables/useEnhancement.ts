import type { ItemId } from "@/types/ids";
import type { Item } from "@/types/item";
import type { CurrencyDelta } from "@/types/currency";
import { MAX_ITEM_LEVEL } from "@/types/item";
import {
  getUpgradeBracket,
  computeDismantleRefund,
} from "@/data/upgrade.config";
import { useGameState } from "@/composables/useGameState";

export type UpgradeErrorReason =
  | "item-not-found"
  | "max-level"
  | "insufficient-diamonds";

export interface UpgradeSuccess {
  kind: "success";
  itemId: ItemId;
  previousLevel: number;
  newLevel: number;
  diamondsSpent: number;
}

export interface UpgradeFailure {
  kind: "failure";
  itemId: ItemId;
  previousLevel: number;
  newLevel: number;
  leveledDown: boolean;
  diamondsSpent: number;
}

export interface UpgradeError {
  kind: "error";
  reason: UpgradeErrorReason;
}

export type UpgradeResult = UpgradeSuccess | UpgradeFailure | UpgradeError;

export interface DismantleSuccess {
  kind: "success";
  itemId: ItemId;
  refund: Required<CurrencyDelta>;
}

export interface DismantleError {
  kind: "error";
  reason: "item-not-found";
}

export type DismantleResult = DismantleSuccess | DismantleError;

export interface UpgradePreview {
  canAttempt: boolean;
  reason?: UpgradeErrorReason;
  diamondCost: number;
  successChance: number;
  demoteOnFailure: boolean;
  currentLevel: number;
  nextLevel: number;
}

type Rng = () => number;

export interface UseEnhancementOptions {
  rng?: Rng;
}

export const useEnhancement = (options: UseEnhancementOptions = {}) => {
  const rng = options.rng ?? Math.random;
  const state = useGameState();

  const previewUpgrade = (itemId: ItemId): UpgradePreview | null => {
    const item = state.findItem(itemId);
    if (!item) return null;
    const bracket = getUpgradeBracket(item.level);
    if (!bracket) {
      return {
        canAttempt: false,
        reason: "max-level",
        diamondCost: 0,
        successChance: 0,
        demoteOnFailure: false,
        currentLevel: item.level,
        nextLevel: item.level,
      };
    }
    const canAfford = state.canAfford({ diamonds: bracket.diamondCost });
    return {
      canAttempt: canAfford,
      reason: canAfford ? undefined : "insufficient-diamonds",
      diamondCost: bracket.diamondCost,
      successChance: bracket.successChance,
      demoteOnFailure: bracket.demoteOnFailure,
      currentLevel: item.level,
      nextLevel: item.level + 1,
    };
  };

  const upgradeItem = (itemId: ItemId): UpgradeResult => {
    const item = state.findItem(itemId);
    if (!item) return { kind: "error", reason: "item-not-found" };
    if (item.level >= MAX_ITEM_LEVEL) {
      return { kind: "error", reason: "max-level" };
    }
    const bracket = getUpgradeBracket(item.level);
    if (!bracket) return { kind: "error", reason: "max-level" };

    if (!state.spendCurrency({ diamonds: bracket.diamondCost })) {
      return { kind: "error", reason: "insufficient-diamonds" };
    }

    const previousLevel = item.level;
    const newInvested = item.investedDiamonds + bracket.diamondCost;
    const rolled = rng();

    if (rolled < bracket.successChance) {
      const newLevel = previousLevel + 1;
      state.updateItem(item.id, {
        level: newLevel,
        investedDiamonds: newInvested,
      });
      return {
        kind: "success",
        itemId: item.id,
        previousLevel,
        newLevel,
        diamondsSpent: bracket.diamondCost,
      };
    }

    const leveledDown = bracket.demoteOnFailure && previousLevel > 0;
    const newLevel = leveledDown ? previousLevel - 1 : previousLevel;
    state.updateItem(item.id, {
      level: newLevel,
      investedDiamonds: newInvested,
    });
    return {
      kind: "failure",
      itemId: item.id,
      previousLevel,
      newLevel,
      leveledDown,
      diamondsSpent: bracket.diamondCost,
    };
  };

  const dismantleItem = (itemId: ItemId): DismantleResult => {
    const item = state.findItem(itemId);
    if (!item) return { kind: "error", reason: "item-not-found" };
    const refund = computeDismantleRefund(
      item.rarity,
      item.level,
      item.investedDiamonds,
    );
    state.removeItem(item.id);
    state.addCurrency(refund);
    return {
      kind: "success",
      itemId: item.id,
      refund: { gold: refund.gold, diamonds: refund.diamonds },
    };
  };

  const simulate = (
    item: Item,
  ): { bracket: ReturnType<typeof getUpgradeBracket>; maxedOut: boolean } => ({
    bracket: getUpgradeBracket(item.level),
    maxedOut: item.level >= MAX_ITEM_LEVEL,
  });

  return {
    previewUpgrade,
    upgradeItem,
    dismantleItem,
    simulate,
  };
};

export type UseEnhancementApi = ReturnType<typeof useEnhancement>;
