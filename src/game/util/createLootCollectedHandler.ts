import type { BridgeEventMap } from "@/types/events"
import type { LootCollectedCallback, MidRunSnapshot } from "@/types/save"
import type { RunLootLedger } from "@/game/systems/RunLootLedger"

export interface LootCollectedHandlerDeps {
  ledger: Pick<RunLootLedger, "recordItem" | "recordCurrency" | "recordMaterials">
  /** False before the run started and after it ended: nothing may be recorded or emitted then. */
  isRunLive: () => boolean
  buildSnapshot: () => MidRunSnapshot
  emit: (payload: BridgeEventMap["run:loot-collected"]) => void
}

/**
 * The single loot report handler of a run. Records the collection in the ledger FIRST, then
 * builds the snapshot (so it already counts this collection), then emits `run:loot-collected`
 * with the report's claims, and its `direct` flag when the loot had no room on the ground (feature
 * 037).
 */
export const createLootCollectedHandler =
  (deps: LootCollectedHandlerDeps): LootCollectedCallback =>
  (loot) => {
    if (!deps.isRunLive()) return
    for (const item of loot.items) deps.ledger.recordItem(item)
    if (loot.gold !== 0 || loot.diamonds !== 0) deps.ledger.recordCurrency(loot.gold, loot.diamonds)
    const hasMaterials = loot.materials !== undefined && Object.keys(loot.materials).length > 0
    if (hasMaterials) deps.ledger.recordMaterials(loot.materials ?? {})
    deps.emit({
      claims: [...loot.claims],
      items: [...loot.items],
      gold: loot.gold,
      diamonds: loot.diamonds,
      ...(hasMaterials ? { materials: { ...loot.materials } } : {}),
      snapshot: deps.buildSnapshot(),
      ...(loot.debugItems && loot.debugItems.length > 0
        ? { debugItems: loot.debugItems.map((debugItem) => ({ ...debugItem })) }
        : {}),
      ...(loot.direct ? { direct: true } : {}),
    })
  }
