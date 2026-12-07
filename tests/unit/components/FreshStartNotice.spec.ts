import { afterEach, describe, expect, it } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { Preferences } from "@capacitor/preferences"
import { FreshStartNotice } from "@/components/meta/FreshStartNotice"
import { FRESH_START_TEXTS } from "@/data/playerMessages"
import { applyServerState, clearState } from "@/composables/useGameState"
import { useTutorial } from "@/composables/useTutorial"
import { zIndex } from "@/styles/tokens"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"
import { layerOf } from "../../helpers/layerOf"

// Feature 007 T049 (Story 6, FR-027): the one-time notice for a device with an old local save.

const SAVE_KEY = "gem-survivor.save.v1"
const HERO_KEY = "gem-survivor.hero"

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  clearState()
})

const mountNotice = async () => {
  mountedWrapper = mount(FreshStartNotice)
  await flushPromises()
  return mountedWrapper
}

const getRaw = async (key: string) => (await Preferences.get({ key })).value

describe("FreshStartNotice", () => {
  it("shows the notice when the legacy save exists", async () => {
    await Preferences.set({ key: SAVE_KEY, value: JSON.stringify({ gold: 5 }) })

    const wrapper = await mountNotice()

    expect(wrapper.get('[data-testid="fresh-start-notice"]').attributes("aria-modal")).toBe("true")
    expect(wrapper.get('[data-testid="fresh-start-text"]').text()).toBe(FRESH_START_TEXTS.body)
    expect(wrapper.text()).toContain("kept in your account")
  })

  it("sits on the start-notice layer, above the run-elsewhere banner and its confirmation", async () => {
    await Preferences.set({ key: SAVE_KEY, value: "{}" })

    const wrapper = await mountNotice()

    const layer = layerOf(wrapper.get('[data-testid="fresh-start-notice"]').element)
    expect(layer).toBe(zIndex.startNotice)
    expect(zIndex.startNotice).toBeGreaterThan(zIndex.runElsewhereConfirm)
  })

  it("shows nothing when there is no legacy save", async () => {
    const wrapper = await mountNotice()

    expect(wrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(false)
  })

  it("dismissing hides it and deletes the save and the old hero key", async () => {
    await Preferences.set({ key: SAVE_KEY, value: "{}" })
    await Preferences.set({ key: HERO_KEY, value: "hero-1" })
    const wrapper = await mountNotice()

    await wrapper.get('[data-testid="fresh-start-dismiss"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(false)
    expect(await getRaw(SAVE_KEY)).toBeNull()
    expect(await getRaw(HERO_KEY)).toBeNull()
  })

  it("shows again on the next start when it was not dismissed, and not after dismissal", async () => {
    await Preferences.set({ key: SAVE_KEY, value: "{}" })
    const firstStart = await mountNotice()
    expect(firstStart.find('[data-testid="fresh-start-notice"]').exists()).toBe(true)
    mountedWrapper?.unmount()

    const secondStart = await mountNotice()
    expect(secondStart.find('[data-testid="fresh-start-notice"]').exists()).toBe(true)
    await secondStart.get('[data-testid="fresh-start-dismiss"]').trigger("click")
    await flushPromises()
    mountedWrapper?.unmount()

    const thirdStart = await mountNotice()
    expect(thirdStart.find('[data-testid="fresh-start-notice"]').exists()).toBe(false)
  })

  it("leaves the legacy data untouched while the notice is open", async () => {
    await Preferences.set({ key: SAVE_KEY, value: "legacy-content" })

    await mountNotice()

    expect(await getRaw(SAVE_KEY)).toBe("legacy-content")
  })
})

// Feature 044 T012 (research R9): the guide never shows for a moment before this notice, and the
// flag is always cleared when the notice goes away.
describe("FreshStartNotice and the tutorial guide", () => {
  const applyNewAccount = (): void => {
    applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted" }))
  }

  it("keeps the guide away while the check runs and while the notice shows, then lets it in", async () => {
    await Preferences.set({ key: SAVE_KEY, value: "{}" })
    applyNewAccount()
    expect(useTutorial().shown.value).toBe(true)

    mountedWrapper = mount(FreshStartNotice)
    // The check has not resolved yet
    expect(useTutorial().shown.value).toBe(false)

    await flushPromises()
    expect(mountedWrapper.find('[data-testid="fresh-start-notice"]').exists()).toBe(true)
    expect(useTutorial().shown.value).toBe(false)

    await mountedWrapper.get('[data-testid="fresh-start-dismiss"]').trigger("click")
    await flushPromises()
    expect(useTutorial().shown.value).toBe(true)
  })

  it("lets the guide in once the check finds nothing", async () => {
    applyNewAccount()
    mountedWrapper = mount(FreshStartNotice)
    expect(useTutorial().shown.value).toBe(false)

    await flushPromises()

    expect(useTutorial().shown.value).toBe(true)
  })

  it("clears the flag when the notice unmounts, also while it was open or checking", async () => {
    await Preferences.set({ key: SAVE_KEY, value: "{}" })
    applyNewAccount()
    mountedWrapper = mount(FreshStartNotice)
    await flushPromises()
    expect(useTutorial().shown.value).toBe(false)

    mountedWrapper.unmount()
    mountedWrapper = null
    expect(useTutorial().shown.value).toBe(true)

    // Unmounted before the check resolved
    mountedWrapper = mount(FreshStartNotice)
    mountedWrapper.unmount()
    mountedWrapper = null
    await flushPromises()
    expect(useTutorial().shown.value).toBe(true)
  })
})
