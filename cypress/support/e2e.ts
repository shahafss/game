// Cypress support file — loaded before every spec.
// Import custom commands so they are available globally.
import "./commands"
import { AUTH_STORAGE_KEY, buildSeedAuthRecord } from "./storage"

// Existing specs start from blank storage and must not see the welcome screen (research R14).
// Seed "welcome seen, no account" only when the key is absent, so a spec's own seed (which runs
// after this hook) and a cy.reload() both keep what they stored. Tokens are never written.
Cypress.on("window:before:load", (win) => {
  if (win.localStorage.getItem(AUTH_STORAGE_KEY) !== null) return
  win.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(buildSeedAuthRecord()))
})
