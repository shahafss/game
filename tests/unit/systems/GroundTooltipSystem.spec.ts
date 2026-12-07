import { afterEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { GroundTooltipSystem } from "@/game/systems/GroundTooltipSystem"
import type { TooltipDrop } from "@/game/systems/GroundTooltipSystem"
import { CLICK_HIT_RADIUS_PX } from "@/data/groundLoot.config"
import type { GroundDropArt } from "@/types/itemArt"
import { spyOnBridge } from "../../helpers/bridgeHelpers"

// Feature 025 T021 (FR-017-FR-023, SC-005, SC-006; research R10, R12; contracts/bridge-events.md).

interface PointerStub {
  wasTouch: boolean
  worldX: number
  worldY: number
  downTime: number
  leftButtonDown: () => boolean
}

/** A drop whose fields the tests can change. */
interface StubDrop {
  alive: boolean
  state: TooltipDrop["state"]
  hasArt: boolean
  spawnSerial: number
  art: GroundDropArt
  sprite: { x: number; y: number; visible: boolean }
}

const makeDrop = (x: number, y: number, art: GroundDropArt): StubDrop => ({
  alive: true,
  state: "grounded",
  hasArt: true,
  spawnSerial: 1,
  art,
  sprite: { x, y, visible: true },
})

const RARE_HELM: GroundDropArt = { kind: "item", baseId: "plate_helm", rarity: "rare", level: 0 }
const UPGRADED_HELM: GroundDropArt = {
  kind: "item",
  baseId: "plate_helm",
  rarity: "rare",
  level: 3,
}
const PURITY: GroundDropArt = { kind: "material", material: "purity_stone" }
const GOLD_PILE: GroundDropArt = { kind: "currency", currency: "gold", amount: 184 }

const mousePointer = (worldX: number, worldY: number, downTime = 100): PointerStub => ({
  wasTouch: false,
  worldX,
  worldY,
  downTime,
  leftButtonDown: () => true,
})

const setup = (initialDrops: StubDrop[], overrides: { interactive?: boolean } = {}) => {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>()
  const registry = (): Map<string, Array<(...args: unknown[]) => void>> => handlers
  const record = (event: string, handler: (...args: unknown[]) => void) => {
    const list = registry().get(event) ?? []
    list.push(handler)
    registry().set(event, list)
  }
  const forget = (event: string, handler: (...args: unknown[]) => void) => {
    registry().set(
      event,
      (registry().get(event) ?? []).filter((candidate) => candidate !== handler)
    )
  }
  const scene = {
    input: { on: vi.fn(record), off: vi.fn(forget) },
    events: { on: vi.fn(record), off: vi.fn(forget) },
  }
  const worldView = { x: 100, y: 50 }
  const state = {
    interactive: overrides.interactive ?? true,
    aiming: false,
    aimDownTime: -1,
  }
  const drops = initialDrops
  const system = new GroundTooltipSystem(scene as unknown as Phaser.Scene, {
    drops,
    view: { worldView },
    isInteractive: () => state.interactive,
    isAimingBlink: () => state.aiming,
    getBlinkAimDownTime: () => state.aimDownTime,
  })
  const opened = spyOnBridge("run:ground-tooltip-opened")
  const moved = spyOnBridge("run:ground-tooltip-moved")
  const closed = spyOnBridge("run:ground-tooltip-closed")
  const press = (pointer: PointerStub): void => {
    for (const handler of handlers.get("pointerdown") ?? []) handler(pointer)
  }
  const render = (): void => {
    for (const handler of handlers.get("render") ?? []) handler()
  }
  return { system, scene, drops, worldView, state, opened, moved, closed, press, render, handlers }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("GroundTooltipSystem opening", () => {
  it("a left mouse press on a grounded drop emits one opened with a copy of its art and its screen position", () => {
    const drop = makeDrop(400, 300, RARE_HELM)
    const { opened, press } = setup([drop])

    press(mousePointer(402, 301))

    expect(opened).toHaveBeenCalledTimes(1)
    const payload = opened.mock.calls[0][0]
    expect(payload).toEqual({ art: RARE_HELM, x: 300, y: 250 })
    expect(payload.art).not.toBe(drop.art)
  })

  // feature 037 (T011): a pile opens with its currency and amount, as a copy.
  it("opens with the currency and amount of a gold pile", () => {
    const drop = makeDrop(400, 300, GOLD_PILE)
    const { opened, press } = setup([drop])
    press(mousePointer(400, 300))
    expect(opened.mock.calls[0][0].art).toEqual(GOLD_PILE)
    expect(opened.mock.calls[0][0].art).not.toBe(drop.art)
  })

  // feature 026 (FR-016): the payload's item art carries the drop's level.
  it("opens with the level of an upgraded drop's art", () => {
    const { opened, press } = setup([makeDrop(400, 300, UPGRADED_HELM)])

    press(mousePointer(402, 301))

    expect(opened.mock.calls[0][0].art).toEqual(UPGRADED_HELM)
    expect(opened.mock.calls[0][0].art).toMatchObject({ kind: "item", level: 3 })
  })

  it("never opens for a touch, whatever its position", () => {
    const { opened, closed, moved, press, render } = setup([makeDrop(400, 300, RARE_HELM)])

    press({ ...mousePointer(400, 300), wasTouch: true })
    render()

    expect(opened).not.toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
    expect(moved).not.toHaveBeenCalled()
  })

  it("ignores a right or a middle button", () => {
    const { opened, press } = setup([makeDrop(400, 300, RARE_HELM)])

    press({ ...mousePointer(400, 300), leftButtonDown: () => false })

    expect(opened).not.toHaveBeenCalled()
  })

  it("a press beyond the click radius opens nothing", () => {
    const { opened, closed, press } = setup([makeDrop(400, 300, RARE_HELM)])

    press(mousePointer(400 + CLICK_HIT_RADIUS_PX + 1, 300))

    expect(opened).not.toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
  })

  it("ignores a press while the Void Blink is aiming", () => {
    const { opened, state, press } = setup([makeDrop(400, 300, RARE_HELM)])
    state.aiming = true

    press(mousePointer(400, 300))

    expect(opened).not.toHaveBeenCalled()
  })

  it("ignores the press that aimed the Blink, when its handler ran first", () => {
    const { opened, state, press } = setup([makeDrop(400, 300, RARE_HELM)])
    state.aiming = false
    state.aimDownTime = 555

    press(mousePointer(400, 300, 555))
    expect(opened).not.toHaveBeenCalled()

    press(mousePointer(400, 300, 556))
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it("ignores a press when the run is not live (paused, not started, dying)", () => {
    const { opened, closed, state, press } = setup([makeDrop(400, 300, RARE_HELM)])
    state.interactive = false

    press(mousePointer(400, 300))
    press(mousePointer(0, 0))

    expect(opened).not.toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
  })

  it("a click never calls scene.scene.pause (the system holds no pause hook; the scene-side check is in runSceneDeath.spec.ts)", () => {
    const pause = vi.fn()
    const { scene, press, opened } = setup([makeDrop(400, 300, RARE_HELM)])
    Object.assign(scene, { scene: { pause } })

    press(mousePointer(400, 300))

    expect(opened).toHaveBeenCalledTimes(1)
    expect(pause).not.toHaveBeenCalled()
  })

  it("a press on another drop emits opened for it, with no closed in between", () => {
    const { opened, closed, press } = setup([
      makeDrop(400, 300, RARE_HELM),
      makeDrop(600, 300, PURITY),
    ])

    press(mousePointer(400, 300))
    press(mousePointer(600, 300))

    expect(opened).toHaveBeenCalledTimes(2)
    expect(opened.mock.calls[1][0].art).toEqual(PURITY)
    expect(closed).not.toHaveBeenCalled()
  })

  it("a press on nothing while open emits closed once", () => {
    const { closed, press } = setup([makeDrop(400, 300, RARE_HELM)])

    press(mousePointer(400, 300))
    press(mousePointer(0, 0))
    press(mousePointer(0, 0))

    expect(closed).toHaveBeenCalledTimes(1)
  })

  it("never opens for a hidden drop or a drop with no art", () => {
    const hidden = makeDrop(400, 300, RARE_HELM)
    hidden.sprite.visible = false
    const blank = makeDrop(600, 300, PURITY)
    blank.hasArt = false
    const { opened, press } = setup([hidden, blank])

    press(mousePointer(400, 300))
    press(mousePointer(600, 300))

    expect(opened).not.toHaveBeenCalled()
  })
})

describe("GroundTooltipSystem following (moved)", () => {
  it("emits moved from render only when x or y moved by 0.5 px or more, reusing one payload", () => {
    const drop = makeDrop(400, 300, RARE_HELM)
    const { moved, worldView, press, render } = setup([drop])
    press(mousePointer(400, 300))

    render()
    expect(moved).not.toHaveBeenCalled()

    worldView.x += 0.4
    render()
    expect(moved).not.toHaveBeenCalled()

    worldView.x += 0.2
    render()
    expect(moved).toHaveBeenCalledTimes(1)
    expect(moved.mock.calls[0][0].x).toBeCloseTo(299.4)
    expect(moved.mock.calls[0][0].y).toBeCloseTo(250)

    worldView.y -= 3
    render()
    expect(moved).toHaveBeenCalledTimes(2)
    expect(moved.mock.calls[1][0]).toBe(moved.mock.calls[0][0])
  })

  it("emits no moved while nothing is open", () => {
    const { moved, worldView, render } = setup([makeDrop(400, 300, RARE_HELM)])
    worldView.x += 20
    render()
    expect(moved).not.toHaveBeenCalled()
  })

  it("measures the next moved against the position of the new drop after a replace", () => {
    const { moved, press, render } = setup([
      makeDrop(400, 300, RARE_HELM),
      makeDrop(600, 300, PURITY),
    ])
    press(mousePointer(400, 300))
    press(mousePointer(600, 300))

    render()

    expect(moved).not.toHaveBeenCalled()
  })
})

describe("GroundTooltipSystem closing", () => {
  const openOn = (drop: StubDrop) => {
    const created = setup([drop])
    created.press(mousePointer(drop.sprite.x, drop.sprite.y))
    expect(created.opened).toHaveBeenCalledTimes(1)
    return created
  }

  it.each([
    ["collected", (drop: StubDrop) => { drop.state = "collected" }],
    ["released", (drop: StubDrop) => { drop.alive = false }],
    ["re-spawned", (drop: StubDrop) => { drop.spawnSerial += 1 }],
    ["hidden by the off-screen culling", (drop: StubDrop) => { drop.sprite.visible = false }],
  ])("emits closed in the update in which the drop is %s", (_name, change) => {
    const drop = makeDrop(400, 300, RARE_HELM)
    const { closed, system } = openOn(drop)

    system.update()
    expect(closed).not.toHaveBeenCalled()

    change(drop)
    system.update()
    system.update()

    expect(closed).toHaveBeenCalledTimes(1)
  })

  it("keeps the label open while the drop is pulled toward the hero", () => {
    const drop = makeDrop(400, 300, RARE_HELM)
    const { closed, system } = openOn(drop)

    drop.state = "pulled"
    system.update()

    expect(closed).not.toHaveBeenCalled()
  })

  it("close() emits closed only when open", () => {
    const { closed, system, press } = setup([makeDrop(400, 300, RARE_HELM)])

    system.close()
    expect(closed).not.toHaveBeenCalled()

    press(mousePointer(400, 300))
    system.close()
    system.close()
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it("destroy() removes the pointerdown and render handlers, and closes an open label", () => {
    const { scene, closed, system, press, render, handlers } = setup([
      makeDrop(400, 300, RARE_HELM),
    ])
    press(mousePointer(400, 300))

    system.destroy()

    expect(scene.input.off).toHaveBeenCalledWith("pointerdown", expect.any(Function))
    expect(scene.events.off).toHaveBeenCalledWith("render", expect.any(Function))
    expect(handlers.get("pointerdown")).toHaveLength(0)
    expect(handlers.get("render")).toHaveLength(0)
    expect(closed).toHaveBeenCalledTimes(1)
    render()
  })
})
