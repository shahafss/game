/**
 * Run loot — whole-run ledger and reload-safe grants (feature 005).
 * Items are spawned with known ids (never count items: natural enemy drops can be collected
 * while a spec runs) and matched by `id` in the run's own ledger and lists. The player's state
 * lives on the server (feature 007): an item spawned with an explicit item is a debug drop, which
 * the server grants as a new item with its own id (`POST /dev/runs/:id/claim-debug-item`, not
 * idempotent), so the server side is matched by base and rarity. A drop spawned without an item
 * and a chest's pieces are claimed normally (`POST /runs/:id/claims`) and granted by the server
 * from the run's seed. Feature 037: opening a chest grants nothing; each piece it spills (gear, a
 * stone or scroll unit, the gold pile, the diamond) is claimed with its `piece` when the hero
 * picks it up, after a 1 s rest on the ground. Exactness comes from counting requests:
 * `spyOnClaims` records every claim request and response, so "granted once" means one request
 * and the server holding what the responses said, independent of natural drops.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { LootSnapshot, MidRunSnapshot } from "../../src/types/save"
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

/** The answered claims of boss chest pieces (a dev chest is a boss chest; feature 037: one per piece). */
const chestClaims = (spy: ClaimSpy): ClaimRecord[] =>
  spy.claims.filter((claim) => claim.request.kind === "chest")

/** `index:piece` of a boss chest piece claim. */
const pieceKey = (claim: RunClaim): string => `${claim.index}:${claim.piece}`

type LootCollectedPayload = BridgeEventMap["run:loot-collected"]

/** Records every `run:loot-collected` from now on. Register before the action that causes it. */
const recordLootEvents = (): LootCollectedPayload[] => {
  const recorded: LootCollectedPayload[] = []
  cy.window().then((win) => {
    getBridge(win).on("run:loot-collected", (payload) => recorded.push(payload))
  })
  return recorded
}

/** The boss chest piece claims the game reported (one per picked piece). */
const reportedPieceClaims = (events: ReadonlyArray<LootCollectedPayload>): RunClaim[] =>
  events.flatMap((event) => event.claims.filter((claim) => claim.kind === "chest"))

/** The reports that carry a boss chest piece claim. */
const pieceEvents = (events: ReadonlyArray<LootCollectedPayload>): LootCollectedPayload[] =>
  events.filter((event) => event.claims.some((claim) => claim.kind === "chest"))

// The hero's base pickup radius (a fresh warrior): a piece farther away is never pulled in while
// the hero stands still (feature 037, research R10).
const PICKUP_RADIUS_PX = 80
// Heartbeats (one every 3 s) to wait for the pieces next to the hero to be pulled in.
const SETTLE_HEARTBEATS = 4

/**
 * True when no chest and no chest piece lies within the pickup radius of the hero: every piece the
 * standing hero can pull in was collected (a piece pushed farther away stays on the ground).
 */
const piecesSettled = (snapshot: MidRunSnapshot): boolean =>
  snapshot.loot.every(
    (entry) =>
      (entry.type !== "chestPiece" && entry.type !== "chest") ||
      Math.hypot(entry.x - snapshot.heroPosition.x, entry.y - snapshot.heroPosition.y) >
        PICKUP_RADIUS_PX
  )

/** Waits (heartbeat by heartbeat, answering level-up offers) until the pieces have settled. */
const waitForChestPiecesSettled = (attemptsLeft = SETTLE_HEARTBEATS): void => {
  cy.answerLevelUpIfOpen()
  cy.waitForHeartbeat()
  cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
    if (piecesSettled(snapshot)) return
    if (attemptsLeft <= 1) throw new Error("chest pieces next to the hero were never picked up")
    waitForChestPiecesSettled(attemptsLeft - 1)
  })
}

/** Waits until the server answered every chest piece claim the game reported, exactly once each. */
const waitForPieceClaimsAnswered = (spy: ClaimSpy, events: ReadonlyArray<LootCollectedPayload>) => {
  cy.wrap(spy, { timeout: CLAIM_WAIT_MS }).should((recorded) => {
    const reported = reportedPieceClaims(events).map(pieceKey).sort()
    expect(reported.length, "chest pieces picked up").to.be.at.least(1)
    expect(chestClaims(recorded).map((claim) => pieceKey(claim.request)).sort()).to.deep.equal(
      reported
    )
  })
}

/** What the game-side drop pool shows of a chest piece (read through the dev bridge's game). */
interface GroundPieceProbe {
  alive: boolean
  state: string
  dropKind: string
  dropIndex: number
  piece: number
  restRemainingMs: number
  landingX: number
  landingY: number
  item: Item | null
}
interface RunSceneDropsProbe {
  game: {
    scene: {
      getScene: (key: string) => { gearDrops: { drops: ReadonlyArray<GroundPieceProbe> } }
    }
  }
}

/** The chest pieces lying on the ground (or flying) right now, read from the running scene. */
const chestPiecesOnGround = (win: Window): GroundPieceProbe[] =>
  (win as unknown as { __bridge__: RunSceneDropsProbe }).__bridge__.game.scene
    .getScene("RunScene")
    .gearDrops.drops.filter(
      (drop) => drop.alive && drop.dropKind === "chestPiece" && drop.state !== "collected"
    )

/** The scene's kill-coin purse: gold from kills that no pile has carried to the counter yet. */
interface RunSceneKillPurseProbe {
  game: { scene: { getScene: (key: string) => { killPurse: { gold: number } } } }
}

/** Gold waiting in the purse right now (not yet in a pile), read from the running scene. */
const killPurseGold = (win: Window): number =>
  (win as unknown as { __bridge__: RunSceneKillPurseProbe }).__bridge__.game.scene.getScene(
    "RunScene"
  ).killPurse.gold

/** True while a piece flies out of the chest or rests after landing (it cannot be pulled yet). */
const isBeforePull = (piece: GroundPieceProbe): boolean =>
  piece.state === "spilling" || (piece.state === "grounded" && piece.restRemainingMs > 0)

/** The pieces of the chest whose pieces are still flying or resting (a just-opened chest). */
const piecesOfOpeningChest = (win: Window): GroundPieceProbe[] => {
  const onGround = chestPiecesOnGround(win)
  const waiting = onGround.find(isBeforePull)
  return waiting === undefined
    ? []
    : onGround.filter((piece) => piece.dropIndex === waiting.dropIndex)
}

/**
 * Waits until a just-opened chest's pieces lie on the ground inside their rest window (none of
 * them pulled in yet), and yields them. Run right after the spawn: the window lasts about 1.35 s
 * (a 350 ms flight, then a 1 s rest). Every chest spills at least 2 pieces (gear and gold).
 */
const waitForPiecesInRestWindow = (): Cypress.Chainable<{
  win: Cypress.AUTWindow
  pieces: GroundPieceProbe[]
}> =>
  cy
    .window({ timeout: CLAIM_WAIT_MS })
    .should((win) => {
      const pieces = piecesOfOpeningChest(win)
      expect(pieces.length, "pieces of the opened chest on the ground").to.be.at.least(2)
      expect(pieces.every(isBeforePull), "every piece still flying or resting").to.equal(true)
    })
    .then((win) => ({ win, pieces: piecesOfOpeningChest(win) }))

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
    // Feature 037 (FR-001, FR-003; reason: chest loot is owned on pickup): the opening grants
    // nothing; each piece the hero pulls in after its 1 s rest is claimed on its own (before, one
    // chest claim granted the whole chest when it opened). Only the pieces actually picked up are
    // counted: one pushed outside the pickup radius stays on the ground.
    const lootEvents = recordLootEvents()
    const before = { gold: 0 }
    const gold = { chest: 0 }
    const pieces = { claimed: 0 }
    cy.playerState().then((state) => {
      before.gold = state.gold
    })
    cy.spawnLoot("chest", 0, 0)
    waitForChestPiecesSettled()
    waitForPieceClaimsAnswered(claimSpy, lootEvents)
    cy.then(() => {
      const claims = chestClaims(claimSpy)
      pieces.claimed = claims.length
      claims.forEach((claim) => {
        expect(claim.response.repeat, `piece ${pieceKey(claim.request)} claimed first`).to.equal(
          false
        )
      })
      gold.chest = claims.reduce((sum, claim) => sum + claim.response.gold, 0)
      waitForPlayerState(
        (state) =>
          state.gold === before.gold + gold.chest &&
          claims.every((claim) =>
            claim.response.items.every((granted) =>
              state.inventory.some((owned) => owned.id === granted.id)
            )
          ),
        "the picked pieces' gold and items on the server"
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
    cy.surrenderFromPause()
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
    // Nothing was sent twice, not even on the resume: each picked piece was claimed once.
    cy.then(() => {
      expect(claimSpy.debugRequests, "claim-debug-item requests in the whole test").to.have.length(
        1
      )
      const keys = chestClaims(claimSpy).map((claim) => pieceKey(claim.request))
      expect(keys.length, "chest piece claims in the whole test").to.be.at.least(pieces.claimed)
      expect(new Set(keys).size, "distinct chest piece claims").to.equal(keys.length)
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
  const NEAR_OFFSET_PX = 60
  const FAR_OFFSET_PX = 200
  // feature 026 (reason: "chests hold 1-3 gear pieces"): every gear piece of the developer chest
  // spills (FR-007), 1 to 3 of them
  const MIN_SPILLED_ITEMS = 1
  const MAX_SPILLED_ITEMS = 3
  // A piece lands 40-80 px from the chest (CHEST_SPILL_MIN/MAX_DISTANCE), never inside a rock.
  const SPILL_MAX_DISTANCE_PX = 80
  const SPILL_POSITION_TOLERANCE_PX = 1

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

  // Feature 037 (FR-001, FR-002; reason: chest loot is owned on pickup): the chest opens in place
  // and spills every piece (gear, materials, the gold pile, the diamond) around it, and nothing is
  // granted or claimed at the opening. Before, the opening claimed and granted the whole chest.
  it("opens a chest in range in place and spills its pieces around it, granting nothing at the opening", () => {
    cy.waitForHeartbeat()
    const chestAt = { x: 0, y: 0 }
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      chestAt.x = snapshot.heroPosition.x + NEAR_OFFSET_PX
      chestAt.y = snapshot.heroPosition.y
    })
    const events = recordLootEvents()
    cy.answerLevelUpIfOpen()
    cy.window().then((win) => {
      getBridge(win).emit("cmd:debug-spawn-loot", { kind: "chest", dx: NEAR_OFFSET_PX, dy: 0 })
    })

    waitForPiecesInRestWindow().then(({ pieces }) => {
      expect(reportedPieceClaims(events), "chest piece reports at the opening").to.have.length(0)
      expect(chestClaims(claimSpy), "chest claims at the opening").to.have.length(0)
      expect(
        pieces.map((piece) => piece.piece).sort((first, second) => first - second),
        "piece numbers"
      ).to.deep.equal(pieces.map((_piece, position) => position))
      const gearPieces = pieces.filter((piece) => piece.item !== null)
      expect(gearPieces.length, "spilled gear pieces").to.be.within(
        MIN_SPILLED_ITEMS,
        MAX_SPILLED_ITEMS
      )
      pieces.forEach((piece) => {
        const distance = Math.hypot(piece.landingX - chestAt.x, piece.landingY - chestAt.y)
        expect(distance, `distance of piece ${piece.piece} from the chest`).to.be.at.most(
          SPILL_MAX_DISTANCE_PX + SPILL_POSITION_TOLERANCE_PX
        )
      })
    })
    // The chest itself is gone: it opened in place.
    cy.answerLevelUpIfOpen()
    cy.waitForHeartbeat()
    cy.get<MidRunSnapshot>("@heartbeat").then((snapshot) => {
      expect(
        snapshot.loot.filter((entry) => entry.type === "chest"),
        "chest entries after the opening"
      ).to.have.length(0)
    })
  })
})

describe("Run loot — victory auto-collect", () => {
  // FR-010b is 3 s of play time; the margin is for headless CI.
  const VICTORY_MAX_WALL_CLOCK_MS = 3500
  const FAR_GEAR_DX = 400
  const FAR_GEAR_DY = 300
  const FAR_CHEST_DX = -400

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
      expect(ended.outcome, "run:ended outcome").to.equal("victory")
      expect(
        observation.endedAt - observation.startedAt,
        "wall-clock ms to run:ended"
      ).to.be.at.most(VICTORY_MAX_WALL_CLOCK_MS)

      // Feature 037 (FR-005; reason: chest loot is owned on pickup): the victory opens the chest,
      // its pieces are pulled in (or credited at the 2.5 s limit) and each is reported with its
      // piece claim. Before, the opening reported the whole chest in one event with its gold.
      const chestEvents = pieceEvents(observation.lootEvents)
      expect(chestEvents.length, "reports with a chest piece").to.be.at.least(1)
      const chestGold = chestEvents.reduce((sum, event) => sum + event.gold, 0)
      expect(chestGold, "the chest's gold pile was credited").to.be.greaterThan(0)
      const chestItemIds = chestEvents.flatMap((event) =>
        event.items.map((item) => item.id as string)
      )
      expect(chestItemIds.length, "the chest's gear pieces").to.be.within(
        MIN_CHEST_ITEMS,
        MAX_CHEST_ITEMS
      )
      const expectedIds = ["e2e-victory", ...chestItemIds]
      const rewardIds = ended.rewards.items.map((item) => item.id as string)
      expectedIds.forEach((expectedId) => {
        expect(rewardIds, `run:ended reward ids include ${expectedId}`).to.include(expectedId)
      })
      expect(ended.rewards.currency.gold, "reward gold").to.be.at.least(chestGold)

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
    })
    // The pieces are claimed during the collect, right before run:ended: wait for the answers.
    waitForPieceClaimsAnswered(claimSpy, observation.lootEvents)
    cy.then(() => {
      // Every piece of the chest is claimed exactly once (the victory credits every piece).
      const claims = chestClaims(claimSpy)
      const keys = claims.map((claim) => pieceKey(claim.request))
      expect(keys.sort(), "chest piece claims").to.deep.equal(
        reportedPieceClaims(observation.lootEvents).map(pieceKey).sort()
      )
      expect(new Set(keys).size, "distinct chest piece claims").to.equal(keys.length)
      claims.forEach((claim) => {
        expect(claim.response.repeat, `piece ${pieceKey(claim.request)} claimed first`).to.equal(
          false
        )
      })
      const chestGranted = claims.flatMap((claim) => claim.response.items)
      expect(chestGranted.length, "items the chest piece claims granted").to.be.within(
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
          chestGranted.every((granted) =>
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
    cy.surrenderFromPause()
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
  // They are opened in two rounds of 8 next to the hero. Feature 037: their pieces are claimed when
  // picked up; the victory pulls in (or credits) every piece left, so every chest is claimed.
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
      // from chests (their pieces claimed normally): they are opened in two rounds next to the
      // hero, whose pickup radius pulls in most pieces; the victory takes the rest.
      for (let round = 1; round <= CHEST_ROUNDS; round++) {
        cy.answerLevelUpIfOpen()
        cy.window().then((win) => {
          for (let chestIndex = 0; chestIndex < CHEST_ROUND_SIZE; chestIndex++) {
            getBridge(win).emit("cmd:debug-spawn-loot", {
              kind: "chest",
              dx: chestIndex * CHEST_SPACING_PX,
              dy: 0,
            })
          }
        })
        waitForChestPiecesSettled()
      }

      cy.triggerVictory()

      cy.get('[data-testid="run-result-modal"]').should("be.visible")
      // A spawn that a pause swallowed would leave a chest without any claim and fail here, loudly.
      cy.wrap(claimSpy, { timeout: CLAIM_WAIT_MS }).should((recorded) => {
        const chestIndices = new Set(chestClaims(recorded).map((claim) => claim.request.index))
        expect(chestIndices.size, "chests with a claimed piece").to.equal(CHEST_COUNT)
      })
      cy.then(() => {
        const granted = chestClaims(claimSpy).flatMap((claim) => claim.response.items)
        expect(granted.length, "items the chest piece claims granted").to.be.greaterThan(
          MANY_ITEMS
        )
        chestClaims(claimSpy).forEach((claim) => {
          expect(claim.response.repeat, "a chest piece claim made its grant before").to.equal(
            false
          )
        })
        waitForPlayerState(
          (state) => granted.every((item) => state.inventory.some((owned) => owned.id === item.id)),
          "every chest item on the server"
        )
      })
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
    cy.surrenderFromPause()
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

// Feature 037 (T008; US1, FR-001 to FR-006, SC-001, SC-002): chest loot counts only when picked
// up. A piece rests 1 s after it lands, then the hero standing at the chest pulls it in (research
// R10); the tests act inside that rest window or let the pull happen, and never move the hero.
describe("Run loot — chest pieces on pickup", () => {
  let claimSpy: ClaimSpy

  beforeEach(() => {
    cy.newGuestSession()
    claimSpy = spyOnClaims()
  })

  const startWarriorRun = (): void => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run
  }

  const spawnChestAtHero = (): void => {
    cy.answerLevelUpIfOpen()
    cy.window().then((win) => {
      getBridge(win).emit("cmd:debug-spawn-loot", { kind: "chest", dx: 0, dy: 0 })
    })
  }

  it("grants nothing when a chest opens, then claims each piece once as the hero pulls it in", () => {
    startWarriorRun()
    const baseline = readBaseline()
    const events = recordLootEvents()
    const chestGearIds: string[] = []
    spawnChestAtHero()

    // Inside the rest window: the pieces lie on the ground and nothing of the chest is counted.
    waitForPiecesInRestWindow().then(({ win, pieces }) => {
      pieces.forEach((piece) => {
        if (piece.item !== null) chestGearIds.push(piece.item.id as string)
      })
      expect(reportedPieceClaims(events), "chest piece reports at the opening").to.have.length(0)
      expect(chestClaims(claimSpy), "chest claims at the opening").to.have.length(0)
      const collected = readActiveRunRecord(win)?.snapshot?.collectedLoot
      // Only chests add gold or diamonds to the run's loot mid-run (kill gold counts at the end).
      expect(collected?.gold ?? 0, "run loot gold at the opening").to.equal(0)
      expect(collected?.diamonds ?? 0, "run loot diamonds at the opening").to.equal(0)
      const listedIds = (collected?.items ?? []).map((item) => item.id as string)
      chestGearIds.forEach((gearId) => {
        expect(listedIds, "run loot list at the opening").to.not.include(gearId)
      })
    })

    // After the rest the hero pulls the pieces in: each adds itself and sends one claim.
    waitForChestPiecesSettled()
    waitForPieceClaimsAnswered(claimSpy, events)
    cy.then(() => {
      const reports = pieceEvents(events)
      let gold = 0
      let diamonds = 0
      reports.forEach((report) => {
        expect(report.claims, "claims of one piece report").to.have.length(1)
        const [claim] = report.claims
        const answer = chestClaims(claimSpy).find(
          (candidate) => pieceKey(candidate.request) === pieceKey(claim)
        )
        if (answer === undefined) throw new Error(`no answer for piece ${pieceKey(claim)}`)
        expect(answer.response.repeat, `piece ${pieceKey(claim)} claimed first`).to.equal(false)
        // What the game showed and counted is what the server granted (gold with the bonus).
        expect(report.gold, `gold of piece ${pieceKey(claim)}`).to.equal(answer.response.gold)
        expect(report.diamonds, `diamonds of piece ${pieceKey(claim)}`).to.equal(
          answer.response.diamonds
        )
        expect(report.materials ?? {}, `materials of piece ${pieceKey(claim)}`).to.deep.equal(
          answer.response.materials
        )
        expect(
          report.items.map((item) => `${item.baseId}:${item.rarity}:${item.level}`),
          `items of piece ${pieceKey(claim)}`
        ).to.deep.equal(
          answer.response.items.map((item) => `${item.baseId}:${item.rarity}:${item.level}`)
        )
        gold += report.gold
        diamonds += report.diamonds
      })
      // The run's own list holds exactly the picked pieces (the last report's snapshot counts all).
      const lastReport = reports[reports.length - 1]
      expect(lastReport.snapshot.collectedLoot?.gold ?? 0, "run loot gold").to.equal(gold)
      expect(lastReport.snapshot.collectedLoot?.diamonds ?? 0, "run loot diamonds").to.equal(
        diamonds
      )
      const pickedGearIds = reports.flatMap((report) =>
        report.items.map((item) => item.id as string)
      )
      const listedIds = (lastReport.snapshot.collectedLoot?.items ?? []).map(
        (item) => item.id as string
      )
      pickedGearIds.forEach((gearId) => {
        expect(listedIds.filter((listed) => listed === gearId), `${gearId} listed once`).to.have.length(1)
        expect(chestGearIds, "a picked gear piece came from the chest").to.include(gearId)
      })
      waitForPlayerState(
        (state) =>
          state.gold === baseline.gold + gold &&
          chestClaims(claimSpy).every((claim) =>
            claim.response.items.every((granted) =>
              state.inventory.some((owned) => owned.id === granted.id)
            )
          ),
        "the picked pieces on the server"
      )
    })
  })

  it("loses the pieces still on the ground when the hero dies in their rest window (FR-004)", () => {
    startWarriorRun()
    const events = recordLootEvents()
    const chestGearIds: string[] = []
    let ended: Promise<BridgeEventMap["run:ended"]>
    cy.window().then((win) => {
      ended = new Promise((resolve) => {
        getBridge(win).once("run:ended", resolve)
      })
    })
    spawnChestAtHero()

    waitForPiecesInRestWindow().then(({ win, pieces }) => {
      pieces.forEach((piece) => {
        if (piece.item !== null) chestGearIds.push(piece.item.id as string)
      })
      getBridge(win).emit("cmd:debug-kill-hero", {})
    })
    cy.then(() =>
      cy.wrap<Promise<BridgeEventMap["run:ended"]>, BridgeEventMap["run:ended"]>(ended, {
        timeout: RUN_ENDED_TIMEOUT_MS,
      })
    ).then((payload) => {
      expect(payload.outcome, "run:ended outcome").to.equal("death")
      expect(reportedPieceClaims(events), "chest piece reports").to.have.length(0)
      // Nothing of the chest is in the result: no chest gold or diamonds, none of its gear.
      expect(
        (payload.rewards.currency.gold ?? 0) - payload.killGold,
        "chest gold in the result"
      ).to.equal(0)
      expect(payload.rewards.currency.diamonds ?? 0, "diamonds in the result").to.equal(0)
      const rewardIds = payload.rewards.items.map((item) => item.id as string)
      chestGearIds.forEach((gearId) => {
        expect(rewardIds, "result items").to.not.include(gearId)
      })
    })
    cy.get('[data-testid="run-result-modal"]').should("be.visible")
    // The run is over on the server and no piece of the chest was ever claimed.
    waitForPlayerState((state) => state.activeRunRef === null, "the run ended on the server")
    cy.then(() => {
      expect(chestClaims(claimSpy), "chest piece claims").to.have.length(0)
    })
  })

  it("restores a saved run's chest pieces on the ground and counts each picked piece once (FR-006)", () => {
    const HERO = { x: 400, y: 300 }
    const PIECE_OFFSET_PX = 30
    const PIECE_SPACING_PX = 15
    const savedPieces: LootSnapshot[] = [0, 1].map((piece) => ({
      type: "chestPiece",
      chestKind: "boss",
      chestIndex: 0,
      piece,
      stageTimeMs: 0,
      x: HERO.x + PIECE_OFFSET_PX + piece * PIECE_SPACING_PX,
      y: HERO.y,
    }))
    seedResumableRun(buildSeedRunSnapshot({ heroPosition: HERO, loot: savedPieces }))
    cy.visit("/")
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    // None of the saved pieces is in the Resume dialog's list: they were never picked up.
    cy.get('[data-testid="resume-run-modal"] [data-item-id]').should("have.length", 0)

    const events = recordLootEvents()
    const first: { snapshot: MidRunSnapshot | null } = { snapshot: null }
    cy.window().then((win) => {
      const stop = getBridge(win).on("run:heartbeat", ({ snapshot }) => {
        if (first.snapshot === null) first.snapshot = snapshot
        stop()
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.wrap(first, { timeout: HEARTBEAT_WAIT_MS })
      .its("snapshot")
      .should("not.equal", null)
      .then((snapshotRaw) => {
        const snapshot = snapshotRaw as unknown as MidRunSnapshot
        // The pieces are back on the ground (and nothing of them counted yet).
        const restored = snapshot.loot.flatMap((entry) =>
          entry.type === "chestPiece" ? [entry.piece] : []
        )
        expect(restored.sort(), "restored chest pieces").to.deep.equal([0, 1])
        expect(snapshot.collectedLoot?.gold ?? 0, "run loot gold after the resume").to.equal(0)
      })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // FR-023: touch damage would end the run

    // The hero stands next to them: a restored piece does not rest, so it is pulled in at once.
    waitForChestPiecesSettled()
    waitForPieceClaimsAnswered(claimSpy, events)
    const picked: { gearIds: string[] } = { gearIds: [] }
    cy.then(() => {
      const keys = chestClaims(claimSpy).map((claim) => pieceKey(claim.request))
      expect(new Set(keys).size, "each piece claimed once").to.equal(keys.length)
      keys.forEach((key) => expect(["0:0", "0:1"], "a saved piece").to.include(key))
      chestClaims(claimSpy).forEach((claim) => {
        expect(claim.response.repeat, `piece ${pieceKey(claim.request)} claimed first`).to.equal(
          false
        )
      })
      picked.gearIds = pieceEvents(events).flatMap((event) =>
        event.items.map((item) => item.id as string)
      )
    })

    // The pause list holds each picked gear piece exactly once.
    cy.answerLevelUpIfOpen()
    cy.window().then((win) => {
      getBridge(win).emit("cmd:pause", {})
    })
    cy.get('[data-testid="run-items-list"]').should("be.visible")
    cy.then(() => {
      picked.gearIds.forEach((gearId) => {
        cy.get(`[data-testid="run-items-list"] [data-item-id="${gearId}"]`).should(
          "have.length",
          1
        )
      })
    })
    waitForPlayerState(
      (state) =>
        chestClaims(claimSpy).every((claim) =>
          claim.response.items.every((granted) =>
            state.inventory.filter((owned) => owned.id === granted.id).length === 1
          )
        ),
      "each picked piece once on the server"
    )
  })
})

// Feature 037 Revision 2 T022 (FR-021, FR-022, FR-024; research R12–R14): kill gold waits in the
// purse and reaches the counter only when its coin pile does, on every tenth gold-giving kill, after
// a 1 s rest and a short flight. A death drops the purse (and any pile still out). Coins in flight
// at a death and the full coin pool are covered by the unit tests (KillCoinSystem, RunScene).
describe("Run loot — kill coins", () => {
  type RunCounters = BridgeEventMap["run:run-counters"]

  // Ten gold-giving kills make a pile (KILL_COIN_PILE_EVERY).
  const PILE_EVERY_KILLS = 10
  // How often the waits below look at the recorded events (answering level-up offers in between).
  const COUNTERS_POLL_MS = 250
  // Ten grunts from the edge reach the hero and die (feature 041: a grunt dies to one hit in the opening; the wait is set by how fast they arrive),
  // plus the stage's own grunts; at x1 this took about 50 s, so the specs run the game at x2.
  const KILLS_WAIT_MS = 60000
  // The pile rests 1 s (game time) where the tenth grunt died next to the hero, then flies in.
  const COIN_ARRIVAL_WAIT_MS = 4000
  // The game runs at x2 (dev speed). The counters keep their 100 ms on the frame time, so the
  // pile's rest (500 ms of frame time at x2) still outlasts the counters' wait plus one frame
  // (Phaser caps a frame at 200 ms): the tenth kill is always reported before its pile arrives.
  const GAME_SPEED = 2

  beforeEach(() => {
    cy.newGuestSession()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
  })

  /**
   * Only grunts from now on (so every kill gives gold and counts toward a pile), and ten at once.
   * One synchronous step after any open offer is answered: the scene ignores the override and the
   * spawn while paused.
   */
  const spawnTenGrunts = (): void => {
    cy.answerLevelUpIfOpen()
    cy.window().then((win) => {
      const bridge = getBridge(win)
      bridge.emit("cmd:debug-invulnerable", {}) // touch damage would end the run
      bridge.emit("cmd:debug-set-speed", { speed: GAME_SPEED })
      bridge.emit("cmd:debug-feature-override", { archetype: "grunt" })
      bridge.emit("cmd:debug-spawn-type", { archetype: "grunt", count: 10 })
    })
  }

  /**
   * Polls until `isDone()` holds, answering level-up offers in between (an open offer pauses the
   * run, the coins and the counters). Fails after `waitMs` of polling.
   */
  const waitUntil = (isDone: () => boolean, description: string, waitMs: number): void => {
    cy.answerLevelUpIfOpen()
    cy.then(() => {
      if (isDone()) return
      if (waitMs <= 0) throw new Error(`timed out waiting for ${description}`)
      cy.wait(COUNTERS_POLL_MS)
      waitUntil(isDone, description, waitMs - COUNTERS_POLL_MS)
    })
  }

  it("leaves the gold counter at 0 for the tenth kill, then raises it when the pile arrives", () => {
    const counters: RunCounters[] = []
    cy.window().then((win) => {
      getBridge(win).on("run:run-counters", (payload) => counters.push(payload))
    })
    spawnTenGrunts()

    // The tenth gold-giving kill drops the pile: the kills move, the counted gold stays at 0.
    const pileKill = (payload: RunCounters): boolean =>
      payload.kills >= PILE_EVERY_KILLS && payload.killGold === 0
    waitUntil(() => counters.some(pileKill), "ten kills with no gold counted", KILLS_WAIT_MS)
    // After its rest the pile reaches the hero and the counter rises.
    const arrivedAfterPile = (): boolean => {
      const pileAt = counters.findIndex(pileKill)
      return counters.slice(pileAt + 1).some((payload) => payload.killGold > 0)
    }
    waitUntil(arrivedAfterPile, "the coin pile to reach the hero", COIN_ARRIVAL_WAIT_MS)
  })

  it("counts none of the purse when the hero dies before the tenth kill (FR-024)", () => {
    const death: {
      trigger: RunCounters | null
      purseGold: number
      ended: BridgeEventMap["run:ended"] | null
    } = { trigger: null, purseGold: 0, ended: null }
    cy.window().then((win) => {
      const bridge = getBridge(win)
      // Synchronous, in the frame that counted the kill: the purse holds that kill's gold, no pile
      // has dropped, and nothing has reached the counter.
      bridge.on("run:run-counters", (payload) => {
        if (death.trigger !== null) return
        if (payload.kills < 1 || payload.kills >= PILE_EVERY_KILLS) return
        death.trigger = payload
        // Recorded before the kill, so the test proves there was unpiled gold to leave out.
        death.purseGold = killPurseGold(win)
        bridge.emit("cmd:debug-kill-hero", {})
      })
      bridge.once("run:ended", (payload) => {
        death.ended = payload
      })
    })
    spawnTenGrunts()

    waitUntil(() => death.ended !== null, "the run to end", KILLS_WAIT_MS)
    cy.then(() => {
      const { trigger, ended, purseGold } = death
      if (trigger === null || ended === null) throw new Error("the death was not recorded")
      expect(purseGold, "gold in the purse when the hero died").to.be.greaterThan(0)
      expect(trigger.killGold, "gold counted when the hero died").to.equal(0)
      expect(ended.outcome, "run:ended outcome").to.equal("death")
      expect(ended.killGold, "kill gold reported at the death").to.equal(0)
    })
    cy.get('[data-testid="run-result-modal"]').should("be.visible")
  })
})

// Feature 038 (US4, FR-010 to FR-012, SC-005): a resume keeps every saved enemy's own strength (set
// when it spawned, not re-scaled to the save time) and every saved drop exactly where it lay.
describe("Run loot — resume keeps enemy strength and drop positions", () => {
  const CROWD_SIZE = 8
  // Before the first boss at 05:00, whose fight would clear the regular enemies.
  const JUMP_TIME_MS = 240_000
  // Outside the pickup radius, so no drop is taken while the spec runs.
  const DROP_OFFSETS: ReadonlyArray<{ dx: number; dy: number }> = [
    { dx: 220, dy: 0 },
    { dx: -220, dy: 40 },
    { dx: 0, dy: 240 },
    { dx: 0, dy: -240 },
  ]

  beforeEach(() => {
    cy.newGuestSession()
  })

  /** `archetypeId|maxHp|damage|moveSpeed` of every enemy that saved its spawn-time strength, sorted. */
  const strengthMultiset = (snapshot: MidRunSnapshot): string[] =>
    snapshot.enemies
      .filter((enemy) => enemy.maxHp !== undefined)
      .map((enemy) => `${enemy.archetypeId}|${enemy.maxHp}|${enemy.damage}|${enemy.moveSpeed}`)
      .sort()

  /** Position of every drop that has an identity (regular, stone, scroll, debug gear), by that identity. */
  const dropPositions = (snapshot: MidRunSnapshot): Map<string, { x: number; y: number }> => {
    const positions = new Map<string, { x: number; y: number }>()
    snapshot.loot.forEach((entry) => {
      if (entry.type === "gear") {
        // A regular drop is named by kind and index; a debug drop has no index, so by its item id.
        const name =
          entry.dropKind === "debug" ? `debug:${entry.item.id}` : `gear:${entry.dropIndex}`
        positions.set(name, { x: entry.x, y: entry.y })
      } else if (entry.type === "stone") {
        positions.set(`stone:${entry.material}:${entry.dropIndex}`, {
          x: entry.x,
          y: entry.y,
        })
      } else if (entry.type === "scroll") {
        positions.set(`scroll:${entry.dropIndex}`, { x: entry.x, y: entry.y })
      }
    })
    return positions
  }

  it("restores each enemy with its spawn-time strength and each drop at its saved position", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    cy.bridgeEmit("cmd:debug-invulnerable", {}) // touch damage would end the run

    // Early enemies, then a jump forward: the strength at the save differs from the spawn-time one.
    cy.answerLevelUpIfOpen()
    cy.bridgeEmit("cmd:debug-spawn-crowd", { count: CROWD_SIZE })
    cy.answerLevelUpIfOpen()
    cy.bridgeEmit("cmd:debug-jump-to-time", { stageTimeMs: JUMP_TIME_MS })
    cy.answerLevelUpIfOpen()
    cy.bridgeEmit("cmd:debug-spawn-crowd", { count: CROWD_SIZE })

    // One of each drop kind, away from the hero. The saved drops are checked below by identity, not
    // by the spawn offset: a rock can push a drop out of its spot.
    cy.answerLevelUpIfOpen()
    cy.window().then((win) => {
      const bridge = getBridge(win)
      const [regular, stone, scroll, debug] = DROP_OFFSETS
      bridge.emit("cmd:debug-spawn-loot", { kind: "gear", ...regular })
      bridge.emit("cmd:debug-spawn-loot", { kind: "stone", ...stone })
      bridge.emit("cmd:debug-spawn-loot", { kind: "scroll", ...scroll })
      bridge.emit("cmd:debug-spawn-loot", {
        kind: "gear",
        ...debug,
        item: buildGearItem("e2e-resume-debug"),
      })
    })
    cy.waitForHeartbeat()

    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")

    // The record the resume reads, taken while the modal is open: no later save can race it.
    const saved: { snapshot: MidRunSnapshot | null } = { snapshot: null }
    cy.window().then((win) => {
      saved.snapshot = readActiveRunRecord(win)?.snapshot ?? null
      expect(saved.snapshot, "saved run snapshot").to.not.equal(null)
    })
    cy.then(() => {
      const snapshot = saved.snapshot as MidRunSnapshot
      expect(snapshot.stageTimeMs, "saved stage time").to.be.at.least(JUMP_TIME_MS)
      const grunts = snapshot.enemies.filter(
        (enemy) => enemy.archetypeId === "grunt" && enemy.maxHp !== undefined
      )
      // Spawned before and after the jump: two strengths, so a re-scaling resume would change some.
      expect(
        new Set(grunts.map((enemy) => enemy.maxHp)).size,
        "distinct saved grunt max HP values"
      ).to.be.at.least(2)
      expect(dropPositions(snapshot).size, "saved drops with an identity").to.be.at.least(
        DROP_OFFSETS.length
      )
    })

    // The first heartbeat of a resumed run is saved by beginRun() before any play, so nothing has
    // moved, died or spawned yet: it must equal the record.
    const resumed: { snapshot: MidRunSnapshot | null } = { snapshot: null }
    cy.window().then((win) => {
      const stop = getBridge(win).on("run:heartbeat", ({ snapshot }) => {
        if (resumed.snapshot === null) resumed.snapshot = snapshot
        stop()
      })
    })
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.wrap(resumed, { timeout: HEARTBEAT_WAIT_MS })
      .its("snapshot")
      .should("not.equal", null)
      .then(() => {
        const before = saved.snapshot as MidRunSnapshot
        const after = resumed.snapshot as MidRunSnapshot
        expect(strengthMultiset(after), "enemy strength after the resume").to.deep.equal(
          strengthMultiset(before)
        )
        const afterDrops = dropPositions(after)
        dropPositions(before).forEach((position, name) => {
          expect(afterDrops.get(name), `drop ${name} after the resume`).to.deep.equal(position)
        })
      })
  })
})
