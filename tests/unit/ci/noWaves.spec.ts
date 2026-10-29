import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join, relative, sep } from "node:path"

// Feature 015 (research R13, FR-039): the game has no waves any more. Any mention of the word in
// code, strings or comments under src/ and server/src/ fails this test, so a leftover name such as
// a wave type or a "highest wave" field cannot slip back in. The generated server/src/shared copy
// is skipped.

const ROOT = process.cwd()
const SCANNED_FOLDERS = ["src", join("server", "src")]
const SKIPPED_FOLDER = join("server", "src", "shared")
const SOURCE_PATTERN = /\.(ts|tsx|vue|json|css|html)$/
const WAVE_PATTERN = /wave/i

/** An allowed mention needs the file, a pattern for the line and a reason. Empty on purpose. */
interface AllowedMention {
  file: string
  linePattern: RegExp
  reason: string
}
const ALLOW_LIST: readonly AllowedMention[] = []

const sourceFilesIn = (folder: string): string[] =>
  readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && SOURCE_PATTERN.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((filePath) => !relative(ROOT, filePath).startsWith(SKIPPED_FOLDER + sep))

const isAllowed = (file: string, line: string): boolean =>
  ALLOW_LIST.some((entry) => entry.file === file && entry.linePattern.test(line))

describe("no waves", () => {
  it("never mentions the word 'wave' in src/ or server/src/", () => {
    const hits: string[] = []
    let scannedFileCount = 0
    for (const folder of SCANNED_FOLDERS) {
      for (const filePath of sourceFilesIn(folder)) {
        const file = relative(ROOT, filePath)
        scannedFileCount += 1
        readFileSync(filePath, "utf8")
          .split("\n")
          .forEach((line, index) => {
            if (WAVE_PATTERN.test(line) && !isAllowed(file, line)) {
              hits.push(`${file}:${index + 1}: ${line.trim()}`)
            }
          })
      }
    }

    // A broken folder list or glob must not pass by scanning nothing.
    expect(scannedFileCount).toBeGreaterThan(100)
    expect(hits).toEqual([])
  })

  it("keeps the allow list empty or every entry reasoned", () => {
    for (const entry of ALLOW_LIST) expect(entry.reason.length).toBeGreaterThan(0)
  })
})
