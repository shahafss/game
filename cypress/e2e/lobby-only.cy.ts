/**
 * Lobby-Only Smoke Tests
 * Validates the lobby meta-layer without starting a run.
 * Fastest class of smoke test — covers hero quick-sync and lobby state.
 */

const HERO_SYNC_KEY = "gem-survivor.hero"
const SAVE_KEY = "gem-survivor.save.v1"

describe("Lobby — hero selection quick-sync", () => {
  beforeEach(() => {
    cy.clearLocalStorage()
    cy.visit("/")
    cy.get('[data-testid="home-root"]').should("be.visible")
  })

  it("persists selected hero synchronously so reload restores it", () => {
    // Click archer hero card
    cy.get('[data-testid="hero-card-archer"]').click()

    // The hero sync key should be written synchronously (no debounce)
    cy.window().then((win) => {
      const stored = win.localStorage.getItem(HERO_SYNC_KEY)
      expect(stored).to.eq("archer")
    })

    // Reload and verify hero selection is restored
    cy.reload()
    cy.get('[data-testid="home-root"]').should("be.visible")

    // The archer card should be in the center (active) position
    cy.get('[data-testid="hero-card-archer"]').should("have.attr", "aria-pressed", "true")
  })

  it("does NOT show ResumeRunModal when no activeRun is persisted", () => {
    cy.get('[data-testid="resume-run-modal"]').should("not.exist")
  })

  it("shows ResumeRunModal when activeRun is seeded in localStorage", () => {
    // Pre-seed a minimal activeRun in localStorage
    const snapshot = {
      stageId: "stage_1",
      difficulty: "normal",
      elapsedTime: 60000,
      heroPosition: { x: 400, y: 300 },
      currentHp: 70,
      currentXp: 50,
      currentLevel: 2,
      collectedGold: 100,
      activeUpgrades: ["sharper_strikes"],
      currentWave: 2,
      enemies: [],
      loot: [],
      pendingLevelUpChoices: null,
    }
    const save = {
      version: 1,
      gold: 0,
      diamonds: 0,
      passivePoints: 0,
      inventory: [],
      heroEquipment: {},
      selectedHeroId: "warrior",
      heroProgression: {},
      skillTree: {},
      highestWave: 0,
      updatedAt: Date.now(),
      unlockedStages: ["stage_1"],
      selectedStage: "stage_1",
      selectedDifficulty: "normal",
      activeRun: snapshot,
    }

    cy.window().then((win) => {
      win.localStorage.setItem(SAVE_KEY, JSON.stringify(save))
    })

    cy.reload()
    cy.get('[data-testid="resume-run-modal"]').should("be.visible")
  })
})
