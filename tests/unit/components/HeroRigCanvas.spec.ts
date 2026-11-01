import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { HeroRigCanvas } from "@/components/meta/HeroRigCanvas"
import { drawHeroFrame, glowMarginPx } from "@/components/meta/heroCanvasDraw"
import { createItem } from "@/data/itemFactory"
import { BLINK_INTERVAL_MS, LOBBY_PLAYBACK_RATE } from "@/data/heroArt.config"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import type { ItemId } from "@/types/ids"
import type { ClipData } from "@/types/heroArt"
import { LOADING_HERO_ART, readyHeroArt, setHeroArtState } from "../../helpers/heroArtStub"

// Feature 017 T024 (research R12, FR-024 to FR-026): the Character screen's hero canvas. The
// drawing helpers are spied on; getContext, requestAnimationFrame and the clock are faked.
// T050 (feature 017: art source change, R19): look ids are characters (knight2 ...), the clips come
// straight from the rig file and parts.json goes to the drawing with the atlas.

vi.mock("@/components/meta/heroCanvasDraw", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  drawHeroFrame: vi.fn(),
}))

const drawSpy = vi.mocked(drawHeroFrame)

const sword = createItem({
  id: toItemId("sword"),
  baseId: "dex_sword",
  rarity: "common",
  level: 8,
})
const cuirass = createItem({
  id: toItemId("cuirass"),
  baseId: "plate_cuirass",
  rarity: "rare",
  level: 12,
})
const helm = createItem({ id: toItemId("helm"), baseId: "plate_helm", rarity: "common" })
const inventory: Item[] = [sword, cuirass, helm]
const equipped: Partial<Record<EquipSlot, ItemId>> = {
  weapon: sword.id,
  armor: cuirass.id,
  helmet: helm.id,
}

let wrapper: VueWrapper | null = null
let frameCallbacks = new Map<number, FrameRequestCallback>()
let nextHandle = 1
const cancelSpy = vi.fn()
let randomValue = 0

const setSize = (clientWidth: number, clientHeight: number, ratio: number): void => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => clientWidth,
  })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => clientHeight,
  })
  vi.stubGlobal("devicePixelRatio", ratio)
}

const flushFrame = (timestamp: number): void => {
  const pending = [...frameCallbacks.entries()]
  frameCallbacks = new Map()
  for (const [, callback] of pending) callback(timestamp)
}

const context2d = new Proxy(
  { canvas: { width: 10, height: 10 } },
  { get: (target, property) => (property in target ? target[property as "canvas"] : vi.fn()) }
)

beforeEach(() => {
  frameCallbacks = new Map()
  nextHandle = 1
  randomValue = 0
  cancelSpy.mockReset()
  drawSpy.mockReset()
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const handle = nextHandle++
    frameCallbacks.set(handle, callback)
    return handle
  })
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
    cancelSpy(handle)
    frameCallbacks.delete(handle)
  })
  vi.spyOn(Math, "random").mockImplementation(() => randomValue)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context2d as unknown as CanvasRenderingContext2D
  )
  setHeroArtState(readyHeroArt())
  setSize(100, 150, 1)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
  Object.defineProperty(document, "hidden", { configurable: true, value: false })
})

const mountCanvas = (heroId = "warrior", props: Record<string, unknown> = {}): VueWrapper => {
  wrapper = mount(HeroRigCanvas, { props: { heroId, inventory, equipped, ...props } })
  return wrapper
}

// Feature 017 T055 (research R19.10): the lobby clock. The fixture's Idle and Idle Blinking last
// 200 ms with 2 frames each; the whole lobby clock runs at LOBBY_PLAYBACK_RATE. Since T058
// (feature 017: T056 re-check, R19.11) the canvas draws at every animation frame with an
// in-between position (a fraction of a baked frame); `frame` in the trace is the baked frame the
// position has passed, `position` the whole position.
const IDLE_LOOP_REAL_MS = 200 / LOBBY_PLAYBACK_RATE
const BLINK_REAL_MS = 200 / LOBBY_PLAYBACK_RATE
// One drive step: a boundary is seen within this much of its exact time
const TICK_SLACK_MS = 15

interface TraceEntry {
  elapsedMs: number
  clip: ClipData
  frame: number
  position: number
}

// Flushes one animation frame every `stepMs` from `fromMs` (the first flush is elapsed 0) to
// `toMs` and records each draw: the elapsed time of the flush that drew, the clip and the frame.
const driveFrames = (fromMs: number, toMs: number, stepMs: number): TraceEntry[] => {
  const trace: TraceEntry[] = []
  for (let timestamp = fromMs; timestamp <= toMs; timestamp += stepMs) {
    const before = drawSpy.mock.calls.length
    flushFrame(timestamp)
    if (drawSpy.mock.calls.length > before) {
      const call = drawSpy.mock.calls[drawSpy.mock.calls.length - 1]
      trace.push({
        elapsedMs: timestamp - fromMs,
        clip: call[5],
        frame: Math.floor(call[6]),
        position: call[6],
      })
    }
  }
  return trace
}

describe("HeroRigCanvas attributes", () => {
  it("exposes the hero, the looks, the glow steps and the art status", () => {
    const root = mountCanvas()
    const element = root.get('[data-testid="hero-rig-canvas"]')
    expect(element.attributes("data-hero")).toBe("warrior")
    expect(element.attributes("data-look-weapon")).toBe("sword")
    expect(element.attributes("data-look-armor")).toBe("knight2")
    expect(element.attributes("data-look-helmet")).toBe("knight1")
    expect(element.attributes("data-look-gloves")).toBe("none")
    expect(element.attributes("data-look-boots")).toBe("none")
    expect(element.attributes("data-glow-weapon")).toBe("8")
    expect(element.attributes("data-glow-armor")).toBe("12")
    expect(element.attributes("data-art-status")).toBe("ready")
  })

  it("omits the glow attributes below +6 and for an empty slot", () => {
    const root = mountCanvas("warrior", { equipped: { helmet: helm.id } })
    const element = root.get('[data-testid="hero-rig-canvas"]')
    expect(element.attributes("data-glow-weapon")).toBeUndefined()
    expect(element.attributes("data-glow-armor")).toBeUndefined()
    expect(element.attributes("data-look-weapon")).toBe("none")
  })

  it("updates the attributes when the equipment changes, without remounting", async () => {
    const root = mountCanvas()
    const before = root.get('[data-testid="hero-rig-canvas"]').element
    await root.setProps({ equipped: { weapon: sword.id } })
    const after = root.get('[data-testid="hero-rig-canvas"]')
    expect(after.element).toBe(before)
    expect(after.attributes("data-look-armor")).toBe("none")
    expect(after.attributes("data-glow-armor")).toBeUndefined()
    expect(after.attributes("data-glow-weapon")).toBe("8")
  })

  it("reports the loading and failed art status", () => {
    setHeroArtState(LOADING_HERO_ART)
    const root = mountCanvas()
    expect(root.get('[data-testid="hero-rig-canvas"]').attributes("data-art-status")).toBe(
      "loading"
    )
    setHeroArtState({ status: "failed", lobbyAtlas: null, rigs: null, weaponImages: null })
    return root.vm.$nextTick().then(() => {
      expect(root.get('[data-testid="hero-rig-canvas"]').attributes("data-art-status")).toBe(
        "failed"
      )
    })
  })
})

describe("HeroRigCanvas drawing loop", () => {
  it("does not throw when the canvas has no 2D context", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    mountCanvas()
    expect(() => flushFrame(1000)).not.toThrow()
    expect(drawSpy).not.toHaveBeenCalled()
  })

  it("draws nothing while the art is loading or failed", () => {
    setHeroArtState(LOADING_HERO_ART)
    mountCanvas()
    flushFrame(1000)
    flushFrame(1100)
    expect(drawSpy).not.toHaveBeenCalled()
    expect(wrapper?.find("canvas").exists()).toBe(true)
  })

  // feature 017: T056 re-check, R19.11: the canvas redraws at every animation frame while visible
  // (it drew only when the 15 fps frame changed, which looked laggy), with the in-between position
  // of the clip as the frame argument.
  it("draws at every animation frame while visible, with the in-between position of the clip", () => {
    mountCanvas()
    flushFrame(1000)
    expect(drawSpy).toHaveBeenCalledTimes(1)
    expect(drawSpy.mock.calls[0][6]).toBe(0)
    flushFrame(1016)
    flushFrame(1030)
    expect(drawSpy).toHaveBeenCalledTimes(3)
    // the fixture's Idle has 2 frames over 200 ms and plays at LOBBY_PLAYBACK_RATE: 30 ms of
    // real time is 30 x rate ms of play time, so 30 x rate x 2 / 200 frames in
    expect(drawSpy.mock.calls[2][6]).toBeCloseTo((30 * LOBBY_PLAYBACK_RATE * 2) / 200, 6)
    // never a whole baked frame in between
    expect(Number.isInteger(drawSpy.mock.calls[2][6])).toBe(false)
  })

  it("plays the lobby at LOBBY_PLAYBACK_RATE 0.75", () => {
    expect(LOBBY_PLAYBACK_RATE).toBe(0.75)
  })

  it("advances the position smoothly: small even steps at 60 fps, wrapping at the loop seam without a jump", () => {
    randomValue = 0.999999
    mountCanvas()
    const trace = driveFrames(1000, 1000 + 3 * IDLE_LOOP_REAL_MS, 16)
    const frames = readyHeroArt().rigs?.warrior.clips.Idle.frames ?? 2
    const expectedStep = (16 * LOBBY_PLAYBACK_RATE * frames) / 200
    expect(trace.length).toBeGreaterThan(20)
    for (let index = 1; index < trace.length; index++) {
      // the advance modulo the loop length: always the same small step, also over the seam
      const advance =
        (((trace[index].position - trace[index - 1].position) % frames) + frames) % frames
      expect(advance, `draw ${index}`).toBeCloseTo(expectedStep, 6)
    }
  })

  it("passes the shown hero's looks and its Idle clip", () => {
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    flushFrame(1000)
    const call = drawSpy.mock.calls[0]
    expect(call[3]).toBe("warrior")
    expect(call[4]).toMatchObject({ weapon: "sword", armor: "knight2", helmet: "knight1" })
    expect(call[5]).toBe(state.rigs?.warrior.clips.Idle)
  })

  it("passes parts.json with the atlas, for every look's placement", () => {
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    flushFrame(1000)
    expect(drawSpy.mock.calls[0][1].parts).toBe(state.parts)
  })

  it("draws nothing while parts.json is missing", () => {
    setHeroArtState({ ...readyHeroArt(), parts: null })
    mountCanvas()
    flushFrame(1000)
    expect(drawSpy).not.toHaveBeenCalled()
  })

  // Feature 017 T038 (research R17): the whole hero with its weapon, one fixed glow margin, and
  // the weapon images with the atlas
  it("fits the whole hero with a fixed margin, no crop, and passes the weapon images", () => {
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    flushFrame(1000)
    const call = drawSpy.mock.calls[0]
    expect(call[7]).not.toHaveProperty("cropRatio")
    expect(call[7].marginPx).toBeCloseTo(glowMarginPx(16), 6)
    expect(call[1].weaponImages).toBe(state.weaponImages)
  })

  it("exposes the weapon type as data-look-weapon: bow and staff too", async () => {
    const bow = createItem({ id: toItemId("bow"), baseId: "dex_bow", rarity: "common" })
    const staff = createItem({ id: toItemId("staff"), baseId: "dex_staff", rarity: "epic" })
    const root = mountCanvas("warrior", { inventory: [bow, staff], equipped: { weapon: bow.id } })
    const element = root.get('[data-testid="hero-rig-canvas"]')
    expect(element.attributes("data-look-weapon")).toBe("bow")
    await root.setProps({ equipped: { weapon: staff.id } })
    expect(element.attributes("data-look-weapon")).toBe("staff")
  })

  it("draws the new looks at the next animation frame after they change", async () => {
    const root = mountCanvas()
    flushFrame(1000)
    drawSpy.mockClear()
    await root.setProps({ equipped: { weapon: sword.id } })
    flushFrame(1010)
    expect(drawSpy).toHaveBeenCalledTimes(1)
    expect(drawSpy.mock.calls[0][4]).toMatchObject({ weapon: "sword", armor: null })
  })

  // feature 017: T052 check, R19.10: the blink used to cut in at the random delay, at any Idle
  // phase (a pose jump); it starts at the next Idle loop boundary now, and the lobby plays slower.
  it("plays one Idle Blinking cycle from the first Idle loop boundary after the random delay, then goes back to Idle frame 0", () => {
    randomValue = 0 // visual-only random: the shortest delay
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    // Only the changes of the baked frame (every animation frame redraws, in between positions)
    const trace = driveFrames(1000, 1000 + BLINK_INTERVAL_MS[0] + 3000, 10).filter(
      (entry, index, all) =>
        index === 0 || entry.clip !== all[index - 1].clip || entry.frame !== all[index - 1].frame
    )
    const idleClip = state.rigs?.warrior.clips.Idle
    const blinkClip = state.rigs?.warrior.clips.IdleBlinking
    const firstBlink = trace.findIndex((entry) => entry.clip === blinkClip)
    expect(firstBlink).toBeGreaterThan(0)
    // Never before the delay, and within one Idle loop after it
    const firstBlinkAt = trace[firstBlink].elapsedMs
    expect(firstBlinkAt).toBeGreaterThanOrEqual(BLINK_INTERVAL_MS[0])
    expect(firstBlinkAt).toBeLessThan(BLINK_INTERVAL_MS[0] + IDLE_LOOP_REAL_MS + TICK_SLACK_MS)
    // It starts on the boundary of an Idle loop, on its first frame, after the last Idle frame
    expect(trace[firstBlink].frame).toBe(0)
    // (the distance to the nearest boundary, so a boundary that lands on the exact time may
    // read as just under a whole loop)
    const phase = firstBlinkAt % IDLE_LOOP_REAL_MS
    expect(Math.min(phase, IDLE_LOOP_REAL_MS - phase)).toBeLessThanOrEqual(TICK_SLACK_MS)
    expect(trace[firstBlink - 1].clip).toBe(idleClip)
    expect(trace[firstBlink - 1].frame).toBe((idleClip?.frames ?? 0) - 1)
    // One cycle (every blink frame, in order), then Idle again, from its first frame
    const afterBlink = trace.findIndex((entry, index) => index > firstBlink && entry.clip === idleClip)
    expect(afterBlink).toBeGreaterThan(firstBlink)
    expect(trace.slice(firstBlink, afterBlink).map((entry) => entry.frame)).toEqual([
      ...Array(blinkClip?.frames ?? 0).keys(),
    ])
    expect(trace[afterBlink].frame).toBe(0)
    expect(trace[afterBlink].elapsedMs - firstBlinkAt).toBeCloseTo(BLINK_REAL_MS, -2)
  })

  it("waits the longest delay, 6 s, when the random value is 1", () => {
    randomValue = 0.999999
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    const trace = driveFrames(1000, 1000 + BLINK_INTERVAL_MS[1] + 2000, 10)
    const firstBlink = trace.find((entry) => entry.clip === state.rigs?.warrior.clips.IdleBlinking)
    expect(firstBlink).toBeDefined()
    expect(firstBlink?.elapsedMs).toBeGreaterThanOrEqual(BLINK_INTERVAL_MS[1] - 1)
    expect(firstBlink?.elapsedMs).toBeLessThan(BLINK_INTERVAL_MS[1] + IDLE_LOOP_REAL_MS + TICK_SLACK_MS)
  })

  it("stops the loop while the document is hidden and resumes when visible", () => {
    mountCanvas()
    flushFrame(1000)
    expect(frameCallbacks.size).toBe(1)
    Object.defineProperty(document, "hidden", { configurable: true, value: true })
    document.dispatchEvent(new Event("visibilitychange"))
    expect(cancelSpy).toHaveBeenCalledTimes(1)
    expect(frameCallbacks.size).toBe(0)
    Object.defineProperty(document, "hidden", { configurable: true, value: false })
    document.dispatchEvent(new Event("visibilitychange"))
    expect(frameCallbacks.size).toBe(1)
  })

  it("cancels the frame and removes its listener on unmount", () => {
    const removeSpy = vi.spyOn(document, "removeEventListener")
    const root = mountCanvas()
    flushFrame(1000)
    root.unmount()
    wrapper = null
    expect(cancelSpy).toHaveBeenCalled()
    expect(frameCallbacks.size).toBe(0)
    expect(removeSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function))
  })
})

describe("HeroRigCanvas lobby idle (T055, R19.10)", () => {
  it("has a lobby-only playback rate slower than the run's (between 0 and 1)", () => {
    expect(LOBBY_PLAYBACK_RATE).toBeGreaterThan(0)
    expect(LOBBY_PLAYBACK_RATE).toBeLessThan(1)
  })

  it("plays the idle at the lobby rate: a frame lasts its length divided by the rate", () => {
    randomValue = 0.999999 // no blink in this window
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    const trace = driveFrames(1000, 1000 + 2 * IDLE_LOOP_REAL_MS, 5)
    const idle = state.rigs?.warrior.clips.Idle
    const frameRealMs = (idle?.durationMs ?? 0) / (idle?.frames ?? 1) / LOBBY_PLAYBACK_RATE
    const changes = trace.filter((entry, index) => index > 0 && entry.frame !== trace[index - 1].frame)
    expect(changes.length).toBeGreaterThanOrEqual(3)
    changes.forEach((entry, index) => {
      expect(entry.elapsedMs).toBeGreaterThanOrEqual(frameRealMs * (index + 1) - 1)
      expect(entry.elapsedMs).toBeLessThan(frameRealMs * (index + 1) + TICK_SLACK_MS)
    })
  })

  it("has no frame jump or stall at the loop seam: every frame follows the previous one and lasts as long", () => {
    randomValue = 0.999999
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    const trace = driveFrames(1000, 1000 + 4 * IDLE_LOOP_REAL_MS, 5)
    const frames = state.rigs?.warrior.clips.Idle.frames ?? 1
    const changes = trace.filter((entry, index) => index > 0 && entry.frame !== trace[index - 1].frame)
    expect(changes.length).toBeGreaterThanOrEqual(2 * frames)
    changes.forEach((entry, index) => {
      const previousFrame = trace[trace.indexOf(entry) - 1].frame
      expect(entry.frame).toBe((previousFrame + 1) % frames)
      if (index > 0) {
        const gap = entry.elapsedMs - changes[index - 1].elapsedMs
        expect(Math.abs(gap - IDLE_LOOP_REAL_MS / frames)).toBeLessThanOrEqual(TICK_SLACK_MS)
      }
    })
  })

  it("does not blink before the delay and keeps the blink in step with the idle (no other clip)", () => {
    randomValue = 0
    const state = readyHeroArt()
    setHeroArtState(state)
    mountCanvas()
    const trace = driveFrames(1000, 1000 + BLINK_INTERVAL_MS[0] - 50, 10)
    expect(trace.every((entry) => entry.clip === state.rigs?.warrior.clips.Idle)).toBe(true)
  })

  it("passes the same atlas wrapper, box and glow objects on every draw", () => {
    randomValue = 0.999999
    mountCanvas()
    const trace = driveFrames(1000, 1500, 10)
    expect(trace.length).toBeGreaterThanOrEqual(3)
    const calls = drawSpy.mock.calls
    for (const call of calls) {
      expect(call[1]).toBe(calls[0][1])
      expect(call[7]).toBe(calls[0][7])
      expect(call[8]).toBeDefined()
      expect(call[8]).toBe(calls[0][8])
    }
    // The values still follow the clock (the glow pulse) and the weapon and armor steps
    expect(calls[0][8]?.weapon?.level).toBe(8)
    expect(calls[0][8]?.armor?.level).toBe(12)
  })

  it("keeps the atlas wrapper, box and glow up to date: the glow time follows the clock and a resize the box", () => {
    randomValue = 0.999999
    mountCanvas()
    const times: number[] = []
    for (let timestamp = 1000; timestamp <= 1300; timestamp += 70) {
      flushFrame(timestamp)
      times.push(drawSpy.mock.calls[drawSpy.mock.calls.length - 1][8]?.timeSeconds ?? -1)
    }
    // the shared glow object is rewritten each draw
    expect(times[times.length - 1]).toBeCloseTo(0.28, 2)
    setSize(200, 300, 1)
    flushFrame(1400)
    expect(drawSpy.mock.calls[drawSpy.mock.calls.length - 1][7]).toMatchObject({
      width: 200,
      height: 300,
    })
  })
})

describe("HeroRigCanvas glow and loop control", () => {
  it("passes the weapon and armor glow steps to the drawing", () => {
    mountCanvas()
    flushFrame(1000)
    const glow = drawSpy.mock.calls[0][8]
    expect(glow?.weapon?.level).toBe(8)
    expect(glow?.armor?.level).toBe(12)
  })

  it("passes no glow when both items are below +6", () => {
    mountCanvas("warrior", { equipped: { helmet: helm.id } })
    flushFrame(1000)
    expect(drawSpy.mock.calls[0][8]).toBeUndefined()
  })

  it("does not draw while the canvas has no size", () => {
    setSize(0, 0, 1)
    mountCanvas()
    flushFrame(1000)
    flushFrame(1100)
    expect(drawSpy).not.toHaveBeenCalled()
  })

  it("stops the loop when the art failed and restarts when it is ready", async () => {
    mountCanvas()
    flushFrame(1000)
    expect(frameCallbacks.size).toBe(1)
    setHeroArtState({ status: "failed", lobbyAtlas: null, rigs: null, weaponImages: null })
    await wrapper?.vm.$nextTick()
    expect(frameCallbacks.size).toBe(0)
    setHeroArtState(readyHeroArt())
    await wrapper?.vm.$nextTick()
    expect(frameCallbacks.size).toBe(1)
  })
})

describe("HeroRigCanvas size", () => {
  const sized = setSize

  it("makes the backing store the CSS size times the pixel ratio", () => {
    sized(100, 150, 2)
    mountCanvas()
    flushFrame(1000)
    const canvas = wrapper?.get("canvas").element as HTMLCanvasElement
    expect([canvas.width, canvas.height]).toEqual([200, 300])
  })

  it("caps the pixel ratio at 3", () => {
    sized(100, 150, 5)
    mountCanvas()
    flushFrame(1000)
    const canvas = wrapper?.get("canvas").element as HTMLCanvasElement
    expect([canvas.width, canvas.height]).toEqual([300, 450])
  })

  it("passes the device-pixel box to the drawing", () => {
    sized(100, 150, 2)
    mountCanvas()
    flushFrame(1000)
    expect(drawSpy.mock.calls[0][7]).toMatchObject({ width: 200, height: 300 })
  })
})
