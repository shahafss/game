import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import type { MockInstance } from "vitest"
import { defineComponent, h, nextTick, ref } from "vue"
import { mount, flushPromises } from "@vue/test-utils"
import type { DOMWrapper, VueWrapper } from "@vue/test-utils"
import { StageCarousel } from "@/components/meta/StageCarousel"
import type { StageCarouselHandle } from "@/components/meta/StageCarousel"
import {
  nearestIndex,
  SIDE_SLIDE_OPACITY,
  SIDE_SLIDE_SCALE,
  SIDE_SLIDE_SHIFT_PERCENT,
  stageSlideStepPx,
  stripTranslatePx,
} from "@/components/meta/stageCarouselMotion"
import { useConnection } from "@/composables/useConnection"
import { STAGES } from "@/data/stages.config"
import type { StageId } from "@/types/ids"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

const sendActionMock = vi.hoisted(() => vi.fn())
const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: getPlayerStateMock }))

// A local refusal probes GET /health to find out when the server is back; no real request is made.
vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiRequest: vi.fn(async () => ({ ok: false, error: { kind: "unreachable" } })),
}))

// happy-dom has no layout: the carousel reads its width from `clientWidth`, which these tests set.
const CONTAINER_WIDTH_PX = 360
const PX_PER_REM = 16
const LAST_INDEX = STAGES.length - 1

/** Stands in for the browser's ResizeObserver; the tests fire it by hand. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  readonly callback: ResizeObserverCallback
  observed: Element[] = []
  disconnected = false

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    FakeResizeObserver.instances.push(this)
  }

  observe(target: Element): void {
    this.observed.push(target)
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true
  }

  fire(): void {
    this.callback([], this as unknown as ResizeObserver)
  }
}

let mountedWrapper: VueWrapper | null = null
let containerWidthPx = CONTAINER_WIDTH_PX
let clientWidthSpy: MockInstance | null = null
let rectSpy: MockInstance | null = null
// Feature 042 Revision 2 (research R12, T024): the carousel's edges for the 3x outside-travel rule.
// happy-dom's rect is all zeros, which would make every x "outside"; by default the carousel is
// mocked far wider than any test drag so the existing drags stay inside (1:1, as before).
let carouselLeftPx = -100000
let carouselRightPx = 100000

beforeEach(async () => {
  sendActionMock.mockReset()
  getPlayerStateMock.mockReset()
  // Coming back online refreshes the state (FR-018); let that settle before the test starts.
  getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
  useConnection().reportResult({ ok: true, data: {} })
  await flushPromises()
  getPlayerStateMock.mockReset()
  getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
  resetPlayerState()
  containerWidthPx = CONTAINER_WIDTH_PX
  clientWidthSpy = vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockImplementation(function (this: HTMLElement) {
      return this.dataset.component === "stage-carousel" ? containerWidthPx : 0
    })
  carouselLeftPx = -100000
  carouselRightPx = 100000
  rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement
  ) {
    const isCarousel = this.dataset.component === "stage-carousel"
    const left = isCarousel ? carouselLeftPx : 0
    const right = isCarousel ? carouselRightPx : 0
    return {
      left,
      right,
      x: left,
      width: right - left,
      top: 0,
      bottom: 0,
      y: 0,
      height: 0,
    } as DOMRect
  })
  FakeResizeObserver.instances = []
  vi.stubGlobal("ResizeObserver", FakeResizeObserver)
  // The handlers read performance.now(), so the clock is faked along with frames and timers.
  vi.useFakeTimers({
    toFake: [
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "setTimeout",
      "clearTimeout",
      "performance",
    ],
  })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  clientWidthSpy?.mockRestore()
  clientWidthSpy = null
  rectSpy?.mockRestore()
  rectSpy = null
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

interface MountedCarousel {
  wrapper: VueWrapper
  step: (delta: number) => void
}

/** Mounts the carousel inside a host that holds its template ref, the way the picker does. */
const mountCarousel = async (
  initialStageId: StageId,
  onViewedStageChange: (stageId: StageId) => void = vi.fn()
): Promise<MountedCarousel> => {
  const carouselRef = ref<StageCarouselHandle | null>(null)
  const Host = defineComponent({
    setup: () => () => h(StageCarousel, { ref: carouselRef, initialStageId, onViewedStageChange }),
  })
  mountedWrapper = mount(Host)
  await flushPromises()
  return {
    wrapper: mountedWrapper,
    step: (delta) => {
      if (!carouselRef.value) throw new Error("the carousel exposed no handle")
      carouselRef.value.step(delta)
    },
  }
}

const slideStepPx = (): number => stageSlideStepPx(containerWidthPx, PX_PER_REM)

/** What `wrapper.get` returns. */
type ElementWrapper = Omit<DOMWrapper<Element>, "exists">

const viewportOf = (wrapper: VueWrapper): ElementWrapper =>
  wrapper.get('[data-component="stage-carousel"]')

const trackOf = (wrapper: VueWrapper): HTMLElement =>
  wrapper.get('[data-component="stage-track"]').element as HTMLElement

const translateXOf = (wrapper: VueWrapper): number => {
  const match = /translate3d\((-?[\d.e+-]+)px/.exec(trackOf(wrapper).style.transform)
  if (!match) throw new Error(`no translate3d on the strip: "${trackOf(wrapper).style.transform}"`)
  return Number(match[1])
}

/** The strip's absolute position: 0 is stage 1 centred, one slide step per later stage. */
const stripPositionPx = (wrapper: VueWrapper): number =>
  stripTranslatePx(0, containerWidthPx, PX_PER_REM) - translateXOf(wrapper)

const centredIndexOf = (wrapper: VueWrapper): number => {
  const centred = wrapper.findAll('[data-component="stage-slide"][data-centered="true"]')
  expect(centred).toHaveLength(1)
  return Number(centred[0].attributes("data-card-index"))
}

const slideOf = (wrapper: VueWrapper, index: number): ElementWrapper =>
  wrapper.get(`[data-component="stage-slide"][data-card-index="${index}"]`)

/** The strip rests centred on `index`. */
const expectRestingOn = (wrapper: VueWrapper, index: number): void => {
  expect(centredIndexOf(wrapper)).toBe(index)
  expect(translateXOf(wrapper)).toBeCloseTo(
    stripTranslatePx(index, containerWidthPx, PX_PER_REM),
    5
  )
}

const letSettle = async (): Promise<void> => {
  vi.advanceTimersByTime(1000)
  await nextTick()
}

interface PointerOptions {
  pointerType?: string
  buttons?: number
  pointerId?: number
}

const pointer = (
  wrapper: VueWrapper,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  clientX: number,
  { pointerType = "mouse", buttons, pointerId = 1 }: PointerOptions = {}
): Promise<void> =>
  viewportOf(wrapper).trigger(type, {
    clientX,
    clientY: 300,
    pointerId,
    pointerType,
    isPrimary: true,
    button: 0,
    // A held left button (or a finger in contact) is `buttons: 1`; none after the release.
    buttons: buttons ?? (type === "pointerup" || type === "pointercancel" ? 0 : 1),
  })

interface DragOptions {
  /** Sideways moves in px, one per event (negative = towards later stages). */
  moves: number[]
  intervalMs: number
  pointerType?: string
  startX?: number
  /** How long the pointer rests before the release. */
  restMs?: number
  release?: boolean
}

/** Presses, moves and (by default) releases; returns the pointer's last x. */
const drag = async (
  wrapper: VueWrapper,
  {
    moves,
    intervalMs,
    pointerType = "mouse",
    startX = 300,
    restMs = 0,
    release = true,
  }: DragOptions
): Promise<number> => {
  let clientX = startX
  await pointer(wrapper, "pointerdown", clientX, { pointerType })
  for (const move of moves) {
    vi.advanceTimersByTime(intervalMs)
    clientX += move
    await pointer(wrapper, "pointermove", clientX, { pointerType })
  }
  if (restMs > 0) vi.advanceTimersByTime(restMs)
  if (release) await pointer(wrapper, "pointerup", clientX, { pointerType })
  return clientX
}

const wheel = (wrapper: VueWrapper, { ctrlKey = false, ...init }: WheelEventInit): WheelEvent => {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init })
  // happy-dom's WheelEvent is not a MouseEvent and drops ctrlKey; a browser's keeps it.
  if (ctrlKey) Object.defineProperty(event, "ctrlKey", { value: true })
  viewportOf(wrapper).element.dispatchEvent(event)
  return event
}

const cssRulesOf = (element: ElementWrapper): string => {
  const css = Array.from(document.querySelectorAll("style"))
    .map((style) => style.textContent ?? "")
    .join("\n")
  return element
    .classes()
    .map((className) => css.match(new RegExp(`\\.${className}\\s*\\{[^}]*\\}`))?.[0] ?? "")
    .join("\n")
}

// Feature 042 Revision 1, research R11: the picker carousel is a transform strip driven by its own
// pointer, wheel and key handling (replacing the native scroll-snap track, the mouse-only drag and
// the jump chips). It still starts at the stage it is given, reports the stage in view and never
// selects anything; choosing is the picker's Select.
describe("StageCarousel strip", () => {
  it("mounts with the given stage centred and reports it once", async () => {
    const onViewedStageChange = vi.fn()

    const { wrapper } = await mountCarousel(STAGES[3].id, onViewedStageChange)

    expect(onViewedStageChange).toHaveBeenCalledTimes(1)
    expect(onViewedStageChange).toHaveBeenCalledWith(STAGES[3].id)
    expectRestingOn(wrapper, 3)
    expect(trackOf(wrapper).style.transform).toMatch(/^translate3d\(/)
  })

  it("renders all 50 stages as slides with their cards", async () => {
    const { wrapper } = await mountCarousel(STAGES[0].id)

    const slides = wrapper.findAll('[data-component="stage-slide"]')
    expect(slides).toHaveLength(50)
    expect(slides[49].attributes("data-card-index")).toBe("49")
    expect(wrapper.find('[data-testid="stage-card-stage_50"]').exists()).toBe(true)
  })

  it("has no jump chips, dots, arrows or scroll-snap track", async () => {
    const { wrapper } = await mountCarousel(STAGES[1].id)

    expect(wrapper.find('[data-testid^="stage-jump"]').exists()).toBe(false)
    expect(wrapper.find('[data-component="stage-dot"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="stage-dot"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Previous stage"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Next stage"]').exists()).toBe(false)
    expect(wrapper.find('[data-component="scroll-track"]').exists()).toBe(false)
    expect(wrapper.find('[data-component="snap-item"]').exists()).toBe(false)
    expect(wrapper.find("button").exists()).toBe(false)
  })

  // Feature 042 T020a: the side slides shift towards the centred one (translate) instead of
  // changing their transform-origin, so a slide becoming centred does not jump.
  it("scales, shifts and dims the side slides by class and not the centred one", async () => {
    const { wrapper, step } = await mountCarousel(STAGES[5].id)
    const sideTransform = (sign: string): RegExp =>
      new RegExp(
        `transform:translate3d\\(${sign}${SIDE_SLIDE_SHIFT_PERCENT}%, ?0, ?0\\) scale\\(${SIDE_SLIDE_SCALE}\\)`
      )
    const centredTransform = /transform:translate3d\(0, ?0, ?0\) scale\(1\)/
    const sideOpacity = new RegExp(`opacity:${SIDE_SLIDE_OPACITY}`)

    const beforeRules = cssRulesOf(slideOf(wrapper, 4))
    const afterRules = cssRulesOf(slideOf(wrapper, 6))
    const centredRules = cssRulesOf(slideOf(wrapper, 5))
    expect(beforeRules).toMatch(sideTransform(""))
    expect(afterRules).toMatch(sideTransform("-"))
    for (const rules of [beforeRules, afterRules]) {
      expect(rules).toMatch(sideOpacity)
      expect(rules).toMatch(/transition:transform/)
    }
    expect(centredRules).toMatch(centredTransform)
    expect(centredRules).not.toMatch(new RegExp(`scale\\(${SIDE_SLIDE_SCALE}\\)`))
    expect(centredRules).not.toMatch(sideOpacity)
    for (const rules of [beforeRules, afterRules, centredRules]) {
      expect(rules).not.toContain("transform-origin")
    }

    step(1)
    await letSettle()

    expect(cssRulesOf(slideOf(wrapper, 5))).toMatch(sideTransform(""))
    expect(cssRulesOf(slideOf(wrapper, 6))).toMatch(centredTransform)
  })

  it("makes the strip a pan-y, unselectable touch surface", async () => {
    const { wrapper } = await mountCarousel(STAGES[0].id)

    const rules = cssRulesOf(viewportOf(wrapper))
    expect(rules).toContain("touch-action:pan-y")
    expect(rules).toContain("user-select:none")
  })
})

describe("StageCarousel drag", () => {
  it("returns a slow 30 % drag and moves a slow 60 % drag one stage", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    const thirtyPercent = slideStepPx() * 0.3
    const sixtyPercent = slideStepPx() * 0.6

    await drag(wrapper, {
      moves: [-thirtyPercent / 2, -thirtyPercent / 2],
      intervalMs: 200,
      restMs: 150,
    })
    await letSettle()
    expectRestingOn(wrapper, 5)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[5].id)

    await drag(wrapper, {
      moves: [-sixtyPercent / 2, -sixtyPercent / 2],
      intervalMs: 200,
      restMs: 150,
    })
    await letSettle()
    expectRestingOn(wrapper, 6)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[6].id)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("moves a slow drag to the right towards earlier stages", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)

    await drag(wrapper, {
      moves: [slideStepPx() * 0.35, slideStepPx() * 0.35],
      intervalMs: 200,
      restMs: 150,
    })
    await letSettle()

    expectRestingOn(wrapper, 4)
  })

  it("moves nothing on a tap under the slop", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    const restingTransform = trackOf(wrapper).style.transform

    await drag(wrapper, { moves: [5], intervalMs: 16 })
    await letSettle()

    expect(trackOf(wrapper).style.transform).toBe(restingTransform)
    expect(onViewedStageChange).toHaveBeenCalledTimes(1)
  })

  it("moves 3 stages on a 1.25 px/ms flick and 10 on a 2.5 px/ms flick", async () => {
    const { wrapper } = await mountCarousel(STAGES[0].id)

    // Six 20 px moves 16 ms apart: 120 px in 96 ms
    await drag(wrapper, { moves: [-20, -20, -20, -20, -20, -20], intervalMs: 16 })
    await letSettle()
    expectRestingOn(wrapper, 3)

    // Five 40 px moves 16 ms apart: 200 px in 80 ms
    await drag(wrapper, { moves: [-40, -40, -40, -40, -40], intervalMs: 16 })
    await letSettle()
    expectRestingOn(wrapper, 13)
  })

  it("moves at most 10 stages, however fast the flick", async () => {
    const { wrapper } = await mountCarousel(STAGES[20].id)

    await drag(wrapper, { moves: [-80, -80, -80, -80, -80], intervalMs: 16 })
    await letSettle()

    expectRestingOn(wrapper, 30)
  })

  it("reports the target at release and keeps reporting it through the whole settle", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[0].id, onViewedStageChange)

    await drag(wrapper, { moves: [-40, -40, -40, -40, -40], intervalMs: 16 })
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[10].id)
    onViewedStageChange.mockClear()

    const centredDuringSettle = new Set<number>()
    for (let frame = 0; frame < 60; frame++) {
      vi.advanceTimersToNextFrame()
      await nextTick()
      centredDuringSettle.add(centredIndexOf(wrapper))
    }

    // The look follows the middle through the stages the strip passes; Select names the target.
    expect(centredDuringSettle.size).toBeGreaterThan(3)
    expect(onViewedStageChange).not.toHaveBeenCalled()
    expectRestingOn(wrapper, 10)
  })

  it("centres the slide nearest the middle during a multi-slide drag and reports it", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[10].id, onViewedStageChange)
    const stepPx = slideStepPx()
    onViewedStageChange.mockClear()

    await drag(wrapper, { moves: [-0.4 * stepPx], intervalMs: 200, release: false })
    expect(centredIndexOf(wrapper)).toBe(10)
    await pointer(wrapper, "pointermove", 300 - 0.7 * stepPx)
    expect(centredIndexOf(wrapper)).toBe(11)
    await pointer(wrapper, "pointermove", 300 - 1.3 * stepPx)
    expect(centredIndexOf(wrapper)).toBe(11)
    await pointer(wrapper, "pointermove", 300 - 1.7 * stepPx)
    expect(centredIndexOf(wrapper)).toBe(12)
    expect(stripPositionPx(wrapper)).toBeCloseTo(11.7 * stepPx, 5)
    expect(onViewedStageChange.mock.calls).toEqual([[STAGES[11].id], [STAGES[12].id]])

    vi.advanceTimersByTime(300)
    await pointer(wrapper, "pointerup", 300 - 1.7 * stepPx)
    await letSettle()
    expectRestingOn(wrapper, 12)
  })

  it("lands a touch drag and a mouse drag with the same samples on the same stage", async () => {
    const landings: number[] = []
    for (const pointerType of ["touch", "mouse"]) {
      const { wrapper } = await mountCarousel(STAGES[0].id)
      await drag(wrapper, { moves: [-20, -20, -20, -20, -20, -20], intervalMs: 16, pointerType })
      await letSettle()
      landings.push(centredIndexOf(wrapper))
      wrapper.unmount()
      mountedWrapper = null
    }

    expect(landings).toEqual([3, 3])
  })

  it("ignores a second finger and buttons other than the left one", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const restingTransform = trackOf(wrapper).style.transform

    await viewportOf(wrapper).trigger("pointerdown", {
      clientX: 300,
      pointerId: 2,
      pointerType: "touch",
      isPrimary: false,
      button: 0,
      buttons: 1,
    })
    await viewportOf(wrapper).trigger("pointermove", {
      clientX: 100,
      pointerId: 2,
      pointerType: "touch",
      isPrimary: false,
      buttons: 1,
    })
    await viewportOf(wrapper).trigger("pointerdown", {
      clientX: 300,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 2,
      buttons: 2,
    })
    await viewportOf(wrapper).trigger("pointermove", {
      clientX: 100,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      buttons: 2,
    })

    expect(trackOf(wrapper).style.transform).toBe(restingTransform)
  })

  it("resists past the last stage and settles back on it", async () => {
    const { wrapper } = await mountCarousel(STAGES[LAST_INDEX].id)
    const lastPositionPx = LAST_INDEX * slideStepPx()

    await drag(wrapper, { moves: [-100, -100, -100], intervalMs: 300, restMs: 150, release: false })
    expect(stripPositionPx(wrapper)).toBeGreaterThan(lastPositionPx)
    expect(stripPositionPx(wrapper)).toBeLessThan(lastPositionPx + 300)

    await pointer(wrapper, "pointerup", 0)
    await letSettle()
    expectRestingOn(wrapper, LAST_INDEX)
  })

  it("stops a running settle where the strip is and starts a new swipe from the slide nearest it", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper, step } = await mountCarousel(STAGES[5].id, onViewedStageChange)

    step(4)
    for (let frame = 0; frame < 6; frame++) vi.advanceTimersToNextFrame()
    await nextTick()
    const stoppedPositionPx = stripPositionPx(wrapper)
    const stoppedIndex = nearestIndex(stoppedPositionPx, slideStepPx(), STAGES.length)
    expect(stoppedIndex).toBeGreaterThan(5)
    expect(stoppedIndex).toBeLessThan(9)

    await pointer(wrapper, "pointerdown", 300)
    vi.advanceTimersByTime(1000)
    await nextTick()
    expect(stripPositionPx(wrapper)).toBeCloseTo(stoppedPositionPx, 5)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[stoppedIndex].id)

    // A 2.5 px/ms flick from there moves 10 stages from the slide nearest where it stopped.
    for (let move = 1; move <= 5; move++) {
      vi.advanceTimersByTime(16)
      await pointer(wrapper, "pointermove", 300 - 40 * move)
    }
    await pointer(wrapper, "pointerup", 100)
    await letSettle()
    expectRestingOn(wrapper, stoppedIndex + 10)
  })

  it("settles a tap that stopped a running settle on the slide nearest the strip", async () => {
    const { wrapper, step } = await mountCarousel(STAGES[5].id)

    step(4)
    for (let frame = 0; frame < 6; frame++) vi.advanceTimersToNextFrame()
    await nextTick()
    const stoppedIndex = nearestIndex(stripPositionPx(wrapper), slideStepPx(), STAGES.length)

    await pointer(wrapper, "pointerdown", 300)
    await pointer(wrapper, "pointerup", 300)
    await letSettle()

    expectRestingOn(wrapper, stoppedIndex)
  })
})

// Feature 042 Revision 2 (research R12, FR-007e, T024): travel beyond the carousel's left and right
// edge counts 3x for the strip and for the release speed; inside it stays 1:1.
describe("StageCarousel outside-edge drag gain", () => {
  beforeEach(() => {
    carouselLeftPx = 0
    carouselRightPx = 360
  })

  it("moves the strip 3 px per px past the edge and 1:1 inside it", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const startPx = 5 * slideStepPx()

    await pointer(wrapper, "pointerdown", 300)
    vi.advanceTimersByTime(200)
    await pointer(wrapper, "pointermove", 0)
    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx + 300, 5)
    vi.advanceTimersByTime(200)
    await pointer(wrapper, "pointermove", -100)
    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx + 300 + 300, 5)
    // Back inside: 1:1 again, with no jump at the edge.
    vi.advanceTimersByTime(200)
    await pointer(wrapper, "pointermove", 0)
    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx + 300, 5)
    vi.advanceTimersByTime(200)
    await pointer(wrapper, "pointermove", 50)
    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx + 250, 5)
  })

  it("counts travel past the right edge 3x too", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const startPx = 5 * slideStepPx()

    await pointer(wrapper, "pointerdown", 100)
    vi.advanceTimersByTime(200)
    await pointer(wrapper, "pointermove", 460)

    // 260 px inside the carousel, then 100 px beyond its right edge counted 3x.
    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx - 260 - 300, 5)
  })

  it("keeps the tap slop on raw pointer travel", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const startPx = 5 * slideStepPx()

    // Starting outside, 3 raw px is 9 scaled px but still a tap.
    await pointer(wrapper, "pointerdown", -50)
    vi.advanceTimersByTime(16)
    await pointer(wrapper, "pointermove", -53)

    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx, 5)
  })

  it("flings more stages when the same pointer speed is released outside", async () => {
    const mouseSpeedMoves = Array.from({ length: 6 }, () => -12.8) // 0.8 px/ms

    const inside = await mountCarousel(STAGES[5].id)
    await drag(inside.wrapper, { moves: mouseSpeedMoves, intervalMs: 16, startX: 300 })
    await letSettle()
    expectRestingOn(inside.wrapper, 6)
    inside.wrapper.unmount()
    mountedWrapper = null

    const outside = await mountCarousel(STAGES[5].id)
    await drag(outside.wrapper, { moves: mouseSpeedMoves, intervalMs: 16, startX: -50 })
    await letSettle()
    const movedStages = 5 - centredIndexOf(outside.wrapper)
    expect(Math.abs(movedStages)).toBeGreaterThanOrEqual(8)
  })

  it("flings 8 or more stages when a drag from inside crosses the edge and is released outside", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const moves = Array.from({ length: 30 }, () => -12.8) // 0.8 px/ms of raw speed, 300 to -84

    await drag(wrapper, { moves, intervalMs: 16, startX: 300 })
    await letSettle()

    expect(5 - centredIndexOf(wrapper)).toBeLessThanOrEqual(-8)
  })

  it("reads the carousel's edges on pointerdown, not on mount", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const startPx = 5 * slideStepPx()
    carouselLeftPx = 200
    carouselRightPx = 560

    await pointer(wrapper, "pointerdown", 300)
    vi.advanceTimersByTime(200)
    await pointer(wrapper, "pointermove", 100)

    // 100 px inside the new rect, then 100 px past its new left edge, counted 3x.
    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx + 100 + 300, 5)
  })

  it("still caps a swipe at 10 stages", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)

    await drag(wrapper, {
      moves: Array.from({ length: 6 }, () => -60),
      intervalMs: 16,
      startX: -50,
    })
    await letSettle()

    expectRestingOn(wrapper, 15)
  })

  it("follows the same rule for a touch drag", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const startPx = 5 * slideStepPx()

    await pointer(wrapper, "pointerdown", 300, { pointerType: "touch" })
    vi.advanceTimersByTime(200)
    await pointer(wrapper, "pointermove", -100, { pointerType: "touch" })

    expect(stripPositionPx(wrapper)).toBeCloseTo(startPx + 300 + 300, 5)
  })
})

// FR-007c: a mouse drag released outside the carousel or the window must never leave the strip
// following the cursor (the "glued to the cursor" bug).
// Feature 042 T020a (research R11 amendment "T020 review"): a drag record left behind by a lost
// release does not block the next press, and only the carousel's own lost capture ends a drag.
describe("StageCarousel drag hardening", () => {
  it("ends a stale drag when another primary pointer goes down and drags with the new one", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const stepPx = slideStepPx()
    await drag(wrapper, { moves: [-0.7 * stepPx], intervalMs: 16, release: false })
    expect(stripPositionPx(wrapper)).toBeCloseTo(5.7 * stepPx, 5)

    await pointer(wrapper, "pointerdown", 300, { pointerType: "touch", pointerId: 7 })
    // The old pointer no longer moves the strip
    await pointer(wrapper, "pointermove", 900, { pointerId: 1 })
    expect(stripPositionPx(wrapper)).toBeCloseTo(5.7 * stepPx, 5)

    await pointer(wrapper, "pointermove", 300 - 0.2 * stepPx, {
      pointerType: "touch",
      pointerId: 7,
    })
    expect(stripPositionPx(wrapper)).toBeCloseTo(5.9 * stepPx, 5)
    vi.advanceTimersByTime(300)
    await pointer(wrapper, "pointerup", 300 - 0.2 * stepPx, { pointerType: "touch", pointerId: 7 })
    await letSettle()
    expectRestingOn(wrapper, 6)
  })

  it("restarts a stale mouse drag from the new press when the same mouse goes down again", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const stepPx = slideStepPx()
    await drag(wrapper, { moves: [-0.7 * stepPx], intervalMs: 16, release: false })

    await pointer(wrapper, "pointerdown", 600)
    await pointer(wrapper, "pointermove", 600 - 0.2 * stepPx)

    expect(stripPositionPx(wrapper)).toBeCloseTo(5.9 * stepPx, 5)
  })

  it("ignores a lost capture whose target is not the carousel", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const stepPx = slideStepPx()
    await drag(wrapper, { moves: [-0.3 * stepPx], intervalMs: 16, release: false })

    slideOf(wrapper, 5).element.dispatchEvent(
      new PointerEvent("lostpointercapture", { pointerId: 1, bubbles: true })
    )
    await pointer(wrapper, "pointermove", 300 - 0.6 * stepPx)

    expect(stripPositionPx(wrapper)).toBeCloseTo(5.6 * stepPx, 5)
  })
})

describe("StageCarousel drag without a pointerup", () => {
  const endings: [string, (wrapper: VueWrapper) => Promise<void> | void][] = [
    [
      "a mouse move with no button held",
      (wrapper) => pointer(wrapper, "pointermove", 700, { buttons: 0 }),
    ],
    [
      "lostpointercapture",
      (wrapper) => viewportOf(wrapper).trigger("lostpointercapture", { pointerId: 1 }),
    ],
    ["contextmenu", (wrapper) => viewportOf(wrapper).trigger("contextmenu", { button: 2 })],
    [
      "a window blur",
      () => {
        window.dispatchEvent(new Event("blur"))
      },
    ],
    // Feature 042 Revision 2: the carousel's edges were measured on pointerdown.
    [
      "a window resize",
      () => {
        window.dispatchEvent(new Event("resize"))
      },
    ],
  ]

  it.each(endings)("ends on %s, settles and stops following", async (_name, endDrag) => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    const stepPx = slideStepPx()

    await drag(wrapper, {
      moves: [-0.35 * stepPx, -0.35 * stepPx],
      intervalMs: 16,
      release: false,
    })
    await endDrag(wrapper)
    await letSettle()
    expectRestingOn(wrapper, 6)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[6].id)
    const settledTransform = trackOf(wrapper).style.transform

    await pointer(wrapper, "pointermove", 0)
    await pointer(wrapper, "pointermove", -300)
    await letSettle()

    expect(trackOf(wrapper).style.transform).toBe(settledTransform)
    expect(centredIndexOf(wrapper)).toBe(6)
  })

  it("still moves the strip on mouse moves with the left button held", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)

    await drag(wrapper, { moves: [-100], intervalMs: 16, release: false })

    expect(stripPositionPx(wrapper)).toBeCloseTo(5 * slideStepPx() + 100, 5)
  })
})

describe("StageCarousel wheel", () => {
  it("moves the strip with a horizontal wheel and settles on the nearest slide", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    const stepPx = slideStepPx()

    const events = [0.2, 0.2, 0.2].map((share) =>
      wheel(wrapper, { deltaX: share * stepPx, deltaY: 2 })
    )
    await nextTick()

    expect(events.every((event) => event.defaultPrevented)).toBe(true)
    expect(stripPositionPx(wrapper)).toBeCloseTo(5.6 * stepPx, 5)
    expect(centredIndexOf(wrapper)).toBe(6)

    await letSettle()
    expectRestingOn(wrapper, 6)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[6].id)
  })

  it("steps exactly 3 stages for a burst of 20 small vertical deltas totalling 300 px", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)

    const events: WheelEvent[] = []
    for (let tick = 0; tick < 20; tick++) {
      events.push(wheel(wrapper, { deltaY: 15 }))
      vi.advanceTimersByTime(5)
    }
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[8].id)
    await letSettle()

    expectRestingOn(wrapper, 8)
    expect(events.filter((event) => event.defaultPrevented)).toHaveLength(3)
  })

  it("forgets a vertical remainder after the wheel rests", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)

    wheel(wrapper, { deltaY: 60 })
    vi.advanceTimersByTime(500)
    wheel(wrapper, { deltaY: 60 })
    await letSettle()

    expectRestingOn(wrapper, 5)
  })

  it("steps back on an upward wheel", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)

    const event = wheel(wrapper, { deltaY: -100 })
    await letSettle()

    expect(event.defaultPrevented).toBe(true)
    expectRestingOn(wrapper, 4)
  })

  it("does nothing on a ctrlKey wheel (a pinch)", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    const restingTransform = trackOf(wrapper).style.transform

    const sideways = wheel(wrapper, { deltaX: 200, ctrlKey: true })
    const vertical = wheel(wrapper, { deltaY: 300, ctrlKey: true })
    await letSettle()

    expect(sideways.defaultPrevented).toBe(false)
    expect(vertical.defaultPrevented).toBe(false)
    expect(trackOf(wrapper).style.transform).toBe(restingTransform)
    expect(onViewedStageChange).toHaveBeenCalledTimes(1)
  })
})

describe("StageCarousel step handle", () => {
  it("moves one stage per step, reporting the target at once and through the settle", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper, step } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    onViewedStageChange.mockClear()

    step(1)
    expect(onViewedStageChange.mock.calls).toEqual([[STAGES[6].id]])
    for (let frame = 0; frame < 40; frame++) vi.advanceTimersToNextFrame()
    await nextTick()
    expectRestingOn(wrapper, 6)
    expect(onViewedStageChange.mock.calls).toEqual([[STAGES[6].id]])

    step(-1)
    await letSettle()
    expectRestingOn(wrapper, 5)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[5].id)
  })

  it("adds quick steps up from where the strip is going", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper, step } = await mountCarousel(STAGES[5].id, onViewedStageChange)

    step(1)
    vi.advanceTimersToNextFrame()
    step(1)
    vi.advanceTimersToNextFrame()
    step(1)
    await letSettle()

    expectRestingOn(wrapper, 8)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[8].id)
  })

  it("does nothing past stage 1 or stage 50", async () => {
    const onFirst = vi.fn()
    const first = await mountCarousel(STAGES[0].id, onFirst)
    const firstTransform = trackOf(first.wrapper).style.transform
    first.step(-1)
    expect(vi.getTimerCount()).toBe(0)
    await letSettle()
    expect(trackOf(first.wrapper).style.transform).toBe(firstTransform)
    expect(onFirst).toHaveBeenCalledTimes(1)
    first.wrapper.unmount()
    mountedWrapper = null

    const onLast = vi.fn()
    const last = await mountCarousel(STAGES[LAST_INDEX].id, onLast)
    const lastTransform = trackOf(last.wrapper).style.transform
    last.step(1)
    expect(vi.getTimerCount()).toBe(0)
    await letSettle()
    expect(trackOf(last.wrapper).style.transform).toBe(lastTransform)
    expect(onLast).toHaveBeenCalledTimes(1)
  })
})

describe("StageCarousel resize and lifetime", () => {
  it("re-centres the strip when its width changes", async () => {
    const { wrapper } = await mountCarousel(STAGES[5].id)
    const observer = FakeResizeObserver.instances[0]
    expect(observer.observed).toContain(viewportOf(wrapper).element)

    containerWidthPx = 500
    observer.fire()
    await nextTick()

    expectRestingOn(wrapper, 5)
    expect(translateXOf(wrapper)).toBeCloseTo(stripTranslatePx(5, 500, PX_PER_REM), 5)
  })

  // Feature 042 T020a: a resize report with the same width changes nothing, not even a drag.
  it("ignores a resize report with an unchanged width", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    const stepPx = slideStepPx()
    await drag(wrapper, { moves: [-0.3 * stepPx], intervalMs: 16, release: false })

    FakeResizeObserver.instances[0].fire()
    await pointer(wrapper, "pointermove", 300 - 0.8 * stepPx)

    expect(stripPositionPx(wrapper)).toBeCloseTo(5.8 * stepPx, 5)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[6].id)
  })

  // Feature 042 T020a: the old pixel offsets no longer fit a new width, so a drag ends there.
  it("ends a drag when the width changes and re-centres on the slide nearest the strip", async () => {
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[5].id, onViewedStageChange)
    const stepPx = slideStepPx()
    await drag(wrapper, { moves: [-0.7 * stepPx], intervalMs: 16, release: false })

    containerWidthPx = 500
    FakeResizeObserver.instances[0].fire()
    await nextTick()
    expect(translateXOf(wrapper)).toBeCloseTo(stripTranslatePx(6, 500, PX_PER_REM), 5)

    await pointer(wrapper, "pointermove", -400)
    await pointer(wrapper, "pointerup", -400)
    await letSettle()

    expect(centredIndexOf(wrapper)).toBe(6)
    expect(translateXOf(wrapper)).toBeCloseTo(stripTranslatePx(6, 500, PX_PER_REM), 5)
    expect(onViewedStageChange).toHaveBeenLastCalledWith(STAGES[6].id)
  })

  it("does not follow a change of the selected stage while open and sends no player action", async () => {
    seedPlayerState({ unlockedStages: [STAGES[0].id, STAGES[1].id] })
    const onViewedStageChange = vi.fn()
    const { wrapper } = await mountCarousel(STAGES[0].id, onViewedStageChange)
    const restingTransform = trackOf(wrapper).style.transform

    seedPlayerState({
      selectedStageId: STAGES[1].id,
      unlockedStages: [STAGES[0].id, STAGES[1].id],
    })
    await flushPromises()
    await letSettle()

    expect(trackOf(wrapper).style.transform).toBe(restingTransform)
    expect(centredIndexOf(wrapper)).toBe(0)
    expect(onViewedStageChange).toHaveBeenCalledTimes(1)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("removes its listeners, observer, timers and frames on unmount", async () => {
    const removeWindowListener = vi.spyOn(window, "removeEventListener")
    const { wrapper, step } = await mountCarousel(STAGES[5].id)
    const viewport = viewportOf(wrapper).element

    wheel(wrapper, { deltaY: 30 })
    step(2)
    expect(vi.getTimerCount()).toBeGreaterThan(1)

    wrapper.unmount()
    mountedWrapper = null

    expect(vi.getTimerCount()).toBe(0)
    expect(FakeResizeObserver.instances[0].disconnected).toBe(true)
    expect(removeWindowListener).toHaveBeenCalledWith("blur", expect.any(Function))
    expect(removeWindowListener).toHaveBeenCalledWith("resize", expect.any(Function))
    viewport.dispatchEvent(new WheelEvent("wheel", { deltaX: 200, cancelable: true }))
    expect(vi.getTimerCount()).toBe(0)
    removeWindowListener.mockRestore()
  })
})

// Feature 035 T006 (contract C3, FR-004): each card shows its own stage's best time at the shown
// difficulty. Feature 042 (research R5): the carousel has no difficulty buttons any more.
describe("StageCarousel best time per stage", () => {
  const BEST_TIMES = { stage_1: { normal: 130_000 }, stage_2: { hard: 240_000 } }
  const UNLOCKED = [STAGES[0].id, STAGES[1].id]

  const cardText = (wrapper: VueWrapper, stageIndex: number): string =>
    wrapper.get(`[data-testid="stage-card-${STAGES[stageIndex].id}"]`).text()

  it("has no difficulty buttons on its cards", async () => {
    seedPlayerState({ unlockedStages: UNLOCKED })

    const { wrapper } = await mountCarousel(STAGES[0].id)

    expect(wrapper.find('[data-testid="difficulty-normal"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="difficulty-hard"]').exists()).toBe(false)
  })

  it("shows each card's own Normal best time while Normal is shown", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "normal",
      bestStageTimes: BEST_TIMES,
    })

    const { wrapper } = await mountCarousel(STAGES[0].id)

    expect(cardText(wrapper, 0)).toContain("Best: 02:10")
    expect(cardText(wrapper, 1)).not.toContain("Best:")
    for (let stageIndex = 2; stageIndex < STAGES.length; stageIndex++) {
      expect(cardText(wrapper, stageIndex)).not.toContain("Best:")
    }
  })

  it("shows each card's own Hard best time while Hard is shown", async () => {
    // Feature 042: the shown difficulty is Hard only on a stage won on Normal (the selected one).
    seedPlayerState({
      unlockedStages: UNLOCKED,
      normalWonStages: [STAGES[0].id],
      selectedDifficulty: "hard",
      bestStageTimes: BEST_TIMES,
    })

    const { wrapper } = await mountCarousel(STAGES[0].id)

    expect(cardText(wrapper, 0)).not.toContain("Best:")
    expect(cardText(wrapper, 1)).toContain("Best: 04:00")
  })

  it("updates the cards when the difficulty changes", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "normal",
      bestStageTimes: BEST_TIMES,
    })
    const { wrapper } = await mountCarousel(STAGES[0].id)

    seedPlayerState({
      unlockedStages: UNLOCKED,
      normalWonStages: [STAGES[0].id],
      selectedDifficulty: "hard",
      bestStageTimes: BEST_TIMES,
    })
    await flushPromises()

    expect(cardText(wrapper, 0)).not.toContain("Best:")
    expect(cardText(wrapper, 1)).toContain("Best: 04:00")
  })

  it("shows no best time on a locked card, even with a stored time", async () => {
    seedPlayerState({
      unlockedStages: UNLOCKED,
      selectedDifficulty: "normal",
      bestStageTimes: { ...BEST_TIMES, [STAGES[2].id]: { normal: 90_000 } },
    })

    const { wrapper } = await mountCarousel(STAGES[0].id)

    expect(cardText(wrapper, 2)).not.toContain("Best:")
  })
})
