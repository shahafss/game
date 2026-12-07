import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { TutorialOverlay } from "@/components/meta/tutorial/TutorialOverlay"
import { dimPanels, holeCorners } from "@/components/meta/tutorial/tutorialLayout"
import type { Box } from "@/components/meta/tutorial/tutorialLayout"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { applyServerState, clearState } from "@/composables/useGameState"
import { useRunSession } from "@/composables/useRunSession"
import { beginLobbyVisit, endLobbyVisit, useTutorial } from "@/composables/useTutorial"
import { TUTORIAL_LABELS } from "@/data/tutorial.config"
import { zIndex } from "@/styles/tokens"
import { buildPlayerStateDto } from "../../../helpers/playerStateFixture"
import type { PlayerStateOverrides } from "../../../helpers/playerStateFixture"

// Feature 044 T009 (research R6, R8; contracts/tutorial-ui.md U1, U2, U4, U5; FR-003, FR-004, FR-007,
// FR-015, FR-016, FR-019): the overlay with nothing lit. happy-dom gives zero-size boxes, so these
// tests check structure and calls, not pixels.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))
vi.mock("@/api/client", () => ({
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))
vi.mock("@/composables/useRunSync", async () => {
  const { ref: makeRef } = await import("vue")
  return { useRunSync: () => ({ runActive: makeRef(null) }) }
})

let wrapper: VueWrapper | null = null

const applyState = async (overrides: PlayerStateOverrides = {}): Promise<void> => {
  applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted", ...overrides }))
  await nextTick()
}

const mountOverlay = () => {
  wrapper = mount(TutorialOverlay, { attachTo: document.body })
  return wrapper
}

const lineId = (view: VueWrapper): string =>
  view.get('[data-testid="tutorial-line"]').attributes("data-line-id") ?? ""

const keyEvent = (type: "keydown" | "keyup", key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...init })

beforeEach(() => {
  sendActionMock.mockReset()
  sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
  useRunSession().resetRunState()
})

afterEach(async () => {
  wrapper?.unmount()
  wrapper = null
  clearState()
  await flushPromises()
  vi.restoreAllMocks()
})

describe("TutorialOverlay shows", () => {
  it("renders nothing while the tutorial is not shown", async () => {
    await applyState({ tutorialStep: "finished" })
    const view = mountOverlay()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-guide"]').exists()).toBe(false)
  })

  it("renders one dim panel, the guide and welcome-1 for a new account", async () => {
    await applyState()
    const view = mountOverlay()
    const root = view.get('[data-testid="tutorial-overlay"]')
    expect(root.attributes("data-phase")).toBe("tour")
    expect(root.attributes("data-target")).toBe("none")
    expect(view.findAll('[data-testid="tutorial-dim"]')).toHaveLength(1)
    expect(view.find('[data-testid="tutorial-guide"]').exists()).toBe(true)
    expect(lineId(view)).toBe("welcome-1")
  })

  it("never takes input itself and sits at the tutorial layer", async () => {
    await applyState()
    const root = mountOverlay().get('[data-testid="tutorial-overlay"]').element
    const style = getComputedStyle(root)
    expect(style.pointerEvents).toBe("none")
    expect(Number(style.zIndex)).toBe(zIndex.tutorial)
    expect(zIndex.tutorial).toBeGreaterThan(zIndex.overlay)
    expect(zIndex.tutorial).toBeLessThan(zIndex.modal)
  })

  // Revision 1, FR-048: the guide is placed on the left by `layoutTutorial`
  it("sizes the dim panel with inline pixel styles and puts the guide on a translate3d", async () => {
    await applyState()
    const view = mountOverlay()
    const dim = view.get('[data-testid="tutorial-dim"]')
    expect(dim.attributes("style")).toMatch(/width: 0px/)
    expect(dim.attributes("style")).toMatch(/left: 0px/)
    const slot = view.get('[data-testid="tutorial-guide"]').element.parentElement
    expect(slot?.getAttribute("data-testid")).toBe("tutorial-guide-slot")
    expect(slot?.getAttribute("style")).toMatch(/translate3d\([-\d.]+px, [-\d.]+px, 0\)/)
  })
})

describe("TutorialOverlay taps", () => {
  it("completes the appearing line on a dim click, then moves on after done", async () => {
    await applyState()
    const view = mountOverlay()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await nextTick()
    expect(lineId(view)).toBe("welcome-1")
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await nextTick()
    expect(lineId(view)).toBe("welcome-2")
  })

  it("counts a click on the guide block as a tap", async () => {
    await applyState()
    const view = mountOverlay()
    await view.get('[data-testid="tutorial-guide"]').trigger("click")
    await nextTick()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")
  })

  it("does not tap when the Skip button is clicked", async () => {
    await applyState()
    const view = mountOverlay()
    await view.get('[data-testid="tutorial-skip"]').trigger("click")
    await nextTick()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
  })
})

describe("TutorialOverlay keys", () => {
  it.each(["Enter", " "])("counts %j on window as a click and cancels it", async (key) => {
    await applyState()
    const view = mountOverlay()
    const event = keyEvent("keydown", key)
    document.body.dispatchEvent(event)
    await nextTick()
    expect(event.defaultPrevented).toBe(true)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")

    const second = keyEvent("keydown", key)
    document.body.dispatchEvent(second)
    await nextTick()
    expect(lineId(view)).toBe("welcome-2")
  })

  it("lets Enter through, and does not tap, when the target is inside the guide block", async () => {
    await applyState()
    const view = mountOverlay()
    const event = keyEvent("keydown", "Enter")
    view.get('[data-testid="tutorial-skip"]').element.dispatchEvent(event)
    await nextTick()
    expect(event.defaultPrevented).toBe(false)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
  })

  it("ignores a repeated key", async () => {
    await applyState()
    const view = mountOverlay()
    const event = keyEvent("keydown", "Enter", { repeat: true })
    document.body.dispatchEvent(event)
    await nextTick()
    expect(event.defaultPrevented).toBe(false)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
  })

  it("does not cancel another key", async () => {
    await applyState()
    const view = mountOverlay()
    const event = keyEvent("keydown", "a")
    document.body.dispatchEvent(event)
    await nextTick()
    expect(event.defaultPrevented).toBe(false)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
  })

  it("cancels a Space keyup outside the guide block without tapping, and lets one inside through", async () => {
    await applyState()
    const view = mountOverlay()
    const outside = keyEvent("keyup", " ")
    document.body.dispatchEvent(outside)
    await nextTick()
    expect(outside.defaultPrevented).toBe(true)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")

    const inside = keyEvent("keyup", " ")
    view.get('[data-testid="tutorial-skip"]').element.dispatchEvent(inside)
    expect(inside.defaultPrevented).toBe(false)
  })

  it("removes the key listeners when the overlay hides and on unmount", async () => {
    await applyState()
    const removeSpy = vi.spyOn(window, "removeEventListener")
    const view = mountOverlay()
    const removedTypes = () =>
      removeSpy.mock.calls.filter((call) => call[2] === true).map((call) => call[0])
    expect(removedTypes()).toEqual([])

    await applyState({ tutorialStep: "finished" })
    await nextTick()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(removedTypes()).toEqual(expect.arrayContaining(["keydown", "keyup"]))

    // Showing again and unmounting removes them again
    await applyState({ tutorialStep: "notStarted" })
    useTutorial().tap()
    removeSpy.mockClear()
    view.unmount()
    wrapper = null
    expect(removedTypes()).toEqual(expect.arrayContaining(["keydown", "keyup"]))
  })
})

// ─── Feature 044 T010 (research R6, R7; contracts/tutorial-ui.md U2, U4): lit targets ─────────────

const ROOT_RECT: Box = { left: 5, top: 7, width: 390, height: 844 }

/** Stubbed boxes in viewport coordinates, by `data-tutorial-target` / `data-tutorial-block` value. */
const targetRects = new Map<string, Box>()
const blockRects = new Map<string, Box>()
let rootRect: Box = ROOT_RECT
const addedElements: HTMLElement[] = []

const rectOf = (box: Box): DOMRect =>
  ({
    left: box.left,
    top: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
    x: box.left,
    y: box.top,
    width: box.width,
    height: box.height,
    toJSON: () => ({}),
  }) as DOMRect

const ZERO_BOX: Box = { left: 0, top: 0, width: 0, height: 0 }

// Revision 1, T029: the overlay also measures its safe box, its guide slot and Skip, the view area
// and single elements such as scrollers. Every call of `stubRects()` resets these.
interface Size {
  width: number
  height: number
}
const ZERO_SIZE: Size = { width: 0, height: 0 }
/** The side gutter of the overlay's safe box (`spacing.sm`), in px. */
const GUTTER_PX = 8
/** Stubbed boxes of single elements (scrollers, avoid boxes), checked first. */
const elementRects = new Map<Element, Box>()
/** The `data-tutorial-viewport` element's box; null = the root's box. */
let viewportRect: Box | null = null
/** The guide slot's and Skip's sizes (only their sizes are read). */
let guideSize: Size = ZERO_SIZE
let skipSize: Size = ZERO_SIZE
/**
 * The guide slot's size while its max-width is still `min(24rem, 0px)` (before the safe box is
 * measured, the guide is squeezed very tall in a browser); null = `guideSize` at any width.
 */
let squeezedGuideSize: Size | null = null

const guideSizeOf = (slot: Element): Size =>
  squeezedGuideSize !== null &&
  /max-width: min\(24rem, 0px\)/.test(slot.getAttribute("style") ?? "")
    ? squeezedGuideSize
    : guideSize

/** The root inset by the safe box's gutter (no safe-area insets in tests). */
const safeRectOf = (root: Box): Box => ({
  left: root.left + GUTTER_PX,
  top: root.top + GUTTER_PX,
  width: root.width - 2 * GUTTER_PX,
  height: root.height - 2 * GUTTER_PX,
})

const sizedAtRoot = (size: Size): Box => ({ left: rootRect.left, top: rootRect.top, ...size })

const stubRects = (): void => {
  elementRects.clear()
  viewportRect = null
  guideSize = ZERO_SIZE
  skipSize = ZERO_SIZE
  squeezedGuideSize = null
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element
  ): DOMRect {
    const own = elementRects.get(this)
    if (own !== undefined) return rectOf(own)
    const testId = this.getAttribute("data-testid")
    if (testId === "tutorial-overlay") return rectOf(rootRect)
    if (testId === "tutorial-safe-area") return rectOf(safeRectOf(rootRect))
    if (testId === "tutorial-guide-slot") return rectOf(sizedAtRoot(guideSizeOf(this)))
    if (testId === "tutorial-skip") return rectOf(sizedAtRoot(skipSize))
    if (this.hasAttribute("data-tutorial-viewport")) return rectOf(viewportRect ?? rootRect)
    const target = this.getAttribute("data-tutorial-target")
    if (target !== null) return rectOf(targetRects.get(target) ?? ZERO_BOX)
    const block = this.getAttribute("data-tutorial-block")
    if (block !== null) return rectOf(blockRects.get(block) ?? ZERO_BOX)
    return rectOf(ZERO_BOX)
  })
}

const addTarget = (name: string, box: Box, parent: HTMLElement = document.body): HTMLElement => {
  const element = document.createElement("div")
  element.setAttribute("data-tutorial-target", name)
  element.scrollIntoView = vi.fn()
  parent.appendChild(element)
  addedElements.push(element)
  targetRects.set(name, box)
  return element
}

const addBlock = (name: string, box: Box): HTMLElement => {
  const element = document.createElement("button")
  element.setAttribute("data-tutorial-block", name)
  document.body.appendChild(element)
  addedElements.push(element)
  blockRects.set(name, box)
  return element
}

/** The overlay's coordinates of a viewport box. */
const inRoot = (box: Box): Box => ({
  left: box.left - rootRect.left,
  top: box.top - rootRect.top,
  width: box.width,
  height: box.height,
})

const AREA: Box = { left: 0, top: 0, width: ROOT_RECT.width, height: ROOT_RECT.height }

const boxOf = (element: Element): Box => {
  const style = (element as HTMLElement).style
  return {
    left: parseFloat(style.left),
    top: parseFloat(style.top),
    width: parseFloat(style.width),
    height: parseFloat(style.height),
  }
}

const panelBoxes = (view: VueWrapper): Box[] =>
  view.findAll('[data-testid="tutorial-dim"]').map((panel) => boxOf(panel.element))

/** Taps until the line with this id shows, finishing each line first. */
const goToLine = async (view: VueWrapper, id: string): Promise<void> => {
  const tutorial = useTutorial()
  for (let guard = 0; guard < 30 && lineId(view) !== id; guard += 1) {
    tutorial.markLineDone()
    if (tutorial.line.value?.wait === "button") tutorial.ready()
    else tutorial.tap()
    await flushPromises()
  }
  expect(lineId(view)).toBe(id)
}

const animationFrames: Array<() => void> = []
const runFrames = (): void => {
  const pending = animationFrames.splice(0)
  for (const frame of pending) frame()
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  observed = new Set<Element>()
  disconnected = false
  constructor(public callback: () => void) {
    FakeResizeObserver.instances.push(this)
  }
  observe(element: Element): void {
    this.observed.add(element)
  }
  unobserve(element: Element): void {
    this.observed.delete(element)
  }
  disconnect(): void {
    this.disconnected = true
    this.observed.clear()
  }
}

describe("TutorialOverlay lit targets", () => {
  beforeEach(() => {
    targetRects.clear()
    blockRects.clear()
    rootRect = ROOT_RECT
    animationFrames.length = 0
    FakeResizeObserver.instances = []
    stubRects()
    vi.stubGlobal("ResizeObserver", FakeResizeObserver)
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      animationFrames.push(() => callback(0))
      return animationFrames.length
    })
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
      animationFrames.length = 0
    })
  })

  afterEach(() => {
    for (const element of addedElements.splice(0)) element.remove()
    vi.unstubAllGlobals()
  })

  it("lights the target: its panels, cover and highlight, and scrolls it into view", async () => {
    const lit: Box = { left: 25, top: 107, width: 300, height: 80 }
    const element = addTarget("currencies", lit)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()

    expect(view.get('[data-testid="tutorial-overlay"]').attributes("data-target")).toBe(
      "currencies"
    )
    const expected = dimPanels(AREA, inRoot(lit))
    expect(panelBoxes(view)).toEqual(expected)
    expect(panelBoxes(view).length).toBeGreaterThanOrEqual(1)
    expect(panelBoxes(view).length).toBeLessThanOrEqual(4)
    expect(boxOf(view.get('[data-testid="tutorial-target-cover"]').element)).toEqual(inRoot(lit))
    expect(boxOf(view.get('[data-testid="tutorial-highlight"]').element)).toEqual(inRoot(lit))
    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
  })

  it("counts a click on the cover as a tap and never reaches the lit element", async () => {
    const element = addTarget("currencies", { left: 25, top: 107, width: 300, height: 80 })
    const onClick = vi.fn()
    element.addEventListener("click", onClick)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")

    await view.get('[data-testid="tutorial-target-cover"]').trigger("click")
    await nextTick()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")
    expect(onClick).not.toHaveBeenCalled()
  })

  it("has no cover on the hero pick line, and a dim click does not move on", async () => {
    addTarget("heroes", { left: 25, top: 107, width: 300, height: 200 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-pick")
    await flushPromises()

    expect(view.find('[data-testid="tutorial-target-cover"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-ready"]').exists()).toBe(false)

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await nextTick()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")
    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await nextTick()
    expect(lineId(view)).toBe("heroes-pick")

    await view.get('[data-testid="tutorial-ready"]').trigger("click")
    await nextTick()
    expect(lineId(view)).toBe("stage-1")
  })

  it("disables the Ready button while the hero selection is pending", async () => {
    addTarget("heroes", { left: 25, top: 107, width: 300, height: 200 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-pick")
    useTutorial().markLineDone()
    await nextTick()
    const ready = view.get('[data-testid="tutorial-ready"]')
    expect(ready.attributes("disabled")).toBeUndefined()

    sendActionMock.mockReturnValue(new Promise(() => undefined))
    void usePlayerActions().selectHero("hero-other")
    await nextTick()
    expect(usePlayerActions().isPending("hero")).toBe(true)
    expect(view.get('[data-testid="tutorial-ready"]').attributes("disabled")).toBeDefined()
  })

  it("measures again after a resize, once per frame", async () => {
    const lit: Box = { left: 25, top: 107, width: 300, height: 80 }
    addTarget("currencies", lit)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()
    animationFrames.length = 0

    const moved: Box = { left: 40, top: 207, width: 200, height: 60 }
    targetRects.set("currencies", moved)
    window.dispatchEvent(new Event("resize"))
    window.dispatchEvent(new Event("resize"))
    window.dispatchEvent(new Event("scroll"))
    expect(animationFrames).toHaveLength(1)
    runFrames()
    await nextTick()

    expect(panelBoxes(view)).toEqual(dimPanels(AREA, inRoot(moved)))
    expect(boxOf(view.get('[data-testid="tutorial-target-cover"]').element)).toEqual(inRoot(moved))
  })

  it("measures again when a ResizeObserver reports, and watches the target and the root", async () => {
    const element = addTarget("currencies", { left: 25, top: 107, width: 300, height: 80 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()

    const observer = FakeResizeObserver.instances.find((candidate) => !candidate.disconnected)
    expect(observer?.observed.has(element)).toBe(true)
    expect(observer?.observed.has(view.get('[data-testid="tutorial-overlay"]').element)).toBe(true)
    animationFrames.length = 0
    observer?.callback()
    observer?.callback()
    expect(animationFrames).toHaveLength(1)
  })

  it("renders one full panel, no cover and data-target none when the target is missing", async () => {
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()

    expect(view.get('[data-testid="tutorial-overlay"]').attributes("data-target")).toBe("none")
    expect(panelBoxes(view)).toEqual([AREA])
    expect(view.find('[data-testid="tutorial-target-cover"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-highlight"]').exists()).toBe(false)
  })

  it("lays a block panel over a floating element where it meets the lit box", async () => {
    const lit: Box = { left: 25, top: 107, width: 300, height: 200 }
    addTarget("heroes", lit)
    addBlock("account", { left: 285, top: 97, width: 60, height: 60 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    const expected: Box = { left: 285 - 5, top: 107 - 7, width: 40, height: 50 }
    const blocks = view.findAll('[data-testid="tutorial-block"]')
    expect(blocks).toHaveLength(1)
    expect(boxOf(blocks[0].element)).toEqual(expected)

    await blocks[0].trigger("click")
    await nextTick()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")

    await goToLine(view, "heroes-pick")
    await flushPromises()
    expect(view.findAll('[data-testid="tutorial-block"]')).toHaveLength(1)
  })

  it("renders no block panel when the boxes do not intersect", async () => {
    addTarget("heroes", { left: 25, top: 107, width: 300, height: 200 })
    addBlock("account", { left: 285, top: 500, width: 60, height: 60 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()
    expect(view.find('[data-testid="tutorial-block"]').exists()).toBe(false)
  })

  it("lets Enter through inside the lit element on an interactive line only", async () => {
    const element = addTarget("heroes", { left: 25, top: 107, width: 300, height: 200 })
    const inner = document.createElement("button")
    element.appendChild(inner)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    const blocked = keyEvent("keydown", "Enter")
    inner.dispatchEvent(blocked)
    expect(blocked.defaultPrevented).toBe(true)

    await goToLine(view, "heroes-pick")
    await flushPromises()
    useTutorial().markLineDone()
    await nextTick()
    const allowed = keyEvent("keydown", "Enter")
    inner.dispatchEvent(allowed)
    expect(allowed.defaultPrevented).toBe(false)
    expect(lineId(view)).toBe("heroes-pick")
  })

  it("removes its listeners, observers and pending frame when the overlay hides", async () => {
    addTarget("currencies", { left: 25, top: 107, width: 300, height: 80 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()
    animationFrames.length = 0
    window.dispatchEvent(new Event("resize"))
    expect(animationFrames).toHaveLength(1)

    const removeSpy = vi.spyOn(window, "removeEventListener")
    await applyState({ tutorialStep: "finished" })
    await nextTick()

    const removed = removeSpy.mock.calls.map((call) => call[0])
    expect(removed).toEqual(expect.arrayContaining(["resize", "scroll", "keydown", "keyup"]))
    expect(FakeResizeObserver.instances.every((observer) => observer.disconnected)).toBe(true)
    expect(window.cancelAnimationFrame).toHaveBeenCalled()
    expect(animationFrames).toHaveLength(0)
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
  })
})

// ─── Feature 044 T011 (contracts/tutorial-ui.md U2; FR-024 to FR-028): START BATTLE and the closing ─

describe("TutorialOverlay START BATTLE step", () => {
  beforeEach(() => {
    targetRects.clear()
    blockRects.clear()
    rootRect = ROOT_RECT
    stubRects()
  })

  afterEach(() => {
    for (const element of addedElements.splice(0)) element.remove()
  })

  it("opens on start-1 lit around the start element, with no cover", async () => {
    const lit: Box = { left: 25, top: 700, width: 340, height: 90 }
    addTarget("start", lit)
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    await flushPromises()

    const root = view.get('[data-testid="tutorial-overlay"]')
    expect(lineId(view)).toBe("start-1")
    expect(root.attributes("data-phase")).toBe("startBattle")
    expect(root.attributes("data-target")).toBe("start")
    expect(panelBoxes(view)).toEqual(dimPanels(AREA, inRoot(lit)))
    expect(view.find('[data-testid="tutorial-target-cover"]').exists()).toBe(false)
  })

  it("never moves on or sends anything on a click, before and after the line is done", async () => {
    addTarget("start", { left: 25, top: 700, width: 340, height: 90 })
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    await flushPromises()
    sendActionMock.mockClear()

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await view.get('[data-testid="tutorial-guide"]').trigger("click")
    await nextTick()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await view.get('[data-testid="tutorial-guide"]').trigger("click")
    await nextTick()
    expect(lineId(view)).toBe("start-1")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("shows no continue mark and no Ready button, but Skip", async () => {
    addTarget("start", { left: 25, top: 700, width: 340, height: 90 })
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    useTutorial().markLineDone()
    await flushPromises()

    expect(view.find('[data-testid="tutorial-continue"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-ready"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-skip"]').exists()).toBe(true)
  })

  it("lets Enter through inside the start element and cancels it elsewhere", async () => {
    const element = addTarget("start", { left: 25, top: 700, width: 340, height: 90 })
    const button = document.createElement("button")
    element.appendChild(button)
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    await flushPromises()

    const inside = keyEvent("keydown", "Enter")
    button.dispatchEvent(inside)
    expect(inside.defaultPrevented).toBe(false)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")

    const outside = keyEvent("keydown", "Enter")
    document.body.dispatchEvent(outside)
    await nextTick()
    expect(outside.defaultPrevented).toBe(true)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")
    expect(lineId(view)).toBe("start-1")
  })

  it("renders nothing once the start answer arrives, and stays away when inRun becomes true", async () => {
    addTarget("start", { left: 25, top: 700, width: 340, height: 90 })
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    await flushPromises()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(true)

    await applyState({
      tutorialStep: "battleStarted",
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [] },
    })
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)

    useRunSession().startRun()
    await nextTick()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
  })

  it("renders nothing for battleStarted with an active run", async () => {
    await applyState({
      tutorialStep: "battleStarted",
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [] },
    })
    const view = mountOverlay()
    await flushPromises()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
  })

  it("opens the closing with one full panel, and tapping through sends finish and hides it", async () => {
    await applyState({ tutorialStep: "battleStarted" })
    const view = mountOverlay()
    await flushPromises()

    expect(lineId(view)).toBe("closing-1")
    expect(panelBoxes(view)).toEqual([AREA])
    expect(view.get('[data-testid="tutorial-overlay"]').attributes("data-target")).toBe("none")

    // Revision 1, FR-053: the closing goes through the Character tab line and the Character tour.
    await goToLine(view, "closing-tab")
    useRunSession().setActiveTab("character")
    await flushPromises()
    await goToLine(view, "character-6")
    sendActionMock.mockClear()
    // A refusal (not a lost connection) so the save is not retried inside this test
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } },
    })
    useTutorial().markLineDone()
    await nextTick()
    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await flushPromises()

    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({ type: "tutorial", event: "finish" })

    // The answer brings finished: still nothing.
    await applyState({ tutorialStep: "finished" })
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
  })
})

// ─── Revision 1, T027 (contracts/tutorial-ui.md U2a; FR-054): tab lines ──────

describe("TutorialOverlay tab lines", () => {
  const TAB_BOX: Box = { left: 83, top: 791, width: 78, height: 60 }
  const SLOTS_BOX: Box = { left: 25, top: 120, width: 340, height: 300 }

  beforeEach(() => {
    targetRects.clear()
    blockRects.clear()
    rootRect = ROOT_RECT
    stubRects()
  })

  afterEach(() => {
    for (const element of addedElements.splice(0)) element.remove()
  })

  /** A stand-in for the Character tab button, lit on the tab line. */
  const addTabButton = (): HTMLElement => {
    const button = document.createElement("button")
    button.setAttribute("data-tutorial-target", "tabCharacter")
    button.scrollIntoView = vi.fn()
    document.body.appendChild(button)
    addedElements.push(button)
    targetRects.set("tabCharacter", TAB_BOX)
    return button
  }

  it("lights the tab button with no cover, no continue mark, and a dim click does not move on", async () => {
    addTabButton()
    await applyState({ tutorialStep: "battleStarted" })
    const view = mountOverlay()
    await goToLine(view, "closing-tab")
    await flushPromises()

    expect(view.get('[data-testid="tutorial-overlay"]').attributes("data-target")).toBe(
      "tabCharacter"
    )
    expect(panelBoxes(view)).toEqual(dimPanels(AREA, inRoot(TAB_BOX)))
    expect(view.find('[data-testid="tutorial-target-cover"]').exists()).toBe(false)

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await nextTick()
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")
    expect(view.find('[data-testid="tutorial-continue"]').exists()).toBe(false)

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await view.get('[data-testid="tutorial-guide"]').trigger("click")
    await nextTick()
    expect(lineId(view)).toBe("closing-tab")
  })

  it("lets Enter through with focus on the lit tab button", async () => {
    const button = addTabButton()
    await applyState({ tutorialStep: "battleStarted" })
    const view = mountOverlay()
    await goToLine(view, "closing-tab")
    await flushPromises()

    button.focus()
    const event = keyEvent("keydown", "Enter")
    button.dispatchEvent(event)
    await nextTick()

    expect(event.defaultPrevented).toBe(false)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
  })

  it("moves to character-1 lighting the gear slots when the real Character tab button is clicked", async () => {
    const { NavigationShell } = await import("@/components/meta/NavigationShell")
    targetRects.set("tabCharacter", TAB_BOX)
    targetRects.set("characterSlots", SLOTS_BOX)
    await applyState({ tutorialStep: "battleStarted" })
    wrapper = mount(NavigationShell, {
      attachTo: document.body,
      // The Battle screen, the backdrop and the currency bar are not part of this flow.
      global: {
        stubs: { HomeView: true, HeroEnvironment: true, CurrencyBar: true },
      },
    })
    await flushPromises()
    await goToLine(wrapper, "closing-tab")

    await wrapper.get('[data-testid="tab-character"]').trigger("click")
    await flushPromises()

    expect(useRunSession().activeTab.value).toBe("character")
    expect(lineId(wrapper)).toBe("character-1")
    const root = wrapper.get('[data-testid="tutorial-overlay"]')
    expect(root.attributes("data-target")).toBe("characterSlots")
    expect(panelBoxes(wrapper)).toEqual(dimPanels(AREA, inRoot(SLOTS_BOX)))
  })
})

// ─── Revision 1, T028 (contracts/tutorial-ui.md U3a, U9): the side tours ─────

describe("TutorialOverlay side tours", () => {
  const SKILLS_DUE: PlayerStateOverrides = {
    tutorialStep: "finished",
    tutorialToursDone: [],
    heroProgression: { warrior: { xp: 0, level: 2, passivePoints: 1, highestClearedStage: 0 } },
    selectedHeroId: "warrior",
  }

  afterEach(() => {
    endLobbyVisit()
  })

  it("shows the Skills tour; Skip then Yes removes it, and the next visit shows nothing", async () => {
    // A refusal (not a lost connection), so the save is not retried and the connection stays up.
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 500, body: { code: "INTERNAL", message: "raw" } },
    })
    await applyState(SKILLS_DUE)
    const view = mountOverlay()
    beginLobbyVisit()
    await flushPromises()

    expect(view.get('[data-testid="tutorial-overlay"]').attributes("data-phase")).toBe("skillsTour")
    expect(lineId(view)).toBe("skills-tab")

    await view.get('[data-testid="tutorial-skip"]').trigger("click")
    await nextTick()
    await view.get('[data-testid="confirm-accept"]').trigger("click")
    await flushPromises()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(sendActionMock.mock.calls.map((call) => call[1])).toContainEqual({
      type: "tutorial",
      event: "skillsTourDone",
    })

    endLobbyVisit()
    await applyState(SKILLS_DUE)
    beginLobbyVisit()
    await flushPromises()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(useTutorial().phase.value).toBe("none")
  })
})

// ─── Feature 044 T013 (contracts/tutorial-ui.md U3): skip ────────────────────

describe("TutorialOverlay skip", () => {
  const openQuestion = async (view: VueWrapper): Promise<void> => {
    await view.get('[data-testid="tutorial-skip"]').trigger("click")
    await nextTick()
  }

  it.each([
    ["a tap line", "welcome-1", "notStarted"],
    ["heroes-pick", "heroes-pick", "notStarted"],
    ["start-1", "start-1", "tourDone"],
    ["closing-1", "closing-1", "battleStarted"],
  ] as const)(
    "Skip on %s opens the question and the line does not change",
    async (_name, id, step) => {
      await applyState({ tutorialStep: step })
      const view = mountOverlay()
      await goToLine(view, id)

      await openQuestion(view)

      expect(view.find('[data-testid="confirm-dialog"]').exists()).toBe(true)
      expect(view.get('[data-testid="confirm-dialog"]').text()).toContain("Skip the tutorial?")
      expect(lineId(view)).toBe(id)
    }
  )

  it("ignores a dim click and Enter on window while the question is open", async () => {
    await applyState()
    const view = mountOverlay()
    await openQuestion(view)

    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    const event = keyEvent("keydown", "Enter")
    document.body.dispatchEvent(event)
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
    expect(view.find('[data-testid="confirm-dialog"]').exists()).toBe(true)
  })

  it("lets Enter through when the target is inside the dialog", async () => {
    await applyState()
    const view = mountOverlay()
    await openQuestion(view)

    const event = keyEvent("keydown", "Enter")
    view.get('[data-testid="confirm-cancel"]').element.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
  })

  it("does not count a click inside the dialog as a tap", async () => {
    await applyState()
    const view = mountOverlay()
    await openQuestion(view)

    await view.get('[data-testid="confirm-dialog"]').trigger("click")
    await nextTick()
    useTutorial().markLineDone()
    await view.get('[data-testid="confirm-dialog"]').trigger("click")
    await nextTick()

    expect(lineId(view)).toBe("welcome-1")
  })

  it("No closes it with the same line, lineDone and revealAll", async () => {
    await applyState()
    const view = mountOverlay()
    useTutorial().tap()
    useTutorial().markLineDone()
    await nextTick()
    await openQuestion(view)

    await view.get('[data-testid="confirm-cancel"]').trigger("click")
    await nextTick()

    expect(view.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(lineId(view)).toBe("welcome-1")
    expect(useTutorial().lineDone.value).toBe(true)
    expect(useTutorial().revealAll.value).toBe(true)
  })

  it("focuses No when the question opens and Skip when it closes", async () => {
    await applyState()
    const view = mountOverlay()
    await openQuestion(view)
    expect(document.activeElement).toBe(view.get('[data-testid="confirm-cancel"]').element)

    await view.get('[data-testid="confirm-cancel"]').trigger("click")
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(view.get('[data-testid="tutorial-skip"]').element)
  })

  it("Yes sends finish and the overlay is gone at once (SC-007: two clicks)", async () => {
    await applyState()
    const view = mountOverlay()
    await openQuestion(view)

    await view.get('[data-testid="confirm-accept"]').trigger("click")
    await nextTick()

    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(useTutorial().phase.value).toBe("none")
    await flushPromises()
    expect(sendActionMock.mock.calls.map((call) => call[1])).toContainEqual({
      type: "tutorial",
      event: "finish",
    })
  })
})

// ─── Review nits: re-show, scroll while hidden, reduced motion ───────────────

describe("TutorialOverlay showing again", () => {
  beforeEach(() => {
    targetRects.clear()
    blockRects.clear()
    rootRect = ROOT_RECT
    stubRects()
  })

  afterEach(() => {
    for (const element of addedElements.splice(0)) element.remove()
  })

  it("scrolls the target into view again when the overlay shows again on the same line", async () => {
    const element = addTarget("currencies", { left: 25, top: 107, width: 300, height: 80 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()
    const scrollCalls = vi.mocked(element.scrollIntoView).mock.calls.length

    useRunSession().setActiveTab("character")
    await flushPromises()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    const whileHidden = vi.mocked(element.scrollIntoView).mock.calls.length
    useRunSession().setActiveTab("battle")
    await flushPromises()

    expect(whileHidden).toBe(scrollCalls)
    expect(vi.mocked(element.scrollIntoView).mock.calls.length).toBe(scrollCalls + 1)
  })

  it("does not scroll on mount while the overlay is hidden", async () => {
    const element = addTarget("currencies", { left: 25, top: 107, width: 300, height: 80 })
    await applyState({ tutorialStep: "finished" })
    mountOverlay()
    await flushPromises()

    expect(element.scrollIntoView).not.toHaveBeenCalled()
  })
})

// ─── Revision 1, T029 (contracts/tutorial-ui.md U3a, U4a, U5a; research R21 to R23; FR-047, FR-048,
// FR-010, SC-014): the detached Skip, the guide on the left, clipping and tall targets ────────────

describe("TutorialOverlay Skip button", () => {
  it.each([
    ["tap", "welcome-1", "notStarted"],
    ["button", "heroes-pick", "notStarted"],
    ["start", "start-1", "tourDone"],
    ["tab", "closing-tab", "battleStarted"],
  ] as const)(
    "is a direct child of the fade layer, not inside the guide, on a %s line",
    async (_kind, id, step) => {
      await applyState({ tutorialStep: step })
      const view = mountOverlay()
      await goToLine(view, id)

      const skip = view.get('[data-testid="tutorial-skip"]')
      // A direct child of the overlay's fade layer (the layer is the root's child).
      expect(skip.element.parentElement).toBe(view.get('[data-testid="tutorial-fade-layer"]').element)
      expect(
        view.get('[data-testid="tutorial-guide"]').find('[data-testid="tutorial-skip"]').exists()
      ).toBe(false)
      expect(skip.text()).toBe(TUTORIAL_LABELS.skip)
    }
  )

  it("is sized for touch: its computed min-height is 2.75rem", async () => {
    await applyState()
    const view = mountOverlay()
    const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const style = getComputedStyle(view.get('[data-testid="tutorial-skip"]').element)
    expect(style.minHeight).toBe(`${2.75 * rootFontPx}px`)
  })

  it("opens the question on a click that does not bubble past it", async () => {
    await applyState()
    const view = mountOverlay()
    const outerClick = vi.fn()
    document.body.addEventListener("click", outerClick)
    await view.get('[data-testid="tutorial-skip"]').trigger("click")
    document.body.removeEventListener("click", outerClick)
    await nextTick()

    expect(outerClick).not.toHaveBeenCalled()
    expect(useTutorial().skipQuestionOpen.value).toBe(true)
    expect(view.find('[data-testid="confirm-dialog"]').exists()).toBe(true)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
  })
})

/** Phone chrome in viewport coordinates (the root sits at 5, 7): tab bar, view area and counts. */
const PHONE_TABS: Box = { left: 5, top: 791, width: 390, height: 60 }
const PHONE_VIEWPORT: Box = { left: 5, top: 67, width: 390, height: 724 }
const PHONE_COUNTS: Box = { left: 13, top: 15, width: 300, height: 40 }
const GUIDE_SIZE: Size = { width: 374, height: 120 }
const SKIP_SIZE: Size = { width: 80, height: 44 }

/** The guide slot's or Skip's `translate3d` offset. */
const offsetOf = (element: Element): { left: number; top: number } => {
  const match = /translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0\)/.exec(
    element.getAttribute("style") ?? ""
  )
  expect(match).not.toBeNull()
  return { left: Number(match?.[1]), top: Number(match?.[2]) }
}

const slotOf = (view: VueWrapper) => view.get('[data-testid="tutorial-guide-slot"]')
const skipOf = (view: VueWrapper) => view.get('[data-testid="tutorial-skip"]')
const highlightOf = (view: VueWrapper) => view.get('[data-testid="tutorial-highlight"]')

const addElement = (box: Box | null, parent: HTMLElement = document.body): HTMLElement => {
  const element = document.createElement("div")
  parent.appendChild(element)
  addedElements.push(element)
  if (box !== null) elementRects.set(element, box)
  return element
}

/** The view area, the tab bar and the counts of a 390 x 844 phone; returns the view area. */
const addPhoneChrome = (): HTMLElement => {
  addTarget("tabs", PHONE_TABS)
  addTarget("currencies", PHONE_COUNTS)
  const viewport = addElement(null)
  viewport.setAttribute("data-tutorial-viewport", "")
  viewportRect = PHONE_VIEWPORT
  return viewport
}

/** A scroller: `overflowY` as a browser computes it, with stubbed scroll and client heights. */
const addScroller = (
  parent: HTMLElement,
  box: Box,
  overflow: { x?: string; y: string },
  heights: { scroll: number; client: number }
): HTMLElement => {
  const scroller = addElement(box, parent)
  if (overflow.x !== undefined) scroller.style.overflowX = overflow.x
  scroller.style.overflowY = overflow.y
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: heights.scroll })
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: heights.client })
  return scroller
}

/**
 * Fake frames that, as in a browser, cancel only the frame asked for (the typewriter cancels its own
 * frames too, which must not drop the overlay's).
 */
const queuedFrames = new Map<number, FrameRequestCallback>()
let lastFrameId = 0
const runQueuedFrames = (): void => {
  const queued = [...queuedFrames.values()]
  queuedFrames.clear()
  for (const frame of queued) frame(0)
}

describe("TutorialOverlay placement", () => {
  beforeEach(() => {
    targetRects.clear()
    blockRects.clear()
    rootRect = ROOT_RECT
    queuedFrames.clear()
    lastFrameId = 0
    FakeResizeObserver.instances = []
    stubRects()
    guideSize = GUIDE_SIZE
    skipSize = SKIP_SIZE
    vi.stubGlobal("ResizeObserver", FakeResizeObserver)
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      lastFrameId += 1
      queuedFrames.set(lastFrameId, callback)
      return lastFrameId
    })
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((frameId) => {
      queuedFrames.delete(frameId)
    })
  })

  afterEach(() => {
    for (const element of addedElements.splice(0)) element.remove()
    vi.unstubAllGlobals()
  })

  it("keeps the guide slot and Skip hidden until the first measure, then shows them", async () => {
    addPhoneChrome()
    await applyState()
    const view = mountOverlay()
    expect(getComputedStyle(slotOf(view).element).visibility).toBe("hidden")
    expect(getComputedStyle(skipOf(view).element).visibility).toBe("hidden")

    await flushPromises()
    expect(getComputedStyle(slotOf(view).element).visibility).not.toBe("hidden")
    expect(getComputedStyle(skipOf(view).element).visibility).not.toBe("hidden")
  })

  it("caps the guide slot's width at the smaller of 24rem and the safe box's width", async () => {
    addPhoneChrome()
    await applyState()
    const view = mountOverlay()
    await flushPromises()
    // The 390 px root's safe box is 374 px wide.
    expect(slotOf(view).attributes("style")).toContain("max-width: min(24rem, 374px)")
  })

  it("puts the guide slot's left edge at the safe box's left edge", async () => {
    addPhoneChrome()
    await applyState()
    const view = mountOverlay()
    await flushPromises()
    expect(offsetOf(slotOf(view).element).left).toBe(GUTTER_PX)
  })

  it("puts the guide under the counts on welcome-1 (data-side anchor)", async () => {
    addPhoneChrome()
    await applyState()
    const view = mountOverlay()
    await flushPromises()

    const counts = inRoot(PHONE_COUNTS)
    expect(slotOf(view).attributes("data-side")).toBe("anchor")
    expect(slotOf(view).attributes("data-fits")).toBe("true")
    expect(offsetOf(slotOf(view).element)).toEqual({
      left: GUTTER_PX,
      top: counts.top + counts.height + 12,
    })
  })

  it("puts the guide directly under the lit counts on currencies-1", async () => {
    addPhoneChrome()
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "currencies-1")
    await flushPromises()

    const counts = inRoot(PHONE_COUNTS)
    expect(slotOf(view).attributes("data-side")).toBe("below")
    expect(offsetOf(slotOf(view).element)).toEqual({
      left: GUTTER_PX,
      top: counts.top + counts.height + 12,
    })
  })

  it("keeps Skip in the bottom right by default, one gap above the tab bar", async () => {
    addPhoneChrome()
    await applyState()
    const view = mountOverlay()
    await flushPromises()

    const safe = safeRectOf(inRoot(ROOT_RECT))
    expect(skipOf(view).attributes("data-spot")).toBe("bottomRight")
    expect(offsetOf(skipOf(view).element)).toEqual({
      left: safe.left + safe.width - SKIP_SIZE.width,
      top: inRoot(PHONE_TABS).top - 12 - SKIP_SIZE.height,
    })
  })

  it("moves Skip to the bottom left when START is in the bottom right", async () => {
    const viewport = addPhoneChrome()
    addTarget("start", { left: 255, top: 697, width: 130, height: 80 }, viewport)
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    await flushPromises()

    expect(lineId(view)).toBe("start-1")
    expect(skipOf(view).attributes("data-spot")).toBe("bottomLeft")
    expect(offsetOf(skipOf(view).element).left).toBe(GUTTER_PX)
  })

  it("moves Skip above a full-width START, and Skip then Yes still takes two clicks", async () => {
    const viewport = addPhoneChrome()
    const start: Box = { left: 13, top: 697, width: 374, height: 80 }
    addTarget("start", start, viewport)
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    await flushPromises()

    const safe = safeRectOf(inRoot(ROOT_RECT))
    expect(skipOf(view).attributes("data-spot")).toBe("aboveLit")
    expect(offsetOf(skipOf(view).element)).toEqual({
      left: safe.left + safe.width - SKIP_SIZE.width,
      top: inRoot(start).top - 12 - SKIP_SIZE.height,
    })

    // SC-007, SC-014: two clicks, Skip and Yes.
    await skipOf(view).trigger("click")
    await nextTick()
    await view.get('[data-testid="confirm-accept"]').trigger("click")
    await nextTick()
    expect(view.find('[data-testid="tutorial-overlay"]').exists()).toBe(false)
    expect(useTutorial().phase.value).toBe("none")
  })

  it("clips a target reaching under the view area's bottom: panels and highlight end there", async () => {
    const viewport = addPhoneChrome()
    const element = addTarget("heroes", { left: 25, top: 407, width: 350, height: 500 }, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    const viewBottom = inRoot(PHONE_VIEWPORT).top + PHONE_VIEWPORT.height
    const clipped: Box = { left: 20, top: 400, width: 350, height: viewBottom - 400 }
    expect(panelBoxes(view)).toEqual(dimPanels(AREA, clipped))
    expect(boxOf(highlightOf(view).element)).toEqual(clipped)
    expect(highlightOf(view).attributes("data-capped")).toBe("true")
    // Not tall: brought into view as in slice 1.
    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
  })

  // Revision 2, FR-051: the highlight is brightened, with four corner fillers
  it("renders a brightened highlight and four hole-corner fillers on a lit line", async () => {
    const viewport = addPhoneChrome()
    const lit: Box = { left: 25, top: 107, width: 350, height: 200 }
    addTarget("heroes", lit, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    // Read the CSS Emotion wrote (raw style text keeps the -webkit- form): the highlight has the
    // brightness filter and nothing else visual.
    const rules = Array.from(document.querySelectorAll("style"))
      .map((node) => node.textContent ?? "")
      .join("\n")
    const highlightClass =
      Array.from(highlightOf(view).element.classList).find((name) => name.startsWith("css-")) ?? ""
    expect(highlightClass).not.toBe("")
    const ruleOf = (rules.split("}").find((rule) => rule.includes(`.${highlightClass}`)) ?? "").replace(/\s+/g, "")
    expect(ruleOf).toMatch(/(^|[;{])backdrop-filter:brightness\(1\.25\)/)
    expect(ruleOf).toContain("-webkit-backdrop-filter:brightness(1.25)")
    expect(ruleOf).not.toMatch(/border(?!-radius)/)
    expect(ruleOf).not.toContain("box-shadow")
    expect(ruleOf).not.toContain("animation")
    expect(ruleOf).not.toContain("will-change")
    // No ancestor fades with opacity (it would be the Backdrop Root): the root has no animation.
    const rootClass =
      Array.from(view.get('[data-testid="tutorial-overlay"]').element.classList).find((name) =>
        name.startsWith("css-")
      ) ?? ""
    const rootRule = (
      rules.split("}").find((rule) => rule.includes(`.${rootClass}{`)) ?? ""
    ).replace(/\s+/g, "")
    expect(rootRule).not.toBe("")
    expect(rootRule).not.toContain("animation")
    expect(rootRule).not.toContain("opacity")
    // The wrapper layer has the fade; the highlight is a sibling before it, not inside it.
    const layer = view.get('[data-testid="tutorial-fade-layer"]').element
    const layerClass = Array.from(layer.classList).find((name) => name.startsWith("css-")) ?? ""
    const layerRule = (rules.split("}").find((rule) => rule.includes(`.${layerClass}{`)) ?? "").replace(
      /\s+/g,
      ""
    )
    expect(layerRule).toContain("animation:")
    expect(getComputedStyle(layer).pointerEvents).toBe("none")
    const compactRules = rules.replace(/\s+/g, "")
    expect(compactRules).toMatch(
      new RegExp(
        `@media\\(prefers-reduced-motion:reduce\\)\\{\\.${layerClass}\\{(-webkit-animation:none;)?animation:none;?\\}`
      )
    )
    expect(layer.contains(highlightOf(view).element)).toBe(false)
    expect(highlightOf(view).element.parentElement).toBe(view.get('[data-testid="tutorial-overlay"]').element)
    expect(layer.parentElement).toBe(view.get('[data-testid="tutorial-overlay"]').element)
    expect(
      highlightOf(view).element.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(view.find('[data-testid="tutorial-ring"]').exists()).toBe(false)
    expect(view.find('[data-testid="tutorial-ring-glow"]').exists()).toBe(false)
    const corners = view.findAll('[data-testid="tutorial-corner"]')
    expect(corners.map((corner) => boxOf(corner.element))).toEqual(holeCorners(inRoot(lit), 12))
    for (const corner of corners) {
      expect(getComputedStyle(corner.element).pointerEvents).toBe("none")
    }
  })

  it("keeps the same fade layer element when the line changes from unlit to lit", async () => {
    const viewport = addPhoneChrome()
    addTarget("heroes", { left: 25, top: 107, width: 350, height: 200 }, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "welcome-1")
    await flushPromises()
    const before = view.get('[data-testid="tutorial-fade-layer"]').element

    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(view.find('[data-testid="tutorial-highlight"]').exists()).toBe(true)
    expect(view.get('[data-testid="tutorial-fade-layer"]').element).toBe(before)
  })

  it("renders no highlight or corner fillers on a line without a target", async () => {
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "welcome-1")
    await flushPromises()

    expect(view.find('[data-testid="tutorial-highlight"]').exists()).toBe(false)
    expect(view.findAll('[data-testid="tutorial-corner"]')).toHaveLength(0)
  })

  it("marks an unclipped short target's highlight as not capped", async () => {
    const viewport = addPhoneChrome()
    const lit: Box = { left: 25, top: 107, width: 350, height: 200 }
    addTarget("heroes", lit, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(boxOf(highlightOf(view).element)).toEqual(inRoot(lit))
    expect(highlightOf(view).attributes("data-capped")).toBe("false")
  })

  it("marks the highlight capped when the layout keeps only the target's top part", async () => {
    const viewport = addPhoneChrome()
    const lit: Box = { left: 25, top: 77, width: 350, height: 700 }
    addTarget("heroes", lit, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    const highlight = boxOf(highlightOf(view).element)
    expect(highlight.top).toBe(inRoot(lit).top)
    expect(highlight.height).toBeLessThan(lit.height)
    expect(highlightOf(view).attributes("data-capped")).toBe("true")
    expect(slotOf(view).attributes("data-side")).toBe("cap")
  })

  // Review fix (U4a, U5a "Measuring"): the nothing-fits cut keeps the layout's capped false, but the
  // highlight is still only the target's top part.
  it("marks the highlight capped when nothing fits and the layout cuts it one gap above Skip", async () => {
    const viewport = addPhoneChrome()
    guideSize = { width: 374, height: 600 }
    const lit: Box = { left: 25, top: 567, width: 350, height: 200 }
    addTarget("heroes", lit, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(slotOf(view).attributes("data-fits")).toBe("false")
    const highlight = boxOf(highlightOf(view).element)
    const skipTop = inRoot(PHONE_TABS).top - 12 - SKIP_SIZE.height
    expect(highlight.top).toBe(inRoot(lit).top)
    expect(highlight.top + highlight.height).toBe(skipTop - 12)
    expect(highlight.height).toBeLessThan(lit.height)
    expect(highlightOf(view).attributes("data-capped")).toBe("true")
  })

  // Review fix: a cut that leaves no height lights nothing.
  it("lights nothing when the nothing-fits cut leaves no height: no highlight, corners or cover", async () => {
    const viewport = addPhoneChrome()
    guideSize = { width: 374, height: 700 }
    // Its top (716 in the overlay's coordinates) is exactly one gap above Skip's top.
    addTarget("heroes", { left: 25, top: 723, width: 350, height: 60 }, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(slotOf(view).attributes("data-fits")).toBe("false")
    expect(view.find('[data-testid="tutorial-highlight"]').exists()).toBe(false)
    expect(view.findAll('[data-testid="tutorial-corner"]')).toHaveLength(0)
    expect(view.find('[data-testid="tutorial-target-cover"]').exists()).toBe(false)
    expect(panelBoxes(view)).toEqual([AREA])
    expect(view.get('[data-testid="tutorial-overlay"]').attributes("data-target")).toBe("none")
  })

  // Review fix: the lit box is the target's top part, so only a cut bottom edge counts as capped.
  it("does not mark the highlight capped when the view's edge cuts only the target's top", async () => {
    const viewport = addPhoneChrome()
    const element: Box = { left: 25, top: 37, width: 350, height: 200 }
    addTarget("heroes", element, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    const viewTop = inRoot(PHONE_VIEWPORT).top
    const elementBottom = inRoot(element).top + element.height
    expect(boxOf(highlightOf(view).element)).toEqual({
      left: inRoot(element).left,
      top: viewTop,
      width: element.width,
      height: elementBottom - viewTop,
    })
    expect(highlightOf(view).attributes("data-capped")).toBe("false")
  })

  // Review fix: the root font size is read when measuring, not on every render.
  it("reads the corner radius when it measures, not on every render", async () => {
    const viewport = addPhoneChrome()
    const lit: Box = { left: 25, top: 107, width: 350, height: 200 }
    addTarget("heroes", lit, viewport)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    const styleSpy = vi.spyOn(window, "getComputedStyle")
    // A render with no measure: a tap shows the whole line at once.
    await view.get('[data-testid="tutorial-dim"]').trigger("click")
    await nextTick()

    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")
    const rootReads = styleSpy.mock.calls.filter((call) => call[0] === document.documentElement)
    expect(rootReads).toHaveLength(0)
    const corners = view.findAll('[data-testid="tutorial-corner"]')
    expect(corners.map((corner) => boxOf(corner.element))).toEqual(holeCorners(inRoot(lit), 12))
  })

  it("scrolls a tall target's scrollable ancestor to its top instead of calling scrollIntoView", async () => {
    const viewport = addPhoneChrome()
    const scroller = addScroller(
      viewport,
      PHONE_VIEWPORT,
      { y: "auto" },
      { scroll: 1500, client: 724 }
    )
    const element = addTarget("heroes", { left: 25, top: 367, width: 350, height: 700 }, scroller)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(scroller.scrollTop).toBe(367 - PHONE_VIEWPORT.top)
    expect(element.scrollIntoView).not.toHaveBeenCalled()
  })

  // Revision 1, T031: scrollIntoView({ block: "nearest" }) left the Blacksmith anvil 2 px below the view.
  it("scrolls the scroller by what scrollIntoView left hidden at a short target's bottom", async () => {
    const viewport = addPhoneChrome()
    const scroller = addScroller(
      viewport,
      PHONE_VIEWPORT,
      { y: "auto" },
      { scroll: 760, client: 724 }
    )
    const height = 300
    const element = addTarget(
      "heroes",
      { left: 25, top: PHONE_VIEWPORT.top + 724 - height + 2, width: 350, height },
      scroller
    )
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
    expect(scroller.scrollTop).toBe(2)
  })

  // Review follow-up (U5a "Measuring"): the bottom reveal scrolls only what is hidden, rounded up,
  // never past the target's top, and skips sideways-only rows as the tall path does.
  it("leaves a short target that is already fully visible in its scroller where it is", async () => {
    const viewport = addPhoneChrome()
    const scroller = addScroller(
      viewport,
      PHONE_VIEWPORT,
      { y: "auto" },
      { scroll: 1500, client: 724 }
    )
    const element = addTarget("heroes", { left: 25, top: 167, width: 350, height: 300 }, scroller)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
    expect(scroller.scrollTop).toBe(0)
  })

  it.each([0, 1])(
    "skips a sideways-only row on the short-target path (scrollHeight %i px over clientHeight)",
    async (excess) => {
      const viewport = addPhoneChrome()
      const outer = addScroller(
        viewport,
        PHONE_VIEWPORT,
        { y: "auto" },
        { scroll: 1500, client: 724 }
      )
      // A browser computes `overflow-y: auto` from `overflow-x: auto`; happy-dom does not, so it is set.
      const inner = addScroller(
        outer,
        { left: 5, top: 595, width: 390, height: 300 },
        { x: "auto", y: "auto" },
        { scroll: 300 + excess, client: 300 }
      )
      // Its bottom (800) is 9 px below the outer scroller's visible bottom (791).
      addTarget("heroes", { left: 25, top: 600, width: 350, height: 200 }, inner)
      await applyState()
      const view = mountOverlay()
      await goToLine(view, "heroes-1")
      await flushPromises()

      expect(inner.scrollTop).toBe(0)
      expect(outer.scrollTop).toBe(9)
    }
  )

  it("keeps a short target's top in view when it is taller than its scroller (the scroll is capped)", async () => {
    const viewport = addPhoneChrome()
    const scrollerBox: Box = { left: 5, top: 267, width: 390, height: 300 }
    const scroller = addScroller(viewport, scrollerBox, { y: "auto" }, { scroll: 1000, client: 300 })
    // Not tall for the 724 px view, but 100 px taller than the scroller's visible 300 px.
    const element = addTarget("heroes", { left: 25, top: 367, width: 350, height: 400 }, scroller)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
    // 200 px are hidden below, but only 100 px fit above: the target's top meets the scroller's top.
    expect(scroller.scrollTop).toBe(367 - scrollerBox.top)
  })

  it("rounds a fractional hidden amount at a short target's bottom up (1.6 px scrolls by 2)", async () => {
    const viewport = addPhoneChrome()
    const scroller = addScroller(
      viewport,
      PHONE_VIEWPORT,
      { y: "auto" },
      { scroll: 760, client: 724 }
    )
    const height = 300
    addTarget(
      "heroes",
      { left: 25, top: PHONE_VIEWPORT.top + 724 - height + 1.6, width: 350, height },
      scroller
    )
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(scroller.scrollTop).toBe(2)
  })

  // Review fix: on the first show the guide's height is read only once the slot has its real width.
  it("brings a short target into view with scrollIntoView on the first show (start-1 after a reload)", async () => {
    const viewport = addPhoneChrome()
    squeezedGuideSize = { width: 0, height: 2000 }
    const element = addTarget("start", { left: 60, top: 697, width: 280, height: 80 }, viewport)
    await applyState({ tutorialStep: "tourDone" })
    const view = mountOverlay()
    await flushPromises()

    expect(lineId(view)).toBe("start-1")
    expect(element.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
    expect(slotOf(view).attributes("style")).toContain("max-width: min(24rem, 374px)")
  })

  it.each([0, 1])(
    "skips an ancestor that only scrolls sideways (the Skills tree's row; scrollHeight %i px over clientHeight)",
    async (excess) => {
      const viewport = addPhoneChrome()
      const outer = addScroller(
        viewport,
        PHONE_VIEWPORT,
        { y: "auto" },
        { scroll: 1500, client: 724 }
      )
      // A browser computes `overflow-y: auto` from `overflow-x: auto`; happy-dom does not, so it is set.
      const inner = addScroller(
        outer,
        { left: 5, top: 267, width: 390, height: 788 },
        { x: "auto", y: "auto" },
        { scroll: 788 + excess, client: 788 }
      )
      const element = addTarget("heroes", { left: 50, top: 267, width: 300, height: 788 }, inner)
      await applyState()
      const view = mountOverlay()
      await goToLine(view, "heroes-1")
      await flushPromises()

      expect(inner.scrollTop).toBe(0)
      expect(outer.scrollTop).toBe(267 - PHONE_VIEWPORT.top)
      expect(element.scrollIntoView).not.toHaveBeenCalled()
    }
  )

  it("leaves a tall target with no vertical scroller as it is and still lights it (1280 x 800)", async () => {
    rootRect = { left: 0, top: 0, width: 1280, height: 800 }
    guideSize = { width: 384, height: 120 }
    addTarget("tabs", { left: 0, top: 740, width: 1280, height: 60 })
    addTarget("currencies", { left: 8, top: 8, width: 300, height: 40 })
    const viewport = addElement(null)
    viewport.setAttribute("data-tutorial-viewport", "")
    viewportRect = { left: 0, top: 60, width: 1280, height: 680 }
    const column = addElement({ left: 500, top: 100, width: 600, height: 700 }, viewport)
    const element = addTarget("heroes", { left: 500, top: 100, width: 600, height: 700 }, column)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()

    expect(element.scrollIntoView).not.toHaveBeenCalled()
    for (const ancestor of [column, viewport, document.body, document.documentElement]) {
      expect(ancestor.scrollTop).toBe(0)
    }
    const clipped: Box = { left: 500, top: 100, width: 600, height: 640 }
    const desktopArea: Box = { left: 0, top: 0, width: 1280, height: 800 }
    expect(view.get('[data-testid="tutorial-overlay"]').attributes("data-target")).toBe("heroes")
    expect(panelBoxes(view)).toEqual(dimPanels(desktopArea, clipped))
    expect(boxOf(highlightOf(view).element)).toEqual(clipped)
    expect(highlightOf(view).attributes("data-capped")).toBe("true")
    expect(slotOf(view).attributes("data-side")).toBe("left")
  })

  it("measures once more on the frame after a line's first measure", async () => {
    addPhoneChrome()
    const lit: Box = { left: 25, top: 107, width: 300, height: 80 }
    addTarget("heroes", lit)
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()
    expect(boxOf(highlightOf(view).element)).toEqual(inRoot(lit))

    // The view settles after the first measure (a newly opened tab); no resize or scroll event.
    const settled: Box = { left: 25, top: 157, width: 300, height: 80 }
    targetRects.set("heroes", settled)
    runQueuedFrames()
    await nextTick()
    expect(boxOf(highlightOf(view).element)).toEqual(inRoot(settled))
    expect(panelBoxes(view)).toEqual(dimPanels(AREA, inRoot(settled)))
  })

  it("watches the guide slot and Skip with its ResizeObserver", async () => {
    addPhoneChrome()
    await applyState()
    const view = mountOverlay()
    await flushPromises()

    const observer = FakeResizeObserver.instances.find((candidate) => !candidate.disconnected)
    expect(observer?.observed.has(slotOf(view).element)).toBe(true)
    expect(observer?.observed.has(skipOf(view).element)).toBe(true)
  })

  it("removes its listeners, observers and frames on unmount", async () => {
    addPhoneChrome()
    addTarget("heroes", { left: 25, top: 107, width: 300, height: 80 })
    await applyState()
    const view = mountOverlay()
    await goToLine(view, "heroes-1")
    await flushPromises()
    // The line's settle frame and a resize frame are queued.
    window.dispatchEvent(new Event("resize"))
    expect(queuedFrames.size).toBeGreaterThanOrEqual(2)

    const removeSpy = vi.spyOn(window, "removeEventListener")
    view.unmount()
    wrapper = null

    const removed = removeSpy.mock.calls.map((call) => call[0])
    expect(removed).toEqual(expect.arrayContaining(["resize", "scroll", "keydown", "keyup"]))
    expect(FakeResizeObserver.instances.every((observer) => observer.disconnected)).toBe(true)
    expect(window.cancelAnimationFrame).toHaveBeenCalled()
    expect(queuedFrames.size).toBe(0)
  })
})
