import { describe, expect, it } from "vitest"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"
import { GUIDE_SPRITE } from "@/data/tutorial.config"

// Feature 044 T007 (research R11, FR-041, FR-042, SC-009) and T026 (research R26, FR-052): the guide's
// picture is one sprite strip at a fixed path, small enough to download with the lobby, with its
// sources note beside it.
//
// The default test environment is used (not "node"): tests/setup.ts needs a window.

const GUIDE_DIR = join(import.meta.dirname, "../../../../src/assets/guide")
const MAX_BYTES = 150 * 1024
const IMAGE_FILE = /\.(webp|png|jpe?g|gif|svg)$/i

describe("guide picture", () => {
  // Revision 1, FR-052: the sprite strip replaces the stand-in; the budget covers every image in the folder
  it("keeps every image in the folder within 150 KB together", () => {
    const total = readdirSync(GUIDE_DIR)
      .filter((name) => IMAGE_FILE.test(name))
      .reduce((sum, name) => sum + statSync(join(GUIDE_DIR, name)).size, 0)
    expect(total).toBeLessThanOrEqual(MAX_BYTES)
  })

  it("has the sprite strip: frames side by side, with an alpha channel", async () => {
    const file = join(GUIDE_DIR, "guide-sprite.webp")
    expect(existsSync(file)).toBe(true)
    const metadata = await sharp(file).metadata()
    expect(metadata.width).toBe(GUIDE_SPRITE.frames * GUIDE_SPRITE.frameWidth)
    expect(metadata.height).toBe(GUIDE_SPRITE.frameHeight)
    expect(metadata.width).toBe(4320)
    expect(metadata.hasAlpha).toBe(true)
  })

  it("has a SOURCES.md beside it that names the pack and its licence", () => {
    const file = join(GUIDE_DIR, "SOURCES.md")
    expect(existsSync(file)).toBe(true)
    const text = readFileSync(file, "utf8")
    expect(text).toContain("781198")
    expect(text).toContain("craftpix.net/file-licenses")
  })
})
