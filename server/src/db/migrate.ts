import { join } from "node:path"
import type { MigrationConfig } from "drizzle-orm/migrator"

// Resolved from __dirname so it works from src/ (tests) and from dist/ (production): both sit
// two levels below server/. Each driver runs it with its own migrator: node-postgres in main.ts,
// PGlite in test/helpers/testDb.ts.
export const migrationsConfig: MigrationConfig = {
  migrationsFolder: join(__dirname, "..", "..", "drizzle"),
}
