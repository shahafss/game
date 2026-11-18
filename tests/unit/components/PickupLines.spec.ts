import { afterEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { MAX_PICKUP_LINES, PICKUP_LINE_LIFE_MS, PickupLines } from "@/components/game/PickupLines"
import { Battlefield } from "@/components/game/Battlefield"
import { phaserBridge } from "@/game/PhaserBridge"
import { createItem } from "@/data/itemFactory"
import { currencyAuraColor, materialPalette, rarityPalette } from "@/styles/tokens"
import { toItemId, toStageId } from "@/types/ids"
import type { BridgeEventMap } from "@/types/events"
import type { Rarity } from "@/types/item"
import type { MaterialCounts } from "@/types/material"
import type { MidRunSnapshot } from "@/types/save"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

// Feature 037 T013 (US3, FR-015, FR-016, SC-006; contracts/loot-claims.md "Pickup lines"): loot
// credited without a ground pickup (`run:loot-collected` with `direct: true`) is named by a short
// line near the top of the run screen, the way the ground label names it, prefixed with "+ ".

const LINE = '[data-testid="pickup-line"]'

const snapshot: MidRunSnapshot = {
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 1000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 50,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
  activeUpgrades: [],
  stageTimeMs: 0,
  phase: { kind: "playing" },
  bossIndex: 0,
  bossesKilled: 0,
  kills: 0,
  firedEventCount: 0,
  spawnedRegular: 0,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
}

const RUN_ENDED: BridgeEventMap["run:ended"] = {
  stageTimeMs: 0,
  bossesKilled: 0,
  kills: 0,
  outcome: "death",
  stageId: null,
  killGold: 0,
  rewards: { currency: { gold: 0, diamonds: 0 }, items: [], xp: 0 },
  deathAnimMs: 0,
}

let itemSerial = 0
const itemOf = (baseId: string, rarity: Rarity, level = 0) =>
  createItem({ id: toItemId(`pickup-${itemSerial++}`), baseId, rarity, level })

interface Credit {
  items?: ReturnType<typeof itemOf>[]
  materials?: MaterialCounts
  gold?: number
  diamonds?: number
}

/** Emits one loot report; `direct` unless said otherwise. */
const emitLoot = async (credit: Credit, direct = true) => {
  phaserBridge.emit("run:loot-collected", {
    claims: [],
    items: credit.items ?? [],
    gold: credit.gold ?? 0,
    diamonds: credit.diamonds ?? 0,
    ...(credit.materials ? { materials: credit.materials } : {}),
    snapshot,
    ...(direct ? { direct: true as const } : {}),
  })
  await nextTick()
}

let wrapper: VueWrapper | null = null

const mountLines = () => {
  wrapper = mount(PickupLines)
  return wrapper
}

const lines = () => wrapper?.findAll(LINE) ?? []
const lineTexts = () => lines().map((line) => line.text())

const cssText = () =>
  Array.from(document.querySelectorAll("style"))
    .map((styleElement) => styleElement.textContent ?? "")
    .join("")

/** The colour of an element, read from its emotion rules in the document head. */
const colorOf = (element: Element): string | null => {
  const rules = cssText()
  for (const className of Array.from(element.classList)) {
    const match = rules.match(new RegExp(`\\.${className}\\{(?:[^}]*;)?color:(#[0-9a-fA-F]+)`))
    if (match) return match[1].toLowerCase()
  }
  return null
}

/** The rule body of the element's first class that matches `pattern`. */
const ruleOf = (element: Element, pattern: RegExp): string | null => {
  const rules = cssText()
  for (const className of Array.from(element.classList)) {
    const match = rules.match(new RegExp(`\\.${className}\\{([^}]*)\\}`))
    if (match && pattern.test(match[1])) return match[1]
  }
  return null
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("PickupLines text and colour", () => {
  it("shows nothing until loot is credited directly", () => {
    mountLines()
    expect(lines()).toHaveLength(0)
  })

  // SC-006: a run whose ground never fills shows no pickup line.
  it("shows no line for loot picked up from the ground (no direct flag)", async () => {
    mountLines()
    await emitLoot({ items: [itemOf("plate_helm", "rare", 3)], gold: 184 }, false)
    expect(lines()).toHaveLength(0)
  })

  it("names an upgraded item '+ Plate Helm +3' in its rarity colour", async () => {
    mountLines()
    await emitLoot({ items: [itemOf("plate_helm", "rare", 3)] })
    expect(lineTexts()).toEqual(["+ Plate Helm +3"])
    expect(colorOf(lines()[0].element)).toBe(rarityPalette.rare.fg)
  })

  it("names a +0 item without a level and a common one in the common colour", async () => {
    mountLines()
    await emitLoot({ items: [itemOf("plate_helm", "common")] })
    expect(lineTexts()).toEqual(["+ Plate Helm"])
    expect(colorOf(lines()[0].element)).toBe(rarityPalette.common.fg)
  })

  it("names a material by its name, with ' ×N' only when more than one", async () => {
    mountLines()
    await emitLoot({ materials: { scroll_medium: 1, enhancement_stone: 2 } })
    expect(lineTexts()).toEqual(["+ Medium Upgrade Scroll", "+ Enhancement Stone ×2"])
    expect(colorOf(lines()[0].element)).toBe(rarityPalette.rare.fg)
    expect(colorOf(lines()[1].element)).toBe(materialPalette.enhancement_stone.fg)
  })

  it("names gold and diamonds by their amount: '+ 184 Gold' and '+ 3 Diamonds'", async () => {
    mountLines()
    await emitLoot({ gold: 184 })
    await emitLoot({ diamonds: 3 })
    expect(lineTexts()).toEqual(["+ 184 Gold", "+ 3 Diamonds"])
    expect(colorOf(lines()[0].element)).toBe(currencyAuraColor.gold)
    expect(colorOf(lines()[1].element)).toBe(currencyAuraColor.diamonds)
  })

  it("shows one line per item, per material, then the gold and the diamonds of one report", async () => {
    mountLines()
    await emitLoot({
      items: [itemOf("plate_helm", "rare"), itemOf("dex_ring", "epic", 2)],
      materials: { purity_stone: 1 },
      gold: 50,
    })
    expect(lineTexts()).toEqual([
      "+ Plate Helm",
      "+ Ring of Dexterity +2",
      "+ Purity Stone",
      "+ 50 Gold",
    ])
  })

  it("shows no line for a material count of 0, nor for 0 gold or 0 diamonds", async () => {
    mountLines()
    await emitLoot({ materials: { scroll_low: 0 }, gold: 0, diamonds: 0 })
    expect(lines()).toHaveLength(0)
  })
})

describe("PickupLines life", () => {
  it(`keeps at most ${MAX_PICKUP_LINES} lines: the oldest gives way`, async () => {
    mountLines()
    for (const gold of [1, 2, 3, 4, 5]) await emitLoot({ gold })
    expect(MAX_PICKUP_LINES).toBe(4)
    expect(lineTexts()).toEqual(["+ 2 Gold", "+ 3 Gold", "+ 4 Gold", "+ 5 Gold"])
  })

  it(`removes each line ${PICKUP_LINE_LIFE_MS} ms after it appeared`, async () => {
    vi.useFakeTimers()
    mountLines()
    await emitLoot({ gold: 1 })
    vi.advanceTimersByTime(500)
    await emitLoot({ gold: 2 })

    vi.advanceTimersByTime(PICKUP_LINE_LIFE_MS - 501)
    await nextTick()
    expect(lineTexts()).toEqual(["+ 1 Gold", "+ 2 Gold"])

    vi.advanceTimersByTime(1)
    await nextTick()
    expect(PICKUP_LINE_LIFE_MS).toBe(2_000)
    expect(lineTexts()).toEqual(["+ 2 Gold"])

    vi.advanceTimersByTime(500)
    await nextTick()
    expect(lines()).toHaveLength(0)
  })

  it("never lets a removed line's timer take a newer line away", async () => {
    vi.useFakeTimers()
    mountLines()
    for (const gold of [1, 2, 3, 4]) await emitLoot({ gold })
    vi.advanceTimersByTime(1_000)
    await emitLoot({ gold: 5 })
    expect(lineTexts()).toEqual(["+ 2 Gold", "+ 3 Gold", "+ 4 Gold", "+ 5 Gold"])
    // Only the evicted line's timer was cleared; the others still run.
    expect(vi.getTimerCount()).toBe(MAX_PICKUP_LINES)

    vi.advanceTimersByTime(1_000)
    await nextTick()
    expect(lineTexts()).toEqual(["+ 5 Gold"])
  })

  it("clears every line and its timer when the run ends", async () => {
    vi.useFakeTimers()
    mountLines()
    await emitLoot({ gold: 1, diamonds: 2 })
    expect(lines()).toHaveLength(2)

    phaserBridge.emit("run:ended", RUN_ENDED)
    await nextTick()

    expect(lines()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("clears its timers on unmount", async () => {
    vi.useFakeTimers()
    mountLines()
    await emitLoot({ gold: 1, diamonds: 2 })
    expect(vi.getTimerCount()).toBe(2)

    wrapper?.unmount()
    wrapper = null

    expect(vi.getTimerCount()).toBe(0)
  })

  it("subscribes to run:loot-collected and run:ended and removes both handlers on unmount", () => {
    const originalOn = phaserBridge.on.bind(phaserBridge)
    const subscribed: string[] = []
    const unsubscribers: Array<ReturnType<typeof vi.fn>> = []
    vi.spyOn(phaserBridge, "on").mockImplementation(((event: string, handler: never) => {
      subscribed.push(event)
      const unsubscribe = vi.fn(originalOn(event as "run:ended", handler))
      unsubscribers.push(unsubscribe)
      return unsubscribe
    }) as typeof phaserBridge.on)

    mountLines()
    expect(subscribed.sort()).toEqual(["run:ended", "run:loot-collected"])
    for (const unsubscribe of unsubscribers) expect(unsubscribe).not.toHaveBeenCalled()

    wrapper?.unmount()
    wrapper = null

    for (const unsubscribe of unsubscribers) expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})

describe("PickupLines look", () => {
  it("never takes touch or the joystick: the layer and its lines ignore pointers", async () => {
    mountLines()
    await emitLoot({ gold: 184 })
    const root = wrapper?.element as HTMLElement
    expect(ruleOf(root, /pointer-events:none/)).not.toBeNull()
    expect(ruleOf(lines()[0].element, /pointer-events:none/)).not.toBeNull()
  })

  it(`fades each line out over ${PICKUP_LINE_LIFE_MS} ms with opacity and a GPU transform`, async () => {
    mountLines()
    await emitLoot({ gold: 184 })
    const animationRule = ruleOf(lines()[0].element, /animation:/)
    expect(animationRule).toMatch(/animation:[^;]*2000ms/)
    const keyframesName = animationRule?.match(/animation:([\w-]+)/)?.[1]
    expect(keyframesName).toBeDefined()
    const keyframes = cssText().match(new RegExp(`@keyframes ${keyframesName}\\{(.*?\\})\\}`))?.[1]
    expect(keyframes).toMatch(/opacity:0/)
    expect(keyframes).toMatch(/translate3d/)
  })
})

describe("Battlefield", () => {
  it("mounts the pickup lines with the run screen", () => {
    wrapper = mount(Battlefield, {
      global: {
        stubs: { GameCanvas: true, HudLayer: true, GroundTooltip: true, JoystickOverlay: true },
      },
    })
    expect(wrapper.findComponent(PickupLines).exists()).toBe(true)
  })
})
