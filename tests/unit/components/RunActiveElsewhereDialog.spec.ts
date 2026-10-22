import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { RunActiveElsewhereDialog } from "@/components/meta/RunActiveElsewhereDialog"
import { RUN_ACTIVE_TEXTS } from "@/data/playerMessages"

// Feature 007 T047 (Story 5 AC 2, contracts/client-state.md "RunActiveElsewhereDialog"): the
// choice when a run is already going. Cancel sends nothing; Abandon asks the parent to abandon it.
// T083: only the same-device variant is left. The "another device" text cases were removed because
// FR-014b replaced that dialog variant with the view-only RunElsewhereNotice (R17).

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountDialog = (props: { busy?: boolean; error?: string | null }) => {
  mountedWrapper = mount(RunActiveElsewhereDialog, { props })
  return mountedWrapper
}

describe("RunActiveElsewhereDialog", () => {
  it("is a modal dialog labelled by its title", () => {
    const wrapper = mountDialog({})

    const dialog = wrapper.get('[data-testid="run-active-dialog"]')
    expect(dialog.attributes("aria-modal")).toBe("true")
    const titleId = dialog.attributes("aria-labelledby") ?? ""
    expect(wrapper.get(`#${titleId}`).text()).toBe(RUN_ACTIVE_TEXTS.title)
  })

  it("says the run cannot be resumed when it was started on this device", () => {
    const wrapper = mountDialog({})

    const text = wrapper.get('[data-testid="run-active-text"]').text()
    expect(text).toContain("A run you started earlier on this device can't be resumed.")
    expect(text).toBe(RUN_ACTIVE_TEXTS.thisDevice)
    expect(text).not.toContain("another device")
  })

  it("warns that unsaved loot will be lost", () => {
    const wrapper = mountDialog({})

    const warning = wrapper.get('[data-testid="run-active-warning"]').text()
    expect(warning).toBe(RUN_ACTIVE_TEXTS.warning)
    expect(warning).toContain("hasn't been saved yet will be lost")
  })

  it("emits cancel from the Cancel button and abandon from the Abandon button", async () => {
    const wrapper = mountDialog({})

    await wrapper.get('[data-testid="run-active-cancel"]').trigger("click")
    expect(wrapper.emitted("cancel")).toHaveLength(1)
    expect(wrapper.emitted("abandon")).toBeUndefined()

    await wrapper.get('[data-testid="run-active-abandon"]').trigger("click")
    expect(wrapper.emitted("abandon")).toHaveLength(1)
  })

  it("disables both buttons while busy, so a second tap sends nothing", async () => {
    const wrapper = mountDialog({ busy: true })

    expect(wrapper.get('[data-testid="run-active-cancel"]').attributes("disabled")).toBeDefined()
    expect(wrapper.get('[data-testid="run-active-abandon"]').attributes("disabled")).toBeDefined()
  })

  it("shows an error message when one is given", () => {
    const wrapper = mountDialog({ error: "Can't reach the game server." })

    expect(wrapper.get('[data-testid="run-active-error"]').text()).toBe("Can't reach the game server.")
  })
})
