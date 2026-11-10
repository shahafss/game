import { randomUUID } from "node:crypto"
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { eq } from "drizzle-orm"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { items, ledgerEntries, playerStates } from "../src/db/schema"
import { assertLedgerBalanced, grantForTest } from "../test/helpers/ledger"
import { createPgApp, startPostgres } from "./helpers/pgApp"
import type { PgApp, PgSession } from "./helpers/pgApp"
import { computeDismantleRefund } from "@/data/upgrade.config"
import type { ActionResultDto, PlayerAction, PlayerStateDto } from "@/types/api"
import { toItemId } from "@/types/ids"

// Feature 007 T020 (research R4): the player action transaction locks the account's player_states
// row, so requests for one account run one at a time. Only a real Postgres has the parallel
// connections to show it (PGlite has a single one).

describe("player actions on a real Postgres", () => {
  let container: StartedPostgreSqlContainer
  let pgApp: PgApp
  const usedAccounts: string[] = []

  beforeAll(async () => {
    container = await startPostgres()
    pgApp = await createPgApp(container)
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(pgApp.db, accountId)
    usedAccounts.length = 0
  })

  afterAll(async () => {
    await pgApp?.close()
    await container?.stop()
  })

  const newSession = async (): Promise<PgSession> => {
    const session = await pgApp.createSession("guest")
    usedAccounts.push(session.accountId)
    return session
  }

  const send = (session: PgSession, action: PlayerAction, requestId: string = randomUUID()) =>
    pgApp.http
      .post("/player/actions")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .send({ requestId, action })

  const readState = async (session: PgSession): Promise<PlayerStateDto> => {
    const response = await pgApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${session.accessToken}`)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  it("lets exactly one of two parallel spends of the last gold succeed", async () => {
    const session = await newSession()
    const [firstSword, secondSword] = await grantForTest(pgApp.db, session.accountId, {
      gold: 70,
      materials: { scroll_low: 2 },
      items: [
        { baseId: "dex_sword", rarity: "common", level: 0 },
        { baseId: "dex_bow", rarity: "common", level: 0 },
      ],
    })

    const responses = await Promise.all([
      send(session, { type: "upgradeItem", itemId: toItemId(firstSword) }),
      send(session, { type: "upgradeItem", itemId: toItemId(secondSword) }),
    ])

    const statuses = responses.map((response) => response.status).sort()
    expect(statuses).toEqual([200, 409])
    const refused = responses.find((response) => response.status === 409)
    expect(refused?.body).toMatchObject({ code: "NOT_ENOUGH_GOLD" })
    const state = await readState(session)
    expect(state.gold).toBe(0)
    const levels = state.inventory.map((item) => item.level).sort()
    expect(levels).toEqual([0, 1])
    const spends = await pgApp.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, session.accountId))
    expect(spends.filter((entry) => entry.reason === "upgrade")).toHaveLength(1)
  })

  it("lets only as many of ten parallel upgrades succeed as the gold pays for", async () => {
    const session = await newSession()
    const swordIds = await grantForTest(pgApp.db, session.accountId, {
      gold: 210,
      materials: { scroll_low: 10 },
      items: Array.from({ length: 10 }, () => ({
        baseId: "dex_sword",
        rarity: "common" as const,
        level: 0,
      })),
    })

    const responses = await Promise.all(
      swordIds.map((itemId) => send(session, { type: "upgradeItem", itemId: toItemId(itemId) }))
    )

    expect(responses.filter((response) => response.status === 200)).toHaveLength(3)
    expect(responses.filter((response) => response.status === 409)).toHaveLength(7)
    for (const response of responses) {
      if (response.status === 409) {
        expect(response.body).toMatchObject({ code: "NOT_ENOUGH_GOLD" })
      }
    }
    expect((await readState(session)).gold).toBe(0)
  })

  // Feature 011 T007: the same lock makes the second of two parallel enhancements see the options
  // the first one wrote, so an item is enhanced once and only one stone is spent.
  it("lets exactly one of two parallel enhancements of one item succeed and spends one stone", async () => {
    const session = await newSession()
    const [helmetId] = await grantForTest(pgApp.db, session.accountId, {
      materials: { enhancement_stone: 2 },
      items: [{ baseId: "plate_helm", rarity: "common" }],
    })

    const responses = await Promise.all([
      send(session, { type: "enhanceItem", itemId: toItemId(helmetId) }),
      send(session, { type: "enhanceItem", itemId: toItemId(helmetId) }),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    const refused = responses.find((response) => response.status === 409)
    expect(refused?.body).toMatchObject({ code: "ITEM_ALREADY_ENHANCED" })
    const state = await readState(session)
    expect(state.materials.enhancement_stone).toBe(1)
    const options = state.inventory.find((item) => item.id === helmetId)?.options
    expect(options?.length).toBeGreaterThanOrEqual(1)
    const entries = await pgApp.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, session.accountId))
    expect(entries.filter((entry) => entry.reason === "enhance")).toHaveLength(1)
  })

  // T069: the row lock puts parallel actions in one real order, so each one gets its own version.
  it("ends at version N with N distinct versions in the answers after N parallel actions", async () => {
    const session = await newSession()
    const heroes = ["warrior", "mage", "archer"]
    const actionCount = 12

    const responses = await Promise.all(
      Array.from({ length: actionCount }, (_unused, index) =>
        send(session, { type: "selectHero", heroId: heroes[index % heroes.length] })
      )
    )

    for (const response of responses) expect(response.status).toBe(200)
    const versions = responses.map(
      (response) => (response.body as { state: PlayerStateDto }).state.version
    )
    expect(new Set(versions).size).toBe(actionCount)
    expect([...versions].sort((left, right) => left - right)).toEqual(
      Array.from({ length: actionCount }, (_unused, index) => index + 1)
    )
    const [row] = await pgApp.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, session.accountId))
    expect(Number(row.version)).toBe(actionCount)
    expect((await readState(session)).version).toBe(actionCount)
  })

  it("applies two parallel copies of one request once", async () => {
    const session = await newSession()
    const [swordId] = await grantForTest(pgApp.db, session.accountId, {
      gold: 500,
      materials: { scroll_low: 2 },
      items: [{ baseId: "dex_sword", rarity: "common", level: 0 }],
    })
    const requestId = randomUUID()

    const responses = await Promise.all([
      send(session, { type: "upgradeItem", itemId: toItemId(swordId) }, requestId),
      send(session, { type: "upgradeItem", itemId: toItemId(swordId) }, requestId),
    ])

    expect(responses.map((response) => response.status)).toEqual([200, 200])
    const results = responses.map(
      (response) => (response.body as { result: ActionResultDto }).result
    )
    expect(results[0]).toEqual(results[1])
    const state = await readState(session)
    expect(state.gold).toBe(430)
    expect(state.inventory[0].level).toBe(1)
    // The scroll is spent once as well (feature 012 SC-003).
    expect(state.materials).toEqual({ scroll_low: 1 })
  })

  // Feature 012 T008 (SC-003, guarding): scrolls for one attempt, two attempts at once on two
  // items of the same rank. One spends them, the other is refused, and the count ends at 0.
  it("lets exactly one of two parallel upgrades spend the last scroll", async () => {
    const session = await newSession()
    const [firstSword, secondSword] = await grantForTest(pgApp.db, session.accountId, {
      gold: 1_000,
      materials: { scroll_low: 1 },
      items: [
        { baseId: "dex_sword", rarity: "common", level: 0 },
        { baseId: "dex_bow", rarity: "uncommon", level: 0 },
      ],
    })

    const responses = await Promise.all([
      send(session, { type: "upgradeItem", itemId: toItemId(firstSword) }),
      send(session, { type: "upgradeItem", itemId: toItemId(secondSword) }),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    const refused = responses.find((response) => response.status === 409)
    expect(refused?.body).toMatchObject({ code: "NOT_ENOUGH_SCROLLS" })
    const state = await readState(session)
    expect(state.materials).toEqual({})
    expect(state.gold).toBe(930)
  })

  // Feature 031: only classless jewelry can move between heroes, so the race uses a ring.
  it("puts an item that two parallel equips send to different heroes on exactly one hero", async () => {
    const session = await newSession()
    const [ringId] = await grantForTest(pgApp.db, session.accountId, {
      items: [{ baseId: "dex_ring", rarity: "common" }],
    })

    const responses = await Promise.all([
      send(session, { type: "equip", itemId: toItemId(ringId), heroId: "warrior" }),
      send(session, { type: "equip", itemId: toItemId(ringId), heroId: "mage" }),
    ])

    expect(responses.map((response) => response.status)).toEqual([200, 200])
    const state = await readState(session)
    const wearers = Object.entries(state.heroEquipment).filter(
      ([, slots]) => slots.ring === ringId
    )
    expect(wearers).toHaveLength(1)
    const [row] = await pgApp.db.select().from(items).where(eq(items.id, ringId))
    expect(["warrior", "mage"]).toContain(row.equippedHeroId)
    expect(row.equippedHeroId).toBe(wearers[0][0])
  })

  it("leaves one item in a slot when two parallel equips fill it", async () => {
    const session = await newSession()
    const [firstSwordId, secondSwordId] = await grantForTest(pgApp.db, session.accountId, {
      items: [
        { baseId: "dex_sword", rarity: "common" },
        { baseId: "dex_sword", rarity: "uncommon" },
      ],
    })

    const responses = await Promise.all([
      send(session, { type: "equip", itemId: toItemId(firstSwordId), heroId: "warrior" }),
      send(session, { type: "equip", itemId: toItemId(secondSwordId), heroId: "warrior" }),
    ])

    expect(responses.map((response) => response.status)).toEqual([200, 200])
    const state = await readState(session)
    expect([firstSwordId, secondSwordId]).toContain(state.heroEquipment.warrior?.weapon)
    const worn = await pgApp.db.select().from(items).where(eq(items.accountId, session.accountId))
    expect(worn.filter((row) => row.equippedHeroId === "warrior")).toHaveLength(1)
  })

  it("does not pay a dismantle refund twice when two different requests race", async () => {
    const session = await newSession()
    const [swordId] = await grantForTest(pgApp.db, session.accountId, {
      items: [{ baseId: "dex_sword", rarity: "common" }],
    })

    const responses = await Promise.all([
      send(session, { type: "dismantleItem", itemId: toItemId(swordId) }),
      send(session, { type: "dismantleItem", itemId: toItemId(swordId) }),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    const refused = responses.find((response) => response.status === 409)
    expect(refused?.body).toMatchObject({ code: "ITEM_NOT_FOUND" })
    const [row] = await pgApp.db
      .select({ gold: playerStates.gold })
      .from(playerStates)
      .where(eq(playerStates.accountId, session.accountId))
    expect(row.gold).toBe(computeDismantleRefund("common", 0, 0).gold)
  })
})
