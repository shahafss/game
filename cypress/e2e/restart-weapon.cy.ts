/**
 * Restart keeps the weapon (US2, FR-009, SC-003).
 *
 * Case 1: for each weapon type (bare hands included), start a run and restart it 10 times in
 * a row; every restarted run must start with the same weapon as the first run.
 * Case 2: a resumed run restarts with the run's weapon, not the lobby loadout.
 *
 * Anti-flake rules: the save is seeded before boot, and every wait is a bridge event.
 */

import type { EquippedWeaponInfo } from "../../src/types/events"
import type { MidRunSnapshot } from "../../src/types/save"
import { buildSeedRunSnapshot, buildSeedSave, buildWeaponItem, seedSave } from "../support/storage"

const RESTARTS_PER_WEAPON = 10

type RestartWeaponCase = "sword" | "bow" | "staff" | "none"
const WEAPON_CASES: RestartWeaponCase[] = ["sword", "bow", "staff", "none"]

const RESUMED_BOW: EquippedWeaponInfo = {
  weaponType: "bow",
  damage: 12,
  cooldown: 1000,
  range: 520,
}

const buildSaveForWeapon = (weaponCase: RestartWeaponCase) => {
  if (weaponCase === "none") return buildSeedSave()
  const weaponItem = buildWeaponItem(weaponCase)
  return buildSeedSave({
    inventory: [weaponItem],
    heroEquipment: { warrior: { weapon: weaponItem.id } },
  })
}

describe("Restart keeps the weapon", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  WEAPON_CASES.forEach((weaponCase) => {
    it(`keeps the ${weaponCase} weapon across ${RESTARTS_PER_WEAPON} restarts`, () => {
      cy.visit("/", { onBeforeLoad: seedSave(buildSaveForWeapon(weaponCase)) })
      cy.get('[data-testid="home-root"]').should("be.visible")

      cy.startRun({ heroId: "warrior" })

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

  it("restarts a resumed run with the run's weapon, not the lobby loadout", () => {
    // The lobby loadout is empty (bare hands); only the active run carries a bow.
    const savedRun = buildSeedRunSnapshot({ equippedWeapon: RESUMED_BOW })
    cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave({ activeRun: savedRun })) })

    cy.reloadAndResume()
    cy.get("@startSnapshot").then((snapshotRaw) => {
      const resumedSnapshot = snapshotRaw as unknown as MidRunSnapshot
      expect(resumedSnapshot.equippedWeapon?.weaponType, "resumed weapon").to.equal("bow")
    })

    cy.restartRun().then((restartedSnapshot) => {
      expect(restartedSnapshot.equippedWeapon, "weapon after restart").to.deep.equal(RESUMED_BOW)
    })
  })
})
