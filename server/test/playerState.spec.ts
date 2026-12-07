import { randomUUID } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HttpException } from "@nestjs/common"
import { eq, sql } from "drizzle-orm"
import { accounts, items, ledgerEntries, playerStates, runs } from "../src/db/schema"
import { PlayerStateService } from "../src/player-core/player-state.service"
import { createMovableClock, insertAccount } from "./helpers/fixtures"
import { assertLedgerBalanced, grantForTest } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"
import { DEFAULT_HERO_ID, heroLevelFromXp, xpForLevel } from "@/data/heroes.config"

// Feature 007 T015 (data-model.md "player_states", FR-020): the starting state, created inside the
// account's own transaction, and the DTO the API answers with.

const START = new Date("2026-10-15T10:00:00.000Z")

describe("PlayerStateService", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let service: PlayerStateService
  const usedAccounts: string[] = []

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({ clock: time.clock })
    service = testApp.app.get(PlayerStateService)
    usedAccounts.length = 0
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(testApp.db, accountId)
    await testApp.close()
  })

  // An account row without a state, so createInitial can be tested on its own.
  const bareAccount = async (): Promise<string> => {
    const accountId = await insertAccount(testApp.db, "guest", time.clock())
    usedAccounts.push(accountId)
    return accountId
  }

  const stateAccount = async (): Promise<string> => {
    const session = await testApp.createSession("guest")
    usedAccounts.push(session.accountId)
    return session.accountId
  }

  describe("createInitial", () => {
    it("writes the starting state of today's empty save", async () => {
      const accountId = await bareAccount()

      await testApp.db.transaction((tx) => service.createInitial(tx, accountId))

      const [row] = await testApp.db
        .select()
        .from(playerStates)
        .where(eq(playerStates.accountId, accountId))
      expect(row).toMatchObject({
        gold: 0,
        diamonds: 0,
        selectedHeroId: DEFAULT_HERO_ID,
        selectedStageId: "stage_1",
        selectedDifficulty: "normal",
        unlockedStages: ["stage_1"],
        heroProgression: {},
        skillTree: {},
        progressedAt: null,
      })
      // Feature 035: a new account has no best time on any stage.
      expect(row.bestStageTimes).toEqual({})
      // Feature 042: a new account has won nothing on Normal, so Hard is locked everywhere.
      expect(row.normalWonStages).toEqual([])
      expect(row.updatedAt).toEqual(START)
    })

    it("writes one account_created ledger entry with zero deltas", async () => {
      const accountId = await bareAccount()

      await testApp.db.transaction((tx) => service.createInitial(tx, accountId))

      const entries = await testApp.db
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.accountId, accountId))
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({
        reason: "account_created",
        goldDelta: 0,
        diamondsDelta: 0,
        passivePointsDelta: 0,
        itemId: null,
        itemChange: null,
      })
      expect(entries[0].createdAt).toEqual(START)
    })

    it("is undone with the caller's transaction", async () => {
      const accountId = await bareAccount()

      await expect(
        testApp.db.transaction(async (tx) => {
          await service.createInitial(tx, accountId)
          throw new Error("later step failed")
        })
      ).rejects.toThrow("later step failed")

      const rows = await testApp.db.select().from(playerStates)
      expect(rows).toHaveLength(0)
      expect(await testApp.db.select().from(ledgerEntries)).toHaveLength(0)
      usedAccounts.length = 0
    })

    it("refuses a second starting state for the same account", async () => {
      const accountId = await bareAccount()
      await testApp.db.transaction((tx) => service.createInitial(tx, accountId))

      await expect(
        testApp.db.transaction((tx) => service.createInitial(tx, accountId))
      ).rejects.toThrow()
    })
  })

  describe("toDto", () => {
    it("describes the starting state", async () => {
      const accountId = await stateAccount()

      const dto = await service.toDto(accountId)

      expect(dto).toEqual({
        gold: 0,
        diamonds: 0,
        materials: {},
        bestStageTimes: {},
        selectedHeroId: DEFAULT_HERO_ID,
        selectedStageId: "stage_1",
        selectedDifficulty: "normal",
        unlockedStages: ["stage_1"],
        normalWonStages: [],
        heroProgression: {},
        skillTree: {},
        inventory: [],
        heroEquipment: {},
        activeRunRef: null,
        hasProgress: false,
        // feature 044 adds the tutorial step/action: a new account has not started the tutorial.
        tutorialStep: "notStarted",
        // Revision 1 (feature 044) adds the done side tours: a new account has done none.
        tutorialToursDone: [],
        version: 0,
      })
    })

    // Feature 012 T005
    it("reports the non-zero material counts of the account", async () => {
      const accountId = await stateAccount()
      await grantForTest(testApp.db, accountId, {
        materials: { scroll_medium: 7, enhancement_stone: 4, purity_stone: 2 },
      })

      const dto = await service.toDto(accountId)

      expect(dto.materials).toEqual({ scroll_medium: 7, enhancement_stone: 4, purity_stone: 2 })
    })

    it("materialCounts returns every row of the account and nothing of other accounts", async () => {
      const accountId = await stateAccount()
      const otherId = await stateAccount()
      await grantForTest(testApp.db, accountId, { materials: { scroll_low: 2, scroll_high: 1 } })
      await grantForTest(testApp.db, otherId, { materials: { scroll_low: 9 } })

      const counts = await testApp.db.transaction((tx) => service.materialCounts(tx, accountId))

      expect(counts).toEqual({ scroll_low: 2, scroll_high: 1 })
    })

    it("leaves options out of an item stored with none and carries them when there are some", async () => {
      const accountId = await stateAccount()
      const [plainId, enhancedId] = await grantForTest(testApp.db, accountId, {
        items: [
          { baseId: "dex_sword", rarity: "common" },
          { baseId: "dex_sword", rarity: "common" },
        ],
      })
      await testApp.db
        .update(items)
        .set({ options: [{ kind: "lifesteal", value: 0.8 }] })
        .where(eq(items.id, enhancedId))

      const dto = await service.toDto(accountId)

      const plain = dto.inventory.find((item) => item.id === plainId)
      const enhanced = dto.inventory.find((item) => item.id === enhancedId)
      expect(plain).toBeDefined()
      expect("options" in (plain ?? {})).toBe(false)
      expect(enhanced?.options).toEqual([{ kind: "lifesteal", value: 0.8 }])
    })

    it("reports player_states.version as a number (T069)", async () => {
      const accountId = await stateAccount()
      await testApp.db
        .update(playerStates)
        .set({ version: 41 })
        .where(eq(playerStates.accountId, accountId))

      const dto = await service.toDto(accountId)

      expect(dto.version).toBe(41)
      expect(typeof dto.version).toBe("number")
    })

    // Feature 014: points are derived: level - 1 - sum of ranks; the tree holds ranks.
    it("derives each hero's level and unspent points from its XP and ranks", async () => {
      const accountId = await stateAccount()
      await testApp.db
        .update(playerStates)
        .set({
          heroProgression: {
            warrior: { xp: xpForLevel(6), highestClearedStage: 3 },
            mage: { xp: 0 },
          },
          skillTree: { warrior: { vitality: 4 } },
        })
        .where(eq(playerStates.accountId, accountId))

      const dto = await service.toDto(accountId)

      expect(dto.heroProgression).toEqual({
        warrior: {
          xp: xpForLevel(6),
          level: heroLevelFromXp(xpForLevel(6)),
          passivePoints: 1,
          highestClearedStage: 3,
        },
        mage: { xp: 0, level: 1, passivePoints: 0, highestClearedStage: 0 },
      })
      expect(heroLevelFromXp(xpForLevel(6))).toBe(6)
      expect(dto.skillTree).toEqual({ warrior: { vitality: 4 } })
      expect("passivePoints" in dto).toBe(false)
    })

    it("never reports negative points", async () => {
      const accountId = await stateAccount()
      await testApp.db
        .update(playerStates)
        .set({
          heroProgression: { warrior: { xp: 0 } },
          skillTree: { warrior: { vitality: 4 } },
        })
        .where(eq(playerStates.accountId, accountId))

      const dto = await service.toDto(accountId)

      expect(dto.heroProgression.warrior.passivePoints).toBe(0)
    })

    it("orders the inventory by created_at, then id, so the order is stable (T067)", async () => {
      const accountId = await stateAccount()
      // The later batch is inserted first, so only an ORDER BY can put the earlier batch first.
      time.set(new Date(START.getTime() + 10_000))
      const later = await grantForTest(
        testApp.db,
        accountId,
        { items: Array(4).fill({ baseId: "dex_vest", rarity: "common" }) },
        time.clock
      )
      time.set(START)
      const earlier = await grantForTest(
        testApp.db,
        accountId,
        { items: Array(4).fill({ baseId: "dex_sword", rarity: "common" }) },
        time.clock
      )

      const first = await service.toDto(accountId)
      const second = await service.toDto(accountId)

      expect(first.inventory.map((item) => item.id)).toEqual([...earlier.sort(), ...later.sort()])
      expect(second.inventory).toEqual(first.inventory)
    })

    it("lists the items as client items and builds heroEquipment from the worn ones", async () => {
      const accountId = await stateAccount()
      const [swordId, vestId] = await grantForTest(
        testApp.db,
        accountId,
        {
          items: [
            { baseId: "dex_sword", rarity: "rare", level: 2 },
            { baseId: "dex_vest", rarity: "common" },
          ],
        },
        time.clock
      )
      await testApp.db.update(items).set({ equippedHeroId: "warrior" }).where(eq(items.id, swordId))

      const dto = await service.toDto(accountId)

      expect(dto.inventory).toHaveLength(2)
      const sword = dto.inventory.find((item) => item.id === swordId)
      expect(sword).toMatchObject({
        id: swordId,
        baseId: "dex_sword",
        slot: "weapon",
        rarity: "rare",
        level: 2,
        investedDiamonds: 0,
        weaponType: "sword",
      })
      expect(sword?.baseStats.atk).toBeGreaterThan(0)
      expect(dto.inventory.find((item) => item.id === vestId)?.weaponType).toBeUndefined()
      expect(dto.heroEquipment).toEqual({ warrior: { weapon: swordId } })
    })

    it("has hasProgress false until the first ledger change other than account_created", async () => {
      const accountId = await stateAccount()
      expect((await service.toDto(accountId)).hasProgress).toBe(false)

      await grantForTest(testApp.db, accountId, { gold: 1 }, time.clock)

      expect((await service.toDto(accountId)).hasProgress).toBe(true)
    })

    describe("activeRunRef", () => {
      const insertRun = async (
        accountId: string,
        deviceKey: string,
        status: "active" | "ended" = "active"
      ): Promise<string> => {
        const [row] = await testApp.db
          .insert(runs)
          .values({
            accountId,
            status,
            endReason: status === "ended" ? "death" : null,
            heroId: DEFAULT_HERO_ID,
            loadout: {} as never,
            stageId: "stage_1" as never,
            difficulty: "normal",
            seed: "00112233445566778899aabbccddeeff",
            deviceKey,
            dev: false,
            startedAt: START,
            lastActivityAt: START,
          })
          .returning({ id: runs.id })
        return row.id
      }

      it("points at the active run and says whether it belongs to this device", async () => {
        const accountId = await stateAccount()
        const deviceKey = randomUUID()
        const runId = await insertRun(accountId, deviceKey)

        expect((await service.toDto(accountId, deviceKey)).activeRunRef).toEqual({
          runId,
          sameDevice: true,
          lockedItemIds: [],
        })
        expect((await service.toDto(accountId, randomUUID())).activeRunRef).toEqual({
          runId,
          sameDevice: false,
          lockedItemIds: [],
        })
        expect((await service.toDto(accountId)).activeRunRef).toEqual({
          runId,
          sameDevice: false,
          lockedItemIds: [],
        })
      })

      it("ignores runs that are not active", async () => {
        const accountId = await stateAccount()
        await insertRun(accountId, randomUUID(), "ended")

        expect((await service.toDto(accountId)).activeRunRef).toBeNull()
      })
    })

    it("fails with 401 SESSION_INVALID for an account without a state (T068)", async () => {
      const accountId = await bareAccount()
      usedAccounts.length = 0

      const error: unknown = await service.toDto(accountId).catch((caught: unknown) => caught)

      expect(error).toBeInstanceOf(HttpException)
      expect((error as HttpException).getStatus()).toBe(401)
      expect((error as HttpException).getResponse()).toMatchObject({ code: "SESSION_INVALID" })
    })

    it("reads outside a transaction in one read-only REPEATABLE READ snapshot (T068)", async () => {
      const accountId = await stateAccount()
      const db = testApp.db
      const configs: unknown[] = []
      const original = db.transaction.bind(db)
      const spy = vi.spyOn(db, "transaction").mockImplementation(((
        run: Parameters<typeof original>[0],
        config?: Parameters<typeof original>[1]
      ) => {
        configs.push(config)
        return original(run, config)
      }) as typeof db.transaction)

      await service.toDto(accountId)
      expect(configs).toEqual([{ isolationLevel: "repeatable read", accessMode: "read only" }])

      // A caller's transaction is used as it is: no second transaction is opened.
      configs.length = 0
      await original((tx) => service.toDto(accountId, undefined, tx))
      expect(configs).toEqual([])
      spy.mockRestore()
    })
  })

  it("keeps accounts and states one to one after deleting an account", async () => {
    const accountId = await stateAccount()

    await testApp.db.delete(accounts).where(eq(accounts.id, accountId))

    const result = await testApp.db.execute(sql`SELECT count(*)::int AS total FROM player_states`)
    expect((result.rows[0] as { total: number }).total).toBe(0)
    usedAccounts.length = 0
  })
})
