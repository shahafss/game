import { describe, it, expect, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ConfirmDialog } from "@/components/meta/ConfirmDialog"

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("ConfirmDialog", () => {
  it("renders the message", () => {
    mountedWrapper = mount(ConfirmDialog, { props: { message: "Are you sure?" } })

    expect(mountedWrapper.get('[data-testid="confirm-dialog"]').text()).toContain("Are you sure?")
  })

  it("emits cancel from confirm-cancel", async () => {
    mountedWrapper = mount(ConfirmDialog, { props: { message: "Are you sure?" } })

    await mountedWrapper.get('[data-testid="confirm-cancel"]').trigger("click")

    expect(mountedWrapper.emitted("cancel")).toHaveLength(1)
    expect(mountedWrapper.emitted("accept")).toBeUndefined()
  })

  it("emits accept from confirm-accept", async () => {
    mountedWrapper = mount(ConfirmDialog, { props: { message: "Are you sure?" } })

    await mountedWrapper.get('[data-testid="confirm-accept"]').trigger("click")

    expect(mountedWrapper.emitted("accept")).toHaveLength(1)
    expect(mountedWrapper.emitted("cancel")).toBeUndefined()
  })

  it("renders the extra action only when it is passed and emits extra", async () => {
    mountedWrapper = mount(ConfirmDialog, { props: { message: "Are you sure?" } })
    expect(mountedWrapper.find('[data-testid="confirm-upgrade-first"]').exists()).toBe(false)
    mountedWrapper.unmount()

    mountedWrapper = mount(ConfirmDialog, {
      props: { message: "Are you sure?", extraLabel: "Add an email first" },
    })
    const extra = mountedWrapper.get('[data-testid="confirm-upgrade-first"]')
    expect(extra.text()).toBe("Add an email first")
    await extra.trigger("click")

    expect(mountedWrapper.emitted("extra")).toHaveLength(1)
  })

  it("renders slot content under the message and disables accept when asked", async () => {
    mountedWrapper = mount(ConfirmDialog, {
      props: { message: "Are you sure?", acceptDisabled: true },
      slots: { default: '<input data-testid="slot-field" />' },
    })

    expect(mountedWrapper.find('[data-testid="slot-field"]').exists()).toBe(true)
    const accept = mountedWrapper.get('[data-testid="confirm-accept"]')
    expect(accept.attributes("disabled")).toBeDefined()
    await accept.trigger("click")
    expect(mountedWrapper.emitted("accept")).toBeUndefined()
  })

  it("disables cancel when asked", async () => {
    mountedWrapper = mount(ConfirmDialog, {
      props: { message: "Are you sure?", cancelDisabled: true },
    })

    const cancel = mountedWrapper.get('[data-testid="confirm-cancel"]')
    expect(cancel.attributes("disabled")).toBeDefined()
    await cancel.trigger("click")
    expect(mountedWrapper.emitted("cancel")).toBeUndefined()
  })
})
