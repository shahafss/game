import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { defineComponent, nextTick } from "vue"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { onRunOver } from "@/composables/useRunOver"
import { useRunSession } from "@/composables/useRunSession"
import { phaserBridge } from "@/game/PhaserBridge"
import type { BridgeEventMap } from "@/types/events"

// Feature 033 (research R5, data-model §7): one "the run is over" signal for the run screens.

let wrapper: VueWrapper | null = null
let callback: ReturnType<typeof vi.fn<() => void>>

const mountWatcher = (): VueWrapper =>
  mount(
    defineComponent({
      setup() {
        onRunOver(callback)
        return () => null
      },
    })
  )

const RUN_ENDED: BridgeEventMap["run:ended"] = {
  stageTimeMs: 1000,
  bossesKilled: 0,
  kills: 0,
  rewards: { currency: {}, items: [], xp: 0 },
  outcome: "death",
  stageId: null,
  killGold: 0,
  deathAnimMs: 0,
}

const emitRunEnded = (): void => phaserBridge.emit("run:ended", RUN_ENDED)

beforeEach(() => {
  useRunSession().resetRunState()
  callback = vi.fn<() => void>()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  useRunSession().resetRunState()
})

describe("onRunOver", () => {
  it("fires on run:ended", () => {
    wrapper = mountWatcher()

    emitRunEnded()

    expect(callback).toHaveBeenCalledTimes(1)
  })

  it("fires when inRun goes from true to false", async () => {
    useRunSession().startRun()
    wrapper = mountWatcher()
    await nextTick()

    useRunSession().endRun()
    await nextTick()

    expect(callback).toHaveBeenCalledTimes(1)
  })

  it("does not fire when inRun goes from false to true", async () => {
    wrapper = mountWatcher()

    useRunSession().startRun()
    await nextTick()

    expect(callback).not.toHaveBeenCalled()
  })

  it("does not fire when startRun() is called during a run (inRun false then true in one tick)", async () => {
    useRunSession().startRun()
    wrapper = mountWatcher()
    await nextTick()

    useRunSession().startRun()
    await nextTick()

    expect(callback).not.toHaveBeenCalled()
  })

  it("fires nothing after unmount", async () => {
    useRunSession().startRun()
    wrapper = mountWatcher()
    await nextTick()
    wrapper.unmount()
    wrapper = null

    emitRunEnded()
    useRunSession().endRun()
    await nextTick()

    expect(callback).not.toHaveBeenCalled()
  })
})
