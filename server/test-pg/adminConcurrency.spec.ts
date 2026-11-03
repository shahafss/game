import { randomUUID } from "node:crypto"
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { and, eq } from "drizzle-orm"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { ledgerEntries, playerStates } from "../src/db/schema"
import { assertLedgerBalanced, grantForTest } from "../test/helpers/ledger"
import { createPgApp, startPostgres } from "./helpers/pgApp"
import type { PgApp, PgSession } from "./helpers/pgApp"
import type { AdminChangeRequest, AdminPlayerView } from "@/types/admin"
import type { PlayerStateDto } from "@/types/api"
import { toItemId } from "@/types/ids"

// Feature 024 T010 (SC-004; spec edge cases "two admins at once" and "a player action at the same
// time"): the change transaction locks the target's player_states row, so changes and player
// actions on one account run one at a time. Only a real Postgres has the parallel connections.

describe("admin changes on a real Postgres", () => {
  const ADMIN_ID = randomUUID()
  const OTHER_ADMIN_ID = randomUUID()
  let container: StartedPostgreSqlContainer
  let pgApp: PgApp
  let admin: PgSession
  let otherAdmin: PgSession
  const usedAccounts: string[] = []

  beforeAll(async () => {
    container = await startPostgres()
    pgApp = await createPgApp(container, {
      config: { adminAccountIds: [ADMIN_ID, OTHER_ADMIN_ID] },
    })
    admin = await pgApp.createSession("email", { id: ADMIN_ID })
    otherAdmin = await pgApp.createSession("email", { id: OTHER_ADMIN_ID })
  })

  afterEach(async () => {
    for (const accountId of usedAccounts) await assertLedgerBalanced(pgApp.db, accountId)
    usedAccounts.length = 0
  })

  afterAll(async () => {
    await pgApp?.close()
    await container?.stop()
  })

  const newPlayer = async (): Promise<PgSession> => {
    const session = await pgApp.createSession("guest")
    usedAccounts.push(session.accountId)
    return session
  }

  const change = (
    target: PgSession,
    body: Partial<AdminChangeRequest> & Pick<AdminChangeRequest, "currencies">,
    who: PgSession = admin
  ) =>
    pgApp.http
      .post(`/admin/players/${target.accountId}/changes`)
      .set("Authorization", `Bearer ${who.accessToken}`)
      .send({ requestId: randomUUID(), note: "Concurrency test", ...body })

  const readState = async (session: PgSession): Promise<PlayerStateDto> => {
    const response = await pgApp.http
      .get("/player/state")
      .set("Authorization", `Bearer ${session.accessToken}`)
    expect(response.status).toBe(200)
    return response.body as PlayerStateDto
  }

  it("applies two admin changes sent at the same moment, and the balance is the sum", async () => {
    const player = await newPlayer()
    await grantForTest(pgApp.db, player.accountId, { gold: 1_000 })

    const responses = await Promise.all([
      change(player, { currencies: [{ currency: "gold", direction: "grant", amount: 300 }] }, admin),
      change(
        player,
        {
          currencies: [
            { currency: "gold", direction: "remove", amount: 100 },
            { currency: "diamonds", direction: "grant", amount: 5 },
          ],
        },
        otherAdmin
      ),
    ])

    expect(responses.map((response) => response.status)).toEqual([200, 200])
    const state = await readState(player)
    expect(state.gold).toBe(1_200)
    expect(state.diamonds).toBe(5)
    // The lock puts the two changes in one real order: two distinct, consecutive versions.
    const versions = responses
      .map((response) => (response.body as AdminPlayerView).version)
      .sort((left, right) => left - right)
    expect(versions[1]).toBe(versions[0] + 1)
    expect(state.version).toBe(versions[1])
    const rows = await pgApp.db
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.accountId, player.accountId), eq(ledgerEntries.reason, "admin")))
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.adminAccountId).sort()).toEqual([ADMIN_ID, OTHER_ADMIN_ID].sort())
  })

  it("applies the same requestId sent twice at the same moment once", async () => {
    const player = await newPlayer()
    const requestId = randomUUID()
    const body = {
      requestId,
      currencies: [{ currency: "gold" as const, direction: "grant" as const, amount: 250 }],
    }

    const responses = await Promise.all([change(player, body), change(player, body)])

    expect(responses.map((response) => response.status)).toEqual([200, 200])
    expect(responses[0].body).toEqual(responses[1].body)
    const state = await readState(player)
    expect(state.gold).toBe(250)
    const rows = await pgApp.db
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.accountId, player.accountId), eq(ledgerEntries.reason, "admin")))
    expect(rows).toHaveLength(1)
    const [row] = await pgApp.db
      .select({ version: playerStates.version })
      .from(playerStates)
      .where(eq(playerStates.accountId, player.accountId))
    expect(Number(row.version)).toBe(1)
  })

  it("lets exactly one of an admin removal of 100 gold and a player upgrade succeed when the gold pays for only one", async () => {
    const player = await newPlayer()
    // 100 gold: the upgrade costs 70 and the removal 100, so both cannot happen.
    const [swordId] = await grantForTest(pgApp.db, player.accountId, {
      gold: 100,
      materials: { scroll_low: 2 },
      items: [{ baseId: "dex_sword", rarity: "common", level: 0 }],
    })

    const [removal, upgrade] = await Promise.all([
      change(player, { currencies: [{ currency: "gold", direction: "remove", amount: 100 }] }),
      pgApp.http
        .post("/player/actions")
        .set("Authorization", `Bearer ${player.accessToken}`)
        .send({
          requestId: randomUUID(),
          action: { type: "upgradeItem", itemId: toItemId(swordId) },
        }),
    ])

    expect([removal.status, upgrade.status].sort()).toEqual([200, 409])
    if (removal.status === 409) {
      expect(removal.body).toMatchObject({
        code: "BALANCE_TOO_LOW",
        details: { currency: "gold", owned: expect.any(Number), requested: 100 },
      })
    } else {
      expect(upgrade.body).toMatchObject({ code: "NOT_ENOUGH_GOLD" })
    }
    const state = await readState(player)
    expect(state.gold).toBeGreaterThanOrEqual(0)
    expect(state.gold).toBe(removal.status === 200 ? 0 : 30)
  })
})
