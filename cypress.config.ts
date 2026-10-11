import { defineConfig } from "cypress"

export default defineConfig({
  e2e: {
    baseUrl: "http://localhost:5173",
    specPattern: "cypress/e2e/**/*.cy.ts",
    supportFile: "cypress/support/e2e.ts",
    // Mobile-first viewport per CLAUDE.md
    viewportWidth: 390,
    viewportHeight: 844,
    video: false,
    screenshotOnRunFailure: true,
    defaultCommandTimeout: 8000,
    // Give Phaser WebGL time to boot
    pageLoadTimeout: 30000,
    setupNodeEvents(on) {
      on("task", {
        // Prints a diagnostic line to the terminal (and the CI job log) from a spec.
        log(message: string) {
          console.log(message)
          return null
        },
      })
    },
  },
})
