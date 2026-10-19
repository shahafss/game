import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ClassSetLine } from "@/components/meta/ClassSetLineRow"

// Feature 009 T015: the set line is a button; a tap opens the "Gear stats bonus" chart.

let wrapper: VueWrapper | null = null

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

const mountLine = (heroId: string, count: number): VueWrapper => {
  wrapper = mount(ClassSetLine, { props: { heroId, count }, attachTo: document.body })
  return wrapper
}

const lineButton = (target: VueWrapper) => target.get('[data-testid="class-set-line"]')
const tooltip = (target: VueWrapper) => target.find('[data-testid="class-set-tooltip"]')
const currentRows = (target: VueWrapper): string[] =>
  target
    .findAll('[data-testid="class-set-tier"]')
    .filter((row) => row.attributes("data-current") === "true")
    .map((row) => row.text())

describe("ClassSetLine", () => {
  it.each([
    [0, "Plate Set 0/5"],
    [2, "Plate Set 2/5"],
    [5, "Plate Set 5/5"],
  ])("shows the line text and an info mark for %i pieces", (count, text) => {
    const target = mountLine("warrior", count)
    const button = lineButton(target)

    expect(button.element.tagName).toBe("BUTTON")
    expect(button.attributes("type")).toBe("button")
    expect(button.text()).toContain(text)
    expect(button.text()).toContain("ⓘ")
  })

  it("renders nothing for an unknown hero", () => {
    const target = mountLine("nobody", 2)

    expect(target.find('[data-testid="class-set-line"]').exists()).toBe(false)
  })

  it("is closed by default", () => {
    const target = mountLine("warrior", 2)

    expect(tooltip(target).exists()).toBe(false)
    expect(lineButton(target).attributes("aria-expanded")).toBe("false")
  })

  it.each([
    [0, []],
    [3, ["2 pieces: +10%"]],
    [4, ["4 pieces: +20%"]],
    [5, ["5 pieces: +30%"]],
  ])("opens the chart with the right highlighted row for %i pieces", async (count, expected) => {
    const target = mountLine("warrior", count)

    await lineButton(target).trigger("click")

    expect(lineButton(target).attributes("aria-expanded")).toBe("true")
    expect(tooltip(target).text()).toContain("Gear stats bonus")
    expect(target.findAll('[data-testid="class-set-tier"]').map((row) => row.text())).toEqual([
      "2 pieces: +10%",
      "4 pieces: +20%",
      "5 pieces: +30%",
    ])
    expect(currentRows(target)).toEqual(expected)
  })

  it("closes on a second tap of the line", async () => {
    const target = mountLine("warrior", 2)

    await lineButton(target).trigger("click")
    await lineButton(target).trigger("click")

    expect(tooltip(target).exists()).toBe(false)
    expect(lineButton(target).attributes("aria-expanded")).toBe("false")
  })

  it.each(["mousedown", "touchstart"])("closes on an outside %s", async (eventName) => {
    const target = mountLine("warrior", 2)
    await lineButton(target).trigger("click")

    document.body.dispatchEvent(new Event(eventName, { bubbles: true }))
    await target.vm.$nextTick()

    expect(tooltip(target).exists()).toBe(false)
  })

  it.each(["mousedown", "touchstart"])(
    "closes on an outside %s on the parent element (guarding)",
    async (eventName) => {
      const parent = document.createElement("div")
      document.body.appendChild(parent)
      wrapper = mount(ClassSetLine, { props: { heroId: "warrior", count: 2 }, attachTo: parent })
      const target = wrapper
      await lineButton(target).trigger("click")

      parent.dispatchEvent(new Event(eventName, { bubbles: true }))
      await target.vm.$nextTick()

      expect(tooltip(target).exists()).toBe(false)
      target.unmount()
      wrapper = null
      parent.remove()
    }
  )

  it("stays open when the press lands inside the component", async () => {
    const target = mountLine("warrior", 2)
    await lineButton(target).trigger("click")

    await tooltip(target).trigger("mousedown")
    await lineButton(target).trigger("touchstart")

    expect(tooltip(target).exists()).toBe(true)
  })

  it("closes when the shown hero changes and changes the line", async () => {
    const target = mountLine("warrior", 2)
    await lineButton(target).trigger("click")

    await target.setProps({ heroId: "mage", count: 0 })

    expect(tooltip(target).exists()).toBe(false)
    expect(lineButton(target).text()).toContain("Cloth Set 0/5")
  })

  it("removes its document listeners on unmount", () => {
    const target = mountLine("warrior", 2)
    const removeSpy = vi.spyOn(document, "removeEventListener")

    target.unmount()
    wrapper = null

    const removedTypes = removeSpy.mock.calls.map(([type]) => type)
    removeSpy.mockRestore()
    expect(removedTypes).toContain("mousedown")
    expect(removedTypes).toContain("touchstart")
  })
})
