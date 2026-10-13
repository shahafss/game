import { computed, ref } from "vue"
import type { ComputedRef } from "vue"
import {
  addCurrency,
  addHeroXp,
  clearActiveRun,
  grantLoot,
  grantPassivePoints,
  recordHighestWave,
  setActiveRun,
  subscribe,
  useGameState,
} from "@/composables/useGameState"
import { useStageManager } from "@/composables/useStageManager"
import { phaserBridge } from "@/game/PhaserBridge"
import { heroLevelFromXp, heroXpForRun } from "@/data/heroes.config"
import type { BridgeEventMap } from "@/types/events"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"
import type { Difficulty } from "@/types/stages"

/** The applied outcome of a run, as displayed by RunResultModal. */
export interface RunResult {
  /** Increments per applied outcome so equal consecutive results still notify watchers. */
  seq: number
  survivedWaves: number
  victory: boolean
  items: Item[]
  /** Display total from rewards.currency.gold. */
  gold: number
  /** Display total from rewards.currency.diamonds. */
  diamonds: number
  passivePointsEarned: number
  /** The hero's new level when this run raised it, otherwise null. */
  levelUpTo: number | null
  newlyUnlockedStageNames: string[]
}

const lastRunResult = ref<RunResult | null>(null)

/** Disposer of the current install, or null while nothing is installed. */
let activeDisposer: (() => void) | null = null

/**
 * Passive points awarded at the end of a run, scaled by waves survived
 * and a hard-mode bonus. Min: 1 point for any completion.
 */
export const computePassivePointsReward = (
  survivedWaves: number,
  difficulty: Difficulty
): number => {
  let points = survivedWaves >= 1 ? 1 : 0
  if (survivedWaves >= 5) points += 1
  if (survivedWaves >= 10) points += 1
  if (survivedWaves >= 20) points += 1
  if (difficulty === "hard") points += 1
  return points
}

/**
 * Applies a finished run to the persistent state, in a fixed order, and publishes the outcome
 * as `lastRunResult`. The level before and after is read around the XP grant so the
 * "Level up!" value never depends on who else touched the hero's XP.
 */
const applyRunOutcome = (event: BridgeEventMap["run:ended"]): void => {
  const game = useGameState()
  const stageManager = useStageManager()
  const heroId = game.state.selectedHeroId

  clearActiveRun()
  recordHighestWave(event.survivedWaves)
  if (event.killGold > 0) addCurrency({ gold: event.killGold })

  const levelBefore = heroLevelFromXp(game.state.heroProgression[heroId]?.xp ?? 0)
  addHeroXp(heroId, event.rewards.xp)
  const levelAfter = heroLevelFromXp(game.state.heroProgression[heroId]?.xp ?? 0)

  const passivePointsEarned = computePassivePointsReward(
    event.survivedWaves,
    game.state.selectedDifficulty
  )
  grantPassivePoints(passivePointsEarned)

  // Unlock the next stage explicitly on victory (regardless of highestWave thresholds), then
  // evaluate any condition-based unlocks on top.
  const newlyUnlockedIds = new Set<string>()
  if (event.victory && event.stageId) {
    const nextStageId = stageManager.markStageCompleted(event.stageId)
    if (nextStageId) newlyUnlockedIds.add(nextStageId)
  }
  for (const unlockedId of stageManager.evaluateUnlocks()) {
    newlyUnlockedIds.add(unlockedId)
  }
  const newlyUnlockedStageNames = Array.from(newlyUnlockedIds).map(
    (stageId) => stageManager.getStage(stageId)?.name ?? stageId
  )

  lastRunResult.value = {
    seq: (lastRunResult.value?.seq ?? 0) + 1,
    survivedWaves: event.survivedWaves,
    victory: event.victory,
    items: event.rewards.items ?? [],
    gold: event.rewards.currency?.gold ?? 0,
    diamonds: event.rewards.currency?.diamonds ?? 0,
    passivePointsEarned,
    levelUpTo: levelAfter > levelBefore ? levelAfter : null,
    newlyUnlockedStageNames,
  }
}

/**
 * Applies a surrender from the resume dialog: the gold collected so far and the wave XP are
 * granted and the stored run is cleared. No highest-wave update, passive points or result
 * screen (the dialog shows none). A plain function, so it works whether or not the sync is
 * installed.
 */
export const applySurrender = (snapshot: MidRunSnapshot): void => {
  const heroId = useGameState().state.selectedHeroId
  addCurrency({ gold: snapshot.collectedGold })
  addHeroXp(heroId, heroXpForRun(snapshot.currentWave, false))
  clearActiveRun()
}

/**
 * Registers the bridge handlers that own every persistent write a run causes. Safe to call
 * more than once: while an install is active, the existing disposer is returned and nothing
 * is registered again. The disposer unsubscribes everything and allows a later re-install;
 * it does not reset `lastRunResult`.
 */
export const installGameplaySync = (): (() => void) => {
  if (activeDisposer) return activeDisposer

  const unsubscribers = [
    // Fires immediately on subscribe, then after every state change: Phaser always holds the
    // current hero data (cached by PhaserBridge.getLoadout()).
    subscribe((snapshot) => {
      phaserBridge.emit("cmd:sync-loadout", {
        heroId: snapshot.selectedHeroId,
        stats: snapshot.stats,
        inventory: snapshot.inventory,
        equipped: snapshot.equipped,
      })
    }),
    // The grant and the run snapshot are written in the same synchronous handler, so one
    // debounced save holds both: a reload can never see the reward without the run that
    // already counts it (and so cannot collect it twice).
    phaserBridge.on("run:loot-collected", ({ items, gold, diamonds, snapshot }) => {
      grantLoot(items, gold, diamonds)
      // Never resurrect a run that already ended or was surrendered.
      if (useGameState().state.activeRun !== null) setActiveRun(snapshot)
    }),
    phaserBridge.on("run:heartbeat", ({ snapshot }) => {
      setActiveRun(snapshot)
    }),
    phaserBridge.on("run:ended", applyRunOutcome),
  ]

  const disposer = (): void => {
    // A second call, or a stale disposer from an earlier install, must not clear a live install.
    if (activeDisposer !== disposer) return
    for (const unsubscribe of unsubscribers) unsubscribe()
    activeDisposer = null
  }
  activeDisposer = disposer
  return disposer
}

export const useRunResult = (): { lastRunResult: ComputedRef<RunResult | null> } => ({
  lastRunResult: computed(() => lastRunResult.value),
})
