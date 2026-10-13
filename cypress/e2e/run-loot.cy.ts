/**
 * Run loot — whole-run ledger and reload-safe grants (feature 005).
 * Items are spawned with known ids (never count items: natural enemy drops can be collected
 * while a spec runs) and matched by `id`.
 */

import type { BridgeEventMap } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import { getBridge } from "../support/bridge"
import {
  buildGearItem,
  buildSeedRunSnapshot,
  buildSeedSave,
  readSave,
  seedSave,
} from "../support/storage"

const RUN_ENDED_TIMEOUT_MS = 10000
const CHEST_POSITION_TOLERANCE_PX = 1
const HEARTBEAT_WAIT_MS = 10000
const HERO_POSITION_TOLERANCE_PX = 5
// Outside the 80 px pickup radius, so the chest stays closed while the spec runs.
const FAR_CHEST_OFFSET_PX = 250

describe("Run loot — ledger and reload-safe grants", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("keeps the whole-run loot across a reload and reports it in the run result", () => {
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave()) })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })

    // A gear drop at the hero is collected at once (inside the collect radius); wait for it to reach the stored inventory.
    const ledgerItem = buildGearItem("e2e-ledger")
    cy.spawnLoot("gear", 0, 0, ledgerItem)
    cy.window().should((win) => {
      const inventoryIds = (readSave(win)?.inventory ?? []).map((item) => item.id as string)
      expect(inventoryIds, "stored inventory ids").to.include("e2e-ledger")
    })

    // Only chests grant gold mid-run (kill gold is applied at run end), so a rise is the chest's.
    const gold = { before: 0, chest: 0 }
    cy.window().then((win) => {
      gold.before = readSave(win)?.gold ?? 0
    })
    cy.spawnLoot("chest", 0, 0)
    cy.window().should((win) => {
      const storedGold = readSave(win)?.gold ?? 0
      expect(storedGold, "stored gold after the chest opened").to.be.greaterThan(gold.before)
      gold.chest = storedGold - gold.before
    })

    // The ledger is part of the stored run.
    cy.waitForHeartbeat()
    cy.window().should((win) => {
      const collected = readSave(win)?.activeRun?.collectedLoot
      expect(collected, "stored collectedLoot").to.not.equal(undefined)
      const itemIds = (collected?.items ?? []).map((item) => item.id as string)
      expect(itemIds, "stored collectedLoot item ids").to.include("e2e-ledger")
      expect(collected?.gold ?? 0, "stored collectedLoot gold").to.be.at.least(gold.chest)
    })

    cy.reloadAndResume()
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

    // A new run starts with an empty ledger.
    cy.startRun({ heroId: "warrior" })
    cy.get("@startSnapshot").then((snapshotRaw) => {
      const snapshot = snapshotRaw as unknown as { collectedLoot?: unknown } | null
      expect(snapshot?.collectedLoot, "new run's collectedLoot").to.deep.equal({
        items: [],
        gold: 0,
        diamonds: 0,
      })
    })
  })
})

describe("Run loot — chest persistence", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("keeps an unopened chest across a reload at the same position", () => {
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave()) })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })

    cy.spawnLoot("chest", FAR_CHEST_OFFSET_PX, 0)
    cy.waitForHeartbeat()

    const savedChest = { x: 0, y: 0 }
    cy.window().should((win) => {
      const storedChests = (readSave(win)?.activeRun?.loot ?? []).filter(
        (entry) => entry.type === "chest"
      )
      expect(storedChests, "stored chest entries").to.have.length(1)
      savedChest.x = storedChests[0].x
      savedChest.y = storedChests[0].y
    })

    cy.reloadAndResume()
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
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave({ activeRun: preLedgerRun })) })
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    cy.get('[data-testid="resume-run-confirm"]').click()
    cy.get('[data-testid="game-canvas"]').should("be.visible")
    cy.waitForHeartbeat()
  })
})

describe("Run loot — hero position", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it("puts the hero back at the saved position on resume", () => {
    const savedRun = buildSeedRunSnapshot({ heroPosition: { x: 400, y: 300 } })
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave({ activeRun: savedRun })) })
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
    cy.clearLocalStorage()
  })

  it("starts the camera on the restored hero instead of the map centre", () => {
    const savedRun = buildSeedRunSnapshot({ heroPosition: { x: 400, y: 300 } })
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave({ activeRun: savedRun })) })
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
  const MIN_SPILLED_ITEMS = 2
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

  beforeEach(() => {
    cy.clearLocalStorage()
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave()) })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
  })

  it("pulls gear inside the pickup radius to the hero and stores it", () => {
    const near = buildGearItem("e2e-near")
    const events = recordLootEvents()

    cy.spawnLoot("gear", NEAR_OFFSET_PX, 0, near)

    cy.wrap(events, { timeout: MAGNET_WAIT_MS }).should((recorded) => {
      expect(collectedIds(recorded), "collected item ids").to.include("e2e-near")
    })
    cy.window().should((win) => {
      const inventoryIds = (readSave(win)?.inventory ?? []).map((item) => item.id as string)
      expect(inventoryIds, "stored inventory ids").to.include("e2e-near")
    })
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

    cy.spawnLoot("chest", NEAR_OFFSET_PX, 0)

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
        entry.type === "gear" && !baseline.gearIds.includes(entry.item.id as string)
          ? [entry]
          : []
      )
      const spilledCount = spilledGear.length + chestEvent.items.length
      expect(spilledCount, "spilled items").to.be.within(MIN_SPILLED_ITEMS, MAX_SPILLED_ITEMS)
      spilledGear.forEach((entry) => {
        const distance = Math.hypot(entry.x - baseline.chestX, entry.y - baseline.chestY)
        expect(distance, `distance of ${entry.item.id} from the chest`).to.be.at.most(
          PICKUP_RADIUS_PX + SPILL_POSITION_TOLERANCE_PX
        )
      })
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

  beforeEach(() => {
    cy.clearLocalStorage()
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave()) })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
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

    cy.wrap(observation, { timeout: RUN_ENDED_TIMEOUT_MS })
      .its("ended")
      .should("not.equal", null)
    cy.then(() => {
      const ended = observation.ended
      if (ended === null || observation.startedAt === null || observation.endedAt === null) {
        throw new Error("victory did not complete")
      }
      expect(ended.victory, "run:ended victory flag").to.equal(true)
      expect(observation.endedAt - observation.startedAt, "wall-clock ms to run:ended").to.be.at.most(
        VICTORY_MAX_WALL_CLOCK_MS
      )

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

      expect(observation.levelUpOffersSinceVictory, "level-up offers during the collect").to.equal(0)
      expect(observation.pausedSinceVictory, "run:paused during the collect").to.equal(0)

      cy.window().should((win) => {
        const save = readSave(win)
        expect(save?.activeRun, "stored activeRun").to.equal(null)
        const inventoryIds = (save?.inventory ?? []).map((item) => item.id as string)
        expectedIds.forEach((expectedId) => {
          const occurrences = inventoryIds.filter((storedId) => storedId === expectedId).length
          expect(occurrences, `stored inventory copies of ${expectedId}`).to.equal(1)
        })
      })
    })
  })
})

describe("Run loot — lists and whole-run result", () => {
  const COLLECTED_WAIT_MS = 10000
  // Far above the level-50 threshold; the save normalizer derives the level from the xp.
  const MAX_LEVEL_HERO_XP = 100000000
  const PAUSE_LIST = '[data-testid="run-items-list"]'
  // Inside the 80 px pickup radius, so the magnet collects it.
  const NEAR_GEAR_DX = 60
  // Outside the pickup radius, so it stays on the ground.
  const GROUND_GEAR_DX = 200

  const itemRow = (itemId: string): string => `[data-item-id="${itemId}"]`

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
    cy.clearLocalStorage()
    // A max-level hero keeps the long, paused-and-reloaded run alive.
    cy.visit("/", {
      onBeforeLoad: seedSave(
        buildSeedSave({ heroProgression: { warrior: { xp: MAX_LEVEL_HERO_XP, level: 50 } } })
      ),
    })
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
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
    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
    ;["e2e-a", "e2e-b", "e2e-c"].forEach((itemId) => {
      cy.get(`[data-testid="resume-run-modal"] ${itemRow(itemId)}`).should("have.length", 1)
    })

    cy.reloadAndResume()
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

    // FR-009 lock: loot still on the ground when the run ends is not part of the result.
    resumeFromPause()
    cy.answerLevelUpIfOpen()
    cy.spawnLoot("gear", GROUND_GEAR_DX, 0, buildGearItem("e2e-ground"))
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

    cy.window().should((win) => {
      const inventoryIds = (readSave(win)?.inventory ?? []).map((item) => item.id as string)
      ;["e2e-a", "e2e-b", "e2e-c"].forEach((itemId) => {
        expect(
          inventoryIds.filter((storedId) => storedId === itemId),
          `stored inventory copies of ${itemId}`
        ).to.have.length(1)
      })
      expect(inventoryIds, "stored inventory ids").to.not.include("e2e-ground")
    })

    cy.get('[data-testid="run-result-modal"]').should("be.visible")
    ;["e2e-a", "e2e-b", "e2e-c"].forEach((itemId) => {
      const itemName = buildGearItem(itemId).baseId.replace(/_/g, " ")
      cy.get('[data-testid="run-result-modal"]').should("contain.text", itemName)
    })
  })
  const RESULT_VIEWPORTS = [
    { name: "portrait phone 390x844", width: 390, height: 844 },
    // Short screen: the panel is taller than the room, so only auto-margin centring keeps its top reachable.
    { name: "landscape phone 844x390", width: 844, height: 390 },
  ]

  RESULT_VIEWPORTS.forEach(({ name, width, height }) => {
    it(`keeps the Stage Cleared title and the action button reachable with many items (${name})`, () => {
      const MANY_ITEMS = 15
      cy.viewport(width, height)
      cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave()) })
      cy.get('[data-testid="home-root"]').should("be.visible")
      cy.startRun({ heroId: "warrior" })

      const items = Array.from({ length: MANY_ITEMS }, (_, index) =>
        buildGearItem(`e2e-many-${index}`)
      )
      cy.window().then((win) => {
        getBridge(win).emit("run:ended", {
          survivedWaves: 5,
          victory: true,
          stageId: null,
          killGold: 0,
          rewards: { currency: {}, items, xp: 0 },
        })
      })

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
