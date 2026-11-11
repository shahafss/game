/**
 * Run loot — whole-run ledger and reload-safe grants (feature 005).
 * Items are spawned with known ids (never count items: natural enemy drops can be collected
 * while a spec runs) and matched by `id` in the run's own ledger and lists. The player's state
 * lives on the server (feature 007): an item spawned with an explicit item is a debug drop, which
 * the server grants as a new item with its own id (`POST /dev/runs/:id/claim-debug-item`, not
 * idempotent), so the server side is matched by base and rarity. A drop spawned without an item
 * and a chest are claimed normally (`POST /runs/:id/claims`) and granted by the server from the
 * run's seed. Exactness comes from counting requests: `spyOnClaims` records every claim request
 * and response, so "granted once" means one request and the server holding what the responses
 * said, independent of natural drops.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "../support/bridge"
import { buildGearItem, buildSeedRunSnapshot, readActiveRunRecord } from "../support/storage"
import type { DevClaimDebugItemRequest, RunClaim, RunClaimResponse } from "../../src/types/api"
import type { ItemId } from "../../src/types/ids"
import type { Item } from "../../src/types/item"
import { seedResumableRun, waitForPlayerState } from "../support/server"

const RUN_ENDED_TIMEOUT_MS = 10000
const CHEST_POSITION_TOLERANCE_PX = 1
const HEARTBEAT_WAIT_MS = 10000
const HERO_POSITION_TOLERANCE_PX = 5
// Outside the 80 px pickup radius, so the chest stays closed while the spec runs.
const FAR_CHEST_OFFSET_PX = 250

const CLAIM_WAIT_MS = 15000
// Feature 026 (reason: "chests hold 1-3 gear pieces"): a chest holds 1 to 3 drops and the first is
// always gear (FR-006, FR-007), so a boss chest has at least 1 and at most 3 gear pieces. The
// developer chest is rolled like any boss chest of its index (FR-015; no test-only switch).
const MIN_CHEST_ITEMS = 1
const MAX_CHEST_ITEMS = 3

interface ItemKind {
  baseId: string
  rarity: string
}

const isSameKind = (first: ItemKind, second: ItemKind): boolean =>
  first.baseId === second.baseId && first.rarity === second.rarity

/** How many items of this base and rarity an inventory holds. */
const countKind = (inventory: ReadonlyArray<ItemKind>, item: ItemKind): number =>
  inventory.filter((owned) => isSameKind(owned, item)).length

interface ClaimRecord {
  request: RunClaim
  response: RunClaimResponse
}

/** Every claim request the app sent to the server since the spy was set up. */
interface ClaimSpy {
  /** Bodies of `claim-debug-item` requests (a resend would create a second item). */
  debugRequests: DevClaimDebugItemRequest[]
  /** Normal claims that got a response. */
  claims: ClaimRecord[]
}

/** Records (without stubbing) the debug-item and normal claim requests. Call before the run starts. */
const spyOnClaims = (): ClaimSpy => {
  const spy: ClaimSpy = { debugRequests: [], claims: [] }
  cy.intercept("POST", "**/dev/runs/*/claim-debug-item", (request) => {
    spy.debugRequests.push(request.body as DevClaimDebugItemRequest)
  })
  cy.intercept("POST", "**/runs/*/claims", (request) => {
    const claimRequest = request.body as RunClaim
    request.continue((response) => {
      const body = response.body as Partial<RunClaimResponse> | undefined
      if (body !== undefined && Array.isArray(body.items)) {
        spy.claims.push({ request: claimRequest, response: body as RunClaimResponse })
      }
    })
  })
  return spy
}

/** Every item the server granted through claims: a repeated claim answers with the same ids, kept once. */
const claimedItems = (spy: ClaimSpy): Item[] => {
  const byId = new Map<string, Item>()
  spy.claims.forEach((claim) => claim.response.items.forEach((item) => byId.set(item.id, item)))
  return [...byId.values()]
}

const chestClaims = (spy: ClaimSpy): ClaimRecord[] =>
  spy.claims.filter((claim) => claim.request.kind === "chest")

/** What the server must hold of this base and rarity: the baseline, one per debug request, plus claimed items. */
const expectedServerCount = (
  spy: ClaimSpy,
  baselineInventory: ReadonlyArray<ItemKind>,
  item: ItemKind
): number =>
  countKind(baselineInventory, item) +
  spy.debugRequests.filter((request) => isSameKind(request, item)).length +
  countKind(claimedItems(spy), item)

/** The player's gold and inventory when a test begins; read it with `readBaseline`. */
interface Baseline {
  gold: number
  inventory: ReadonlyArray<Item>
}

const readBaseline = (): Baseline => {
  const baseline: Baseline = { gold: 0, inventory: [] }
  cy.playerState().then((state) => {
    baseline.gold = state.gold
    baseline.inventory = state.inventory
  })
  return baseline
}

/** Waits until the spy saw this many debug-item requests, then checks it is exactly that many. */
const waitForDebugRequests = (spy: ClaimSpy, count: number): void => {
  cy.wrap(spy, { timeout: CLAIM_WAIT_MS }).should((recorded) => {
    expect(recorded.debugRequests, "claim-debug-item requests").to.have.length(count)
  })
}

/** Waits for the chests' claims; yields nothing, read them with `chestClaims`. */
const waitForChestClaims = (spy: ClaimSpy, count: number): void => {
  cy.wrap(spy, { timeout: CLAIM_WAIT_MS }).should((recorded) => {
    expect(chestClaims(recorded), "answered chest claims").to.have.length(count)
  })
}

describe("Run loot — ledger and reload-safe grants", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("keeps the whole-run loot across a reload and reports it in the run result", () => {
    const claimSpy = spyOnClaims()
    const baseline = readBaseline()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run

    // A gear drop at the hero is collected at once (inside the collect radius); wait for the
    // server to grant it (a debug item: matched by base and rarity).
    const ledgerItem = buildGearItem("e2e-ledger")
    cy.spawnLoot("gear", 0, 0, ledgerItem)
    waitForDebugRequests(claimSpy, 1)
    cy.then(() => {
      expect(claimSpy.debugRequests[0], "the debug item that was sent").to.deep.equal({
        baseId: ledgerItem.baseId,
        rarity: ledgerItem.rarity,
      })
    })
    waitForPlayerState(
      (state) =>
        countKind(state.inventory, ledgerItem) ===
        expectedServerCount(claimSpy, baseline.inventory, ledgerItem),
      "the ledger item in the server inventory"
    )

    // Only chests grant gold mid-run (kill gold is applied at run end), so a rise is the chest's.
    // The chest claim grants the whole chest on opening: its gold and all of its spilled items.
    const before = { gold: 0 }
    const gold = { chest: 0 }
    cy.playerState().then((state) => {
      before.gold = state.gold
    })
    cy.spawnLoot("chest", 0, 0)
    waitForChestClaims(claimSpy, 1)
    cy.then(() => {
      const [chestClaim] = chestClaims(claimSpy)
      gold.chest = chestClaim.response.gold
      expect(chestClaim.response.repeat, "the chest claim is the first of its kind").to.equal(false)
      expect(chestClaim.response.items.length, "items the chest claim granted").to.be.within(
        MIN_CHEST_ITEMS,
        MAX_CHEST_ITEMS
      )
      expect(gold.chest, "gold the chest claim granted").to.be.greaterThan(0)
      waitForPlayerState(
        (state) =>
          state.gold === before.gold + chestClaim.response.gold &&
          chestClaim.response.items.every((granted) =>
            state.inventory.some((owned) => owned.id === granted.id)
          ),
        "the chest's gold and all of its items on the server"
      )
    })

    // The ledger is part of the stored run.
    cy.waitForHeartbeat()
    cy.window().should((win) => {
      const collected = readActiveRunRecord(win)?.snapshot?.collectedLoot
      expect(collected, "stored collectedLoot").to.not.equal(undefined)
      const itemIds = (collected?.items ?? []).map((item) => item.id as string)
      expect(itemIds, "stored collectedLoot item ids").to.include("e2e-ledger")
      expect(collected?.gold ?? 0, "stored collectedLoot gold").to.be.at.least(gold.chest)
    })

    cy.reloadAndResume()
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
    cy.answerLevelUpIfOpen()

    // Surrender after the reload: the result carries the whole run, including pre-reload loot.
    cy.get('[data-testid="hud-pause"]').click()
    let ended: Promise<BridgeEventMap["run:ended"]>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.get('[data-testid="pause-surrender"]').click()
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
        timeout: RUN_ENDED_TIMEOUT_MS,
      })
    ).then((payload) => {
      const rewardIds = payload.rewards.items.map((item) => item.id as string)
      expect(rewardIds, "run:ended reward item ids").to.include("e2e-ledger")
      expect(payload.rewards.currency.gold, "run:ended reward gold").to.be.at.least(gold.chest)
    })

    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")

    // The server ended the run and keeps what it granted.
    waitForPlayerState(
      (state) =>
        state.activeRunRef === null &&
        countKind(state.inventory, ledgerItem) ===
          expectedServerCount(claimSpy, baseline.inventory, ledgerItem),
      "no active run and exactly the granted ledger items"
    )
    // Nothing was sent twice, not even on the resume.
    cy.then(() => {
      expect(claimSpy.debugRequests, "claim-debug-item requests in the whole test").to.have.length(
        1
      )
      expect(chestClaims(claimSpy), "chest claims in the whole test").to.have.length(1)
    })

    // A new run starts with an empty ledger.
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
    cy.get("@startSnapshot").then((snapshotRaw) => {
      const snapshot = snapshotRaw as unknown as { collectedLoot?: unknown } | null
      // Feature 012 (T016): the ledger counts scrolls and stones by material id, empty at the start.
      expect(snapshot?.collectedLoot, "new run's collectedLoot").to.deep.equal({
        items: [],
        gold: 0,
        diamonds: 0,
        materials: {},
      })
    })
  })
})

describe("Run loot — chest persistence", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("keeps an unopened chest across a reload at the same position", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run

    cy.spawnLoot("chest", FAR_CHEST_OFFSET_PX, 0)
    cy.waitForHeartbeat()

    const savedChest = { x: 0, y: 0 }
    cy.window().should((win) => {
      const storedChests = (readActiveRunRecord(win)?.snapshot?.loot ?? []).filter(
        (entry) => entry.type === "chest"
      )
      expect(storedChests, "stored chest entries").to.have.length(1)
      savedChest.x = storedChests[0].x
      savedChest.y = storedChests[0].y
    })

    cy.reloadAndResume()
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
    cy.get("@startSnapshot").then((snapshotRaw) => {
      const snapshot = snapshotRaw as unknown as {
        loot: ReadonlyArray<{ type: string; x: number; y: number }>
      }
      const resumedChests = snapshot.loot.filter((entry) => entry.type === "chest")
      expect(resumedChests, "chests in the resumed heartbeat").to.have.length(1)
      expect(resumedChests[0].x).to.be.closeTo(savedChest.x, CHEST_POSITION_TOLERANCE_PX)
      expect(resumedChests[0].y).to.be.closeTo(savedChest.y, CHEST_POSITION_TOLERANCE_PX)
    })
  })

  it("resumes a run saved before the run ledger existed (SC-005)", () => {
    const preLedgerRun = buildSeedRunSnapshot()
    expect(preLedgerRun.collectedLoot, "seeded run has no ledger").to.equal(undefined)
    seedResumableRun(preLedgerRun)
    cy.visit("/")
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.get('[data-testid="game-canvas"]').should("be.visible")
    cy.waitForHeartbeat()
  })
})

describe("Run loot — hero position", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("puts the hero back at the saved position on resume", () => {
    const savedRun = buildSeedRunSnapshot({ heroPosition: { x: 400, y: 300 } })
    seedResumableRun(savedRun)
    cy.visit("/")
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")

    // Captured before the click; beginRun() emits this heartbeat before run:started.
    const first: { heroPosition: { x: number; y: number } | null } = { heroPosition: null }
    cy.window().then((win) => {
      const stop = getBridge(win).on("run:heartbeat", ({ snapshot }) => {
        if (first.heroPosition === null) first.heroPosition = snapshot.heroPosition
        stop()
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.get('[data-testid="game-canvas"]').should("be.visible")

    // The canvas shows as soon as the button is clicked, but beginRun() runs on a later Phaser
    // frame: retry until the first heartbeat arrived.
    cy.wrap(first, { timeout: HEARTBEAT_WAIT_MS })
      .its("heroPosition")
      .should("not.equal", null)
      .then((heroPosition) => {
        const position = heroPosition as unknown as { x: number; y: number }
        expect(position.x, "first heartbeat x").to.be.closeTo(400, HERO_POSITION_TOLERANCE_PX)
        expect(position.y, "first heartbeat y").to.be.closeTo(300, HERO_POSITION_TOLERANCE_PX)
      })

    // The hero must not snap back to the origin afterwards.
    cy.waitForHeartbeat()
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      expect(snapshot.heroPosition.x, "later heartbeat x").to.be.closeTo(
        400,
        HERO_POSITION_TOLERANCE_PX
      )
      expect(snapshot.heroPosition.y, "later heartbeat y").to.be.closeTo(
        300,
        HERO_POSITION_TOLERANCE_PX
      )
    })
  })
})

describe("Run loot — camera on resume", () => {
  const CAMERA_TOLERANCE_PX = 5

  interface CameraProbe {
    midPoint: { x: number; y: number }
  }
  interface SceneManagerProbe {
    game: { scene: { getScene: (key: string) => { cameras: { main: CameraProbe } } } }
  }

  beforeEach(() => {
    cy.newGuestSession()
  })

  it("starts the camera on the restored hero instead of the map centre", () => {
    const savedRun = buildSeedRunSnapshot({ heroPosition: { x: 400, y: 300 } })
    seedResumableRun(savedRun)
    cy.visit("/")
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")

    // Read the camera inside the first heartbeat: beginRun() emits it right after placing the
    // hero, before any camera-follow frame could have moved the camera. The dev-exposed bridge
    // already holds the Phaser game, so no new production hook is needed.
    const firstSeen: { camera: { x: number; y: number } | null } = { camera: null }
    cy.window().then((win) => {
      const bridge = getBridge(win)
      const stop = bridge.on("run:heartbeat", () => {
        if (firstSeen.camera === null) {
          const game = (win as unknown as { __bridge__: SceneManagerProbe }).__bridge__.game
          const { midPoint } = game.scene.getScene("RunScene").cameras.main
          firstSeen.camera = { x: midPoint.x, y: midPoint.y }
        }
        stop()
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()

    cy.wrap(firstSeen, { timeout: HEARTBEAT_WAIT_MS })
      .its("camera")
      .should("not.equal", null)
      .then((camera) => {
        const midPoint = camera as unknown as { x: number; y: number }
        expect(midPoint.x, "camera centre x at first heartbeat").to.be.closeTo(
          400,
          CAMERA_TOLERANCE_PX
        )
        expect(midPoint.y, "camera centre y at first heartbeat").to.be.closeTo(
          300,
          CAMERA_TOLERANCE_PX
        )
      })
  })
})

describe("Run loot — pickup magnet", () => {
  const MAGNET_WAIT_MS = 2000
  const PICKUP_RADIUS_PX = 80
  const NEAR_OFFSET_PX = 60
  const FAR_OFFSET_PX = 200
  // feature 026 (reason: "chests hold 1-3 gear pieces"): every gear piece of the developer chest
  // spills (FR-007), 1 to 3 of them
  const MIN_SPILLED_ITEMS = 1
  const MAX_SPILLED_ITEMS = 3
  const SPILL_POSITION_TOLERANCE_PX = 1

  type LootCollectedPayload = BridgeEventMap["run:loot-collected"]

  /** Records every `run:loot-collected` from now on. Register before the action that causes it. */
  const recordLootEvents = (): LootCollectedPayload[] => {
    const recorded: LootCollectedPayload[] = []
    cy.window().then((win) => {
      getBridge(win).on("run:loot-collected", (payload) => recorded.push(payload))
    })
    return recorded
  }

  const collectedIds = (events: LootCollectedPayload[]): string[] =>
    events.flatMap((event) => event.items.map((item) => item.id as string))

  const gearIdsIn = (snapshot: MidRunSnapshot): string[] =>
    snapshot.loot.flatMap((entry) => (entry.type === "gear" ? [entry.item.id as string] : []))

  let claimSpy: ClaimSpy

  beforeEach(() => {
    cy.newGuestSession()
    claimSpy = spyOnClaims()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
  })

  it("pulls gear inside the pickup radius to the hero and stores it", () => {
    const near = buildGearItem("e2e-near")
    const baseline = readBaseline()
    const events = recordLootEvents()

    cy.spawnLoot("gear", NEAR_OFFSET_PX, 0, near)

    cy.wrap(events, { timeout: MAGNET_WAIT_MS }).should((recorded) => {
      expect(collectedIds(recorded), "collected item ids").to.include("e2e-near")
    })
    // The server grants the debug item (a new item with its own id: matched by base and rarity).
    waitForDebugRequests(claimSpy, 1)
    waitForPlayerState(
      (state) =>
        countKind(state.inventory, near) ===
        expectedServerCount(claimSpy, baseline.inventory, near),
      "the near item in the server inventory"
    )
  })

  it("leaves gear outside the pickup radius on the ground", () => {
    const far = buildGearItem("e2e-far")
    const events = recordLootEvents()

    cy.spawnLoot("gear", FAR_OFFSET_PX, 0, far)
    cy.wait(MAGNET_WAIT_MS)

    cy.then(() => {
      expect(collectedIds(events), "collected item ids").to.not.include("e2e-far")
    })
    cy.waitForHeartbeat()
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      expect(gearIdsIn(snapshot), "gear in the next heartbeat").to.include("e2e-far")
    })
  })

  it("opens a chest in range in place and spills 2-3 items around it", () => {
    // Baseline before the chest exists: tells spilled drops apart from earlier ones.
    cy.waitForHeartbeat()
    const baseline: { gearIds: string[]; chestX: number; chestY: number } = {
      gearIds: [],
      chestX: 0,
      chestY: 0,
    }
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      baseline.gearIds = gearIdsIn(snapshot)
      baseline.chestX = snapshot.heroPosition.x + NEAR_OFFSET_PX
      baseline.chestY = snapshot.heroPosition.y
    })
    const events = recordLootEvents()
    const before = readBaseline()

    cy.spawnLoot("chest", NEAR_OFFSET_PX, 0)
    waitForChestClaims(claimSpy, 1)

    cy.wrap(events, { timeout: MAGNET_WAIT_MS }).should((recorded) => {
      expect(
        recorded.some((event) => event.gold > 0),
        "a chest run:loot-collected"
      ).to.equal(true)
    })
    cy.then(() => {
      const chestEvent = events.find((event) => event.gold > 0)
      if (chestEvent === undefined) throw new Error("chest event missing")
      const chestEntries = chestEvent.snapshot.loot.filter((entry) => entry.type === "chest")
      expect(chestEntries, "chest entries in the chest's snapshot").to.have.length(0)

      const spilledGear = chestEvent.snapshot.loot.flatMap((entry) =>
        entry.type === "gear" && !baseline.gearIds.includes(entry.item.id as string) ? [entry] : []
      )
      const spilledCount = spilledGear.length + chestEvent.items.length
      expect(spilledCount, "spilled items").to.be.within(MIN_SPILLED_ITEMS, MAX_SPILLED_ITEMS)
      spilledGear.forEach((entry) => {
        const distance = Math.hypot(entry.x - baseline.chestX, entry.y - baseline.chestY)
        expect(distance, `distance of ${entry.item.id} from the chest`).to.be.at.most(
          PICKUP_RADIUS_PX + SPILL_POSITION_TOLERANCE_PX
        )
      })

      // The server granted the whole chest when it opened: its gold and every spilled item (the
      // spill is visual only and is pulled to the hero without a claim of its own). Only chests
      // grant gold mid-run, so the gold is exact.
      const [chestClaim] = chestClaims(claimSpy)
      expect(chestClaims(claimSpy), "chest claims").to.have.length(1)
      expect(chestClaim.response.repeat, "the chest claim is the first of its kind").to.equal(false)
      expect(chestClaim.response.items.length, "items the chest claim granted").to.equal(
        spilledCount
      )
      waitForPlayerState(
        (state) =>
          state.gold === before.gold + chestEvent.gold &&
          chestClaim.response.items.every((granted) =>
            state.inventory.some((owned) => owned.id === granted.id)
          ),
        "the chest's gold and its spilled items on the server"
      )
    })
  })
})

describe("Run loot — victory auto-collect", () => {
  // FR-010b is 3 s of play time; the margin is for headless CI.
  const VICTORY_MAX_WALL_CLOCK_MS = 3500
  const FAR_GEAR_DX = 400
  const FAR_GEAR_DY = 300
  const FAR_CHEST_DX = -400

  type LootCollectedPayload = BridgeEventMap["run:loot-collected"]

  interface VictoryObservation {
    startedAt: number | null
    endedAt: number | null
    ended: BridgeEventMap["run:ended"] | null
    lootEvents: LootCollectedPayload[]
    levelUpOffersSinceVictory: number
    pausedSinceVictory: number
  }

  let claimSpy: ClaimSpy
  let baseline: Baseline

  beforeEach(() => {
    cy.newGuestSession()
    claimSpy = spyOnClaims()
    baseline = readBaseline()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
  })

  it("opens every chest and pulls every drop, then ends within 3 s with the whole haul", () => {
    const observation: VictoryObservation = {
      startedAt: null,
      endedAt: null,
      ended: null,
      lootEvents: [],
      levelUpOffersSinceVictory: 0,
      pausedSinceVictory: 0,
    }
    cy.window().then((win) => {
      const bridge = getBridge(win)
      bridge.on("cmd:debug-trigger-victory", () => {
        observation.startedAt = Date.now()
      })
      bridge.on("run:loot-collected", (payload) => observation.lootEvents.push(payload))
      bridge.on("run:levelup-offer", () => {
        if (observation.startedAt !== null) observation.levelUpOffersSinceVictory++
      })
      bridge.on("run:paused", () => {
        if (observation.startedAt !== null) observation.pausedSinceVictory++
      })
      bridge.once("run:ended", (payload) => {
        observation.endedAt = Date.now()
        observation.ended = payload
      })
    })

    const victoryItem = buildGearItem("e2e-victory")
    cy.spawnLoot("gear", FAR_GEAR_DX, FAR_GEAR_DY, victoryItem)
    cy.spawnLoot("chest", FAR_CHEST_DX, 0)
    cy.waitForHeartbeat()
    const baselineGearIds: string[] = []
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      snapshot.loot.forEach((entry) => {
        if (entry.type === "gear") baselineGearIds.push(entry.item.id as string)
      })
      expect(baselineGearIds, "gear on the ground before the victory").to.include("e2e-victory")
    })

    cy.triggerVictory()
    // Right after the victory starts, pausing must be ignored.
    cy.window().then((win) => {
      getBridge(win).emit("cmd:pause", {})
    })

    cy.wrap(observation, { timeout: RUN_ENDED_TIMEOUT_MS }).its("ended").should("not.equal", null)
    cy.then(() => {
      const ended = observation.ended
      if (ended === null || observation.startedAt === null || observation.endedAt === null) {
        throw new Error("victory did not complete")
      }
      expect(ended.victory, "run:ended victory flag").to.equal(true)
      expect(
        observation.endedAt - observation.startedAt,
        "wall-clock ms to run:ended"
      ).to.be.at.most(VICTORY_MAX_WALL_CLOCK_MS)

      const chestEvent = observation.lootEvents.find((event) => event.gold > 0)
      if (chestEvent === undefined) throw new Error("the chest never reported its gold")
      const chestItemIds = [
        ...chestEvent.snapshot.loot.flatMap((entry) =>
          entry.type === "gear" && !baselineGearIds.includes(entry.item.id as string)
            ? [entry.item.id as string]
            : []
        ),
        ...chestEvent.items.map((item) => item.id as string),
      ]
      const expectedIds = ["e2e-victory", ...chestItemIds]
      const rewardIds = ended.rewards.items.map((item) => item.id as string)
      expectedIds.forEach((expectedId) => {
        expect(rewardIds, `run:ended reward ids include ${expectedId}`).to.include(expectedId)
      })
      expect(ended.rewards.currency.gold, "reward gold").to.be.at.least(chestEvent.gold)

      // A real pull credits the drop on its own; the 2.5 s cap would credit everything in one batch.
      const victoryItemReports = observation.lootEvents.filter((event) =>
        event.items.some((item) => item.id === "e2e-victory")
      )
      expect(victoryItemReports, "reports containing e2e-victory").to.have.length(1)
      expect(victoryItemReports[0].items, "items in the e2e-victory report").to.have.length(1)

      expect(observation.levelUpOffersSinceVictory, "level-up offers during the collect").to.equal(
        0
      )
      expect(observation.pausedSinceVictory, "run:paused during the collect").to.equal(0)

      // The run is over on the server and holds exactly what was granted: one debug item (one
      // request) and the claims' items, the chest's among them. Natural drops are in the claims.
      expect(claimSpy.debugRequests, "claim-debug-item requests").to.deep.equal([
        { baseId: victoryItem.baseId, rarity: victoryItem.rarity },
      ])
      const [chestClaim] = chestClaims(claimSpy)
      expect(chestClaims(claimSpy), "chest claims").to.have.length(1)
      expect(chestClaim.response.repeat, "the chest claim is the first of its kind").to.equal(false)
      expect(chestClaim.response.items.length, "items the chest claim granted").to.be.within(
        MIN_CHEST_ITEMS,
        MAX_CHEST_ITEMS
      )
      waitForPlayerState(
        (state) =>
          state.activeRunRef === null &&
          state.inventory.length ===
            baseline.inventory.length +
              claimSpy.debugRequests.length +
              claimedItems(claimSpy).length &&
          chestClaim.response.items.every((granted) =>
            state.inventory.some((owned) => owned.id === granted.id)
          ),
        "the run ended with the whole haul on the server"
      )
    })
  })
})

describe("Run loot — lists and whole-run result", () => {
  const COLLECTED_WAIT_MS = 10000
  // Far above the level-50 threshold; the server derives the level from the xp.
  const MAX_LEVEL_HERO_XP = 100000000
  const PAUSE_LIST = '[data-testid="run-items-list"]'
  // Inside the 80 px pickup radius, so the magnet collects it.
  const NEAR_GEAR_DX = 60
  // Outside the pickup radius, so it stays on the ground.
  const GROUND_GEAR_DX = 200

  const itemRow = (itemId: string): string => `[data-item-id="${itemId}"]`
  const DEBUG_ITEM_IDS = ["e2e-a", "e2e-b", "e2e-c"]
  const kindKey = (item: ItemKind): string => `${item.baseId}:${item.rarity}`
  const displayName = (item: Item): string => item.baseId.replace(/_/g, " ")

  let claimSpy: ClaimSpy
  let baseline: Baseline

  /** Registers the listener now; the returned promise resolves on the grant that reports `itemId`. */
  const watchCollected = (win: Window, itemId: string): Promise<void> =>
    new Promise<void>((resolve) => {
      const stop = getBridge(win).on("run:loot-collected", (event) => {
        if (event.items.some((item) => item.id === itemId)) {
          stop()
          resolve()
        }
      })
    })

  /** Spawns a gear drop next to the hero and waits until its pickup was reported. */
  const collectGear = (itemId: string): void => {
    let collected: Promise<void>
    cy.window().then((win) => {
      collected = watchCollected(win, itemId)
    })
    cy.spawnLoot("gear", NEAR_GEAR_DX, 0, buildGearItem(itemId))
    cy.then(() => cy.wrap(collected, { timeout: COLLECTED_WAIT_MS }))
  }

  /** Spawns a drop without an item (claimed normally) next to the hero and waits for its claim. */
  const collectClaimedGear = (): void => {
    let collected: Promise<void>
    cy.window().then((win) => {
      collected = new Promise<void>((resolve) => {
        const stop = getBridge(win).on("run:loot-collected", (event) => {
          if (event.claims.some((claim) => claim.kind === "gear")) {
            stop()
            resolve()
          }
        })
      })
    })
    cy.spawnLoot("gear", NEAR_GEAR_DX, 0)
    cy.then(() => cy.wrap(collected, { timeout: COLLECTED_WAIT_MS }))
  }

  const openPause = (): void => {
    cy.answerLevelUpIfOpen()
    cy.window().then((win) => {
      getBridge(win).emit("cmd:pause", {})
    })
    cy.get(PAUSE_LIST).should("be.visible")
  }

  const resumeFromPause = (): void => {
    cy.get('[data-testid="pause-resume"]').click()
    cy.get('[data-testid="pause-resume"]').should("not.exist")
  }

  const expectListed = (itemIds: string[]): void => {
    itemIds.forEach((itemId) => {
      cy.get(`${PAUSE_LIST} ${itemRow(itemId)}`).should("have.length", 1)
    })
  }

  beforeEach(() => {
    cy.newGuestSession()
    claimSpy = spyOnClaims()
    // A max-level hero keeps the long, paused-and-reloaded run alive.
    // A legendary level-10 plate cuirass (equipped; Plate is the Warrior's armor, feature 031) adds
    // the HP the run needs to outlast the pauses.
    cy.devGrant({
      heroXp: { warrior: MAX_LEVEL_HERO_XP },
      items: [{ baseId: "plate_cuirass", rarity: "legendary", level: 10 }],
    }).then((state) => {
      const cuirass = state.inventory.find((item) => item.rarity === "legendary")
      expect(cuirass, "granted cuirass").to.not.equal(undefined)
      cy.playerAction({ type: "equip", itemId: cuirass?.id as ItemId, heroId: "warrior" })
    })
    baseline = readBaseline()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
  })

  it("lists the collected items on pause and resume, and reports the whole run on surrender", () => {
    collectGear("e2e-a")
    collectGear("e2e-b")
    openPause()
    expectListed(["e2e-a", "e2e-b"])
    resumeFromPause()
    cy.waitForHeartbeat()

    // Reload safety (FR-018, SC-006): reload right after the grant, without waiting for the
    // debounce or a heartbeat; the save-on-hide flush must keep the item (FR-025).
    collectGear("e2e-c")
    // The debug grant is a request of its own; it has left before the page goes away.
    waitForDebugRequests(claimSpy, DEBUG_ITEM_IDS.length)
    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    ;["e2e-a", "e2e-b", "e2e-c"].forEach((itemId) => {
      cy.get(`[data-testid="resume-run-modal"] ${itemRow(itemId)}`).should("have.length", 1)
    })

    cy.reloadAndResume()
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
    cy.get<MidRunSnapshot>("@startSnapshot").then((snapshot) => {
      const groundIds = snapshot.loot.flatMap((entry) =>
        entry.type === "gear" ? [entry.item.id as string] : []
      )
      expect(groundIds, "gear on the ground after the resume").to.not.include("e2e-c")
    })
    cy.answerLevelUpIfOpen()
    cy.waitForHeartbeat()
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      const groundIds = snapshot.loot.flatMap((entry) =>
        entry.type === "gear" ? [entry.item.id as string] : []
      )
      expect(groundIds, "gear on the ground in the next heartbeat").to.not.include("e2e-c")
    })
    openPause()
    expectListed(["e2e-a", "e2e-b", "e2e-c"])

    // A drop claimed normally: the server grants it, so the result screen lists it.
    resumeFromPause()
    cy.answerLevelUpIfOpen()
    collectClaimedGear()

    // FR-009 lock: loot still on the ground when the run ends is not part of the result.
    // The ground item is legendary, so no natural drop can be mistaken for it on the server.
    cy.answerLevelUpIfOpen()
    const groundItem: Item = { ...buildGearItem("e2e-ground"), rarity: "legendary" }
    cy.spawnLoot("gear", GROUND_GEAR_DX, 0, groundItem)
    openPause()
    let ended: Promise<BridgeEventMap["run:ended"]>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.get('[data-testid="pause-surrender"]').click()
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
        timeout: RUN_ENDED_TIMEOUT_MS,
      })
    ).then((payload) => {
      const rewardIds = payload.rewards.items.map((item) => item.id as string)
      ;["e2e-a", "e2e-b", "e2e-c"].forEach((itemId) => {
        expect(rewardIds, `run:ended reward ids include ${itemId}`).to.include(itemId)
      })
      expect(rewardIds, "run:ended reward ids").to.not.include("e2e-ground")
    })

    // The server holds exactly the three debug items (one request each, also after the reload and
    // the resume) and the claimed items; the ground item was never sent, so never granted.
    cy.then(() => {
      expect(claimSpy.debugRequests.map(kindKey).sort(), "claim-debug-item requests").to.deep.equal(
        DEBUG_ITEM_IDS.map((itemId) => kindKey(buildGearItem(itemId))).sort()
      )
      expect(
        claimSpy.debugRequests.some((request) => isSameKind(request, groundItem)),
        "a claim-debug-item request for the ground item"
      ).to.equal(false)
      expect(
        claimedItems(claimSpy).some((item) => isSameKind(item, groundItem)),
        "a normal claim that granted the ground item's kind"
      ).to.equal(false)
    })
    waitForPlayerState(
      (state) =>
        state.activeRunRef === null &&
        DEBUG_ITEM_IDS.every((itemId) => {
          const debugItem = buildGearItem(itemId)
          return (
            countKind(state.inventory, debugItem) ===
            expectedServerCount(claimSpy, baseline.inventory, debugItem)
          )
        }) &&
        countKind(state.inventory, groundItem) === countKind(baseline.inventory, groundItem),
      "no active run, the three debug items once each and no ground item"
    )

    // The result screen shows what the server's claims granted (a debug item is not a run
    // claim, so the claimed drop above stands in for the old name check of e2e-a, e2e-b, e2e-c).
    cy.get('[data-testid="run-result-modal"]').should("be.visible")
    cy.get('[data-testid="run-result-items"]').should(($grid) => {
      const granted = claimedItems(claimSpy)
      expect(granted.length, "items the claims granted").to.be.at.least(1)
      granted.forEach((item) => {
        expect($grid.text(), `result items include ${item.id}`).to.contain(displayName(item))
      })
      expect($grid.children().length, "cards in the result").to.equal(granted.length)
      const legendaryCards = $grid
        .children()
        .filter((_index, card) => card.textContent?.includes("Legendary") === true)
      expect(legendaryCards.length, "legendary cards in the result").to.equal(
        granted.filter((item) => item.rarity === "legendary").length
      )
    })
  })
})

describe("Run loot — result with many items", () => {
  // Enough chests for 16 items (more than 15) (feature 026: a developer chest holds 1-3 gear pieces, so 16 chests give more than 15).
  // The run's chest pool holds 10 chests at once, so they are opened in two rounds of 8.
  const CHEST_ROUND_SIZE = 8
  const CHEST_ROUNDS = 2
  const CHEST_COUNT = CHEST_ROUND_SIZE * CHEST_ROUNDS
  const MANY_ITEMS = 15
  const CHEST_SPACING_PX = 4

  const RESULT_VIEWPORTS = [
    { name: "portrait phone 390x844", width: 390, height: 844 },
    // Short screen: the panel is taller than the room, so only auto-margin centring keeps its top reachable.
    { name: "landscape phone 844x390", width: 844, height: 390 },
  ]

  RESULT_VIEWPORTS.forEach(({ name, width, height }) => {
    it(`keeps the Stage Cleared title and the action button reachable with many items (${name})`, () => {
      cy.newGuestSession()
      const claimSpy = spyOnClaims()
      cy.viewport(width, height)
      cy.visit("/")
      cy.get('[data-testid="home-root"]').should("be.visible")
      cy.startRun({ heroId: "warrior" })
      cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run

      // The result screen shows what the server granted for the run's claims, so the items come
      // from chests (claimed normally): they are opened in two rounds next to the hero.
      cy.answerLevelUpIfOpen()
      for (let round = 1; round <= CHEST_ROUNDS; round++) {
        cy.window().then((win) => {
          for (let chestIndex = 0; chestIndex < CHEST_ROUND_SIZE; chestIndex++) {
            getBridge(win).emit("cmd:debug-spawn-loot", {
              kind: "chest",
              dx: chestIndex * CHEST_SPACING_PX,
              dy: 0,
            })
          }
        })
        // A spawn that a pause swallowed would leave a chest claim missing and fail here, loudly.
        waitForChestClaims(claimSpy, CHEST_ROUND_SIZE * round)
      }
      cy.then(() => {
        const granted = chestClaims(claimSpy).flatMap((claim) => claim.response.items)
        expect(granted.length, "items the chest claims granted").to.be.greaterThan(MANY_ITEMS)
        chestClaims(claimSpy).forEach((claim) => {
          expect(claim.response.repeat, "a chest claim made its grant before").to.equal(false)
        })
        waitForPlayerState(
          (state) => granted.every((item) => state.inventory.some((owned) => owned.id === item.id)),
          "every chest item on the server"
        )
      })

      cy.triggerVictory()

      cy.get('[data-testid="run-result-modal"]').should("be.visible")
      cy.contains("h2", "Stage Cleared")
        .should("be.visible")
        .should(($title) => {
          expect($title[0].getBoundingClientRect().top, "title top").to.be.at.least(0)
        })
      cy.get('[data-testid="run-result-items"]').should(($grid) => {
        expect($grid[0].scrollHeight, "items scroll height").to.be.greaterThan(
          $grid[0].clientHeight
        )
        expect(getComputedStyle($grid[0]).overflowY, "items overflow-y").to.equal("auto")
      })
      cy.get('[data-testid="run-result-return"]').scrollIntoView().should("be.visible")
    })
  })
})

// Feature 012 T019 (US3 AC4): a scroll on the ground is claimed once, its rank comes from the seed,
// and the result lists it under that rank.
describe("Run loot — scroll drop", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("collects a spawned scroll once and lists it by rank in the run result", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run

    cy.spawnLoot("scroll", 0, 0)
    // The rank is the seed's, so wait for exactly one scroll of any rank.
    waitForPlayerState(
      (state) =>
        Object.entries(state.materials).reduce(
          (total, [material, count]) =>
            material.startsWith("scroll_") ? total + (count ?? 0) : total,
          0
        ) === 1,
      "one scroll of some rank"
    )

    cy.get('[data-testid="hud-pause"]').click()
    let ended: Promise<BridgeEventMap["run:ended"]>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    cy.get('[data-testid="pause-surrender"]').click()
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
        timeout: RUN_ENDED_TIMEOUT_MS,
      })
    )

    cy.get('[data-testid^="result-scroll-"]').should("have.length", 1).and("contain.text", "scroll ×1")
    cy.get('[data-testid="run-result-return"]').click()
    cy.get('[data-testid="home-root"]').should("be.visible")
  })
})
