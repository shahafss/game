import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import type { Ref } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { authMock, resetAuthMock } from "../../helpers/authStateMock"
import type { RunSyncResult } from "@/composables/useRunSync"
import { useRunSession } from "@/composables/useRunSession"
import { zIndex } from "@/styles/tokens"
import { layerOf } from "../../helpers/layerOf"

vi.mock("@/composables/useAuth", async () =>
  (await import("../../helpers/authStateMock")).authModuleMock()
)

// The run sync publishes the result of each finished run; the reminder only reads it.
const runSyncMock = vi.hoisted(() => ({ lastRunResult: { value: null } as { value: unknown } }))
vi.mock("@/composables/useRunSync", async () => {
  const { ref: makeRef } = await import("vue")
  runSyncMock.lastRunResult = makeRef<RunSyncResult | null>(null)
  return { useRunSync: () => ({ lastRunResult: runSyncMock.lastRunResult }) }
})

import { GuestReminder } from "@/components/meta/GuestReminder"

// Feature 007 T045 (FR-019b, research R11): once, after the first victory, for a guest with
// progress; dismissible, with a direct way to add an email.

const GUEST_NOTICE =
  "Your progress is saved to your account. Until you add an email, it can only be used on this device."

let seq = 0
const publishResult = (victory: boolean): void => {
  ;(runSyncMock.lastRunResult as Ref<RunSyncResult | null>).value = {
    seq: ++seq,
    kills: 0,
    phase: "saving",
    victory,
    // feature 017: US5 death (T027): the published result carries the screen's delay
    revealDelayMs: 0,
    result: null,
  }
}

let wrapper: VueWrapper | null = null
const mountReminder = (): VueWrapper => {
  wrapper = mount(GuestReminder)
  return wrapper
}
const setUpGuestWithProgress = (): void => {
  authMock.status.value = "guest"
  authMock.hasProgress.value = true
}
/** A run won and the result screen closed: the player is back in the lobby. */
const winRunAndReturn = async (): Promise<void> => {
  useRunSession().startRun()
  publishResult(true)
  await nextTick()
  useRunSession().endRun()
  await nextTick()
}

beforeEach(() => {
  resetAuthMock()
  useRunSession().resetRunState()
  ;(runSyncMock.lastRunResult as Ref<RunSyncResult | null>).value = null
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  useRunSession().resetRunState()
})

describe("GuestReminder", () => {
  it("is not shown before a victory", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("is shown after the first victory, once the player is back in the lobby, with the guest text", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturn()

    expect(reminder.get('[data-testid="guest-reminder"]').text()).toContain(GUEST_NOTICE)
    expect(reminder.find('[data-testid="guest-reminder-add-email"]').exists()).toBe(true)
    expect(reminder.find('[data-testid="guest-reminder-dismiss"]').exists()).toBe(true)
  })

  it("sits on the start-notice layer, above the run-elsewhere banner and its confirmation", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    await winRunAndReturn()

    const layer = layerOf(reminder.get('[data-testid="guest-reminder"]').element)
    expect(layer).toBe(zIndex.startNotice)
    expect(zIndex.startNotice).toBeGreaterThan(zIndex.runElsewhereConfirm)
  })

  it("waits while the result screen is still up (the run is not left yet)", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    useRunSession().startRun()
    publishResult(true)
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("is not shown after a defeat", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()

    useRunSession().startRun()
    publishResult(false)
    await nextTick()
    useRunSession().endRun()
    await nextTick()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("never shows for an email account", async () => {
    authMock.status.value = "email"
    authMock.hasProgress.value = true
    const reminder = mountReminder()

    await winRunAndReturn()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("is not shown for a guest without progress, and appears when the newest state says progress", async () => {
    authMock.status.value = "guest"
    authMock.hasProgress.value = false
    const reminder = mountReminder()

    await winRunAndReturn()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)

    authMock.hasProgress.value = true
    await nextTick()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(true)
  })

  it("is not shown when it was seen before", async () => {
    setUpGuestWithProgress()
    authMock.guestReminderSeen.value = true
    const reminder = mountReminder()

    await winRunAndReturn()

    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("dismiss sets guestReminderSeen and hides it; a later victory does not bring it back", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()
    await winRunAndReturn()

    await reminder.get('[data-testid="guest-reminder-dismiss"]').trigger("click")
    await flushPromises()

    expect(authMock.dismissGuestReminder).toHaveBeenCalledTimes(1)
    expect(authMock.guestReminderSeen.value).toBe(true)
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)

    await winRunAndReturn()
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })

  it("'Add email' opens the account screen with the add-email form open, and counts as seen", async () => {
    setUpGuestWithProgress()
    const reminder = mountReminder()
    await winRunAndReturn()

    await reminder.get('[data-testid="guest-reminder-add-email"]').trigger("click")
    await flushPromises()

    expect(authMock.openAccountView).toHaveBeenCalledTimes(1)
    expect(authMock.openAccountView).toHaveBeenCalledWith({ upgrade: true })
    expect(authMock.upgradeFormRequested.value).toBe(true)
    expect(authMock.dismissGuestReminder).toHaveBeenCalledTimes(1)
    expect(reminder.find('[data-testid="guest-reminder"]').exists()).toBe(false)
  })
})
