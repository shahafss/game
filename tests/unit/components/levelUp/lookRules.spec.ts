import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// Feature 030 (T016, FR-021, FR-022): mechanical look rules, checked on the source text of the
// level-up screen. The rest of the audit (gradients, glow, keyframe properties) is a manual review.

const ROOT = join(__dirname, "../../../..")
const LEVEL_UP_DIR = join(ROOT, "src/components/game/levelUp")
const MODAL_FILE = join(ROOT, "src/components/game/LevelUpModal.tsx")

const sources = [
  ...readdirSync(LEVEL_UP_DIR)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(LEVEL_UP_DIR, name)),
  MODAL_FILE,
].map((path) => ({ name: path.slice(ROOT.length + 1), text: readFileSync(path, "utf8") }))

const MIN_FONT_REM = 0.6875

describe("level-up screen look rules", () => {
  it("scans the expected files", () => {
    expect(sources.length).toBeGreaterThanOrEqual(6)
  })

  it.each(sources.map((source) => [source.name, source.text]))("%s has no emoji", (_name, text) => {
    expect(/\p{Extended_Pictographic}/u.test(text)).toBe(false)
  })

  it.each(sources.map((source) => [source.name, source.text]))(
    "%s has no backdropFilter, willChange, rAF or interval",
    (_name, text) => {
      expect(text).not.toMatch(/backdropFilter|willChange|will-change/)
      expect(text).not.toMatch(/requestAnimationFrame|setInterval/)
    }
  )

  it.each(sources.map((source) => [source.name, source.text]))(
    "%s has no letter-spaced uppercase labels and no hex colours",
    (_name, text) => {
      expect(text).not.toMatch(/textTransform:\s*["']uppercase["']/)
      expect(text).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  )

  it.each(sources.map((source) => [source.name, source.text]))(
    "%s has no font size below 0.6875 rem",
    (_name, text) => {
      const remSizes = Array.from(text.matchAll(/fontSize:\s*"([\d.]+)rem"/g)).map((match) =>
        Number(match[1])
      )
      const pxSizes = Array.from(text.matchAll(/fontSize:\s*"([\d.]+)px"/g)).map((match) =>
        Number(match[1])
      )
      for (const size of remSizes) expect(size).toBeGreaterThanOrEqual(MIN_FONT_REM)
      for (const size of pxSizes) expect(size).toBeGreaterThanOrEqual(11)
    }
  )

  it("only the modal scrim uses a raw rgba (research R9)", () => {
    for (const source of sources) {
      const matches = source.text.match(/rgba\(/g) ?? []
      expect(matches.length, source.name).toBe(source.name.endsWith("LevelUpModal.tsx") ? 1 : 0)
    }
  })

  it("every file using a levelUpMotion keyframe also uses its reducedMotion fragment", () => {
    for (const source of sources) {
      if (source.name.endsWith("levelUpMotion.ts")) continue
      const usesKeyframe = /\b\w+Keyframes\b/.test(source.text.replace(/^import[\s\S]*?from/gm, ""))
      if (!usesKeyframe) continue
      expect(source.text, source.name).toMatch(/reducedMotion(Out)?\b/)
    }
  })

  // Feature 030 Revision 1: FR-027, no parchment plates
  /** Every `background:` value of a source, up to the next property (so a multi-line ternary counts). */
  const backgroundValues = (text: string): string[] =>
    Array.from(
      text.matchAll(/\bbackground:\s*([\s\S]*?)(?=,\s*\n\s*[A-Za-z"&@][\w"&@: .()-]*:)/g)
    ).map((match) => match[1])

  const sourceOf = (fileName: string): string => {
    const found = sources.find((source) => source.name.endsWith(fileName))
    if (found === undefined) throw new Error(`missing source ${fileName}`)
    return found.text
  }
  const offerCardSource = sourceOf("OfferCard.tsx")
  const modalSource = sourceOf("LevelUpModal.tsx")

  it.each([
    ["OfferCard.tsx", offerCardSource],
    ["LevelUpModal.tsx", modalSource],
  ])("%s uses no parchment as a background", (_name, text) => {
    const values = backgroundValues(text)
    expect(values.length).toBeGreaterThan(0)
    for (const value of values) expect(value).not.toContain("colors.parchment")
  })

  it("the skill name plate is bronze with gold text", () => {
    const start = offerCardSource.indexOf("const namePlateStyle =")
    expect(start).toBeGreaterThan(-1)
    // Only the namePlateStyle function: up to its closing brace line
    const plate = offerCardSource.slice(start, offerCardSource.indexOf("\n}\n", start))
    expect(backgroundValues(plate).join("\n")).toContain("colors.bronze")
    expect(plate).toMatch(/\bcolor:[^\n]*colors\.gold/)
  })

  // feature 030 Revision 2 (FR-008, research R16): no strip above the name banner
  it("OfferCard.tsx has no TAG_BAND", () => {
    expect(offerCardSource).not.toContain("TAG_BAND")
  })

  it("the New tag sits on the top-left corner, mirroring the socket's right/bottom", () => {
    const block = offerCardSource.slice(offerCardSource.indexOf("const newTagStyle"))
    const tag = block.slice(0, block.indexOf("\n})"))
    expect(tag).toMatch(/\btop:/)
    expect(tag).toMatch(/\bleft:/)
    expect(tag).not.toMatch(/\bright:/)
    expect(tag).not.toMatch(/\bbottom:/)
  })

  it("the hover block eases the lift with HOVER_LIFT_MS outside the hover object", () => {
    const start = offerCardSource.indexOf('"@media (hover: hover)"')
    expect(start).toBeGreaterThan(-1)
    const block = offerCardSource.slice(start, offerCardSource.indexOf("}\n", start + 200) + 40)
    const hoverIndex = block.indexOf('"&:hover"')
    const transitionIndex = block.indexOf("transition")
    expect(transitionIndex).toBeGreaterThan(-1)
    expect(block).toMatch(/transition:[^\n]*HOVER_LIFT_MS/)
    // The transition sits beside "&:hover", not inside its braces
    const hoverObject = block.slice(hoverIndex, block.indexOf("}", hoverIndex) + 1)
    expect(hoverObject).not.toContain("transition")
    expect(offerCardSource).toMatch(/prefers-reduced-motion: reduce\)": \{[^}]*transition: "none"/)
  })

  it("the title plate hides the glint and uses a still frame under reduced motion", () => {
    const plateStart = modalSource.indexOf("const titlePlateStyle =")
    const plate = modalSource.slice(plateStart, modalSource.indexOf("\n})\n", plateStart))
    const reduced = plate.slice(plate.indexOf("prefers-reduced-motion: reduce"))
    expect(plate).toContain("colors.bronzeRim")
    expect(plate).toContain("titleGlintKeyframes")
    expect(plate).toMatch(/TITLE_GLINT_MS\}ms linear infinite/)
    expect(reduced).toContain("::before")
    expect(reduced).toMatch(/display:\s*"none"/)
    expect(reduced).toContain("colors.accent")
  })
})

// Feature 030 Revision 1 (T023, FR-021, FR-022): the same mechanical rules for the acquired-skill
// icons (src/components/game/acquiredSkills). Self-contained so it does not touch the block above.
describe("acquired-skill icons look rules", () => {
  const ACQUIRED_DIR = join(ROOT, "src/components/game/acquiredSkills")
  const acquiredSources = readdirSync(ACQUIRED_DIR)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => ({ name, text: readFileSync(join(ACQUIRED_DIR, name), "utf8") }))

  it("scans the icon row and its view model", () => {
    expect(acquiredSources.map((source) => source.name).sort()).toEqual([
      "AcquiredSkillIcons.tsx",
      "acquiredSkills.ts",
    ])
  })

  it("has no emoji, backdropFilter, willChange, hex colour or raw rgba", () => {
    for (const source of acquiredSources) {
      expect(/\p{Extended_Pictographic}/u.test(source.text), source.name).toBe(false)
      expect(source.text, source.name).not.toMatch(/backdropFilter|willChange|will-change/)
      expect(source.text, source.name).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(source.text, source.name).not.toMatch(/rgba\(/)
    }
  })

  // feature 030 Revision 2: the floating tooltip's dynamic top and arrow left are inline styles
  // (Principle IV allows dynamic positions), so the rule allows exactly the sprite style and those two
  it("uses an inline style only for the sprite, the bubble top and the arrow left", () => {
    for (const source of acquiredSources) {
      const inlineStyles = source.text.match(/style=.{0,30}/g) ?? []
      for (const attribute of inlineStyles) {
        expect(attribute, source.name).toMatch(
          /^style=\{(cardIconStyle\(|bubbleTopStyle\(|arrowLeftStyle\()/
        )
      }
    }
  })

  it("floats the bubble: absolute bubble, relative wrapper, a z-index", () => {
    const text =
      acquiredSources.find((source) => source.name === "AcquiredSkillIcons.tsx")?.text ?? ""
    const rootStart = text.indexOf("const rootStyle =")
    const root = text.slice(rootStart, text.indexOf("\n})\n", rootStart))
    expect(root).toMatch(/position:\s*"relative"/)
    const bubbleStart = text.indexOf("const tooltipStyle =")
    const bubble = text.slice(bubbleStart, text.indexOf("\n})\n", bubbleStart))
    expect(bubble).toMatch(/position:\s*"absolute"/)
    expect(bubble).toMatch(/zIndex:/)
  })

  // feature 030 Revision 3 (R12c): fade-out on opacity/transform only, reduced-motion fallback, no selected outline
  it("fades the tooltip out on opacity and transform only, with a reduced-motion fallback", () => {
    const text =
      acquiredSources.find((source) => source.name === "AcquiredSkillIcons.tsx")?.text ?? ""
    const start = text.indexOf("const tooltipLeaveActiveStyle =")
    expect(start).toBeGreaterThan(-1)
    const leave = text.slice(start, text.indexOf("const tooltipLeaveToStyle", start))
    expect(leave).toMatch(/transition:\s*`opacity [^`]*transform [^`]*`/)
    expect(leave).not.toMatch(/\b(top|left|width|height|margin)\b\s*[ %\d]*ms/)
    expect(leave).toContain("prefers-reduced-motion: reduce")
    // feature 030 Revision 3: a fading bubble takes no pointer events (R12c)
    expect(leave).toMatch(/pointerEvents:\s*"none"/)
    const leaveToStart = text.indexOf("const tooltipLeaveToStyle")
    const leaveTo = text.slice(leaveToStart, text.indexOf("\n})\n", leaveToStart))
    expect(leaveTo).toMatch(/opacity:\s*0/)
    expect(leaveTo).toMatch(/translate3d/)
    expect(leaveTo).toContain("prefers-reduced-motion: reduce")
  })

  it("puts an outline on the icon only under focus-visible", () => {
    const text =
      acquiredSources.find((source) => source.name === "AcquiredSkillIcons.tsx")?.text ?? ""
    const start = text.indexOf("const iconStyle =")
    const icon = text.slice(start, text.indexOf("\n})\n", start))
    const outlines = icon.match(/outline:[^\n]*/g) ?? []
    expect(outlines).toHaveLength(2)
    expect(outlines[0]).toMatch(/"none"/)
    expect(icon).toMatch(/"&:focus-visible": \{ outline:/)
    // feature 030 Revision 3: no selected look may come back through aria-expanded either
    expect(icon).not.toMatch(/aria-expanded/)
    expect(text).not.toMatch(/iconOpenStyle|isOpen \?[^\n]*outline/)
  })

  it("has no font size below 0.6875 rem", () => {
    for (const source of acquiredSources) {
      const sizes = Array.from(source.text.matchAll(/fontSize:\s*"([\d.]+)rem"/g)).map((match) =>
        Number(match[1])
      )
      for (const size of sizes) expect(size, source.name).toBeGreaterThanOrEqual(MIN_FONT_REM)
    }
  })

  it("uses the reducedMotion fragment wherever it uses a keyframe", () => {
    for (const source of acquiredSources) {
      const usesKeyframe = /\b\w+Keyframes\b/.test(source.text.replace(/^import[\s\S]*?from/gm, ""))
      if (!usesKeyframe) continue
      expect(source.text, source.name).toMatch(/reducedMotion(Out)?\b/)
    }
  })
})
