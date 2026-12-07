import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { sql } from "drizzle-orm"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { MAX_ITEM_LEVEL } from "@/types/item"
import { createTestDb, type TestDb } from "./helpers/testDb"

const NOW = "2026-01-01T00:00:00Z"

function errorCode(error: unknown): string | undefined {
  const direct = (error as { code?: string } | null)?.code
  if (direct) return direct
  return (error as { cause?: { code?: string } } | null)?.cause?.code
}

async function expectViolation(statement: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown
  try {
    await statement
  } catch (error) {
    caught = error
  }
  expect(caught, "expected the statement to fail").toBeDefined()
  expect(errorCode(caught)).toBe(code)
}

const CHECK_VIOLATION = "23514"
const UNIQUE_VIOLATION = "23505"
const NOT_NULL_VIOLATION = "23502"

describe("database schema invariants", () => {
  let testDb: TestDb

  beforeEach(async () => {
    testDb = await createTestDb()
  })

  afterEach(async () => {
    await testDb.close()
  })

  async function insertGuest(): Promise<string> {
    const result = await testDb.db.execute(
      sql`INSERT INTO accounts (kind, created_at) VALUES ('guest', ${NOW}) RETURNING id`
    )
    return (result.rows[0] as { id: string }).id
  }

  async function insertEmailAccount(email: string): Promise<string> {
    const result = await testDb.db.execute(
      sql`INSERT INTO accounts (kind, email, password_hash, created_at)
          VALUES ('email', ${email}, 'scrypt$x', ${NOW}) RETURNING id`
    )
    return (result.rows[0] as { id: string }).id
  }

  async function insertSession(accountId: string, refreshHash: string): Promise<void> {
    await testDb.db.execute(
      sql`INSERT INTO sessions (account_id, refresh_token_hash, created_at, last_used_at)
          VALUES (${accountId}, ${refreshHash}, ${NOW}, ${NOW})`
    )
  }

  async function count(table: string): Promise<number> {
    const result = await testDb.db.execute(sql.raw(`SELECT count(*)::int AS total FROM ${table}`))
    return (result.rows[0] as { total: number }).total
  }

  it("rejects a guest with an email", async () => {
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO accounts (kind, email, created_at) VALUES ('guest', 'a@b.co', ${NOW})`
      ),
      CHECK_VIOLATION
    )
  })

  it("rejects an email account without a password hash", async () => {
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO accounts (kind, email, created_at) VALUES ('email', 'a@b.co', ${NOW})`
      ),
      CHECK_VIOLATION
    )
  })

  it("rejects a guest with a password hash and an unknown kind", async () => {
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO accounts (kind, password_hash, created_at) VALUES ('guest', 'h', ${NOW})`
      ),
      CHECK_VIOLATION
    )
    await expectViolation(
      testDb.db.execute(sql`INSERT INTO accounts (kind, created_at) VALUES ('admin', ${NOW})`),
      CHECK_VIOLATION
    )
  })

  it("rejects two accounts with the same email", async () => {
    await insertEmailAccount("a@b.co")
    await expectViolation(insertEmailAccount("a@b.co"), UNIQUE_VIOLATION)
  })

  it("rejects an account without created_at (no database default)", async () => {
    await expectViolation(
      testDb.db.execute(sql`INSERT INTO accounts (kind) VALUES ('guest')`),
      NOT_NULL_VIOLATION
    )
  })

  it("cascades account deletion to sessions and email tokens", async () => {
    const accountId = await insertEmailAccount("a@b.co")
    await insertSession(accountId, "hash-1")
    await testDb.db.execute(
      sql`INSERT INTO email_tokens (account_id, purpose, token_hash, expires_at, created_at)
          VALUES (${accountId}, 'verify_email', 'token-1', ${NOW}, ${NOW})`
    )
    expect(await count("sessions")).toBe(1)
    expect(await count("email_tokens")).toBe(1)

    await testDb.db.execute(sql`DELETE FROM accounts WHERE id = ${accountId}`)

    expect(await count("sessions")).toBe(0)
    expect(await count("email_tokens")).toBe(0)
  })

  it("rejects an email token purpose outside the allowed set", async () => {
    const accountId = await insertEmailAccount("a@b.co")
    await expectViolation(
      testDb.db.execute(
        sql`INSERT INTO email_tokens (account_id, purpose, token_hash, expires_at, created_at)
            VALUES (${accountId}, 'other', 'token-1', ${NOW}, ${NOW})`
      ),
      CHECK_VIOLATION
    )
  })

  it("keeps refresh_token_hash unique and accepts a NULL absolute_expires_at", async () => {
    const accountId = await insertGuest()
    await insertSession(accountId, "same-hash")
    await expectViolation(insertSession(accountId, "same-hash"), UNIQUE_VIOLATION)

    const result = await testDb.db.execute(
      sql`SELECT absolute_expires_at, retired_refresh_tokens FROM sessions`
    )
    const row = result.rows[0] as {
      absolute_expires_at: Date | null
      retired_refresh_tokens: unknown
    }
    expect(row.absolute_expires_at).toBeNull()
    expect(row.retired_refresh_tokens).toEqual([])
  })
})

// Feature 007 T013 (data-model.md): the seven player-state tables. Every statement here inserts
// rows that break one rule and checks that the database itself refuses them.
describe("player-state schema invariants (feature 007)", () => {
  let testDb: TestDb

  beforeEach(async () => {
    testDb = await createTestDb()
  })

  afterEach(async () => {
    await testDb.close()
  })

  async function insertGuest(): Promise<string> {
    const result = await testDb.db.execute(
      sql`INSERT INTO accounts (kind, created_at) VALUES ('guest', ${NOW}) RETURNING id`
    )
    return (result.rows[0] as { id: string }).id
  }

  async function count(table: string, accountId?: string): Promise<number> {
    const where = accountId ? ` WHERE account_id = '${accountId}'` : ""
    const result = await testDb.db.execute(
      sql.raw(`SELECT count(*)::int AS total FROM ${table}${where}`)
    )
    return (result.rows[0] as { total: number }).total
  }

  function insertState(
    accountId: string,
    overrides: {
      gold?: number
      diamonds?: number
    } = {}
  ) {
    return testDb.db.execute(
      sql`INSERT INTO player_states (account_id, gold, diamonds,
            selected_hero_id, selected_stage_id, selected_difficulty, unlocked_stages,
            hero_progression, skill_tree, updated_at)
          VALUES (${accountId}, ${overrides.gold ?? 0}, ${overrides.diamonds ?? 0},
            'warrior', 'stage_1', 'normal', '["stage_1"]'::jsonb, '{}'::jsonb, '{}'::jsonb, ${NOW})`
    )
  }

  async function insertItem(
    accountId: string,
    overrides: {
      level?: number
      equippedHeroId?: string | null
      slot?: string
      source?: string
      investedDiamonds?: number
    } = {}
  ): Promise<string> {
    const result = await testDb.db.execute(
      sql`INSERT INTO items (account_id, base_id, slot, rarity, level, invested_diamonds,
            base_stats, equipped_hero_id, created_at, source)
          VALUES (${accountId}, 'dex_sword', ${overrides.slot ?? "weapon"}, 'common',
            ${overrides.level ?? 0}, ${overrides.investedDiamonds ?? 0}, '{"atk":12}'::jsonb,
            ${overrides.equippedHeroId ?? null}, ${NOW}, ${overrides.source ?? "gear_drop"})
          RETURNING id`
    )
    return (result.rows[0] as { id: string }).id
  }

  async function insertRun(
    accountId: string,
    overrides: { status?: string; endReason?: string | null; difficulty?: string } = {}
  ): Promise<string> {
    const result = await testDb.db.execute(
      sql`INSERT INTO runs (account_id, status, end_reason, hero_id, loadout, stage_id, difficulty,
            seed, device_key, dev, started_at, last_activity_at)
          VALUES (${accountId}, ${overrides.status ?? "active"}, ${overrides.endReason ?? null},
            'warrior', '{}'::jsonb, 'stage_1', ${overrides.difficulty ?? "normal"},
            '00112233445566778899aabbccddeeff', ${randomUUID()}, false, ${NOW}, ${NOW})
          RETURNING id`
    )
    return (result.rows[0] as { id: string }).id
  }

  function insertClaim(
    runId: string,
    accountId: string,
    overrides: { kind?: string; claimKey?: number; stageTimeMs?: number; piece?: number } = {}
  ) {
    // Without a piece the row takes the column's default (feature 037).
    if (overrides.piece === undefined) {
      return testDb.db.execute(
        sql`INSERT INTO run_claims (run_id, kind, claim_key, stage_time_ms, account_id, granted, created_at)
            VALUES (${runId}, ${overrides.kind ?? "gear"}, ${overrides.claimKey ?? 0}, ${overrides.stageTimeMs ?? 0},
              ${accountId}, '{"itemIds":[],"gold":0,"diamonds":0}'::jsonb, ${NOW})`
      )
    }
    return testDb.db.execute(
      sql`INSERT INTO run_claims (run_id, kind, claim_key, piece, stage_time_ms, account_id, granted, created_at)
          VALUES (${runId}, ${overrides.kind ?? "gear"}, ${overrides.claimKey ?? 0}, ${overrides.piece},
            ${overrides.stageTimeMs ?? 0}, ${accountId}, '{"itemIds":[],"gold":0,"diamonds":0}'::jsonb, ${NOW})`
    )
  }

  function insertLedger(
    accountId: string,
    overrides: {
      reason?: string
      itemChange?: string | null
      itemId?: string | null
      runId?: string | null
      requestId?: string | null
      adminAccountId?: string | null
    } = {}
  ) {
    return testDb.db.execute(
      sql`INSERT INTO ledger_entries (account_id, gold_delta, diamonds_delta, passive_points_delta,
            item_id, item_change, reason, run_id, request_id, admin_account_id, created_at)
          VALUES (${accountId}, 0, 0, 0, ${overrides.itemId ?? null}, ${overrides.itemChange ?? null},
            ${overrides.reason ?? "account_created"}, ${overrides.runId ?? null},
            ${overrides.requestId ?? null}, ${overrides.adminAccountId ?? null}, ${NOW})`
    )
  }

  describe("player_states", () => {
    it("accepts a starting state and one row per account", async () => {
      const accountId = await insertGuest()
      await insertState(accountId)
      expect(await count("player_states")).toBe(1)
      await expectViolation(insertState(accountId), UNIQUE_VIOLATION)
    })

    // Feature 035: the best_stage_time_ms case is removed because the column and its check are
    // dropped (migration 0011).
    it.each([
      ["gold", { gold: -1 }],
      ["diamonds", { diamonds: -1 }],
    ])("rejects a negative %s", async (_column, overrides) => {
      const accountId = await insertGuest()
      await expectViolation(insertState(accountId, overrides), CHECK_VIOLATION)
    })

    // Feature 012 T004: the three counters moved to player_materials (migration 0004).
    it.each([["rare_scrolls"], ["enhancement_stones"], ["purity_stones"]])(
      "has no %s column any more",
      async (column) => {
        const result = await testDb.db.execute(
          sql`SELECT column_name FROM information_schema.columns
              WHERE table_name = 'player_states' AND column_name = ${column}`
        )
        expect(result.rows).toHaveLength(0)
      }
    )

    // Feature 014 T008: points are per hero and derived, so the shared balance column is gone
    // (migration 0006).
    it("has no passive_points column any more", async () => {
      const result = await testDb.db.execute(
        sql`SELECT column_name FROM information_schema.columns
            WHERE table_name = 'player_states' AND column_name = 'passive_points'`
      )
      expect(result.rows).toHaveLength(0)
    })

    it("has a version that starts at 0 and cannot be null (T069)", async () => {
      const accountId = await insertGuest()
      await insertState(accountId)
      const result = await testDb.db.execute(sql`SELECT version FROM player_states`)
      expect(Number(result.rows[0]?.version)).toBe(0)
      await expectViolation(
        testDb.db.execute(sql`UPDATE player_states SET version = NULL`),
        NOT_NULL_VIOLATION
      )
    })

    it("rejects an unknown difficulty", async () => {
      const accountId = await insertGuest()
      await expectViolation(
        testDb.db.execute(
          sql`INSERT INTO player_states (account_id, gold, diamonds,
                selected_hero_id, selected_stage_id, selected_difficulty, unlocked_stages,
                hero_progression, skill_tree, updated_at)
              VALUES (${accountId}, 0, 0, 'warrior', 'stage_1', 'nightmare',
                '[]'::jsonb, '{}'::jsonb, '{}'::jsonb, ${NOW})`
        ),
        CHECK_VIOLATION
      )
    })

    // Feature 044 T002 (contracts/server-api.md S4): the tutorial step column and its check.
    it("defaults tutorial_step to notStarted, keeps it not null and rejects an unknown value", async () => {
      const accountId = await insertGuest()
      await insertState(accountId)
      const result = await testDb.db.execute(sql`SELECT tutorial_step FROM player_states`)
      expect((result.rows[0] as { tutorial_step: string }).tutorial_step).toBe("notStarted")
      await expectViolation(
        testDb.db.execute(sql`UPDATE player_states SET tutorial_step = NULL`),
        NOT_NULL_VIOLATION
      )
      await expectViolation(
        testDb.db.execute(sql`UPDATE player_states SET tutorial_step = 'halfway'`),
        CHECK_VIOLATION
      )
      for (const step of ["notStarted", "tourDone", "battleStarted", "finished"]) {
        await testDb.db.execute(sql`UPDATE player_states SET tutorial_step = ${step}`)
      }
      const check = await testDb.db.execute(
        sql`SELECT conname FROM pg_constraint WHERE conname = 'player_states_tutorial_step_check'`
      )
      expect(check.rows).toHaveLength(1)
    })

    // Feature 044 Revision 1, T022 (contracts/server-api.md S6): the done side tours column and
    // its check.
    it("defaults tutorial_tours_done to [], keeps it not null and accepts only a list of known tours", async () => {
      const accountId = await insertGuest()
      await insertState(accountId)
      const result = await testDb.db.execute(sql`SELECT tutorial_tours_done FROM player_states`)
      expect((result.rows[0] as { tutorial_tours_done: unknown }).tutorial_tours_done).toEqual([])
      await expectViolation(
        testDb.db.execute(sql`UPDATE player_states SET tutorial_tours_done = NULL`),
        NOT_NULL_VIOLATION
      )
      for (const value of ["{}", '["shop"]', '"skills"']) {
        await expectViolation(
          testDb.db.execute(sql`UPDATE player_states SET tutorial_tours_done = ${value}::jsonb`),
          CHECK_VIOLATION
        )
      }
      await testDb.db.execute(
        sql`UPDATE player_states SET tutorial_tours_done = '["skills","blacksmith"]'::jsonb`
      )
      const stored = await testDb.db.execute(sql`SELECT tutorial_tours_done FROM player_states`)
      expect((stored.rows[0] as { tutorial_tours_done: unknown }).tutorial_tours_done).toEqual([
        "skills",
        "blacksmith",
      ])
      const check = await testDb.db.execute(
        sql`SELECT conname FROM pg_constraint WHERE conname = 'player_states_tutorial_tours_done_check'`
      )
      expect(check.rows).toHaveLength(1)
    })

    it("allows a null progressed_at and has no timestamp default for updated_at", async () => {
      const accountId = await insertGuest()
      await insertState(accountId)
      const result = await testDb.db.execute(sql`SELECT progressed_at FROM player_states`)
      expect((result.rows[0] as { progressed_at: Date | null }).progressed_at).toBeNull()
      await expectViolation(
        testDb.db.execute(
          sql`INSERT INTO player_states (account_id, gold, diamonds,
                selected_hero_id, selected_stage_id, selected_difficulty, unlocked_stages,
                hero_progression, skill_tree)
              VALUES (${await insertGuest()}, 0, 0, 'warrior', 'stage_1', 'normal',
                '[]'::jsonb, '{}'::jsonb, '{}'::jsonb)`
        ),
        NOT_NULL_VIOLATION
      )
    })
  })

  describe("items", () => {
    it("accepts level 15 and refuses level 16 (feature 010 raises the cap)", async () => {
      const accountId = await insertGuest()
      await insertItem(accountId, { level: 15 })
      await expectViolation(insertItem(accountId, { level: 16 }), CHECK_VIOLATION)
    })

    it(`accepts levels 0 to ${MAX_ITEM_LEVEL} and rejects anything outside`, async () => {
      const accountId = await insertGuest()
      await insertItem(accountId, { level: 0 })
      await insertItem(accountId, { level: MAX_ITEM_LEVEL })
      await expectViolation(insertItem(accountId, { level: MAX_ITEM_LEVEL + 1 }), CHECK_VIOLATION)
      await expectViolation(insertItem(accountId, { level: -1 }), CHECK_VIOLATION)
    })

    it("rejects negative invested diamonds and an unknown source", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertItem(accountId, { investedDiamonds: -1 }), CHECK_VIOLATION)
      await expectViolation(insertItem(accountId, { source: "found" }), CHECK_VIOLATION)
      // Feature 024 adds "admin" (the starter-weapons change added "starter").
      for (const source of ["gear_drop", "chest", "dev", "starter", "admin"]) {
        await insertItem(accountId, { source })
      }
    })

    it("lets a hero wear only one item per slot (partial unique index)", async () => {
      const accountId = await insertGuest()
      await insertItem(accountId, { equippedHeroId: "warrior", slot: "weapon" })
      await expectViolation(
        insertItem(accountId, { equippedHeroId: "warrior", slot: "weapon" }),
        UNIQUE_VIOLATION
      )
      // A different slot, a different hero and a different account are all fine.
      await insertItem(accountId, { equippedHeroId: "warrior", slot: "armor" })
      await insertItem(accountId, { equippedHeroId: "mage", slot: "weapon" })
      await insertItem(await insertGuest(), { equippedHeroId: "warrior", slot: "weapon" })
    })

    // Feature 011 T005: options default to an empty list (existing items are not enhanced).
    it("defaults options to an empty list and keeps stored options", async () => {
      const accountId = await insertGuest()
      await insertItem(accountId)
      const result = await testDb.db.execute(sql`SELECT options FROM items`)
      expect((result.rows[0] as { options: unknown }).options).toEqual([])

      await testDb.db.execute(
        sql`UPDATE items SET options = '[{"kind":"atkPct","value":7}]'::jsonb`
      )
      const updated = await testDb.db.execute(sql`SELECT options FROM items`)
      expect((updated.rows[0] as { options: unknown }).options).toEqual([
        { kind: "atkPct", value: 7 },
      ])
    })

    // Feature 014 T003: drop options default to an empty list and live in their own column.
    it("defaults drop_options to an empty list (jsonb, not null) and keeps stored ones", async () => {
      const accountId = await insertGuest()
      await insertItem(accountId)
      const column = await testDb.db.execute(
        sql`SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'items' AND column_name = 'drop_options'`
      )
      expect(column.rows[0]).toMatchObject({ data_type: "jsonb", is_nullable: "NO" })
      expect(String((column.rows[0] as { column_default: string }).column_default)).toContain(
        "'[]'"
      )
      const result = await testDb.db.execute(sql`SELECT drop_options FROM items`)
      expect((result.rows[0] as { drop_options: unknown }).drop_options).toEqual([])

      await testDb.db.execute(
        sql`UPDATE items SET drop_options = '[{"kind":"hpPct","value":9}]'::jsonb`
      )
      const updated = await testDb.db.execute(sql`SELECT drop_options FROM items`)
      expect((updated.rows[0] as { drop_options: unknown }).drop_options).toEqual([
        { kind: "hpPct", value: 9 },
      ])
    })

    it("allows any number of unequipped items in the same slot", async () => {
      const accountId = await insertGuest()
      await insertItem(accountId)
      await insertItem(accountId)
      await insertItem(accountId)
      expect(await count("items", accountId)).toBe(3)
    })
  })

  describe("runs", () => {
    it("rejects an unknown status, end reason and difficulty", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertRun(accountId, { status: "paused" }), CHECK_VIOLATION)
      await expectViolation(
        insertRun(accountId, { status: "ended", endReason: "quit" }),
        CHECK_VIOLATION
      )
      await expectViolation(insertRun(accountId, { difficulty: "nightmare" }), CHECK_VIOLATION)
    })

    it("accepts every allowed end reason", async () => {
      const accountId = await insertGuest()
      await insertRun(accountId, { status: "ended", endReason: "victory" })
      await insertRun(accountId, { status: "ended", endReason: "death" })
      await insertRun(accountId, { status: "ended", endReason: "surrender" })
      await insertRun(accountId, { status: "abandoned", endReason: "abandoned" })
      await insertRun(accountId, { status: "abandoned", endReason: "expired" })
      expect(await count("runs", accountId)).toBe(5)
    })

    it("requires dev (not null, no default)", async () => {
      const accountId = await insertGuest()
      await expectViolation(
        testDb.db.execute(
          sql`INSERT INTO runs (account_id, status, hero_id, loadout, stage_id, difficulty, seed,
                device_key, started_at, last_activity_at)
              VALUES (${accountId}, 'active', 'warrior', '{}'::jsonb, 'stage_1', 'normal',
                '00112233445566778899aabbccddeeff', ${randomUUID()}, ${NOW}, ${NOW})`
        ),
        NOT_NULL_VIOLATION
      )
    })

    it("allows only one active run per account (partial unique index)", async () => {
      const accountId = await insertGuest()
      await insertRun(accountId, { status: "active" })
      await expectViolation(insertRun(accountId, { status: "active" }), UNIQUE_VIOLATION)
      // Finished runs do not count, and other accounts have their own.
      await insertRun(accountId, { status: "ended", endReason: "death" })
      await insertRun(accountId, { status: "ended", endReason: "death" })
      await insertRun(await insertGuest(), { status: "active" })
    })
  })

  describe("run_claims", () => {
    it("rejects an unknown kind, the removed elite kind and a missing stage time", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await expectViolation(insertClaim(runId, accountId, { kind: "bonus" }), CHECK_VIOLATION)
      await expectViolation(insertClaim(runId, accountId, { kind: "elite" }), CHECK_VIOLATION)
      await expectViolation(
        testDb.db.execute(
          sql`INSERT INTO run_claims (run_id, kind, claim_key, account_id, granted, created_at)
              VALUES (${runId}, 'gear', 0, ${accountId}, '{}'::jsonb, ${NOW})`
        ),
        NOT_NULL_VIOLATION
      )
    })

    it("rejects a negative stage time", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await expectViolation(insertClaim(runId, accountId, { stageTimeMs: -1 }), CHECK_VIOLATION)
    })

    it("accepts the miniChest claim kind (feature 015)", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await insertClaim(runId, accountId, { kind: "miniChest", claimKey: 0 })
      expect(await count("run_claims")).toBe(1)
    })

    // Feature 011 T005: stones that drop from enemies have their own claim kinds.
    it("accepts the scroll claim kind (feature 012)", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await insertClaim(runId, accountId, { kind: "scroll", claimKey: 0 })
      expect(await count("run_claims")).toBe(1)
    })

    it("accepts the stone and purity claim kinds", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await insertClaim(runId, accountId, { kind: "stone", claimKey: 0 })
      await insertClaim(runId, accountId, { kind: "purity", claimKey: 0 })
      expect(await count("run_claims")).toBe(2)
    })

    // Feature 037 T002 (reason: FR-007, research R3): the key gained the chest piece, so
    // (run, kind, claim_key, piece) is unique; every other kind keeps piece 0.
    it("makes (run, kind, claim_key, piece) unique, with its own counter per kind", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await insertClaim(runId, accountId, { kind: "gear", claimKey: 0 })
      await expectViolation(
        insertClaim(runId, accountId, { kind: "gear", claimKey: 0 }),
        UNIQUE_VIOLATION
      )
      await insertClaim(runId, accountId, { kind: "miniChest", claimKey: 0 })
      await insertClaim(runId, accountId, { kind: "chest", claimKey: 0 })
      await insertClaim(runId, accountId, { kind: "gear", claimKey: 1 })
      expect(await count("run_claims")).toBe(4)
    })

    it("keeps two pieces of one chest as two rows and refuses the same piece twice", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await insertClaim(runId, accountId, { kind: "chest", claimKey: 0, piece: 0 })
      await insertClaim(runId, accountId, { kind: "chest", claimKey: 0, piece: 3 })
      await insertClaim(runId, accountId, { kind: "miniChest", claimKey: 0, piece: 3 })
      await expectViolation(
        insertClaim(runId, accountId, { kind: "chest", claimKey: 0, piece: 3 }),
        UNIQUE_VIOLATION
      )
      expect(await count("run_claims")).toBe(3)
    })

    it("defaults the piece to 0 (integer, not null)", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await insertClaim(runId, accountId, { kind: "gear", claimKey: 0 })
      const column = await testDb.db.execute(
        sql`SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'run_claims' AND column_name = 'piece'`
      )
      expect(column.rows[0]).toMatchObject({
        data_type: "integer",
        is_nullable: "NO",
        column_default: "0",
      })
      const rows = await testDb.db.execute(sql`SELECT piece FROM run_claims`)
      expect(rows.rows).toEqual([{ piece: 0 }])
      await expectViolation(
        insertClaim(runId, accountId, { kind: "gear", claimKey: 0, piece: 0 }),
        UNIQUE_VIOLATION
      )
    })

    it("is removed with its run", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      await insertClaim(runId, accountId)
      await testDb.db.execute(sql`DELETE FROM runs WHERE id = ${runId}`)
      expect(await count("run_claims")).toBe(0)
    })
  })

  // Feature 012 T004 (research R3, R4, R17).
  describe("player_materials", () => {
    const insertMaterial = (accountId: string, material: string, materialCount: number) =>
      testDb.db.execute(
        sql`INSERT INTO player_materials (account_id, material, count)
            VALUES (${accountId}, ${material}, ${materialCount})`
      )

    it("keeps one row per account and material", async () => {
      const accountId = await insertGuest()
      await insertMaterial(accountId, "scroll_low", 1)
      await insertMaterial(accountId, "scroll_medium", 1)
      await expectViolation(insertMaterial(accountId, "scroll_low", 2), UNIQUE_VIOLATION)
      expect(await count("player_materials")).toBe(2)
    })

    it("refuses a negative count", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertMaterial(accountId, "scroll_low", -1), CHECK_VIOLATION)
    })

    it("refuses an unknown material", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertMaterial(accountId, "scroll_mythic", 1), CHECK_VIOLATION)
    })

    it("accepts the six material ids", async () => {
      const accountId = await insertGuest()
      for (const material of [
        "scroll_low",
        "scroll_medium",
        "scroll_high",
        "scroll_highest",
        "enhancement_stone",
        "purity_stone",
      ]) {
        await insertMaterial(accountId, material, 3)
      }
      expect(await count("player_materials")).toBe(6)
    })

    it("is removed with its account", async () => {
      const accountId = await insertGuest()
      await insertMaterial(accountId, "scroll_low", 1)
      await testDb.db.execute(sql`DELETE FROM accounts WHERE id = ${accountId}`)
      expect(await count("player_materials")).toBe(0)
    })

    it("has no hero column: materials belong to the account (FR-015)", async () => {
      const result = await testDb.db.execute(
        sql`SELECT column_name FROM information_schema.columns
            WHERE table_name = 'player_materials' ORDER BY column_name`
      )
      expect(result.rows.map((row) => (row as { column_name: string }).column_name)).toEqual([
        "account_id",
        "count",
        "material",
      ])
    })
  })

  describe("runs.material_factor", () => {
    const insertRunWithFactor = (accountId: string, factor: number) =>
      testDb.db.execute(
        sql`INSERT INTO runs (account_id, status, hero_id, loadout, stage_id, difficulty, seed,
              device_key, dev, started_at, last_activity_at, material_factor)
            VALUES (${accountId}, 'ended', 'warrior', '{}'::jsonb, 'stage_1', 'normal',
              '00112233445566778899aabbccddeeff', ${randomUUID()}, false, ${NOW}, ${NOW}, ${factor})`
      )

    it("defaults to 1", async () => {
      const accountId = await insertGuest()
      await insertRun(accountId)
      const result = await testDb.db.execute(sql`SELECT material_factor FROM runs`)
      expect(result.rows[0]).toMatchObject({ material_factor: 1 })
    })

    it("refuses 0.05 and 1.5 and accepts the bounds", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertRunWithFactor(accountId, 0.05), CHECK_VIOLATION)
      await expectViolation(insertRunWithFactor(accountId, 1.5), CHECK_VIOLATION)
      await insertRunWithFactor(accountId, 0.1)
      await insertRunWithFactor(accountId, 1)
      expect(await count("runs")).toBe(2)
    })
  })

  // feature 014 T013
  describe("runs.xp_factor", () => {
    const insertRunWithXpFactor = (accountId: string, factor: number) =>
      testDb.db.execute(
        sql`INSERT INTO runs (account_id, status, hero_id, loadout, stage_id, difficulty, seed,
              device_key, dev, started_at, last_activity_at, xp_factor)
            VALUES (${accountId}, 'ended', 'warrior', '{}'::jsonb, 'stage_1', 'normal',
              '00112233445566778899aabbccddeeff', ${randomUUID()}, false, ${NOW}, ${NOW}, ${factor})`
      )

    it("is a double precision column, not null, default 1", async () => {
      const accountId = await insertGuest()
      await insertRun(accountId)
      const result = await testDb.db.execute(sql`SELECT xp_factor FROM runs`)
      expect(result.rows[0]).toMatchObject({ xp_factor: 1 })
      const column = await testDb.db.execute(
        sql`SELECT data_type, is_nullable FROM information_schema.columns
            WHERE table_name = 'runs' AND column_name = 'xp_factor'`
      )
      expect(column.rows[0]).toMatchObject({ data_type: "double precision", is_nullable: "NO" })
    })

    it("refuses 0.05 and 1.5 and accepts the bounds", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertRunWithXpFactor(accountId, 0.05), CHECK_VIOLATION)
      await expectViolation(insertRunWithXpFactor(accountId, 1.5), CHECK_VIOLATION)
      await insertRunWithXpFactor(accountId, 0.1)
      await insertRunWithXpFactor(accountId, 1)
      expect(await count("runs")).toBe(2)
    })
  })

  describe("migration replay (features 012, 014, 015, 035, 037 and 042)", () => {
    const drizzleDirectory = join(__dirname, "..", "drizzle")
    // Database dumps taken right before 0004 and right before 0006, with no player data yet.
    let before0004: Blob
    let before0006: Blob
    // The same, right before 0008.
    let before0008: Blob

    // Applies the migration files whose tag starts with the prefix, the way a deployed database
    // gets them.
    const applyMigration = async (client: PGlite, prefix: string): Promise<void> => {
      const journal = JSON.parse(
        readFileSync(join(drizzleDirectory, "meta", "_journal.json"), "utf8")
      ) as { entries: { tag: string }[] }
      for (const entry of journal.entries.filter((item) => item.tag.startsWith(prefix))) {
        const text = readFileSync(join(drizzleDirectory, `${entry.tag}.sql`), "utf8")
        for (const statement of text.split("--> statement-breakpoint")) {
          if (statement.trim()) await client.exec(statement)
        }
      }
    }

    const loadDump = async (dump: Blob): Promise<PGlite> => {
      const client = new PGlite({ loadDataDir: dump })
      await client.waitReady
      return client
    }

    // Replays 0000 to 0005 once for both tests (each test used to replay them on its own and
    // hit the 5 s timeout under full-suite load). The explicit hook timeout gives that one replay
    // room on a loaded machine.
    beforeAll(async () => {
      const client = new PGlite()
      try {
        for (const prefix of ["0000", "0001", "0002", "0003"]) await applyMigration(client, prefix)
        before0004 = await client.dumpDataDir("none")
        for (const prefix of ["0004", "0005"]) await applyMigration(client, prefix)
        before0006 = await client.dumpDataDir("none")
        for (const prefix of ["0006", "0007"]) await applyMigration(client, prefix)
        before0008 = await client.dumpDataDir("none")
      } finally {
        await client.close()
      }
    }, 30_000)

    // Feature 015 T015 (contracts/api.md "Migration"): the data wipe and the renames of 0008.
    it("0008 deletes every run and claim, resets the best stage time and renames its check", async () => {
      const client = await loadDump(before0008)
      try {
        const account = await client.query<{ id: string }>(
          `INSERT INTO accounts (kind, created_at) VALUES ('guest', '${NOW}') RETURNING id`
        )
        const accountId = account.rows[0].id
        await client.exec(
          `INSERT INTO player_states (account_id, gold, diamonds, highest_wave, selected_hero_id,
             selected_stage_id, selected_difficulty, unlocked_stages, hero_progression, skill_tree,
             updated_at)
           VALUES ('${accountId}', 0, 0, 12, 'warrior', 'stage_1', 'normal', '["stage_1"]'::jsonb,
             '{}'::jsonb, '{}'::jsonb, '${NOW}')`
        )
        const run = await client.query<{ id: string }>(
          `INSERT INTO runs (account_id, status, hero_id, loadout, stage_id, difficulty, seed,
             device_key, dev, started_at, last_activity_at)
           VALUES ('${accountId}', 'active', 'warrior', '{}'::jsonb, 'stage_1', 'normal',
             '00112233445566778899aabbccddeeff', '${randomUUID()}', false, '${NOW}', '${NOW}') RETURNING id`
        )
        await client.exec(
          `INSERT INTO run_claims (run_id, kind, claim_key, wave, account_id, granted, created_at)
           VALUES ('${run.rows[0].id}', 'elite', 0, 3, '${accountId}',
             '{"itemIds":[],"gold":0,"diamonds":0}'::jsonb, '${NOW}')`
        )

        await applyMigration(client, "0008")

        expect((await client.query(`SELECT 1 FROM runs`)).rows).toHaveLength(0)
        expect((await client.query(`SELECT 1 FROM run_claims`)).rows).toHaveLength(0)
        const states = await client.query<{ best_stage_time_ms: number }>(
          `SELECT best_stage_time_ms FROM player_states`
        )
        expect(states.rows).toEqual([{ best_stage_time_ms: 0 }])
        const columns = await client.query<{ table_name: string; column_name: string }>(
          `SELECT table_name, column_name FROM information_schema.columns
           WHERE (table_name = 'player_states' AND column_name = 'highest_wave')
              OR (table_name = 'run_claims' AND column_name = 'wave')`
        )
        expect(columns.rows).toHaveLength(0)
        const checks = await client.query<{ conname: string }>(
          `SELECT conname FROM pg_constraint
           WHERE conname IN ('player_states_best_stage_time_check',
             'player_states_highest_wave_check', 'run_claims_stage_time_check',
             'run_claims_kind_check')
           ORDER BY conname`
        )
        expect(checks.rows.map((row) => row.conname)).toEqual([
          "player_states_best_stage_time_check",
          "run_claims_kind_check",
          "run_claims_stage_time_check",
        ])
      } finally {
        await client.close()
      }
    })

    // Feature 035 T004 (data-model.md "player_states"): the single best time is dropped and every
    // row starts with an empty per-stage map; old best times are not carried over.
    it("0011 replaces the best stage time with an empty per-stage map", async () => {
      const client = await loadDump(before0008)
      try {
        for (const prefix of ["0008", "0009", "0010"]) await applyMigration(client, prefix)
        const account = await client.query<{ id: string }>(
          `INSERT INTO accounts (kind, created_at) VALUES ('guest', '${NOW}') RETURNING id`
        )
        await client.exec(
          `INSERT INTO player_states (account_id, gold, diamonds, best_stage_time_ms,
             selected_hero_id, selected_stage_id, selected_difficulty, unlocked_stages,
             hero_progression, skill_tree, updated_at)
           VALUES ('${account.rows[0].id}', 0, 0, 123456, 'warrior', 'stage_1', 'normal',
             '["stage_1"]'::jsonb, '{}'::jsonb, '{}'::jsonb, '${NOW}')`
        )

        await applyMigration(client, "0011")

        const states = await client.query<{ best_stage_times: unknown }>(
          `SELECT best_stage_times FROM player_states`
        )
        expect(states.rows).toEqual([{ best_stage_times: {} }])
        const oldColumn = await client.query(
          `SELECT column_name FROM information_schema.columns
           WHERE table_name = 'player_states' AND column_name = 'best_stage_time_ms'`
        )
        expect(oldColumn.rows).toHaveLength(0)
        const oldCheck = await client.query(
          `SELECT conname FROM pg_constraint WHERE conname = 'player_states_best_stage_time_check'`
        )
        expect(oldCheck.rows).toHaveLength(0)
        const newColumn = await client.query<{
          is_nullable: string
          column_default: string | null
        }>(
          `SELECT is_nullable, column_default FROM information_schema.columns
           WHERE table_name = 'player_states' AND column_name = 'best_stage_times'`
        )
        expect(newColumn.rows).toHaveLength(1)
        expect(newColumn.rows[0].is_nullable).toBe("NO")
        expect(newColumn.rows[0].column_default).not.toBeNull()
      } finally {
        await client.close()
      }
      // Four migrations replayed in one test: room on a loaded machine, like the hook above.
    }, 30_000)

    // Feature 037 T002 (research R3 "Migration"): no data step; a claim row written before keeps
    // piece 0, and the key gains the piece.
    it("0012 adds the piece to run_claims, keeps old rows at piece 0 and widens the key", async () => {
      const client = await loadDump(before0008)
      try {
        for (const prefix of ["0008", "0009", "0010", "0011"]) await applyMigration(client, prefix)
        const account = await client.query<{ id: string }>(
          `INSERT INTO accounts (kind, created_at) VALUES ('guest', '${NOW}') RETURNING id`
        )
        const accountId = account.rows[0].id
        const run = await client.query<{ id: string }>(
          `INSERT INTO runs (account_id, status, hero_id, loadout, stage_id, difficulty, seed,
             device_key, dev, started_at, last_activity_at)
           VALUES ('${accountId}', 'active', 'warrior', '{}'::jsonb, 'stage_1', 'normal',
             '00112233445566778899aabbccddeeff', '${randomUUID()}', false, '${NOW}', '${NOW}') RETURNING id`
        )
        const runId = run.rows[0].id
        const insertChestClaim = (piece: number | null) =>
          client.exec(
            `INSERT INTO run_claims (run_id, kind, claim_key, ${piece === null ? "" : "piece, "}
               stage_time_ms, account_id, granted, created_at)
             VALUES ('${runId}', 'chest', 0, ${piece === null ? "" : `${piece}, `}300000,
               '${accountId}', '{"itemIds":[],"gold":0,"diamonds":0}'::jsonb, '${NOW}')`
          )
        await insertChestClaim(null)

        await applyMigration(client, "0012")

        const rows = await client.query<{ piece: number }>(`SELECT piece FROM run_claims`)
        expect(rows.rows).toEqual([{ piece: 0 }])
        await insertChestClaim(1)
        await expectViolation(insertChestClaim(1), UNIQUE_VIOLATION)
        const key = await client.query<{ column_name: string }>(
          `SELECT kcu.column_name FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON kcu.constraint_name = tc.constraint_name AND kcu.table_name = tc.table_name
           WHERE tc.table_name = 'run_claims' AND tc.constraint_type = 'PRIMARY KEY'
           ORDER BY kcu.ordinal_position`
        )
        expect(key.rows.map((row) => row.column_name)).toEqual([
          "run_id",
          "kind",
          "claim_key",
          "piece",
        ])
      } finally {
        await client.close()
      }
      // Five migrations replayed in one test: room on a loaded machine, like the hook above.
    }, 30_000)

    // Feature 042 T002 (research R3): the Normal-wins column starts empty on every row and the
    // stored Hard selections go back to Normal, with a version bump so an open client accepts them.
    it("0013 adds an empty Normal-wins list and resets stored Hard selections to Normal", async () => {
      const client = await loadDump(before0008)
      try {
        for (const prefix of ["0008", "0009", "0010", "0011", "0012"]) {
          await applyMigration(client, prefix)
        }
        const insertPlayer = async (difficulty: string): Promise<string> => {
          const account = await client.query<{ id: string }>(
            `INSERT INTO accounts (kind, created_at) VALUES ('guest', '${NOW}') RETURNING id`
          )
          const id = account.rows[0].id
          await client.exec(
            `INSERT INTO player_states (account_id, gold, diamonds, selected_hero_id,
               selected_stage_id, selected_difficulty, unlocked_stages, hero_progression,
               skill_tree, version, updated_at)
             VALUES ('${id}', 0, 0, 'warrior', 'stage_1', '${difficulty}', '["stage_1"]'::jsonb,
               '{}'::jsonb, '{}'::jsonb, 5, '${NOW}')`
          )
          return id
        }
        const onHard = await insertPlayer("hard")
        const onNormal = await insertPlayer("normal")

        await applyMigration(client, "0013")

        const rows = await client.query<{
          account_id: string
          normal_won_stages: unknown
          selected_difficulty: string
          version: number
        }>(
          `SELECT account_id, normal_won_stages, selected_difficulty, version FROM player_states`
        )
        const byAccount = new Map(rows.rows.map((row) => [row.account_id, row]))
        expect(byAccount.get(onHard)).toMatchObject({
          normal_won_stages: [],
          selected_difficulty: "normal",
          version: 6,
        })
        expect(byAccount.get(onNormal)).toMatchObject({
          normal_won_stages: [],
          selected_difficulty: "normal",
          version: 5,
        })
        const column = await client.query<{ is_nullable: string; column_default: string | null }>(
          `SELECT is_nullable, column_default FROM information_schema.columns
           WHERE table_name = 'player_states' AND column_name = 'normal_won_stages'`
        )
        expect(column.rows).toHaveLength(1)
        expect(column.rows[0].is_nullable).toBe("NO")
        expect(column.rows[0].column_default).not.toBeNull()
      } finally {
        await client.close()
      }
      // Six migrations replayed in one test: room on a loaded machine, like the hook above.
    }, 30_000)

    it("writes off old balances with one materials_reset entry and starts materials empty", async () => {
      const client = await loadDump(before0004)
      try {
        const insertAccount = async (
          scrolls: number,
          enhancementStones: number,
          purityStones: number
        ): Promise<string> => {
          const account = await client.query<{ id: string }>(
            `INSERT INTO accounts (kind, created_at) VALUES ('guest', '${NOW}') RETURNING id`
          )
          const id = account.rows[0].id
          await client.exec(
            `INSERT INTO player_states (account_id, gold, diamonds, rare_scrolls, enhancement_stones,
               purity_stones, passive_points, highest_wave, selected_hero_id, selected_stage_id,
               selected_difficulty, unlocked_stages, hero_progression, skill_tree, updated_at)
             VALUES ('${id}', 0, 0, ${scrolls}, ${enhancementStones}, ${purityStones}, 0, 0,
               'warrior', 'stage_1', 'normal', '["stage_1"]'::jsonb, '{}'::jsonb, '{}'::jsonb, '${NOW}')`
          )
          return id
        }
        const withBalances = await insertAccount(4, 2, 0)
        const withoutBalances = await insertAccount(0, 0, 0)

        await applyMigration(client, "0004")

        const entries = await client.query<Record<string, unknown>>(
          `SELECT * FROM ledger_entries WHERE reason = 'materials_reset' ORDER BY id`
        )
        expect(entries.rows).toHaveLength(1)
        expect(entries.rows[0]).toMatchObject({
          account_id: withBalances,
          rare_scrolls_delta: -4,
          enhancement_stones_delta: -2,
          purity_stones_delta: 0,
          gold_delta: 0,
          diamonds_delta: 0,
          passive_points_delta: 0,
          details: { feature: "012" },
          material_deltas: {},
        })
        expect(entries.rows.map((row) => row.account_id)).not.toContain(withoutBalances)
        const materials = await client.query(`SELECT * FROM player_materials`)
        expect(materials.rows).toHaveLength(0)
        const columns = await client.query(
          `SELECT column_name FROM information_schema.columns
           WHERE table_name = 'player_states' AND column_name IN
             ('rare_scrolls','enhancement_stones','purity_stones')`
        )
        expect(columns.rows).toHaveLength(0)
      } finally {
        await client.close()
      }
    })

    it("writes off passive points with one progress_reset entry and resets hero data", async () => {
      const client = await loadDump(before0006)
      try {
        const insertAccount = async (passivePoints: number): Promise<string> => {
          const account = await client.query<{ id: string }>(
            `INSERT INTO accounts (kind, created_at) VALUES ('guest', '${NOW}') RETURNING id`
          )
          const id = account.rows[0].id
          await client.exec(
            `INSERT INTO player_states (account_id, gold, diamonds, passive_points, highest_wave,
               selected_hero_id, selected_stage_id, selected_difficulty, unlocked_stages,
               hero_progression, skill_tree, updated_at)
             VALUES ('${id}', 0, 0, ${passivePoints}, 0, 'warrior', 'stage_1', 'normal',
               '["stage_1"]'::jsonb, '{"warrior":{"xp":4200}}'::jsonb,
               '{"warrior":{"vitality_1":true}}'::jsonb, '${NOW}')`
          )
          return id
        }
        const withPoints = await insertAccount(7)
        const withoutPoints = await insertAccount(0)

        await applyMigration(client, "0006")

        const entries = await client.query<Record<string, unknown>>(
          `SELECT * FROM ledger_entries WHERE reason = 'progress_reset' ORDER BY id`
        )
        expect(entries.rows).toHaveLength(1)
        expect(entries.rows[0]).toMatchObject({
          account_id: withPoints,
          passive_points_delta: -7,
          gold_delta: 0,
          diamonds_delta: 0,
          details: { feature: "014" },
        })
        expect(entries.rows.map((row) => row.account_id)).not.toContain(withoutPoints)
        const states = await client.query<Record<string, unknown>>(
          `SELECT hero_progression, skill_tree FROM player_states`
        )
        expect(states.rows).toHaveLength(2)
        for (const row of states.rows) {
          expect(row).toMatchObject({ hero_progression: {}, skill_tree: {} })
        }
        const columns = await client.query(
          `SELECT column_name FROM information_schema.columns
           WHERE table_name = 'player_states' AND column_name = 'passive_points'`
        )
        expect(columns.rows).toHaveLength(0)
      } finally {
        await client.close()
      }
    })
  })

  describe("ledger_entries", () => {
    it("accepts every allowed reason and item change", async () => {
      const accountId = await insertGuest()
      for (const reason of [
        "account_created",
        "run_loot",
        "run_end",
        "run_surrender",
        "upgrade",
        "dismantle",
        "skill_node",
        "dev",
        "enhance",
        "reset_options",
        "materials_reset",
        "progress_reset",
      ]) {
        await insertLedger(accountId, { reason })
      }
      for (const itemChange of [
        "created",
        "upgraded",
        "downgraded",
        "upgrade_failed",
        "dismantled",
        "removed",
        "enhanced",
        "options_reset",
      ]) {
        await insertLedger(accountId, { itemChange, itemId: randomUUID() })
      }
      // Feature 011 added two reasons (enhance, reset_options) and two item changes; 012 added
      // materials_reset; 014 added progress_reset.
      expect(await count("ledger_entries")).toBe(20)
    })

    it("keeps the three history delta columns, defaulting to 0", async () => {
      const accountId = await insertGuest()
      await insertLedger(accountId)
      const result = await testDb.db.execute(
        sql`SELECT rare_scrolls_delta, enhancement_stones_delta, purity_stones_delta
            FROM ledger_entries`
      )
      expect(result.rows[0]).toMatchObject({
        rare_scrolls_delta: 0,
        enhancement_stones_delta: 0,
        purity_stones_delta: 0,
      })
    })

    // Feature 012 T004
    it("defaults material_deltas to {}", async () => {
      const accountId = await insertGuest()
      await insertLedger(accountId)
      const result = await testDb.db.execute(sql`SELECT material_deltas FROM ledger_entries`)
      expect(result.rows[0]).toMatchObject({ material_deltas: {} })
    })

    it("rejects an unknown reason and item change", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertLedger(accountId, { reason: "gift" }), CHECK_VIOLATION)
      await expectViolation(insertLedger(accountId, { itemChange: "sold" }), CHECK_VIOLATION)
    })

    it("has no foreign key on item_id or run_id, so records outlive items and runs", async () => {
      const accountId = await insertGuest()
      const runId = await insertRun(accountId)
      const itemId = await insertItem(accountId)
      await insertLedger(accountId, { itemId, itemChange: "created", runId })

      await testDb.db.execute(sql`DELETE FROM items WHERE id = ${itemId}`)
      await testDb.db.execute(sql`DELETE FROM runs WHERE id = ${runId}`)
      expect(await count("ledger_entries", accountId)).toBe(1)

      // An id that never existed is accepted too.
      await insertLedger(accountId, { itemId: randomUUID(), runId: randomUUID() })
      expect(await count("ledger_entries", accountId)).toBe(2)
    })

    // Feature 024 T004 (data-model.md "ledger_entries")
    describe("admin entries", () => {
      it("accepts reason admin with an admin account id and a request id", async () => {
        const accountId = await insertGuest()
        await insertLedger(accountId, {
          reason: "admin",
          adminAccountId: randomUUID(),
          requestId: randomUUID(),
        })
        expect(await count("ledger_entries", accountId)).toBe(1)
      })

      it("refuses reason admin without an admin account id or without a request id", async () => {
        const accountId = await insertGuest()
        await expectViolation(
          insertLedger(accountId, { reason: "admin", requestId: randomUUID() }),
          CHECK_VIOLATION
        )
        await expectViolation(
          insertLedger(accountId, { reason: "admin", adminAccountId: randomUUID() }),
          CHECK_VIOLATION
        )
        await expectViolation(insertLedger(accountId, { reason: "admin" }), CHECK_VIOLATION)
      })

      it("accepts a non-admin row with both columns null", async () => {
        const accountId = await insertGuest()
        await insertLedger(accountId, { reason: "run_loot" })
        const result = await testDb.db.execute(
          sql`SELECT admin_account_id, request_id FROM ledger_entries`
        )
        expect(result.rows[0]).toMatchObject({ admin_account_id: null, request_id: null })
      })

      it("has a nullable admin_account_id with no foreign key (an id with no account is accepted)", async () => {
        const columns = await testDb.db.execute(
          sql`SELECT is_nullable FROM information_schema.columns
              WHERE table_name = 'ledger_entries' AND column_name = 'admin_account_id'`
        )
        expect(columns.rows[0]).toMatchObject({ is_nullable: "YES" })
        const accountId = await insertGuest()
        // An id that matches no account row, and none that is deleted later either.
        await insertLedger(accountId, {
          reason: "admin",
          adminAccountId: randomUUID(),
          requestId: randomUUID(),
        })
        const foreignKeys = await testDb.db.execute(
          sql`SELECT count(*)::int AS total FROM information_schema.table_constraints
              WHERE table_name = 'ledger_entries' AND constraint_type = 'FOREIGN KEY'
                AND constraint_name LIKE '%admin%'`
        )
        expect(foreignKeys.rows[0]).toMatchObject({ total: 0 })
      })

      it("has the index (account_id, reason, id) for the history query", async () => {
        const result = await testDb.db.execute(
          sql`SELECT indexdef FROM pg_indexes
              WHERE tablename = 'ledger_entries' AND indexname = 'ledger_entries_account_reason_idx'`
        )
        expect(result.rows).toHaveLength(1)
        expect((result.rows[0] as { indexdef: string }).indexdef).toMatch(
          /\(account_id, reason, id\)/
        )
      })
    })

    it("numbers its rows with an increasing id", async () => {
      const accountId = await insertGuest()
      await insertLedger(accountId)
      await insertLedger(accountId)
      const result = await testDb.db.execute(sql`SELECT id FROM ledger_entries ORDER BY id`)
      const ids = result.rows.map((row) => Number((row as { id: string | number }).id))
      expect(ids[1]).toBeGreaterThan(ids[0])
    })
  })

  describe("action_requests", () => {
    function insertRequest(accountId: string, requestId: string, kind = "action") {
      return testDb.db.execute(
        sql`INSERT INTO action_requests (account_id, request_id, kind, result, created_at)
            VALUES (${accountId}, ${requestId}, ${kind}, '{"kind":"ok"}'::jsonb, ${NOW})`
      )
    }

    it("makes (account, request id) unique, per account", async () => {
      const accountId = await insertGuest()
      const requestId = randomUUID()
      await insertRequest(accountId, requestId)
      await expectViolation(insertRequest(accountId, requestId), UNIQUE_VIOLATION)
      await insertRequest(await insertGuest(), requestId)
    })

    it("rejects an unknown kind", async () => {
      const accountId = await insertGuest()
      await expectViolation(insertRequest(accountId, randomUUID(), "trade"), CHECK_VIOLATION)
      // Feature 024 adds "admin".
      for (const kind of ["action", "run_start", "run_end", "run_abandon", "admin"]) {
        await insertRequest(accountId, randomUUID(), kind)
      }
    })
  })

  describe("review_flags", () => {
    function insertFlag(accountId: string, reason: string, runId: string | null = null) {
      return testDb.db.execute(
        sql`INSERT INTO review_flags (account_id, run_id, reason, details, created_at)
            VALUES (${accountId}, ${runId}, ${reason}, '{}'::jsonb, ${NOW})`
      )
    }

    it("accepts the allowed reasons, an unknown run id, and rejects other reasons", async () => {
      const accountId = await insertGuest()
      for (const reason of [
        "claim_over_limit",
        "claim_rule",
        "end_over_limit",
        "end_rule",
        "duration",
      ]) {
        await insertFlag(accountId, reason, randomUUID())
      }
      await expectViolation(insertFlag(accountId, "suspicious"), CHECK_VIOLATION)
      expect(await count("review_flags", accountId)).toBe(5)
    })
  })

  describe("account deletion", () => {
    it("removes the rows of every player-state table for that account only", async () => {
      const doomed = await insertGuest()
      const survivor = await insertGuest()
      for (const accountId of [doomed, survivor]) {
        await insertState(accountId)
        await insertItem(accountId)
        const runId = await insertRun(accountId)
        await insertClaim(runId, accountId)
        await insertLedger(accountId)
        await testDb.db.execute(
          sql`INSERT INTO action_requests (account_id, request_id, kind, result, created_at)
              VALUES (${accountId}, ${randomUUID()}, 'action', '{}'::jsonb, ${NOW})`
        )
        await testDb.db.execute(
          sql`INSERT INTO review_flags (account_id, reason, details, created_at)
              VALUES (${accountId}, 'duration', '{}'::jsonb, ${NOW})`
        )
      }

      await testDb.db.execute(sql`DELETE FROM accounts WHERE id = ${doomed}`)

      for (const table of [
        "player_states",
        "items",
        "runs",
        "run_claims",
        "ledger_entries",
        "action_requests",
        "review_flags",
      ]) {
        expect(await count(table, doomed), table).toBe(0)
        expect(await count(table, survivor), table).toBe(1)
      }
    })
  })
})
