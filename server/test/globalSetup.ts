import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TestProject } from "vitest/node"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { migrationsConfig } from "../src/db/migrate"
import * as schema from "../src/db/schema"

declare module "vitest" {
  export interface ProvidedContext {
    /** Path of the migrated PGlite template dump (see test/helpers/testDb.ts). */
    pgliteTemplate: string
  }
}

// Runs the migrations once for the whole run and saves the database as a dump. Each test loads
// its own copy (test/helpers/testDb.ts), so the slow setup is paid once, not per file or test.
export default async function setup(project: TestProject): Promise<() => void> {
  const directory = mkdtempSync(join(tmpdir(), "gem-pglite-"))
  const client = new PGlite()
  await migrate(drizzle(client, { schema }), migrationsConfig)
  const dump = await client.dumpDataDir("none")
  await client.close()
  const file = join(directory, "template.tar")
  writeFileSync(file, Buffer.from(await dump.arrayBuffer()))
  project.provide("pgliteTemplate", file)
  return () => rmSync(directory, { recursive: true, force: true })
}
