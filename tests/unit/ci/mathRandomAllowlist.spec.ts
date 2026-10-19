import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

// Feature 007 (research R3, Principle IX): every random call that can change a run's result must
// come from the seeded RunRandom streams. A call that only changes how the run looks may keep
// Math.random or Phaser's helpers, but its line must say so with an end-of-line marker.

const ROOT = process.cwd()
const ALLOWED_MARKERS = ["// visual-only random", "// dev-only random"]
const GAME_RANDOM_PATTERN = /Math\.random|Phaser\.Math\.Between|Phaser\.Math\.FloatBetween|Phaser\.Math\.RND|\.RND\./
const DATA_RANDOM_PATTERN = /Math\.random/

const sourceFilesIn = (folder: string): string[] =>
  readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))

const findLines = (folder: string, pattern: RegExp): { location: string; line: string }[] => {
  const hits: { location: string; line: string }[] = []
  for (const filePath of sourceFilesIn(folder)) {
    const lines = readFileSync(filePath, "utf8").split("\n")
    lines.forEach((line, index) => {
      if (pattern.test(line)) {
        hits.push({ location: `${relative(ROOT, filePath)}:${index + 1}`, line: line.trimEnd() })
      }
    })
  }
  return hits
}

describe("random call allowlist", () => {
  it("marks every Math.random or Phaser random helper under src/game as visual-only or dev-only", () => {
    const unmarked = findLines("src/game", GAME_RANDOM_PATTERN).filter(
      ({ line }) => !ALLOWED_MARKERS.some((marker) => line.endsWith(marker))
    )

    expect(unmarked.map(({ location }) => location)).toEqual([])
  })

  it("has no Math.random anywhere under src/data", () => {
    const hits = findLines("src/data", DATA_RANDOM_PATTERN)

    expect(hits.map(({ location }) => location)).toEqual([])
  })
})
