import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { readFileSync } from "node:fs"
import { inject } from "vitest"
import * as schema from "../../src/db/schema"

export interface TestDb {
  db: ReturnType<typeof createDrizzle>
  client: PGlite
  close: () => Promise<void>
}

function createDrizzle(client: PGlite) {
  return drizzle(client, { schema })
}

// Every test loads its own copy of the template dump that globalSetup migrated once, so data
// stays isolated while the slow setup is paid once per run.
export async function createTestDb(): Promise<TestDb> {
  const file = inject("pgliteTemplate")
  const client = new PGlite({ loadDataDir: new Blob([readFileSync(file)]) })
  await client.waitReady
  return { db: createDrizzle(client), client, close: () => client.close() }
}
