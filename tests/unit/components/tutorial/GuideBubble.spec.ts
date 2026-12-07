import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { GuideBubble } from "@/components/meta/tutorial/GuideBubble"
import spriteUrl from "@/assets/guide/guide-sprite.webp"
import { GUIDE_NAME, GUIDE_SPRITE, TUTORIAL_LABELS } from "@/data/tutorial.config"
import { guideBubblePalette } from "@/styles/tokens"
import type { TutorialLine } from "@/types/tutorial"

// Feature 044 T007 (contracts/tutorial-ui.md U4; FR-001, FR-005, FR-009 to FR-012): the guide's
// picture and bubble.

const tapLine: TutorialLine = {
  id: "welcome-1",
  text: "Hello there!",
  target: null,
  wait: "tap",
  interactive: false,
  // Revision 1: lines gain `tab` / `opensTab`
  tab: "battle",
  opensTab: null,
}
const buttonLine: TutorialLine = {
  ...tapLine,
  id: "heroes-pick",
  wait: "button",
  interactive: true,
}
const startLine: TutorialLine = { ...tapLine, id: "start-1", wait: "start" }
// Revision 1 (FR-054): a line that waits for the player to open a tab.
const tabLine: TutorialLine = {
  ...tapLine,
  id: "closing-tab",
  target: "tabCharacter",
  wait: "tab",
  interactive: true,
  tab: null,
  opensTab: "character",
}

let wrapper: VueWrapper | null = null

const mountBubble = (
  line: TutorialLine,
  props: { lineDone?: boolean; readyDisabled?: boolean } = {}
) => {
  wrapper = mount(GuideBubble, {
    attachTo: document.body,
    props: { line, revealAll: false, lineDone: false, readyDisabled: false, ...props },
  })
  return wrapper
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1)
  vi.stubGlobal("cancelAnimationFrame", () => undefined)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.unstubAllGlobals()
})

describe("GuideBubble", () => {
  it("shows the guide's name and picture alt", () => {
    const view = mountBubble(tapLine)
    expect(view.find('[data-testid="tutorial-guide"]').exists()).toBe(true)
    expect(view.get('[data-testid="tutorial-guide-name"]').text()).toBe(GUIDE_NAME)
    const picture = view.get('[data-testid="tutorial-guide-picture"]')
    expect(picture.attributes("alt")).toBe(GUIDE_NAME)
    expect(picture.attributes("draggable")).toBe("false")
  })

  it("passes the line id to the line element", () => {
    const view = mountBubble(tapLine)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-line-id")).toBe("welcome-1")
  })

  // Revision 1, FR-047: Skip is an overlay button
  it.each([
    ["tap", tapLine],
    ["button", buttonLine],
    ["start", startLine],
  ])("never shows Skip in the bubble on a %s line", (_name, line) => {
    const view = mountBubble(line, { lineDone: true })
    expect(view.find('[data-testid="tutorial-skip"]').exists()).toBe(false)
    expect(view.text()).not.toContain(TUTORIAL_LABELS.skip)
  })

  it("shows the continue mark only when done on a tap line", () => {
    expect(mountBubble(tapLine).find('[data-testid="tutorial-continue"]').exists()).toBe(false)
    wrapper?.unmount()
    const done = mountBubble(tapLine, { lineDone: true })
    const mark = done.get('[data-testid="tutorial-continue"]')
    expect(mark.attributes("aria-label")).toBe(TUTORIAL_LABELS.continueHint)
    expect(done.find('[data-testid="tutorial-ready"]').exists()).toBe(false)
  })

  it("shows Ready only when done on a button line, and no continue mark", () => {
    expect(mountBubble(buttonLine).find('[data-testid="tutorial-ready"]').exists()).toBe(false)
    wrapper?.unmount()
    const done = mountBubble(buttonLine, { lineDone: true })
    expect(done.get('[data-testid="tutorial-ready"]').text()).toBe(TUTORIAL_LABELS.ready)
    expect(done.find('[data-testid="tutorial-continue"]').exists()).toBe(false)
  })

  it("shows neither mark nor button on a finished start line", () => {
    const view = mountBubble(startLine, { lineDone: true })
    expect(view.find('[data-testid="tutorial-continue"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-ready"]').exists()).toBe(false)
  })

  // Revision 1 (FR-054): a tab line moves on when its tab opens, never by a tap or a button.
  it("shows neither mark nor button on a finished tab line", () => {
    const view = mountBubble(tabLine, { lineDone: true })
    expect(view.find('[data-testid="tutorial-continue"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-ready"]').exists()).toBe(false)
  })

  it("disables Ready with readyDisabled", () => {
    const view = mountBubble(buttonLine, { lineDone: true, readyDisabled: true })
    expect(view.get('[data-testid="tutorial-ready"]').attributes("disabled")).toBeDefined()
  })

  // Revision 1, FR-047: Skip is an overlay button. "emits skip on a Skip click without bubbling the
  // click" is removed with the emit; its no-bubbling check moved to the overlay's Skip
  // (TutorialOverlay.spec.ts).
  it("declares no skip emit", () => {
    expect(GuideBubble.emits).not.toContain("skip")
  })

  it("does not bubble a Ready click to a parent listener", async () => {
    const parentClick = vi.fn()
    const host = document.createElement("div")
    host.addEventListener("click", parentClick)
    document.body.appendChild(host)
    wrapper = mount(GuideBubble, {
      attachTo: host,
      props: { line: buttonLine, revealAll: false, lineDone: true, readyDisabled: false },
    })
    await wrapper.get('[data-testid="tutorial-ready"]').trigger("click")
    expect(wrapper.emitted("ready")).toHaveLength(1)
    expect(parentClick).not.toHaveBeenCalled()
    wrapper.unmount()
    wrapper = null
    host.remove()
  })

  it("lets a click on the bubble itself bubble up (it counts as a tap)", async () => {
    const parentClick = vi.fn()
    const host = document.createElement("div")
    host.addEventListener("click", parentClick)
    document.body.appendChild(host)
    wrapper = mount(GuideBubble, {
      attachTo: host,
      props: { line: tapLine, revealAll: false, lineDone: false, readyDisabled: false },
    })
    await wrapper.get('[data-testid="tutorial-guide"]').trigger("click")
    expect(parentClick).toHaveBeenCalledTimes(1)
    wrapper.unmount()
    wrapper = null
    host.remove()
  })

  it("emits done when the typewriter finishes the line", async () => {
    const view = mountBubble(tapLine)
    await view.setProps({ revealAll: true })
    expect(view.emitted("done")).toHaveLength(1)
  })

  // Revision 1, FR-052: the creature is the animated sprite strip in a frame box.
  it("shows the sprite strip in a frame box, creature before bubble", () => {
    const view = mountBubble(tapLine)
    const picture = view.get('[data-testid="tutorial-guide-picture"]')
    expect(picture.attributes("src")).toBe(spriteUrl)
    expect(picture.attributes("alt")).toBe(GUIDE_NAME)
    const frame = picture.element.parentElement as HTMLElement
    expect(frame).not.toBe(view.get('[data-testid="tutorial-guide"]').element)
    expect(frame.parentElement).toBe(view.get('[data-testid="tutorial-guide"]').element)
    const block = view.get('[data-testid="tutorial-guide"]').element
    const bubble = view.get('[data-testid="tutorial-guide-name"]').element.parentElement as HTMLElement
    expect(Array.from(block.children).indexOf(frame)).toBeLessThan(
      Array.from(block.children).indexOf(bubble)
    )
  })

  it("sizes the frame box from GUIDE_SPRITE and the strip from its frame count", () => {
    const view = mountBubble(tapLine)
    const picture = view.get('[data-testid="tutorial-guide-picture"]').element as HTMLElement
    const frame = picture.parentElement as HTMLElement
    const frameStyle = getComputedStyle(frame)
    expect(frameStyle.width).toBe("88px")
    expect(frameStyle.overflow).toBe("hidden")
    expect(frameStyle.aspectRatio.replace(/\s/g, "")).toBe(
      `${GUIDE_SPRITE.frameWidth}/${GUIDE_SPRITE.frameHeight}`
    )
    expect(getComputedStyle(picture).width).toBe(`${GUIDE_SPRITE.frames * 100}%`)
  })

  it("draws the bubble opaque on the palette with a 0.125rem edge, and a two-triangle tail", () => {
    const view = mountBubble(tapLine)
    const bubble = view.get('[data-testid="tutorial-guide-name"]').element.parentElement as HTMLElement
    const style = getComputedStyle(bubble)
    expect(style.backgroundColor.toLowerCase()).toBe(guideBubblePalette.background)
    expect(style.borderWidth).toBe("2px")
    expect(style.position).toBe("relative")
    // happy-dom does not compute pseudo-element styles: read the rules Emotion wrote instead.
    const rules = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules).map((rule) => rule.cssText))
      .concat(Array.from(document.querySelectorAll("style")).map((node) => node.textContent ?? ""))
      .join("\n")
    const bubbleClass = Array.from(bubble.classList).find((name) => name.startsWith("css-")) ?? ""
    expect(bubbleClass).not.toBe("")
    expect(rules).toContain(`.${bubbleClass}::before`)
    expect(rules).toContain(`.${bubbleClass}::after`)
  })

  it.each([
    ["tap", tapLine, "tutorial-continue"],
    ["button", buttonLine, "tutorial-ready"],
  ])("keeps a fixed-height actions row on a %s line, before and after it finishes", (_n, line) => {
    const row = (done: boolean): string => {
      wrapper?.unmount()
      const view = mountBubble(line, { lineDone: done })
      const text = view.get('[data-testid="tutorial-line"]').element
      return getComputedStyle(text.nextElementSibling as HTMLElement).height
    }
    expect(row(false)).toBe(row(true))
    expect(row(false)).not.toBe("")
  })

  it.each([
    ["start", startLine],
    ["tab", tabLine],
  ])("has no actions row on a %s line", (_n, line) => {
    const view = mountBubble(line)
    const text = view.get('[data-testid="tutorial-line"]').element
    expect(text.nextElementSibling).toBeNull()
  })
})

// Revision 1, FR-052: nothing imports the deleted stand-in picture.
describe("guide.webp", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? sources(path) : /\.(ts|tsx|vue)$/.test(name) ? [path] : []
    })

  it("is imported by no file in src", () => {
    const offenders = sources(join(import.meta.dirname, "../../../../src")).filter((file) =>
      /guide\.webp/.test(readFileSync(file, "utf8"))
    )
    expect(offenders).toEqual([])
  })
})
