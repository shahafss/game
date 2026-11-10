import { afterEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"
import { items, ledgerEntries, playerStates } from "../src/db/schema"
import { DEFAULT_STARTER_WEAPONS } from "../src/player-core/player-state.service"
import { assertLedgerBalanced } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestAppOptions } from "./helpers/testApp"
import { HERO_CONFIGS } from "@/data/heroes.config"
import { getItemClassHero } from "@/data/items.catalog"
import type { PlayerStateDto, TokenPairResponse } from "@/types/api"

// A new account starts with a common weapon equipped on each hero: sword, staff and bow.

describe("starter weapons", () => {
  let testApp: TestApp

  const open = async (options: TestAppOptions = {}): Promise<void> => {
    testApp = await createTestApp({ ...options, starterWeapons: true })
  }

  const stateOf = async (accessToken: string): Promise<PlayerStateDto> => {
    const response = await testApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${accessToken}`)
      .expect(200)
    return response.body as PlayerStateDto
  }

  afterEach(async () => {
    await testApp.close()
  })

  it("equips a common sword, staff and bow on a new guest account", async () => {
    await open()
    const body = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse
    const state = await stateOf(body.accessToken)

    expect(state.inventory).toHaveLength(3)
    for (const [heroId, baseId] of Object.entries(DEFAULT_STARTER_WEAPONS)) {
      const weaponId = state.heroEquipment[heroId]?.weapon
      const weapon = state.inventory.find((item) => item.id === weaponId)
      expect(weapon).toMatchObject({ baseId, slot: "weapon", rarity: "common", level: 0 })
    }
    const rows = await testApp.db.select().from(items).where(eq(items.accountId, body.account.id))
    expect(rows.every((row) => row.source === "starter")).toBe(true)
  })

  it("logs the weapons as account_created, so a new account still has no progress", async () => {
    await open()
    const body = (await testApp.http.post("/auth/guest").expect(201)).body as TokenPairResponse

    expect(body.account.hasProgress).toBe(false)
    const [state] = await testApp.db
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, body.account.id))
    expect(state.progressedAt).toBeNull()
    const entries = await testApp.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, body.account.id))
    expect(entries).toHaveLength(4)
    expect(entries.every((entry) => entry.reason === "account_created")).toBe(true)
    await assertLedgerBalanced(testApp.db, body.account.id)
  })

  it("gives the weapons back on a dev reset", async () => {
    await open({ config: { devTools: true, nodeEnv: "test" } })
    const session = await testApp.createSession("guest")

    const response = await testApp.http
      .post("/dev/player/reset")
      .set("Authorization", `Bearer ${session.accessToken}`)
      .send({})
      .expect(200)
    const state = response.body as PlayerStateDto

    expect(state.inventory.map((item) => item.baseId).sort()).toEqual(
      Object.values(DEFAULT_STARTER_WEAPONS).sort()
    )
    expect(Object.keys(state.heroEquipment).sort()).toEqual(
      Object.keys(DEFAULT_STARTER_WEAPONS).sort()
    )
    await assertLedgerBalanced(testApp.db, session.accountId)
  })
})

// A pure check, so it does not open the app.
describe("starter weapons and the class lock (feature 031)", () => {
  // Feature 031 FR-011 (research R12): the class lock must not refuse the weapons a new
  // account gets.
  it("gives every hero a starter weapon of its own class", () => {
    expect(Object.keys(DEFAULT_STARTER_WEAPONS).sort()).toEqual(
      HERO_CONFIGS.map((hero) => hero.id).sort()
    )
    for (const [heroId, baseId] of Object.entries(DEFAULT_STARTER_WEAPONS)) {
      expect(getItemClassHero(baseId), heroId).toBe(heroId)
    }
  })
})
