import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import {
  AcquiredSkillIcons,
  TOOLTIP_AUTO_CLOSE_MS,
  TOOLTIP_EXIT_MS,
} from "@/components/game/acquiredSkills/AcquiredSkillIcons"
import { acquiredSkillsOf } from "@/components/game/acquiredSkills/acquiredSkills"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { cardIconStyle } from "@/components/game/levelUp/cardIcon"
import type * as CardIconModule from "@/components/game/levelUp/cardIcon"
import type { CardIconKey } from "@/assets/cardIcons/layout"

// Feature 030 Revision 1 (T023, FR-028, FR-030, FR-031, research R12, contracts/ui-test-hooks.md):
// the icon row and its one tooltip. Mounted into the document for the document listeners.

const ICON = '[data-testid="acquired-skill-icon"]'
const TOOLTIP = '[data-testid="acquired-skill-tooltip"]'

// happy-dom drops a two-value calc() background-position, so the position cannot be read back from
// the element. The component's call to cardIconStyle is spied instead: it must ask for the icon's
// key and use the very value that carries the position (the size is still checked on the element).
const cardIconSpy = vi.hoisted(() => vi.fn())
vi.mock("@/components/game/levelUp/cardIcon", async (importOriginal) => {
  const actual = await importOriginal<typeof CardIconModule>()
  cardIconSpy.mockImplementation(actual.cardIconStyle)
  return { ...actual, cardIconStyle: cardIconSpy }
})

const expectPositionFor = (iconKey: string): void => {
  const expected = cardIconStyle(iconKey as CardIconKey)
  expect(expected.backgroundPosition).toMatch(/^calc\(/)
  const calls = cardIconSpy.mock.calls.map((call) => call[0])
  expect(calls).toContain(iconKey)
  const index = calls.lastIndexOf(iconKey)
  expect(cardIconSpy.mock.results[index].value).toEqual(expected)
}

let wrapper: VueWrapper | null = null

const mountIcons = (keys: string[]) => {
  wrapper = mount(AcquiredSkillIcons, {
    props: { skills: acquiredSkillsOf(keys) },
    attachTo: document.body,
  })
  return wrapper
}

const mounted = (): VueWrapper => {
  if (wrapper === null) throw new Error("not mounted")
  return wrapper
}

const iconOf = (cardKey: string) => mounted().get(`${ICON}[data-card-key="${cardKey}"]`)
const tooltips = () => mounted().findAll(TOOLTIP)

const descriptionOf = (key: string): string => {
  const definition = getSkillDefinitionByKey(key)
  if (definition === undefined) throw new Error(`missing skill ${key}`)
  return definition.description
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.restoreAllMocks()
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
})

describe("AcquiredSkillIcons icons", () => {
  it("renders one button per skill with the data hooks, sprite style and level badge", () => {
    mountIcons(["might", "fireball", "fireball"])
    const icons = mounted().findAll(ICON)
    expect(icons.map((icon) => icon.attributes("data-card-key"))).toEqual(["fireball", "might"])
    const fireball = iconOf("fireball")
    expect(fireball.element.tagName).toBe("BUTTON")
    expect(fireball.attributes("type")).toBe("button")
    expect(fireball.attributes("data-acquired-icon")).toBeDefined()
    expect(fireball.attributes("data-level")).toBe("2")
    expect(fireball.attributes("data-mega")).toBe("false")
    expect(fireball.attributes("data-icon-key")).toBe("fireball")
    expect(fireball.attributes("aria-label")).toBe("Fireball, level 2")
    expect(fireball.attributes("aria-expanded")).toBe("false")
    expect(fireball.get('[data-testid="acquired-skill-level"]').text()).toBe("2")
    const sprite = fireball.get('[aria-hidden="true"]').element as HTMLElement
    const expected = cardIconStyle("fireball" as CardIconKey)
    expect(sprite.style.backgroundSize).toBe(expected.backgroundSize)
    expectPositionFor("fireball")
    expect(mounted().find(TOOLTIP).exists()).toBe(false)
    expect(mounted().find('[data-testid="acquired-skills"]').exists()).toBe(true)
  })

  it("shows the word Mega and the Mega name for a Mega", () => {
    mountIcons(["twin_fang", "twin_fang", "twin_fang", "twin_fang", "twin_fang"])
    const icon = iconOf("twin_fang")
    expect(icon.attributes("data-mega")).toBe("true")
    expect(icon.attributes("data-icon-key")).toBe("twin_fang_mega")
    expect(icon.attributes("aria-label")).toBe("Blade Fury, Mega")
    expect(icon.get('[data-testid="acquired-skill-level"]').text()).toBe("Mega")
    const sprite = icon.get('[aria-hidden="true"]').element as HTMLElement
    const expected = cardIconStyle("twin_fang_mega" as CardIconKey)
    expect(sprite.style.backgroundSize).toBe(expected.backgroundSize)
    expectPositionFor("twin_fang_mega")
  })

  it("does not show a description before an icon is opened", () => {
    mountIcons(["fireball"])
    expect(mounted().text()).not.toContain(descriptionOf("fireball"))
    expect(mounted().text()).not.toMatch(/Level 1/)
  })
})

describe("AcquiredSkillIcons tooltip", () => {
  it("opens one tooltip for the clicked icon", async () => {
    mountIcons(["might", "fireball", "fireball"])
    await iconOf("fireball").trigger("click")
    expect(tooltips()).toHaveLength(1)
    const tooltip = tooltips()[0]
    expect(tooltip.attributes("role")).toBe("tooltip")
    expect(tooltip.attributes("data-card-key")).toBe("fireball")
    expect(tooltip.get('[data-testid="acquired-skill-tooltip-name"]').text()).toBe("Fireball")
    expect(tooltip.get('[data-testid="acquired-skill-tooltip-level"]').text()).toBe("Level 2")
    expect(tooltip.get('[data-testid="acquired-skill-tooltip-text"]').text()).toBe(
      descriptionOf("fireball")
    )
    expect(iconOf("fireball").attributes("aria-expanded")).toBe("true")
    expect(iconOf("might").attributes("aria-expanded")).toBe("false")
  })

  it("moves to another icon and closes on a second click of the same icon", async () => {
    mountIcons(["might", "fireball"])
    await iconOf("fireball").trigger("click")
    await iconOf("might").trigger("click")
    expect(tooltips()).toHaveLength(1)
    expect(tooltips()[0].attributes("data-card-key")).toBe("might")
    expect(tooltips()[0].get('[data-testid="acquired-skill-tooltip-name"]').text()).toBe("Might")
    await iconOf("might").trigger("click")
    expect(tooltips()).toHaveLength(0)
  })

  it("closes on a document click, and a click on the open icon does not reopen it", async () => {
    mountIcons(["might", "fireball"])
    await iconOf("fireball").trigger("click")
    document.body.click()
    await nextTick()
    expect(tooltips()).toHaveLength(0)

    await iconOf("fireball").trigger("click")
    iconOf("fireball").element.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(tooltips()).toHaveLength(0)
    expect(iconOf("fireball").attributes("aria-expanded")).toBe("false")
  })

  it("moves on a real click of another icon (the document listener ignores icons)", async () => {
    mountIcons(["might", "fireball"])
    await iconOf("fireball").trigger("click")
    iconOf("might").element.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(tooltips()).toHaveLength(1)
    expect(tooltips()[0].attributes("data-card-key")).toBe("might")
  })

  it("does not close on a pointerdown alone (the close waits for the click)", async () => {
    mountIcons(["fireball"])
    await iconOf("fireball").trigger("click")
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
    await nextTick()
    expect(tooltips()).toHaveLength(1)
  })

  it("closes on Escape", async () => {
    mountIcons(["fireball"])
    await iconOf("fireball").trigger("click")
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    await nextTick()
    expect(tooltips()).toHaveLength(0)
  })

  it("closes on a click on the tooltip itself", async () => {
    mountIcons(["fireball"])
    await iconOf("fireball").trigger("click")
    tooltips()[0].element.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(tooltips()).toHaveLength(0)
  })

  it("sets aria-controls only while the tooltip is open", async () => {
    mountIcons(["fireball", "might"])
    expect(iconOf("fireball").attributes("aria-controls")).toBeUndefined()
    await iconOf("fireball").trigger("click")
    const id = tooltips()[0].attributes("id")
    expect(id).toBeTruthy()
    expect(iconOf("fireball").attributes("aria-controls")).toBe(id)
    expect(iconOf("might").attributes("aria-controls")).toBeUndefined()
    await iconOf("fireball").trigger("click")
    expect(iconOf("fireball").attributes("aria-controls")).toBeUndefined()
  })

  it("shows the Mega name, the word Mega and the Mega text for a Mega", async () => {
    mountIcons(["twin_fang", "twin_fang", "twin_fang", "twin_fang", "twin_fang"])
    await iconOf("twin_fang").trigger("click")
    const tooltip = tooltips()[0]
    expect(tooltip.get('[data-testid="acquired-skill-tooltip-name"]').text()).toBe("Blade Fury")
    expect(tooltip.get('[data-testid="acquired-skill-tooltip-level"]').text()).toBe("Mega")
    expect(tooltip.get('[data-testid="acquired-skill-tooltip-text"]').text()).toBe(
      "7 fast daggers that pierce 2 enemies."
    )
  })

  it("scrolls the opened bubble into view when the method exists, and survives without it", async () => {
    // Independent of test order: jsdom/happy-dom may or may not define the method
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    mountIcons(["fireball"])
    await iconOf("fireball").trigger("click")
    expect(tooltips()).toHaveLength(1)
    await iconOf("fireball").trigger("click")

    const scrollIntoView = vi.fn()
    ;(Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = scrollIntoView
    await iconOf("fireball").trigger("click")
    await nextTick()
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
  })
})

describe("AcquiredSkillIcons document listeners", () => {
  const countOf = (spy: { mock: { calls: unknown[][] } }, type: string) =>
    spy.mock.calls.filter((call) => call[0] === type).length
  const captureOf = (options: unknown): boolean =>
    typeof options === "boolean"
      ? options
      : typeof options === "object" && options !== null && "capture" in options
        ? options.capture === true
        : false

  it("adds them only while open and removes them on close and on unmount", async () => {
    const add = vi.spyOn(document, "addEventListener")
    const remove = vi.spyOn(document, "removeEventListener")
    mountIcons(["fireball"])
    expect(countOf(add, "click")).toBe(0)
    expect(countOf(add, "keydown")).toBe(0)

    await iconOf("fireball").trigger("click")
    expect(countOf(add, "click")).toBe(1)
    expect(countOf(add, "keydown")).toBe(1)
    await iconOf("fireball").trigger("click")
    expect(countOf(remove, "click")).toBe(1)
    expect(countOf(remove, "keydown")).toBe(1)

    await iconOf("fireball").trigger("click")
    expect(countOf(add, "click")).toBe(2)
    mounted().unmount()
    wrapper = null
    expect(countOf(remove, "click")).toBe(2)
    expect(countOf(remove, "keydown")).toBe(2)

    // Each removal must match its addition (same handler, same capture flag), or it removes nothing
    for (const type of ["click", "keydown"]) {
      const added = add.mock.calls.filter((call) => call[0] === type)
      const removed = remove.mock.calls.filter((call) => call[0] === type)
      expect(removed).toHaveLength(added.length)
      added.forEach((addCall, index) => {
        expect(removed[index][1], `${type} handler #${index}`).toBe(addCall[1])
        expect(captureOf(removed[index][2]), `${type} capture #${index}`).toBe(
          captureOf(addCall[2])
        )
      })
    }
  })
})

// Feature 030 Revision 2 (T030, FR-030, research R12b): the tooltip floats and closes by itself.
describe("AcquiredSkillIcons floating tooltip", () => {
  const stubMetrics = (
    icon: { element: Element },
    metrics: { top: number; height: number; left: number; width: number }
  ) => {
    Object.defineProperty(icon.element, "offsetTop", { value: metrics.top, configurable: true })
    Object.defineProperty(icon.element, "offsetHeight", {
      value: metrics.height,
      configurable: true,
    })
    Object.defineProperty(icon.element, "offsetLeft", { value: metrics.left, configurable: true })
    Object.defineProperty(icon.element, "offsetWidth", { value: metrics.width, configurable: true })
  }

  const useTimers = () => vi.useFakeTimers()
  afterEach(() => {
    vi.useRealTimers()
  })

  it("exports a 1 second auto-close", () => {
    expect(TOOLTIP_AUTO_CLOSE_MS).toBe(1000)
  })

  // feature 030 Revision 3: tooltip under the tapped icon's row (user, FR-030); reverses the T034 grid anchoring
  it("places the bubble under the tapped icon's row and the arrow at its centre", async () => {
    mountIcons(["might", "fireball"])
    stubMetrics(iconOf("fireball"), { top: 10, height: 44, left: 50, width: 44 })
    await iconOf("fireball").trigger("click")
    const bubble = tooltips()[0].element as HTMLElement
    const top = parseFloat(bubble.style.top)
    expect(top).toBeGreaterThan(54)
    expect(top).toBeLessThan(54 + 16)
    const arrow = tooltips()[0].get('[data-testid="acquired-skill-tooltip-arrow"]')
    expect((arrow.element as HTMLElement).style.left).toBe("72px")
  })

  it("keeps the row wrapper relative so the bubble can float", async () => {
    mountIcons(["fireball"])
    await iconOf("fireball").trigger("click")
    const root = mounted().get('[data-testid="acquired-skills"]').element
    expect(getComputedStyle(root).position).toBe("relative")
    expect(getComputedStyle(tooltips()[0].element).position).toBe("absolute")
  })

  it("closes by itself after 1 s and not before", async () => {
    useTimers()
    mountIcons(["fireball"])
    await iconOf("fireball").trigger("click")
    vi.advanceTimersByTime(TOOLTIP_AUTO_CLOSE_MS - 1)
    await nextTick()
    expect(tooltips()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    await nextTick()
    expect(tooltips()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("restarts the second when the tooltip moves to another icon", async () => {
    useTimers()
    mountIcons(["might", "fireball"])
    await iconOf("fireball").trigger("click")
    vi.advanceTimersByTime(600)
    await iconOf("might").trigger("click")
    vi.advanceTimersByTime(TOOLTIP_AUTO_CLOSE_MS - 1)
    await nextTick()
    expect(tooltips()).toHaveLength(1)
    vi.advanceTimersByTime(1)
    await nextTick()
    expect(tooltips()).toHaveLength(0)
  })

  it("leaves no timer after a second tap, Escape, a click elsewhere or unmount", async () => {
    useTimers()
    mountIcons(["fireball"])
    await iconOf("fireball").trigger("click")
    expect(vi.getTimerCount()).toBe(1)
    await iconOf("fireball").trigger("click")
    expect(vi.getTimerCount()).toBe(0)

    await iconOf("fireball").trigger("click")
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    await nextTick()
    expect(vi.getTimerCount()).toBe(0)

    await iconOf("fireball").trigger("click")
    document.body.click()
    await nextTick()
    expect(vi.getTimerCount()).toBe(0)

    await iconOf("fireball").trigger("click")
    expect(vi.getTimerCount()).toBe(1)
    mounted().unmount()
    wrapper = null
    expect(vi.getTimerCount()).toBe(0)
  })
})

// Feature 030 Revision 3 (T035, FR-030, research R12c): fade-out and no selected look. The real
// Transition runs here (VTU stubs it by default); the explicit duration makes the end a timer.
describe("AcquiredSkillIcons fade-out", () => {
  const mountReal = (keys: string[]) => {
    wrapper = mount(AcquiredSkillIcons, {
      props: { skills: acquiredSkillsOf(keys) },
      attachTo: document.body,
      global: { stubs: { transition: false } },
    })
    return wrapper
  }
  const settle = async (ms: number) => {
    // The leave ends on a timer started in the frame after the close
    for (let step = 0; step < 4; step += 1) {
      await vi.advanceTimersByTimeAsync(Math.ceil(ms / 4))
      await nextTick()
    }
  }
  afterEach(() => {
    vi.useRealTimers()
  })

  it("exports a 150 ms exit", () => {
    expect(TOOLTIP_EXIT_MS).toBe(150)
  })

  it("keeps the bubble in its leave state, then removes it, on a second tap", async () => {
    vi.useFakeTimers()
    mountReal(["fireball"])
    await iconOf("fireball").trigger("click")
    await settle(TOOLTIP_EXIT_MS * 2)
    const openClasses = tooltips()[0].classes()
    await iconOf("fireball").trigger("click")
    // aria follows the open state at once, the bubble is still in the DOM, leaving
    expect(iconOf("fireball").attributes("aria-expanded")).toBe("false")
    expect(iconOf("fireball").attributes("aria-controls")).toBeUndefined()
    expect(tooltips()).toHaveLength(1)
    // feature 030 Revision 3: the leave state adds classes that the open bubble did not have
    expect(
      tooltips()[0]
        .classes()
        .some((name) => !openClasses.includes(name))
    ).toBe(true)
    await settle(TOOLTIP_EXIT_MS * 2)
    expect(tooltips()).toHaveLength(0)
  })

  it("fades out on Escape, a click elsewhere and the 1 s auto-close", async () => {
    vi.useFakeTimers()
    mountReal(["fireball"])
    const closers: Array<() => void> = [
      () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
      () => document.body.click(),
      () => {
        void vi.advanceTimersByTime(TOOLTIP_AUTO_CLOSE_MS)
      },
    ]
    for (const close of closers) {
      await iconOf("fireball").trigger("click")
      await settle(TOOLTIP_EXIT_MS * 2)
      expect(tooltips()).toHaveLength(1)
      close()
      await nextTick()
      expect(iconOf("fireball").attributes("aria-expanded")).toBe("false")
      expect(tooltips()).toHaveLength(1)
      await settle(TOOLTIP_EXIT_MS * 2)
      expect(tooltips()).toHaveLength(0)
    }
  })

  it("swaps the content in place when moving to another icon (the same element, no leave)", async () => {
    vi.useFakeTimers()
    mountReal(["might", "fireball"])
    await iconOf("fireball").trigger("click")
    await settle(TOOLTIP_EXIT_MS * 2)
    const before = tooltips()[0].element
    await iconOf("might").trigger("click")
    expect(tooltips()).toHaveLength(1)
    expect(tooltips()[0].element).toBe(before)
    expect(tooltips()[0].attributes("data-card-key")).toBe("might")
  })

  // feature 030 Revision 3: after an unmount during the fade nothing is left running or attached
  it("cleans up fully when unmounted during the fade", async () => {
    vi.useFakeTimers()
    mountReal(["fireball"])
    await iconOf("fireball").trigger("click")
    await settle(TOOLTIP_EXIT_MS * 2)
    await iconOf("fireball").trigger("click")
    expect(tooltips()).toHaveLength(1)
    mounted().unmount()
    wrapper = null
    // Our 1 s auto-close timer is gone and the document listeners no longer react
    expect(document.body.querySelector(TOOLTIP)).toBeNull()
    expect(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
      document.body.click()
    }).not.toThrow()
    await expect(vi.advanceTimersByTimeAsync(TOOLTIP_AUTO_CLOSE_MS * 2)).resolves.not.toThrow()
    expect(vi.getTimerCount()).toBe(0)
    expect(document.body.querySelector(TOOLTIP)).toBeNull()
  })

  // feature 030 Revision 3: no selected look for the open icon (user, FR-030)
  it("gives the open icon the same class as a closed icon", async () => {
    mountIcons(["might", "fireball"])
    const closedClass = iconOf("might").attributes("class")
    await iconOf("fireball").trigger("click")
    expect(iconOf("fireball").attributes("class")).toBe(closedClass)
  })
})
