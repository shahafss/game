import { randomUUID } from "node:crypto"
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql"
import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { ACCOUNT_RATE_LIMITS } from "../src/common/account-throttler.guard"
import type { AccountLimits, AccountRateLimitOptions } from "../src/common/account-throttler.guard"
import { items, ledgerEntries, playerStates } from "../src/db/schema"
import { assertLedgerBalanced, grantForTest, materialsOf } from "../test/helpers/ledger"
import { createPgApp, startPostgres } from "./helpers/pgApp"
import type { PgApp, PgSession } from "./helpers/pgApp"
import { MATERIAL_IDS } from "@/data/materials.config"
import { createRng } from "@/data/rng"
import { getUpgradeStep } from "@/data/upgrade.config"
import { xpForLevel } from "@/data/heroes.config"
import { getPassiveNode } from "@/data/passiveSkills.config"
import { availablePassivePoints } from "@/data/passiveSkills.rules"
import type { ActionResultDto, ApiErrorCode } from "@/types/api"
import { toStageId } from "@/types/ids"
import type { Rarity } from "@/types/item"
import type { MaterialCounts } from "@/types/material"

// Feature 007 T022 (SC-002, research R4): 1,000 mixed actions with repeated request ids, 8 at a
// time, against a real Postgres and the real production roll source. Afterwards every account's
// balances must equal its ledger, no balance is negative, and no item is duplicated or lost.

const SEED = "00c0ffee00c0ffee00c0ffee00c0ffee"
const ACTION_COUNT = 1_000
const REPEAT_SHARE = 0.15
const PARALLEL_REQUESTS = 8
const ACCOUNT_COUNT = 2
const STARTING_GOLD = 30_000
const STARTING_DIAMONDS = 30
// Every rank, so an upgrade of any rarity can be paid (feature 012).
const STARTING_SCROLLS: MaterialCounts = {
  scroll_low: 400,
  scroll_medium: 400,
  scroll_high: 400,
  scroll_highest: 400,
}
// Every hero starts at level 15: 14 passive points each (feature 014: points come from levels).
const STARTING_HERO_LEVEL = 15
const STARTING_HERO_POINTS = STARTING_HERO_LEVEL - 1
const ITEMS_PER_ACCOUNT = 25
const HEROES = ["warrior", "mage", "archer"]
const BASE_IDS = ["dex_sword", "dex_bow", "dex_staff", "dex_vest", "dex_amulet", "dex_ring"]
const RARITIES: Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"]
const NODE_IDS = [
  "vitality",
  "strength",
  "precision",
  "ferocity",
  "fury",
  "deadeye",
  "toughness",
  "iron_skin",
  "endurance",
  "colossus",
  "quickstep",
  "magnetism",
  "tempo",
  "fleet_foot",
]
const SLOTS = ["weapon", "armor", "amulet", "ring"]
// Refusals the actions may legitimately end with; anything else (and any 5xx) is a bug.
const EXPECTED_REFUSALS = new Set<ApiErrorCode>([
  "ITEM_NOT_FOUND",
  "MAX_LEVEL",
  "NOT_ENOUGH_GOLD",
  "NOT_ENOUGH_DIAMONDS",
  "NOT_ENOUGH_SCROLLS",
  "NOT_ENOUGH_POINTS",
  "NODE_LOCKED",
  "NODE_MAXED",
  "NODE_FORK_LOCKED",
  "STAGE_LOCKED",
  "INVALID_ACTION",
  // Feature 031: class-locked equipment. Random bases on random heroes meet the lock.
  "ITEM_WRONG_CLASS",
  // Feature 042 (FR-001, research R3): Hard on a selected stage not won on Normal (stage 2 here).
  "HARD_LOCKED",
])

// The per-account limits are lifted for this spec only, through the injected AccountLimits
// provider. The production table is untouched.
const lifted = (limit: AccountRateLimitOptions): AccountRateLimitOptions => ({
  ...limit,
  limit: 1_000_000,
})
const HIGH_LIMITS: AccountLimits = {
  playerActions: lifted(ACCOUNT_RATE_LIMITS.playerActions),
  playerState: lifted(ACCOUNT_RATE_LIMITS.playerState),
  runStart: lifted(ACCOUNT_RATE_LIMITS.runStart),
  runClaims: lifted(ACCOUNT_RATE_LIMITS.runClaims),
  runPing: lifted(ACCOUNT_RATE_LIMITS.runPing),
  runEnd: lifted(ACCOUNT_RATE_LIMITS.runEnd),
  runAbandon: lifted(ACCOUNT_RATE_LIMITS.runAbandon),
  runResume: lifted(ACCOUNT_RATE_LIMITS.runResume),
  // feature 024 admin limits
  adminStatus: lifted(ACCOUNT_RATE_LIMITS.adminStatus),
  adminFind: lifted(ACCOUNT_RATE_LIMITS.adminFind),
  adminChange: lifted(ACCOUNT_RATE_LIMITS.adminChange),
  adminHistory: lifted(ACCOUNT_RATE_LIMITS.adminHistory),
}

// The wire shape of an action, with the free-text fields typed as strings so a test can send
// values the game data does not know (the server answers those with INVALID_ACTION).
interface RandomAction {
  type:
    | "equip"
    | "unequip"
    | "selectHero"
    | "selectStage"
    | "selectDifficulty"
    | "rankUpSkillNode"
    | "upgradeItem"
    | "dismantleItem"
  itemId?: string
  heroId?: string
  slot?: string
  stageId?: string
  difficulty?: string
  nodeId?: string
}

interface PlannedRequest {
  session: PgSession
  requestId: string
  action: RandomAction
  /** The second (or later) sending of an earlier request. */
  isRepeat: boolean
}

interface Outcome {
  planned: PlannedRequest
  status: number
  body: { code?: ApiErrorCode; result?: ActionResultDto }
}

// Upgrades, dismantles and skill-node rank-ups write a ledger row; the other actions do not.
const writesLedger = (outcome: Outcome): boolean =>
  ["upgradeItem", "dismantleItem", "rankUpSkillNode"].includes(outcome.planned.action.type)

describe("randomized player actions on a real Postgres (SC-002)", () => {
  let container: StartedPostgreSqlContainer
  let pgApp: PgApp

  beforeAll(async () => {
    container = await startPostgres()
    pgApp = await createPgApp(container, { accountLimits: HIGH_LIMITS })
  })

  afterAll(async () => {
    await pgApp?.close()
    await container?.stop()
  })

  it("keeps balances, the ledger and the items consistent", async () => {
    const random = createRng(SEED).next
    const pick = <T>(choices: readonly T[]): T => choices[Math.floor(random() * choices.length)]

    // ── Setup: accounts with items, diamonds and heroes at a level with passive points ────────────────────────────────
    const accounts: { session: PgSession; initialItemIds: string[] }[] = []
    for (let index = 0; index < ACCOUNT_COUNT; index++) {
      const session = await pgApp.createSession("guest")
      const initialItemIds = await grantForTest(pgApp.db, session.accountId, {
        gold: STARTING_GOLD,
        diamonds: STARTING_DIAMONDS,
        materials: STARTING_SCROLLS,
        items: Array.from({ length: ITEMS_PER_ACCOUNT }, () => ({
          baseId: pick(BASE_IDS),
          rarity: pick(RARITIES),
          level: Math.floor(random() * 10),
        })),
      })
      await pgApp.db
        .update(playerStates)
        .set({
          unlockedStages: [toStageId("stage_1"), toStageId("stage_2")],
          // Feature 042: stage 1 is won on Normal and stage 2 is not, so a random Hard selection
          // meets both the accepted and the refused path, and selectStage both keeps and drops Hard.
          normalWonStages: [toStageId("stage_1")],
          heroProgression: Object.fromEntries(
            HEROES.map((heroId) => [heroId, { xp: xpForLevel(STARTING_HERO_LEVEL) }])
          ),
        })
        .where(eq(playerStates.accountId, session.accountId))
      accounts.push({ session, initialItemIds })
    }

    // ── Plan: 1,000 mixed actions, some of them sent again with the same request id ────────────
    const randomAction = (initialItemIds: readonly string[]): RandomAction => {
      const roll = random()
      // Now and then an id that no account owns.
      const someItem = (): string => (random() < 0.03 ? randomUUID() : pick(initialItemIds))
      if (roll < 0.25) return { type: "equip", itemId: someItem(), heroId: pick(HEROES) }
      if (roll < 0.34) return { type: "unequip", heroId: pick(HEROES), slot: pick(SLOTS) }
      if (roll < 0.4) return { type: "selectHero", heroId: pick([...HEROES, "unknown_hero"]) }
      if (roll < 0.45) {
        return { type: "selectStage", stageId: pick(["stage_1", "stage_2", "stage_3", "stage_99"]) }
      }
      if (roll < 0.49) {
        return { type: "selectDifficulty", difficulty: pick(["normal", "hard", "nightmare"]) }
      }
      if (roll < 0.6) {
        return {
          type: "rankUpSkillNode",
          heroId: pick(HEROES),
          nodeId: pick([...NODE_IDS, "nope"]),
        }
      }
      if (roll < 0.965) return { type: "upgradeItem", itemId: someItem() }
      return { type: "dismantleItem", itemId: someItem() }
    }

    const plan: PlannedRequest[] = []
    for (let index = 0; index < ACTION_COUNT; index++) {
      if (plan.length > 0 && random() < REPEAT_SHARE) {
        const earlier = plan[Math.floor(random() * plan.length)]
        plan.push({ ...earlier, isRepeat: true })
        continue
      }
      const { session, initialItemIds } = pick(accounts)
      plan.push({
        session,
        requestId: randomUUID(),
        action: randomAction(initialItemIds),
        isRepeat: false,
      })
    }
    expect(plan).toHaveLength(ACTION_COUNT)

    // ── Run: 8 requests at a time ──────────────────────────────────────────────────────────────
    const outcomes: Outcome[] = []
    let nextIndex = 0
    const worker = async (): Promise<void> => {
      for (;;) {
        const index = nextIndex++
        if (index >= plan.length) return
        const planned = plan[index]
        const response = await pgApp.http
          .post("/player/actions")
          .set("Authorization", `Bearer ${planned.session.accessToken}`)
          // Many addresses, so the per-IP backstop (1,200 per minute) is never the limit under test.
          .set("X-Forwarded-For", `10.7.${index % 250}.1`)
          .send({ requestId: planned.requestId, action: planned.action })
        outcomes.push({ planned, status: response.status, body: response.body as Outcome["body"] })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, worker))
    expect(outcomes).toHaveLength(ACTION_COUNT)

    // ── Every answer is a success or an expected refusal, never an error ───────────────────────
    const unexpected = outcomes.filter(
      (outcome) =>
        outcome.status !== 200 &&
        !(
          (outcome.status === 400 || outcome.status === 409) &&
          outcome.body.code !== undefined &&
          EXPECTED_REFUSALS.has(outcome.body.code)
        )
    )
    expect(
      unexpected.map((outcome) => ({ status: outcome.status, body: outcome.body })),
      "requests ended with an unexpected status"
    ).toEqual([])
    const succeeded = outcomes.filter((outcome) => outcome.status === 200)
    expect(succeeded.length).toBeGreaterThan(ACTION_COUNT / 4)
    // The mix really reached the interesting paths.
    const resultKinds = new Set(succeeded.map((outcome) => outcome.body.result?.kind))
    expect(resultKinds).toEqual(new Set(["ok", "upgrade", "dismantle"]))
    expect(outcomes.some((outcome) => outcome.body.code === "NOT_ENOUGH_DIAMONDS")).toBe(true)

    // ── A repeated request id gets the same stored result, and runs once ───────────────────────
    const successesByRequest = new Map<string, Outcome[]>()
    for (const outcome of succeeded) {
      const key = `${outcome.planned.session.accountId}:${outcome.planned.requestId}`
      successesByRequest.set(key, [...(successesByRequest.get(key) ?? []), outcome])
    }
    for (const [key, copies] of successesByRequest) {
      for (const copy of copies) {
        expect(copy.body.result, `request ${key}`).toEqual(copies[0].body.result)
      }
    }
    expect([...successesByRequest.values()].some((copies) => copies.length > 1)).toBe(true)

    for (const { session } of accounts) {
      const rows = await pgApp.db
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.accountId, session.accountId))
      const rowsByRequest = new Map<string, number>()
      for (const row of rows) {
        if (row.requestId)
          rowsByRequest.set(row.requestId, (rowsByRequest.get(row.requestId) ?? 0) + 1)
      }
      for (const [requestId, count] of rowsByRequest) {
        expect(count, `ledger rows of request ${requestId}`).toBe(1)
      }
      // Each distinct successful request that spends or pays has exactly one ledger row.
      const ledgerRequests = [...successesByRequest.values()]
        .filter((copies) => copies[0].planned.session.accountId === session.accountId)
        .filter((copies) => writesLedger(copies[0]))
        .map((copies) => copies[0].planned.requestId)
      expect([...rowsByRequest.keys()].sort()).toEqual(ledgerRequests.sort())

      // The recorded rolls agree with the step's chance (roll < chance is a success).
      for (const row of rows.filter((entry) => entry.reason === "upgrade")) {
        const details = row.details as { fromLevel: number; successRoll: number; dropRoll: number }
        const chance = getUpgradeStep(details.fromLevel)?.successChance ?? 0
        expect(details.successRoll).toBeGreaterThanOrEqual(0)
        expect(details.successRoll).toBeLessThan(1)
        expect(details.dropRoll).toBeGreaterThanOrEqual(0)
        expect(details.dropRoll).toBeLessThan(1)
        expect(
          row.itemChange === "upgraded",
          `roll ${details.successRoll} at level ${details.fromLevel}`
        ).toBe(details.successRoll < chance)
      }
    }

    // ── The final state of each account ────────────────────────────────────────────────────────
    for (const { session, initialItemIds } of accounts) {
      await assertLedgerBalanced(pgApp.db, session.accountId)

      const mine = [...successesByRequest.values()]
        .map((copies) => copies[0])
        .filter((outcome) => outcome.planned.session.accountId === session.accountId)
      const results = mine.map((outcome) => outcome.body.result)
      const dismantled = mine
        .filter((outcome) => outcome.planned.action.type === "dismantleItem")
        .map((outcome) => outcome.planned.action.itemId ?? "")
      expect(new Set(dismantled).size, "an item was dismantled twice").toBe(dismantled.length)

      const [state] = await pgApp.db
        .select()
        .from(playerStates)
        .where(eq(playerStates.accountId, session.accountId))
      expect(state.gold).toBeGreaterThanOrEqual(0)
      expect(state.diamonds).toBeGreaterThanOrEqual(0)
      // Feature 042: a Hard selection stays only on a stage won on Normal.
      if (state.selectedDifficulty === "hard") {
        expect(state.normalWonStages).toContain(state.selectedStageId)
      }
      const materials = await materialsOf(pgApp.db, session.accountId)
      for (const count of Object.values(materials)) expect(count).toBeGreaterThanOrEqual(0)

      // Balances explained by the answers the player got, independently of the ledger.
      let expectedGold = STARTING_GOLD
      let expectedDiamonds = STARTING_DIAMONDS
      const expectedScrolls: MaterialCounts = { ...STARTING_SCROLLS }
      for (const result of results) {
        if (result?.kind === "upgrade") {
          expectedGold -= result.spent.gold
          expectedDiamonds -= result.spent.diamonds
          expectedScrolls[result.spent.scrollMaterial] =
            (expectedScrolls[result.spent.scrollMaterial] ?? 0) - result.spent.scrolls
        }
        if (result?.kind === "dismantle") {
          expectedGold += result.refund.gold
          expectedDiamonds += result.refund.diamonds
          // FR-019a (feature 011) removed the dismantle scroll chance: a dismantle gives no scroll.
        }
      }
      expect(state.gold).toBe(expectedGold)
      expect(state.diamonds).toBe(expectedDiamonds)
      for (const material of MATERIAL_IDS) {
        expect(materials[material] ?? 0, material).toBe(expectedScrolls[material] ?? 0)
      }

      // Points are derived (level - 1 - ranks): never negative, and every rank was paid for.
      for (const heroId of HEROES) {
        const ranks = state.skillTree[heroId] ?? {}
        const spentRanks = Object.values(ranks).reduce((total, rank) => total + rank, 0)
        expect(spentRanks, `${heroId} spent more ranks than it has points`).toBeLessThanOrEqual(
          STARTING_HERO_POINTS
        )
        expect(availablePassivePoints(STARTING_HERO_LEVEL, ranks)).toBe(
          STARTING_HERO_POINTS - spentRanks
        )
        for (const [nodeId, rank] of Object.entries(ranks)) {
          expect(rank, `${heroId} ${nodeId}`).toBeLessThanOrEqual(
            getPassiveNode(nodeId)?.maxRank ?? 0
          )
        }
      }

      // No item is duplicated, lost or invented: what is left is what was not dismantled.
      const left = await pgApp.db.select().from(items).where(eq(items.accountId, session.accountId))
      expect(left.map((row) => row.id).sort()).toEqual(
        initialItemIds.filter((itemId) => !dismantled.includes(itemId)).sort()
      )
      const wornSlots = left
        .filter((row) => row.equippedHeroId !== null)
        .map((row) => `${row.equippedHeroId}:${row.slot}`)
      expect(new Set(wornSlots).size, "a hero wears two items in one slot").toBe(wornSlots.length)
    }
  })
})
