import type { Item } from "@/types/item"
import type { MaterialCounts } from "@/types/material"
import type { RunLootSnapshot } from "@/types/save"

/**
 * Whole-run record of loot granted mid-run (gear picked up, chest gold and diamonds, scrolls and
 * stones by material id). Pure: no Phaser. Saved with every heartbeat and read by endRun() for
 * the run result.
 */
export class RunLootLedger {
  private collectedItems: Item[] = []
  private collectedGold = 0
  private collectedDiamonds = 0
  private collectedMaterials: MaterialCounts = {}

  get items(): ReadonlyArray<Item> {
    return this.collectedItems
  }

  get gold(): number {
    return this.collectedGold
  }

  get diamonds(): number {
    return this.collectedDiamonds
  }

  get materials(): Readonly<MaterialCounts> {
    return this.collectedMaterials
  }

  /** Resume from the saved record; a fresh run passes nothing. Replaces any earlier state. */
  seed(snapshot?: RunLootSnapshot): void {
    this.collectedItems = snapshot ? [...snapshot.items] : []
    this.collectedGold = snapshot?.gold ?? 0
    this.collectedDiamonds = snapshot?.diamonds ?? 0
    this.collectedMaterials = {}
    if (snapshot?.materials) this.recordMaterials(snapshot.materials)
    // A snapshot saved before feature 012 counted the two stones in fields of their own.
    if (snapshot) {
      this.recordMaterials({
        ...(snapshot.enhancementStones ? { enhancement_stone: snapshot.enhancementStones } : {}),
        ...(snapshot.purityStones ? { purity_stone: snapshot.purityStones } : {}),
      })
    }
  }

  recordItem(item: Item): void {
    this.collectedItems.push(item)
  }

  recordCurrency(gold: number, diamonds: number): void {
    this.collectedGold += gold
    this.collectedDiamonds += diamonds
  }

  /** Adds the counts by material id; zero and missing entries change nothing. */
  recordMaterials(counts: MaterialCounts): void {
    for (const [material, count] of Object.entries(counts)) {
      if (!count) continue
      const id = material as keyof MaterialCounts
      this.collectedMaterials[id] = (this.collectedMaterials[id] ?? 0) + count
    }
  }

  toSnapshot(): RunLootSnapshot {
    return {
      items: [...this.collectedItems],
      gold: this.collectedGold,
      diamonds: this.collectedDiamonds,
      materials: { ...this.collectedMaterials },
    }
  }
}
