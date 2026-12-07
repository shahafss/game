import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { TypewriterText } from "@/components/meta/tutorial/TypewriterText"

// Feature 044 T006 (research R10, FR-002, FR-003, FR-006, FR-008, FR-012): the letter-by-letter
// line. requestAnimationFrame and performance.now are stubbed so a test moves time by hand.

let now = 0
let nextFrameId = 1
let pendingFrames = new Map<number, FrameRequestCallback>()
let reducedMotion = false
let wrapper: VueWrapper | null = null

/** Moves the clock and runs the one frame that was waiting. */
const advance = async (ms: number) => {
  now += ms
  const frames = [...pendingFrames.entries()]
  pendingFrames = new Map()
  for (const [, callback] of frames) callback(now)
  await nextTick()
}

const mountLine = (props: { text: string; lettersPerSecond?: number; revealAll?: boolean }) => {
  wrapper = mount(TypewriterText, {
    attachTo: document.body,
    props: { lettersPerSecond: 40, revealAll: false, ...props },
  })
  return wrapper
}

const shownText = (view: VueWrapper): string => {
  const spans = view.findAll('[data-testid="tutorial-line"] > span[aria-hidden="true"]')
  return spans[0].text()
}

beforeEach(() => {
  now = 0
  nextFrameId = 1
  pendingFrames = new Map()
  reducedMotion = false
  vi.spyOn(performance, "now").mockImplementation(() => now)
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextFrameId++
    pendingFrames.set(id, callback)
    return id
  })
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    pendingFrames.delete(id)
  })
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reducedMotion && query.includes("prefers-reduced-motion"),
      media: query,
    }))
  )
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("TypewriterText", () => {
  const TEXT = "Hello, brave hero! Ready to go?"

  it("shows nothing at 0 ms and keeps the whole text in the hidden rest", async () => {
    const view = mountLine({ text: TEXT })
    await nextTick()
    expect(shownText(view)).toBe("")
    const line = view.get('[data-testid="tutorial-line"]')
    expect(line.attributes("data-done")).toBe("false")
    expect(line.text()).toContain(TEXT)
    const restSpan = view.findAll('[data-testid="tutorial-line"] > span[aria-hidden="true"]')[1]
    expect(restSpan.text()).toBe(TEXT)
    expect(getComputedStyle(restSpan.element).visibility).toBe("hidden")
  })

  it("shows 10 letters after 250 ms at 40 letters per second", async () => {
    const view = mountLine({ text: TEXT })
    await advance(250)
    expect(shownText(view)).toBe(TEXT.slice(0, 10))
  })

  it("emits done exactly once at the end", async () => {
    const view = mountLine({ text: "Hello" })
    await advance(50)
    expect(view.emitted("done")).toBeUndefined()
    await advance(100)
    expect(view.emitted("done")).toHaveLength(1)
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("true")
    await advance(1000)
    expect(view.emitted("done")).toHaveLength(1)
    expect(pendingFrames.size).toBe(0)
  })

  it("shows everything and emits done once when revealAll turns on mid-line", async () => {
    const view = mountLine({ text: TEXT })
    await advance(100)
    await view.setProps({ revealAll: true })
    expect(shownText(view)).toBe(TEXT)
    expect(view.emitted("done")).toHaveLength(1)
    expect(pendingFrames.size).toBe(0)
  })

  it("shows everything on mount under reduced motion", async () => {
    reducedMotion = true
    const view = mountLine({ text: TEXT })
    await nextTick()
    expect(shownText(view)).toBe(TEXT)
    expect(view.emitted("done")).toHaveLength(1)
  })

  it("restarts from 0 on a new text and can emit done again", async () => {
    const view = mountLine({ text: "Hi" })
    await advance(100)
    expect(view.emitted("done")).toHaveLength(1)
    await view.setProps({ text: "A longer line" })
    await nextTick()
    expect(shownText(view)).toBe("")
    expect(view.get('[data-testid="tutorial-line"]').attributes("data-done")).toBe("false")
    await advance(1000)
    expect(shownText(view)).toBe("A longer line")
    expect(view.emitted("done")).toHaveLength(2)
  })

  it("cancels the pending frame on unmount", async () => {
    const view = mountLine({ text: TEXT })
    expect(pendingFrames.size).toBe(1)
    view.unmount()
    wrapper = null
    expect(pendingFrames.size).toBe(0)
  })

  it("announces the whole line through a polite live region", async () => {
    const view = mountLine({ text: TEXT })
    const spoken = () => view.get('[data-testid="tutorial-line-spoken"]')
    expect(spoken().text()).toBe("")
    await nextTick()
    await nextTick()
    expect(spoken().text()).toBe(TEXT)
    expect(spoken().element.closest('[aria-live="polite"]')).not.toBeNull()

    await view.setProps({ text: "Next line" })
    await nextTick()
    await nextTick()
    expect(spoken().text()).toBe("Next line")
  })

  it("hides both animated spans from assistive technology", () => {
    const view = mountLine({ text: TEXT })
    const hidden = view.findAll('[data-testid="tutorial-line"] > span[aria-hidden="true"]')
    expect(hidden).toHaveLength(2)
    expect(view.get('[data-testid="tutorial-line"]').attributes("aria-label")).toBeUndefined()
  })
})
