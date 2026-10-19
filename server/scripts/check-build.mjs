// Post-build check (research R1): fails the build when the shared rules layer is missing from
// dist/, or when an `@/` alias was left unrewritten (it would crash at run time).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const DIST_DIR = join(SERVER_DIR, "dist")
const REQUIRED_FILE = join(DIST_DIR, "shared", "data", "heroes.config.js")
const UNREWRITTEN_ALIAS = 'require("@/'

function listFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    const fullPath = join(directory, name)
    return statSync(fullPath).isDirectory() ? listFiles(fullPath) : [fullPath]
  })
}

const problems = []

if (!existsSync(REQUIRED_FILE)) {
  problems.push(`missing ${REQUIRED_FILE}`)
}

if (existsSync(DIST_DIR)) {
  for (const filePath of listFiles(DIST_DIR)) {
    if (!filePath.endsWith(".js")) continue
    if (readFileSync(filePath, "utf8").includes(UNREWRITTEN_ALIAS)) {
      problems.push(`unrewritten alias ${UNREWRITTEN_ALIAS} in ${filePath}`)
    }
  }
} else {
  problems.push(`missing ${DIST_DIR}`)
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`check-build: ${problem}`)
  process.exit(1)
}

console.log("check-build: ok")
