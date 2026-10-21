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
  private collectedEnhancementStones = 0
  private collectedPurityStones = 0

  get items(): ReadonlyArray<Item> {
    return this.collectedItems
  }

  get gold(): number {
    return this.collectedGold
  }

  get diamonds(): number {
    return this.collectedDiamonds
  }

  get enhancementStones(): number {
    return this.collectedEnhancementStones
  }

  get purityStones(): number {
    return this.collectedPurityStones
  }

  /** Resume from the saved record; a fresh run passes nothing. Replaces any earlier state. */
  seed(snapshot?: RunLootSnapshot): void {
    this.collectedItems = snapshot ? [...snapshot.items] : []
    this.collectedGold = snapshot?.gold ?? 0
    this.collectedDiamonds = snapshot?.diamonds ?? 0
    // A snapshot saved before feature 011 has no stones.
    this.collectedEnhancementStones = snapshot?.enhancementStones ?? 0
    this.collectedPurityStones = snapshot?.purityStones ?? 0
  }

  recordItem(item: Item): void {
    this.collectedItems.push(item)
  }

  recordCurrency(gold: number, diamonds: number): void {
    this.collectedGold += gold
    this.collectedDiamonds += diamonds
  }

  recordStones(enhancementStones: number, purityStones: number): void {
    this.collectedEnhancementStones += enhancementStones
    this.collectedPurityStones += purityStones
  }

  toSnapshot(): RunLootSnapshot {
    return {
      items: [...this.collectedItems],
      gold: this.collectedGold,
      diamonds: this.collectedDiamonds,
      enhancementStones: this.collectedEnhancementStones,
      purityStones: this.collectedPurityStones,
    }
  }
}
