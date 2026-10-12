import type { Item } from "@/types/item"
import type { RunLootSnapshot } from "@/types/save"

/**
 * Whole-run record of loot granted mid-run (gear picked up, chest gold and diamonds).
 * Pure: no Phaser. Saved with every heartbeat and read by endRun() for the run result.
 */
export class RunLootLedger {
  private collectedItems: Item[] = []
  private collectedGold = 0
  private collectedDiamonds = 0

  get items(): ReadonlyArray<Item> {
    return this.collectedItems
  }

  get gold(): number {
    return this.collectedGold
  }

  get diamonds(): number {
    return this.collectedDiamonds
  }

  /** Resume from the saved record; a fresh run passes nothing. Replaces any earlier state. */
  seed(snapshot?: RunLootSnapshot): void {
    this.collectedItems = snapshot ? [...snapshot.items] : []
    this.collectedGold = snapshot?.gold ?? 0
    this.collectedDiamonds = snapshot?.diamonds ?? 0
  }

  recordItem(item: Item): void {
    this.collectedItems.push(item)
  }

  recordCurrency(gold: number, diamonds: number): void {
    this.collectedGold += gold
    this.collectedDiamonds += diamonds
  }

  toSnapshot(): RunLootSnapshot {
    return {
      items: [...this.collectedItems],
      gold: this.collectedGold,
      diamonds: this.collectedDiamonds,
    }
  }
}
