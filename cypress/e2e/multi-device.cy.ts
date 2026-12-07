/**
 * Multi-device (feature 007, FR-014b, FR-014c, R17, SC-001).
 * One email account, two sessions, two device keys. Device A starts a run through the API; the
 * lobby opens in the UI as device B, which is view-only until the run ends. Device A's later
 * calls on the abandoned run are refused.
 */

import type {
  ApiErrorBody,
  PlayerActionResponse,
  PlayerStateDto,
  StartRunResponse,
} from "../../src/types/api"
import type { StageId } from "../../src/types/ids"
import { getBridge } from "../support/bridge"
import { apiRequest } from "../support/server"
import type { EmailAccountSession } from "../support/server"

const DEVICE_KEY_A = "00000000-0000-4000-8000-0000000000a1"
const DEVICE_KEY_B = "00000000-0000-4000-8000-0000000000b2"
const NO_START_WAIT_MS = 1000
const CONFLICT_STATUS = 409
// Feature 042 (FR-001, research R10): Hard is selectable only on a stage won on Normal, so the
// tests that select Hard grant a Normal win on the selected stage first.
const FIRST_STAGE_ID = "stage_1" as StageId

/** The refused-action response: 409 RUN_ACTIVE, with the run on another device. */
const expectRunActive = (response: Cypress.Response<unknown>, runId: string): void => {
  expect(response.status, "status").to.equal(CONFLICT_STATUS)
  const body = response.body as ApiErrorBody
  expect(body.code, "error code").to.equal("RUN_ACTIVE")
  expect(body.details, "error details").to.deep.equal({ runId, sameDevice: false })
}

/** The state without what differs by device (`activeRunRef.sameDevice`). */
const withoutDeviceView = (state: PlayerStateDto): Omit<PlayerStateDto, "activeRunRef"> => {
  const { activeRunRef: _activeRunRef, ...rest } = state
  return rest
}

describe("Multi-device — one account on two devices", () => {
  const sessions: { a: EmailAccountSession | null; b: EmailAccountSession | null } = {
    a: null,
    b: null,
  }

  beforeEach(() => {
    cy.registerEmailAccount().then((registered) => {
      sessions.a = registered
      cy.signInWithEmail(registered).then((signedIn) => {
        sessions.b = signedIn
      })
    })
  })

  it("shows both sessions the same state after changes (SC-001)", () => {
    cy.then(() => {
      const sessionA = sessions.a as EmailAccountSession
      const sessionB = sessions.b as EmailAccountSession
      cy.devGrant(
        {
          gold: 250,
          items: [{ baseId: "dex_sword", rarity: "common" }],
          winStagesOnNormal: [FIRST_STAGE_ID],
        },
        {
          session: sessionA,
          deviceKey: DEVICE_KEY_A,
        }
      )
      cy.playerState({ session: sessionA, deviceKey: DEVICE_KEY_A }).then((state) => {
        const sword = state.inventory[0]
        // The sword is the Warrior's (feature 031): the equip below needs the Warrior selected.
        expect(state.selectedHeroId, "selected hero").to.equal("warrior")
        cy.playerAction(
          { type: "equip", itemId: sword.id, heroId: state.selectedHeroId },
          { session: sessionA, deviceKey: DEVICE_KEY_A }
        )
        cy.playerAction(
          { type: "selectDifficulty", difficulty: "hard" },
          {
            session: sessionB,
            deviceKey: DEVICE_KEY_B,
          }
        )
      })
      cy.playerState({ session: sessionA, deviceKey: DEVICE_KEY_A }).then((stateA) => {
        cy.playerState({ session: sessionB, deviceKey: DEVICE_KEY_B }).then((stateB) => {
          expect(stateB.gold, "gold seen by B").to.equal(250)
          expect(stateB.selectedDifficulty, "difficulty set by B, seen by A").to.equal("hard")
          expect(withoutDeviceView(stateB)).to.deep.equal(withoutDeviceView(stateA))
        })
      })
    })
  })

  it("keeps device B view-only while A's run is active, then usable after B abandons it (R17)", () => {
    let runId = ""
    let stateBefore: PlayerStateDto
    cy.then(() => {
      const sessionA = sessions.a as EmailAccountSession
      const sessionB = sessions.b as EmailAccountSession
      cy.devGrant(
        { items: [{ baseId: "dex_sword", rarity: "common" }], winStagesOnNormal: [FIRST_STAGE_ID] },
        {
          session: sessionA,
          deviceKey: DEVICE_KEY_A,
        }
      )
      cy.playerState({ session: sessionA, deviceKey: DEVICE_KEY_A }).then((state) => {
        cy.startServerRun(
          { stageId: state.selectedStageId, difficulty: state.selectedDifficulty, dev: true },
          { session: sessionA, deviceKey: DEVICE_KEY_A }
        ).then((started) => {
          runId = (started as StartRunResponse).runId
        })
      })

      // Device B opens the lobby.
      cy.useSession(sessionB)
      cy.seedDeviceKey(DEVICE_KEY_B)
      cy.visit("/")
      cy.get('[data-testid="home-root"]').should("be.visible")
      cy.get('[data-testid="run-elsewhere-notice"]').should("be.visible")
    })

    // Start run is refused: nothing starts and the server's run is the same one.
    const startCapture = { runStartedCount: 0 }
    cy.window().then((win) => {
      getBridge(win).on("run:started", () => {
        startCapture.runStartedCount += 1
      })
    })
    cy.playerState({ session: sessions.b as EmailAccountSession, deviceKey: DEVICE_KEY_B }).then(
      (state) => {
        stateBefore = state
        expect(state.activeRunRef?.runId).to.equal(runId)
        expect(state.activeRunRef?.sameDevice, "run is on another device").to.equal(false)
      }
    )
    cy.get('[data-testid="start-battle"]').click({ force: true })
    cy.wait(NO_START_WAIT_MS)
    cy.get('[data-testid="game-canvas"]').should("not.be.visible")
    cy.then(() => {
      expect(startCapture.runStartedCount, "run:started events on B").to.equal(0)
    })

    // An equip from B (another key) is refused and changes nothing.
    cy.then(() => {
      const item = stateBefore.inventory[0]
      cy.playerAction(
        { type: "equip", itemId: item.id, heroId: stateBefore.selectedHeroId },
        {
          session: sessions.b as EmailAccountSession,
          deviceKey: DEVICE_KEY_B,
          failOnStatusCode: false,
        }
      ).then((response) => {
        expectRunActive(response as Cypress.Response<PlayerActionResponse | ApiErrorBody>, runId)
      })
    })
    cy.playerState({ session: sessions.b as EmailAccountSession, deviceKey: DEVICE_KEY_B }).then(
      (stateAfter) => {
        expect(stateAfter, "state after the refused actions").to.deep.equal(stateBefore)
      }
    )

    // Abandon from the notice.
    cy.get('[data-testid="run-elsewhere-abandon"]').click()
    cy.get('[data-testid="run-elsewhere-confirm"]').should("be.visible")
    cy.get('[data-testid="run-elsewhere-confirm-abandon"]').click()
    cy.get('[data-testid="run-elsewhere-notice"]').should("not.exist")
    cy.get('[data-testid="home-root"]').should("be.visible")

    // B's lobby is usable: the server holds no run and B's action goes through.
    cy.then(() => {
      const sessionB = sessions.b as EmailAccountSession
      cy.playerState({ session: sessionB, deviceKey: DEVICE_KEY_B }).then((state) => {
        expect(state.activeRunRef, "active run after the abandon").to.equal(null)
      })
      cy.playerAction(
        { type: "selectDifficulty", difficulty: "hard" },
        { session: sessionB, deviceKey: DEVICE_KEY_B }
      )
      cy.playerState({ session: sessionB, deviceKey: DEVICE_KEY_B }).then((state) => {
        expect(state.selectedDifficulty).to.equal("hard")
      })
    })

    // Device A's ping and claim on the abandoned run are refused (R17).
    cy.then(() => {
      const sessionA = sessions.a as EmailAccountSession
      cy.pingRun(runId, {
        session: sessionA,
        deviceKey: DEVICE_KEY_A,
        failOnStatusCode: false,
      }).then((response) => {
        const refused = response as Cypress.Response<ApiErrorBody>
        expect(refused.status, "ping status").to.equal(CONFLICT_STATUS)
        expect(refused.body.code, "ping error code").to.equal("RUN_NOT_ACTIVE")
      })
      apiRequest<unknown>({
        method: "POST",
        path: `/runs/${runId}/claims`,
        // Feature 037: a chest claim names its piece, else it is refused as malformed (400)
        // before the run check this test is about.
        body: { kind: "chest", index: 0, piece: 0, stageTimeMs: 300_000 },
        session: sessionA,
        deviceKey: DEVICE_KEY_A,
        failOnStatusCode: false,
      }).then((response) => {
        expect(response.status, "claim status").to.equal(CONFLICT_STATUS)
        expect((response.body as ApiErrorBody).code, "claim error code").to.equal("RUN_NOT_ACTIVE")
      })
    })
  })
})
