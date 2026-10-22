// Copies the client's shared rules layer (src/types and src/data) into server/src/shared so the
// server can import it through the `@/*` alias (research R1). The copy is gitignored and never
// edited by hand: it is deleted and recreated on every run, so a stale copy cannot be used.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const CLIENT_SRC_DIR = resolve(SERVER_DIR, "..", "src")
const SHARED_DIR = join(SERVER_DIR, "src", "shared")
const SHARED_FOLDERS = ["types", "data"]

rmSync(SHARED_DIR, { recursive: true, force: true })
mkdirSync(SHARED_DIR, { recursive: true })

for (const folder of SHARED_FOLDERS) {
  const sourceDir = join(CLIENT_SRC_DIR, folder)
  if (!existsSync(sourceDir)) {
    console.error(`sync-shared: missing ${sourceDir}`)
    process.exit(1)
  }
  cpSync(sourceDir, join(SHARED_DIR, folder), { recursive: true })
}

console.log(`sync-shared: copied ${SHARED_FOLDERS.join(", ")} into ${SHARED_DIR}`)
