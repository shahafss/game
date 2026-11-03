import { randomUUID } from "node:crypto"
import type { HttpException } from "@nestjs/common"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { and, eq, ne, sql } from "drizzle-orm"
import { ledgerEntries, playerStates } from "../src/db/schema"
import { LedgerService } from "../src/player-core/ledger.service"
import { expectApiError } from "./helpers/apiErrors"
import { createMovableClock } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest, materialsOf } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"

// Feature 007 T014 (data-model.md "ledger_entries", research R4): every currency and item change
// is recorded in the same transaction that makes it, and the balances can be explained from it.

const START = new Date("2026-10-15T10:00:00.000Z")

describe("LedgerService", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let ledger: LedgerService
  const usedAccounts: string[] = []

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({ clock: time.clock })
    ledger = testApp.app.get(LedgerService)
    usedAccounts.length = 0
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  const newAccount = async (): Promise<string> => {
    const { accountId } = await testApp.createSession("guest")
    usedAccounts.push(accountId)
    return accountId
  }

  const stateOf = async (accountId: string) => {
    const [row] = await testApp.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
    return row
  }

  // The entries after the starting `account_created` one.
  const entriesOf = (accountId: string) =>
    testApp.db
      .select()
      .from(ledgerEntries)
      .where(
        and(eq(ledgerEntries.accountId, accountId), ne(ledgerEntries.reason, "account_created"))
      )
      .orderBy(ledgerEntries.id)

  describe("record", () => {
    it("stores every field of an entry, with the time from the clock", async () => {
      const accountId = await newAccount()
      const runId = randomUUID()
      const requestId = randomUUID()
      const itemId = randomUUID()

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [
          {
            accountId,
            reason: "upgrade",
            diamondsDelta: 0,
            itemId,
            itemChange: "upgrade_failed",
            runId,
            requestId,
            details: { fromLevel: 3, toLevel: 2, roll: 0.95 },
          },
        ])
      )

      const [entry] = await entriesOf(accountId)
      expect(entry).toMatchObject({
        accountId,
        goldDelta: 0,
        diamondsDelta: 0,
        passivePointsDelta: 0,
        itemId,
        itemChange: "upgrade_failed",
        reason: "upgrade",
        runId,
        requestId,
        details: { fromLevel: 3, toLevel: 2, roll: 0.95 },
      })
      expect(entry.createdAt).toEqual(START)
    })

    // Feature 024 T004
    it("stores adminAccountId in its column, and null without it", async () => {
      const accountId = await newAccount()
      const adminAccountId = randomUUID()
      const requestId = randomUUID()

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [
          { accountId, reason: "admin", goldDelta: 50, adminAccountId, requestId },
          { accountId, reason: "run_loot", goldDelta: 5 },
        ])
      )

      const [adminEntry, otherEntry] = await entriesOf(accountId)
      expect(adminEntry).toMatchObject({ reason: "admin", adminAccountId, requestId })
      expect(otherEntry.adminAccountId).toBeNull()
    })

    it("applies an admin entry's signed deltas like any entry and stays balanced", async () => {
      const accountId = await newAccount()
      const adminAccountId = randomUUID()
      const base = { accountId, reason: "admin", adminAccountId } as const

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [
          { ...base, requestId: randomUUID(), goldDelta: 500, materials: { enhancement_stone: 3 } },
          { ...base, requestId: randomUUID(), goldDelta: -200, diamondsDelta: 0 },
        ])
      )

      expect(await stateOf(accountId)).toMatchObject({ gold: 300 })
      expect(await materialsOf(testApp.db, accountId)).toMatchObject({ enhancement_stone: 3 })
      // afterEach runs assertLedgerBalanced for this account.
    })

    it("stores several entries in the order given", async () => {
      const accountId = await newAccount()

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [
          { accountId, reason: "run_loot", goldDelta: 5 },
          { accountId, reason: "run_loot", goldDelta: 7 },
          { accountId, reason: "run_end", diamondsDelta: 1 },
        ])
      )

      const entries = await entriesOf(accountId)
      expect(entries.map((entry) => [entry.reason, entry.goldDelta, entry.diamondsDelta])).toEqual([
        ["run_loot", 5, 0],
        ["run_loot", 7, 0],
        ["run_end", 0, 1],
      ])
      expect(await stateOf(accountId)).toMatchObject({ gold: 12, diamonds: 1 })
    })

    it("applies the entry's currency deltas to the balances", async () => {
      const accountId = await newAccount()

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [
          { accountId, reason: "run_end", goldDelta: 40, diamondsDelta: 3 },
        ])
      )

      expect(await stateOf(accountId)).toMatchObject({ gold: 40, diamonds: 3 })
    })

    it("sets progressed_at on the first entry other than account_created, and keeps it", async () => {
      const accountId = await newAccount()

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [{ accountId, reason: "account_created" }])
      )
      expect((await stateOf(accountId)).progressedAt).toBeNull()

      time.advanceMs(60_000)
      await testApp.db.transaction((tx) =>
        ledger.record(tx, [{ accountId, reason: "run_loot", goldDelta: 1 }])
      )
      const firstProgress = new Date(START.getTime() + 60_000)
      expect((await stateOf(accountId)).progressedAt).toEqual(firstProgress)

      time.advanceMs(60_000)
      await testApp.db.transaction((tx) =>
        ledger.record(tx, [{ accountId, reason: "run_loot", goldDelta: 1 }])
      )
      expect((await stateOf(accountId)).progressedAt).toEqual(firstProgress)
    })

    it("counts an item-only entry (no currency) as progress", async () => {
      const accountId = await newAccount()

      await grantForTest(testApp.db, accountId, {
        items: [{ baseId: "dex_sword", rarity: "common" }],
      })

      expect((await stateOf(accountId)).progressedAt).not.toBeNull()
    })

    it("sets updated_at from the clock when it changes the state", async () => {
      const accountId = await newAccount()
      time.advanceMs(5_000)

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [{ accountId, reason: "run_loot", goldDelta: 1 }])
      )

      expect((await stateOf(accountId)).updatedAt).toEqual(new Date(START.getTime() + 5_000))
    })

    // Feature 012 T004 (research R3): materials replace the three counters.
    it("creates material rows from an entry and stores the deltas in material_deltas", async () => {
      const accountId = await newAccount()

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [
          {
            accountId,
            reason: "run_loot",
            materials: { scroll_medium: 3, enhancement_stone: 1 },
          },
        ])
      )

      expect(await materialsOf(testApp.db, accountId)).toEqual({
        scroll_medium: 3,
        enhancement_stone: 1,
      })
      const [entry] = await entriesOf(accountId)
      expect(entry.materialDeltas).toEqual({ scroll_medium: 3, enhancement_stone: 1 })
      expect(entry.rareScrollsDelta).toBe(0)
      expect(entry.enhancementStonesDelta).toBe(0)
      expect(entry.purityStonesDelta).toBe(0)
    })

    it("adds to existing rows and lowers a count with a negative delta", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { materials: { scroll_medium: 3 } })

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [{ accountId, reason: "run_loot", materials: { scroll_medium: 2 } }])
      )
      expect(await materialsOf(testApp.db, accountId)).toEqual({ scroll_medium: 5 })

      await testApp.db.transaction((tx) =>
        ledger.record(tx, [{ accountId, reason: "upgrade", materials: { scroll_medium: -4 } }])
      )
      expect(await materialsOf(testApp.db, accountId)).toEqual({ scroll_medium: 1 })
    })

    it("refuses a material delta below zero (NOT_ENOUGH_SCROLLS) and writes nothing of the entry", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, {
        gold: 10,
        materials: { scroll_medium: 1 },
      })
      const before = await entriesOf(accountId)

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.record(tx, [
            {
              accountId,
              reason: "upgrade",
              goldDelta: 10,
              materials: { enhancement_stone: 1, scroll_medium: -2 },
            },
          ])
        ),
        "NOT_ENOUGH_SCROLLS"
      )

      expect(await stateOf(accountId)).toMatchObject({ gold: 10 })
      expect(await materialsOf(testApp.db, accountId)).toEqual({ scroll_medium: 1 })
      expect(await entriesOf(accountId)).toEqual(before)
    })

    it("names the rank and the missing count in the NOT_ENOUGH_SCROLLS message", async () => {
      const accountId = await newAccount()

      const failure = await testApp.db
        .transaction((tx) =>
          ledger.record(tx, [{ accountId, reason: "upgrade", materials: { scroll_medium: -2 } }])
        )
        .then(
          () => undefined,
          (error: unknown) => error
        )

      expect((failure as HttpException).getResponse()).toMatchObject({
        code: "NOT_ENOUGH_SCROLLS",
        message: "You need 2 Medium scrolls.",
      })
    })

    it("refuses a negative delta on a material with no row", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { gold: 10 })
      const before = await entriesOf(accountId)

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.record(tx, [
            { accountId, reason: "upgrade", goldDelta: -5, materials: { scroll_highest: -1 } },
          ])
        ),
        "NOT_ENOUGH_SCROLLS"
      )

      expect(await stateOf(accountId)).toMatchObject({ gold: 10 })
      expect(await entriesOf(accountId)).toEqual(before)
    })

    it("refuses an enhancement stone delta below zero (NOT_ENOUGH_STONES) and writes nothing", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { gold: 10 })
      const before = await entriesOf(accountId)

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.record(tx, [
            { accountId, reason: "enhance", goldDelta: -5, materials: { enhancement_stone: -1 } },
          ])
        ),
        "NOT_ENOUGH_STONES"
      )

      expect(await stateOf(accountId)).toMatchObject({ gold: 10 })
      expect(await materialsOf(testApp.db, accountId)).toEqual({})
      expect(await entriesOf(accountId)).toEqual(before)
    })

    it("refuses a purity stone delta below zero (NOT_ENOUGH_PURITY_STONES) and writes nothing", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { materials: { enhancement_stone: 3 } })
      const before = await entriesOf(accountId)

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.record(tx, [
            { accountId, reason: "reset_options", materials: { purity_stone: -1 } },
          ])
        ),
        "NOT_ENOUGH_PURITY_STONES"
      )

      expect(await materialsOf(testApp.db, accountId)).toEqual({ enhancement_stone: 3 })
      expect(await entriesOf(accountId)).toEqual(before)
    })

    it("explains a refusal in the order gold, diamonds, materials (MATERIAL_IDS order)", async () => {
      const accountId = await newAccount()
      const short = (delta: Parameters<typeof ledger.record>[1][number]) =>
        testApp.db.transaction((tx) => ledger.record(tx, [delta]))

      await expectApiError(
        short({
          accountId,
          reason: "dev",
          goldDelta: -1,
          diamondsDelta: -1,
          materials: { scroll_low: -1, enhancement_stone: -1, purity_stone: -1 },
        }),
        "NOT_ENOUGH_GOLD"
      )
      await expectApiError(
        short({
          accountId,
          reason: "dev",
          diamondsDelta: -1,
          materials: { scroll_low: -1 },
        }),
        "NOT_ENOUGH_DIAMONDS"
      )
      await expectApiError(
        short({
          accountId,
          reason: "dev",
          materials: { purity_stone: -1, enhancement_stone: -1, scroll_high: -1 },
        }),
        "NOT_ENOUGH_SCROLLS"
      )
      await expectApiError(
        short({
          accountId,
          reason: "dev",
          materials: { purity_stone: -1, enhancement_stone: -1 },
        }),
        "NOT_ENOUGH_STONES"
      )
      await expectApiError(
        short({
          accountId,
          reason: "dev",
          materials: { purity_stone: -1 },
        }),
        "NOT_ENOUGH_PURITY_STONES"
      )
    })

    it("refuses an entry that would leave a balance below zero and writes nothing", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { gold: 10, diamonds: 1 })
      const before = await entriesOf(accountId)

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.record(tx, [{ accountId, reason: "upgrade", goldDelta: 5, diamondsDelta: -2 }])
        ),
        "NOT_ENOUGH_DIAMONDS"
      )

      expect(await stateOf(accountId)).toMatchObject({ gold: 10, diamonds: 1 })
      expect(await entriesOf(accountId)).toEqual(before)
    })
  })

  describe("applyCurrency", () => {
    it("adds currency, writes one ledger row with the reason and refs, and returns the balances", async () => {
      const accountId = await newAccount()
      const runId = randomUUID()
      const requestId = randomUUID()

      const balances = await testApp.db.transaction((tx) =>
        ledger.applyCurrency(tx, accountId, { gold: 100, diamonds: 4 }, "run_end", {
          runId,
          requestId,
          details: { capped: true },
        })
      )

      // Feature 014: Balances holds gold and diamonds only (passive points are derived per hero).
      expect(balances).toEqual({ gold: 100, diamonds: 4 })
      const entries = await entriesOf(accountId)
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({
        goldDelta: 100,
        diamondsDelta: 4,
        passivePointsDelta: 0,
        reason: "run_end",
        runId,
        requestId,
        details: { capped: true },
      })
    })

    it("spends currency down to exactly zero", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { diamonds: 5 })

      const balances = await testApp.db.transaction((tx) =>
        ledger.applyCurrency(tx, accountId, { diamonds: -5 }, "upgrade", {})
      )

      expect(balances.diamonds).toBe(0)
    })

    it("refuses a spend of diamonds the account does not have", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { diamonds: 2 })

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.applyCurrency(tx, accountId, { diamonds: -3 }, "upgrade", {})
        ),
        "NOT_ENOUGH_DIAMONDS"
      )

      expect((await stateOf(accountId)).diamonds).toBe(2)
    })

    // Feature 010 T003: a gold underflow used to be an uncoded "bug" throw; upgrades now spend
    // gold, so it is a player-facing refusal.
    it("refuses a gold spend that would go below zero", async () => {
      const accountId = await newAccount()

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.applyCurrency(tx, accountId, { gold: -1 }, "dev", {})
        ),
        "NOT_ENOUGH_GOLD"
      )

      expect((await stateOf(accountId)).gold).toBe(0)
    })

    it("changes nothing when one currency of a mixed change is short", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { gold: 10, diamonds: 1 })

      await expectApiError(
        testApp.db.transaction((tx) =>
          ledger.applyCurrency(tx, accountId, { gold: 50, diamonds: -2 }, "upgrade", {})
        ),
        "NOT_ENOUGH_DIAMONDS"
      )

      expect(await stateOf(accountId)).toMatchObject({ gold: 10, diamonds: 1 })
    })

    it("rolls back with the caller's transaction (earlier changes in it are undone too)", async () => {
      const accountId = await newAccount()
      await grantForTest(testApp.db, accountId, { gold: 10 })
      const entriesBefore = await entriesOf(accountId)

      await expectApiError(
        testApp.db.transaction(async (tx) => {
          await ledger.applyCurrency(tx, accountId, { gold: 90 }, "run_end", {})
          await ledger.applyCurrency(tx, accountId, { diamonds: -1 }, "upgrade", {})
        }),
        "NOT_ENOUGH_DIAMONDS"
      )

      expect((await stateOf(accountId)).gold).toBe(10)
      expect(await entriesOf(accountId)).toEqual(entriesBefore)
    })

    it("does not touch other accounts", async () => {
      const first = await newAccount()
      const second = await newAccount()

      await testApp.db.transaction((tx) =>
        ledger.applyCurrency(tx, first, { gold: 25 }, "run_end", {})
      )

      expect((await stateOf(second)).gold).toBe(0)
      expect(await entriesOf(second)).toHaveLength(0)
    })
  })
})

describe("ledger test helpers", () => {
  let testApp: TestApp

  beforeEach(async () => {
    testApp = await createTestApp()
  })

  afterEach(async () => {
    await testApp.close()
  })

  const newAccount = async (): Promise<string> => {
    const { accountId } = await testApp.createSession("guest")
    return accountId
  }

  it("grantForTest writes currencies and items through the ledger, so the account balances", async () => {
    const accountId = await newAccount()

    const itemIds = await grantForTest(testApp.db, accountId, {
      gold: 20,
      diamonds: 3,
      items: [
        { baseId: "dex_sword", rarity: "rare", level: 2 },
        { baseId: "dex_vest", rarity: "common" },
      ],
    })

    expect(itemIds).toHaveLength(2)
    await assertLedgerBalanced(testApp.db, accountId)
    const entries = await testApp.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, accountId))
    expect(
      entries
        .filter((entry) => entry.reason !== "account_created")
        .every((entry) => entry.reason === "dev")
    ).toBe(true)
    expect(entries.filter((entry) => entry.itemChange === "created")).toHaveLength(2)
  })

  it("assertLedgerBalanced fails when a balance was changed behind the ledger's back", async () => {
    const accountId = await newAccount()
    await grantForTest(testApp.db, accountId, { gold: 5 })
    await testApp.db.execute(sql`UPDATE player_states SET gold = gold + 1`)

    await expect(assertLedgerBalanced(testApp.db, accountId)).rejects.toThrow(/gold/)
  })

  it("assertLedgerBalanced fails when an item exists without a created entry", async () => {
    const accountId = await newAccount()
    const [itemId] = await grantForTest(testApp.db, accountId, {
      items: [{ baseId: "dex_sword", rarity: "common" }],
    })
    await testApp.db.execute(sql`DELETE FROM items WHERE id = ${itemId}`)

    await expect(assertLedgerBalanced(testApp.db, accountId)).rejects.toThrow(/items/)
  })

  it("assertLedgerBalanced accepts a dismantled item that is gone", async () => {
    const accountId = await newAccount()
    const [itemId] = await grantForTest(testApp.db, accountId, {
      items: [{ baseId: "dex_sword", rarity: "common" }],
    })
    const ledger = testApp.app.get(LedgerService)
    await testApp.db.transaction(async (tx) => {
      await ledger.record(tx, [
        { accountId, reason: "dismantle", itemId, itemChange: "dismantled" },
      ])
    })
    await testApp.db.execute(sql`DELETE FROM items WHERE id = ${itemId}`)

    await assertLedgerBalanced(testApp.db, accountId)
  })
})
