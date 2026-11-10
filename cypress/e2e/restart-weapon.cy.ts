/**
 * Restart keeps the weapon (US2, FR-009, SC-003).
 *
 * Case 1: for each weapon type (bare hands included), start a run and restart it 10 times in
 * a row; every restarted run must start with the same weapon as the first run.
 * Case 2: a resumed run restarts with the account's equipped weapon, not the weapon saved in the
 * run.
 *
 * In feature 007 a restart abandons the run and starts a new server run with the account's equipped
 * weapon. No other device can change the equipment while a run is active (FR-014b), so that is the
 * weapon the run had and FR-009 holds as written.
 *
 * Anti-flake rules: the account and its gear are set up on the server before the app boots, and
 * every wait is a bridge event.
 */

import type { EquippedWeaponInfo } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import type { ItemId } from "../../src/types/ids"
import { buildSeedRunSnapshot } from "../support/storage"
import { seedResumableRun } from "../support/server"

const RESTARTS_PER_WEAPON = 10

type RestartWeaponCase = "sword" | "bow" | "staff" | "none"
const WEAPON_CASES: RestartWeaponCase[] = ["sword", "bow", "staff", "none"]

// Feature 031: a weapon is worn only by its own class, so each case equips on its own hero and the
// run starts with that hero. Bare hands ("none") use the warrior.
const HERO_OF_CASE: Record<RestartWeaponCase, string> = {
  sword: "warrior",
  bow: "archer",
  staff: "mage",
  none: "warrior",
}

const RESUMED_BOW: EquippedWeaponInfo = {
  weaponType: "bow",
  damage: 12,
  cooldown: 1000,
  range: 520,
}

/** Grants the weapon to the new account and equips it on its own hero; "none" leaves bare hands. */
const equipWeaponOnServer = (weaponCase: RestartWeaponCase): void => {
  if (weaponCase === "none") return
  const baseId = `dex_${weaponCase}`
  cy.devGrant({ items: [{ baseId, rarity: "common" }] }).then((state) => {
    const weapon = state.inventory.find((item) => item.baseId === baseId)
    expect(weapon, `granted ${weaponCase}`).to.not.equal(undefined)
    cy.playerAction({
      type: "equip",
      itemId: weapon?.id as ItemId,
      heroId: HERO_OF_CASE[weaponCase],
    })
  })
}

describe("Restart keeps the weapon", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  WEAPON_CASES.forEach((weaponCase) => {
    it(`keeps the ${weaponCase} weapon across ${RESTARTS_PER_WEAPON} restarts`, () => {
      equipWeaponOnServer(weaponCase)
      cy.visit("/")
      cy.get('[data-testid="home-root"]').should("be.visible")

      cy.startRun({ heroId: HERO_OF_CASE[weaponCase] })

      cy.get("@startSnapshot").then((snapshotRaw) => {
        const startSnapshot = snapshotRaw as unknown as MidRunSnapshot
        expect(startSnapshot.equippedWeapon?.weaponType, "weapon of the first run").to.equal(
          weaponCase
        )
        cy.wrap(startSnapshot.equippedWeapon).as("expectedWeapon")
      })

      Array.from({ length: RESTARTS_PER_WEAPON }).forEach((_unused, restartIndex) => {
        cy.restartRun().then((restartedSnapshot) => {
          cy.get("@expectedWeapon").then((expectedWeapon) => {
            expect(
              restartedSnapshot.equippedWeapon,
              `weapon after restart ${restartIndex + 1}`
            ).to.deep.equal(expectedWeapon)
          })
        })
      })
    })
  })

  // Server-owned state: a restart abandons the run and starts a new server run with the account's
  // equipped weapon. No other device can change the equipment during the run (FR-014b), so this
  // is the weapon the run had, and 001 FR-009 holds. To tell the two
  // weapon sources apart the account carries a staff while the saved run holds a bow: the resumed
  // run keeps its saved bow, and the restart must start with the account's staff.
  it("restarts a resumed run with the account's equipped weapon", () => {
    equipWeaponOnServer("staff")
    // The staff is the mage's, so the mage is the selected hero when the run is started and restarted.
    cy.playerAction({ type: "selectHero", heroId: HERO_OF_CASE.staff })
    const savedRun = buildSeedRunSnapshot({ equippedWeapon: RESUMED_BOW })
    seedResumableRun(savedRun)
    cy.visit("/")

    cy.reloadAndResume()
    cy.get("@startSnapshot").then((snapshotRaw) => {
      const resumedSnapshot = snapshotRaw as unknown as MidRunSnapshot
      expect(resumedSnapshot.equippedWeapon, "resumed weapon").to.deep.equal(RESUMED_BOW)
    })

    cy.restartRun().then((restartedSnapshot) => {
      expect(restartedSnapshot.equippedWeapon?.weaponType, "weapon after restart").to.equal("staff")
      expect(restartedSnapshot.equippedWeapon, "weapon after restart").to.not.deep.equal(
        RESUMED_BOW
      )
      expect(restartedSnapshot.equippedWeapon?.damage, "staff damage").to.be.greaterThan(0)
    })
  })
})
