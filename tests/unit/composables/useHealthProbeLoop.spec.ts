import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createHealthProbeLoop,
  PROBE_FIRST_DELAY_MS,
  PROBE_MAX_DELAY_MS,
} from "@/composables/useHealthProbeLoop"

// Feature 007 T078: the background "is the server back?" loop.

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("createHealthProbeLoop", () => {
  it("probes after the first delay, then with a doubling pause capped at the maximum", async () => {
    const probe = vi.fn(async () => false)
    const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
    loop.start()

    await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS - 1)
    expect(probe).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(probe).toHaveBeenCalledTimes(1)

    // 3 s, then 6 s, 12 s, 24 s, then the 30 s cap.
    const pauses = [6_000, 12_000, 24_000, PROBE_MAX_DELAY_MS, PROBE_MAX_DELAY_MS]
    for (const [index, pause] of pauses.entries()) {
      await vi.advanceTimersByTimeAsync(pause - 1)
      expect(probe).toHaveBeenCalledTimes(index + 1)
      await vi.advanceTimersByTimeAsync(1)
      expect(probe).toHaveBeenCalledTimes(index + 2)
    }
    loop.stop()
  })

  it("stops itself and reports once when a probe answers", async () => {
    const probe = vi.fn(async () => true)
    const onAnswered = vi.fn()
    createHealthProbeLoop({ probe, onAnswered }).start()

    await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 3)

    expect(probe).toHaveBeenCalledTimes(1)
    expect(onAnswered).toHaveBeenCalledTimes(1)
  })

  it("never has two probes in flight", async () => {
    let inFlight = 0
    let maxInFlight = 0
    const probe = vi.fn(async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 100_000))
      inFlight -= 1
      return false
    })
    const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
    loop.start()
    loop.start()

    await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 4)

    expect(maxInFlight).toBe(1)
    loop.stop()
  })

  it("stops: no further probes, and an answer that arrives after stop is dropped", async () => {
    let answer: (answered: boolean) => void = () => undefined
    const probe = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)))
    const onAnswered = vi.fn()
    const loop = createHealthProbeLoop({ probe, onAnswered })
    loop.start()
    await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS)
    expect(probe).toHaveBeenCalledTimes(1)

    loop.stop()
    answer(true)
    await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 3)

    expect(onAnswered).not.toHaveBeenCalled()
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it("keeps the grown pause across a stop and start, and reset brings back the first delay", async () => {
    const probe = vi.fn(async () => false)
    const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
    loop.start()
    await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS + 6_000)
    expect(probe).toHaveBeenCalledTimes(2)
    loop.stop()

    loop.start()
    await vi.advanceTimersByTimeAsync(11_999)
    expect(probe).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(probe).toHaveBeenCalledTimes(3)
    loop.stop()

    loop.reset()
    loop.start()
    await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS)
    expect(probe).toHaveBeenCalledTimes(4)
    loop.stop()
  })

  it("keeps one probe in flight after a quick stop and start", async () => {
    let inFlight = 0
    let maxInFlight = 0
    const probe = vi.fn(async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 20_000))
      inFlight -= 1
      return false
    })
    const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
    loop.start()
    await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS)
    expect(probe).toHaveBeenCalledTimes(1)

    loop.stop()
    loop.start()
    await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 3)

    expect(maxInFlight).toBe(1)
    loop.stop()
  })

  it("does not stay stuck in flight when the probe throws synchronously", async () => {
    let calls = 0
    const probe = vi.fn((): Promise<boolean> => {
      calls += 1
      if (calls === 1) throw new Error("boom")
      return Promise.resolve(false)
    })
    const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
    loop.start()
    // The first attempt throws; the loop must not sit in flight forever, so a later one is sent.
    await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS).catch(() => undefined)
    loop.stop()
    loop.start()
    await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 2).catch(() => undefined)

    expect(probe.mock.calls.length).toBeGreaterThanOrEqual(2)
    loop.stop()
  })

  // Feature 007 T080: the page becoming visible again checks at once.
  describe("probeNow", () => {
    it("probes at once without waiting for the pause, then continues the schedule", async () => {
      const probe = vi.fn(async () => false)
      const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
      loop.start()
      await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS)
      expect(probe).toHaveBeenCalledTimes(1)

      loop.probeNow()
      await vi.advanceTimersByTimeAsync(0)
      expect(probe).toHaveBeenCalledTimes(2)

      // The pause kept growing (3 s, 6 s, now 12 s): not reset, not shorter.
      await vi.advanceTimersByTimeAsync(11_999)
      expect(probe).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(probe).toHaveBeenCalledTimes(3)
      loop.stop()
    })

    it("sends nothing extra while a probe is in flight", async () => {
      const probe = vi.fn(() => new Promise<boolean>(() => undefined))
      const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
      loop.start()
      await vi.advanceTimersByTimeAsync(PROBE_FIRST_DELAY_MS)
      expect(probe).toHaveBeenCalledTimes(1)

      loop.probeNow()
      loop.probeNow()
      await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 2)

      expect(probe).toHaveBeenCalledTimes(1)
      loop.stop()
    })

    it("keeps one probe in flight when it is called repeatedly around stop and start", async () => {
      let inFlight = 0
      let maxInFlight = 0
      const probe = vi.fn(async () => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 20_000))
        inFlight -= 1
        return false
      })
      const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
      for (let toggle = 0; toggle < 5; toggle++) {
        loop.start()
        loop.probeNow()
        await vi.advanceTimersByTimeAsync(1_000)
        loop.stop()
      }
      loop.start()
      loop.probeNow()
      await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 3)

      expect(maxInFlight).toBe(1)
      loop.stop()
    })

    it("does nothing while the loop is stopped", async () => {
      const probe = vi.fn(async () => false)
      const loop = createHealthProbeLoop({ probe, onAnswered: vi.fn() })
      loop.probeNow()
      await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS)
      expect(probe).not.toHaveBeenCalled()
    })

    it("reports an answer that arrives from an immediate probe", async () => {
      const probe = vi.fn(async () => true)
      const onAnswered = vi.fn()
      const loop = createHealthProbeLoop({ probe, onAnswered })
      loop.start()
      loop.probeNow()
      await vi.advanceTimersByTimeAsync(0)
      expect(onAnswered).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(PROBE_MAX_DELAY_MS * 3)
      expect(probe).toHaveBeenCalledTimes(1)
    })
  })
})
