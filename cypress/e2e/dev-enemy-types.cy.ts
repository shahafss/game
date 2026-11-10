/**
 * Dev tools for the enemy types (feature 016 T029, quickstart scenario 11; FR-027, FR-028, FR-029):
 * the DEV panel spawns a chosen type, forces the stream to one type and clears it, and the dev
 * Performance overlay combat lines react. Shamans spawn off screen and walk in, so the bolts appear within a
 * few seconds.
 */

const BOLTS_TIMEOUT_MS = 15000
const TYPE_CYCLE_LIMIT = 9

/** The number in the dev Performance overlay line "bolts <n>/200". */
const boltsAlive = (lineText: string): number => {
  const match = /bolts (\d+)\//.exec(lineText)
  return match === null ? 0 : Number(match[1])
}

describe("Dev tools for enemy types", () => {
  beforeEach(() => {
    cy.newGuestSession()
  })

  it("spawns shamans by type, shows their bolts, and forces and clears the stream type", () => {
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
    cy.startRun({ heroId: "warrior" })
    // Bolts hurt; the spec is about the tools, not about surviving.
    cy.bridgeEmit("cmd:debug-invulnerable", {})

    cy.get('[data-testid="dev-controls-toggle"]').click()

    // Cycle the type button until it shows shaman (grunt, runner, brute, swarmer, shaman).
    for (let press = 0; press < TYPE_CYCLE_LIMIT; press++) {
      cy.get('[data-testid="dev-type-cycle"]').then(($button) => {
        if (!$button.text().includes("shaman")) cy.wrap($button).click()
      })
    }
    cy.get('[data-testid="dev-type-cycle"]').should("contain.text", "shaman")

    cy.get('[data-testid="dev-spawn-10"]').click()

    cy.get('[data-testid="dev-combat-bolts"]', { timeout: BOLTS_TIMEOUT_MS }).should(($line) => {
      expect(boltsAlive($line.text()), "bolts alive").to.be.greaterThan(0)
    })

    cy.get('[data-testid="dev-force-type"]').click()
    cy.get('[data-testid="dev-force-type"]').should("contain.text", "Forced: shaman")
    cy.get('[data-testid="dev-clear-force"]').click()
    cy.get('[data-testid="dev-force-type"]').should("not.contain.text", "Forced")

    cy.get('[data-testid="dev-combat-kpm"]').should("exist")
  })
})
