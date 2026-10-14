import type { RunRewards } from "@/types/events"
import type { RunLootSnapshot } from "@/types/save"

/**
 * Builds `run:ended.rewards` from the whole-run ledger: ledger gold plus kill gold, ledger
 * diamonds, a copy of the ledger items, and the hero XP for the run.
 */
export const buildRunRewards = (
  ledger: RunLootSnapshot,
  killGold: number,
  heroXp: number
): RunRewards => ({
  currency: { gold: ledger.gold + killGold, diamonds: ledger.diamonds },
  items: [...ledger.items],
  xp: heroXp,
})
