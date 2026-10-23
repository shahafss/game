import { randomUUID } from "node:crypto"
import { asc, eq } from "drizzle-orm"
import { expect } from "vitest"
import type { Clock } from "../../src/common/clock"
import type { Database } from "../../src/db/db.module"
import { items, ledgerEntries, playerMaterials, playerStates } from "../../src/db/schema"
import { LedgerService } from "../../src/player-core/ledger.service"
import { createItem } from "@/data/itemFactory"
import { MATERIAL_IDS } from "@/data/materials.config"
import { toItemId } from "@/types/ids"
import type { ItemOption, Rarity } from "@/types/item"
import type { MaterialCounts, MaterialId } from "@/types/material"

// Checks the ledger invariants of data-model.md for one account (research R4). Call it in
// `afterEach` of every 007 server spec, for each account the test used:
//   - player_states.gold / diamonds / passive_points equal the sums of the ledger's deltas;
//   - the live items equal the items `created` minus the items `dismantled` or `removed`.
export async function assertLedgerBalanced(db: Database, accountId: string): Promise<void> {
  const [state] = await db.select().from(playerStates).where(eq(playerStates.accountId, accountId))
  const entries = await db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.accountId, accountId))
    // The ledger is read in the order it was written: Postgres returns rows in heap order, which
    // can put a later row (a dismantle) in front of the earlier one it undoes.
    .orderBy(asc(ledgerEntries.id))
  const liveItems = await db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.accountId, accountId))

  const sum = (pick: (entry: (typeof entries)[number]) => number): number =>
    entries.reduce((total, entry) => total + pick(entry), 0)
  expect(state, "the account has no player state").toBeDefined()
  expect(state.gold, "gold must equal the ledger's gold sum").toBe(sum((e) => e.goldDelta))
  expect(state.diamonds, "diamonds must equal the ledger's diamonds sum").toBe(
    sum((e) => e.diamondsDelta)
  )
  expect(state.passivePoints, "passive points must equal the ledger's sum").toBe(
    sum((e) => e.passivePointsDelta)
  )

  // Feature 012: every material count equals the sum of the ledger's material deltas.
  const owned = await materialsOf(db, accountId)
  for (const material of MATERIAL_IDS) {
    expect(owned[material] ?? 0, `${material} must equal the ledger's sum`).toBe(
      sum((e) => e.materialDeltas[material] ?? 0)
    )
  }

  const expectedLive = new Set<string>()
  for (const entry of entries) {
    if (!entry.itemId) continue
    if (entry.itemChange === "created") expectedLive.add(entry.itemId)
    if (entry.itemChange === "dismantled" || entry.itemChange === "removed") {
      expectedLive.delete(entry.itemId)
    }
  }
  expect(
    liveItems.map((row) => row.id).sort(),
    "the live items must equal the items created minus those dismantled or removed"
  ).toEqual([...expectedLive].sort())
}

/** The account's non-zero material counts, read from `player_materials` (feature 012). */
export async function materialsOf(db: Database, accountId: string): Promise<MaterialCounts> {
  const rows = await db
    .select({ material: playerMaterials.material, count: playerMaterials.count })
    .from(playerMaterials)
    .where(eq(playerMaterials.accountId, accountId))
  const counts: MaterialCounts = {}
  for (const row of rows) if (row.count > 0) counts[row.material as MaterialId] = row.count
  return counts
}

export interface TestGrant {
  gold?: number
  diamonds?: number
  passivePoints?: number
  materials?: MaterialCounts
  items?: { baseId: string; rarity: Rarity; level?: number; options?: ItemOption[] }[]
}

// Gives an account currencies and items through LedgerService (reason `dev`), never by raw inserts,
// so the balances always match the ledger. The item rows are created next to their `created`
// ledger entries. Returns the ids of the created items.
export async function grantForTest(
  db: Database,
  accountId: string,
  grant: TestGrant,
  clock: Clock = () => new Date()
): Promise<string[]> {
  const ledger = new LedgerService(clock)
  return db.transaction(async (tx) => {
    const itemIds: string[] = []
    const hasCurrency =
      grant.gold ||
      grant.diamonds ||
      grant.passivePoints ||
      (grant.materials && Object.keys(grant.materials).length > 0)
    if (hasCurrency) {
      await ledger.record(tx, [
        {
          accountId,
          reason: "dev",
          goldDelta: grant.gold ?? 0,
          diamondsDelta: grant.diamonds ?? 0,
          passivePointsDelta: grant.passivePoints ?? 0,
          materials: grant.materials,
        },
      ])
    }
    for (const spec of grant.items ?? []) {
      const itemId = randomUUID()
      const item = createItem({
        id: toItemId(itemId),
        baseId: spec.baseId,
        rarity: spec.rarity,
        level: spec.level,
      })
      await tx.insert(items).values({
        id: itemId,
        accountId,
        baseId: item.baseId,
        slot: item.slot,
        rarity: item.rarity,
        level: item.level,
        investedDiamonds: item.investedDiamonds,
        baseStats: item.baseStats,
        weaponType: item.weaponType ?? null,
        options: spec.options ?? [],
        equippedHeroId: null,
        createdAt: clock(),
        source: "dev",
      })
      await ledger.record(tx, [
        {
          accountId,
          reason: "dev",
          itemId,
          itemChange: "created",
          details: { baseId: item.baseId },
        },
      ])
      itemIds.push(itemId)
    }
    return itemIds
  })
}
