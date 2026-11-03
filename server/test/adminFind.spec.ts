import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Test } from "supertest"
import { items } from "../src/db/schema"
import { grantForTest } from "./helpers/ledger"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"
import { MATERIAL_IDS } from "@/data/materials.config"
import { ITEM_CATALOG } from "@/data/items.catalog"
import type { AdminPlayerView } from "@/types/admin"
import type { ApiErrorBody, PlayerStateDto } from "@/types/api"

// Feature 024 T006 (research R4, R7; contracts/admin-api.md "POST /admin/players/find").

const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
const weaponBaseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "weapon")!
const armorBaseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "armor")!

describe("POST /admin/players/find", () => {
  const ADMIN_ID = randomUUID()
  let testApp: TestApp
  let admin: TestSession
  let player: TestSession
  let guest: TestSession
  let playerEmail: string

  beforeEach(async () => {
    testApp = await createTestApp({
      config: { adminAccountIds: [ADMIN_ID] },
      starterWeapons: true,
    })
    admin = await testApp.createSession("email", { id: ADMIN_ID })
    player = await testApp.createSession("email")
    guest = await testApp.createSession("guest")
    const rows = await testApp.db.query.accounts.findFirst({
      where: (accounts, { eq: equals }) => equals(accounts.id, player.accountId),
    })
    playerEmail = rows!.email!
  })

  afterEach(async () => {
    await testApp.close()
  })

  const find = (query: unknown, who: TestSession = admin): Test =>
    testApp.http
      .post("/admin/players/find")
      .set("Authorization", `Bearer ${who.accessToken}`)
      .send({ query })

  const stateOf = async (who: TestSession): Promise<PlayerStateDto> => {
    const response = await testApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${who.accessToken}`)
      .set("X-Device-Key", DEVICE_KEY)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  it("finds a player by account id", async () => {
    const response = await find(player.accountId)
    expect(response.status).toBe(200)
    const view = response.body as AdminPlayerView
    expect(view.account).toEqual({ id: player.accountId, kind: "email", email: playerEmail })
  })

  it("finds a player by email in any case, with spaces around it", async () => {
    const response = await find(`  ${playerEmail.toUpperCase()} `)
    expect(response.status).toBe(200)
    expect((response.body as AdminPlayerView).account.id).toBe(player.accountId)
  })

  it("finds a guest by id and shows no email", async () => {
    const response = await find(guest.accountId)
    expect(response.status).toBe(200)
    expect((response.body as AdminPlayerView).account).toEqual({
      id: guest.accountId,
      kind: "guest",
      email: null,
    })
  })

  it("finds a guest by id written in upper case", async () => {
    const response = await find(guest.accountId.toUpperCase())
    expect(response.status).toBe(200)
    expect((response.body as AdminPlayerView).account.id).toBe(guest.accountId)
  })

  it("finds the admin's own account", async () => {
    const response = await find(admin.accountId)
    expect(response.status).toBe(200)
    expect((response.body as AdminPlayerView).account.id).toBe(admin.accountId)
  })

  it("answers 404 PLAYER_NOT_FOUND for an email no account has (guests have none)", async () => {
    const response = await find("someone@example.com")
    expect(response.status).toBe(404)
    expect(response.body).toMatchObject({
      code: "PLAYER_NOT_FOUND",
      message: "No account was found.",
    })
  })

  it("answers 404 PLAYER_NOT_FOUND for an unknown id", async () => {
    const response = await find(randomUUID())
    expect(response.status).toBe(404)
    expect(response.body).toMatchObject({
      code: "PLAYER_NOT_FOUND",
      message: "No account was found.",
    })
  })

  it("answers 400 VALIDATION_FAILED with fields.query for text that is neither an id nor an email", async () => {
    const response = await find("abc")
    expect(response.status).toBe(400)
    const body = response.body as ApiErrorBody
    expect(body.code).toBe("VALIDATION_FAILED")
    expect(body.fields).toHaveProperty("query")
  })

  it("answers 400 VALIDATION_FAILED with fields.query for a query over 320 characters", async () => {
    const response = await find(`${"a".repeat(320)}@x.com`)
    expect(response.status).toBe(400)
    const body = response.body as ApiErrorBody
    expect(body.code).toBe("VALIDATION_FAILED")
    expect(body.fields).toHaveProperty("query")
  })

  it("answers 400 VALIDATION_FAILED for a missing or non-string query", async () => {
    for (const query of [undefined, 42, null]) {
      const response = await find(query)
      expect(response.status).toBe(400)
      expect((response.body as ApiErrorBody).code).toBe("VALIDATION_FAILED")
    }
  })

  it("lists all six material ids, zeros included", async () => {
    const view = (await find(player.accountId)).body as AdminPlayerView
    expect(Object.keys(view.materials).sort()).toEqual([...MATERIAL_IDS].sort())
    for (const materialId of MATERIAL_IDS) expect(view.materials[materialId]).toBe(0)
  })

  it("shows the material counts the player owns", async () => {
    await grantForTest(testApp.db, player.accountId, {
      materials: { scroll_low: 4, purity_stone: 2 },
    })
    const view = (await find(player.accountId)).body as AdminPlayerView
    expect(view.materials.scroll_low).toBe(4)
    expect(view.materials.purity_stone).toBe(2)
    expect(view.materials.scroll_high).toBe(0)
  })

  it("matches gold, diamonds and version of GET /player/state", async () => {
    await grantForTest(testApp.db, player.accountId, { gold: 120, diamonds: 7 })
    const state = await stateOf(player)
    const view = (await find(player.accountId)).body as AdminPlayerView
    expect(view.gold).toBe(120)
    expect(view.gold).toBe(state.gold)
    expect(view.diamonds).toBe(state.diamonds)
    expect(view.version).toBe(state.version)
  })

  it("lists every item with its equipped hero and source", async () => {
    const [weaponId, armorId] = await grantForTest(testApp.db, player.accountId, {
      items: [
        { baseId: weaponBaseId, rarity: "rare", level: 7 },
        { baseId: armorBaseId, rarity: "epic", level: 3, options: [{ kind: "hpPct", value: 5 }] },
      ],
    })
    await testApp.db
      .update(items)
      .set({ equippedHeroId: "warrior", source: "admin" })
      .where(eq(items.id, armorId))

    const view = (await find(player.accountId)).body as AdminPlayerView
    const state = await stateOf(player)
    expect(view.items.map((item) => item.id).sort()).toEqual(
      state.inventory.map((item) => item.id).sort()
    )
    const weapon = view.items.find((item) => item.id === weaponId)!
    expect(weapon).toMatchObject({
      baseId: weaponBaseId,
      slot: "weapon",
      rarity: "rare",
      level: 7,
      equippedHeroId: null,
      source: "dev",
    })
    const armor = view.items.find((item) => item.id === armorId)!
    expect(armor).toMatchObject({
      rarity: "epic",
      level: 3,
      options: [{ kind: "hpPct", value: 5 }],
      equippedHeroId: "warrior",
      source: "admin",
    })
  })

  it("shows the starter items of a new account as worn", async () => {
    const view = (await find(player.accountId)).body as AdminPlayerView
    const starters = view.items.filter((item) => item.source === "starter")
    expect(starters.length).toBeGreaterThan(0)
    for (const item of starters) expect(item.equippedHeroId).not.toBeNull()
  })

  it("answers 403 to a non-admin and finds nothing", async () => {
    const response = await find(player.accountId, player)
    expect(response.status).toBe(403)
    expect(response.body).toEqual({ code: "ADMIN_ONLY", message: "Admins only." })
  })
})
