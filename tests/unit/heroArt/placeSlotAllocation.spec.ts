import { describe, expect, it, vi } from "vitest"
import type * as ComposeModule from "@/heroArt/compose"
import type { PartTransform } from "@/types/heroArt"
import { fakePlacement, fakeRig } from "../../helpers/heroArtStub"

// Feature 017 (B7d review C1): placeSlot runs 9 times per frame change in HeroRig.update, so it
// must not build a bone object per call (Constitution V, tasks.md "Allocation").

vi.mock("@/heroArt/compose", async (importOriginal) => {
  const original = await importOriginal<typeof ComposeModule>()
  return { ...original, composePart: vi.fn(original.composePart) }
})

// tests/setup.ts already loads frames (through the run scene) before the mock above exists. A
// fresh module graph makes placeSlot use the spy.
vi.resetModules()
const { composePart } = await import("@/heroArt/compose")
const { placeSlot } = await import("@/heroArt/frames")

const composePartMock = composePart as unknown as ReturnType<typeof vi.fn>

describe("placeSlot allocation", () => {
  it("hands composePart the same bone object on every call, and still reads the right frame", () => {
    const rig = fakeRig("warrior")
    const clip = rig.clips.Idle
    if (!clip) throw new Error("fixture rig has no Idle clip")
    const out: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
    composePartMock.mockClear()

    for (let frame = 0; frame < clip.frames; frame++) {
      for (let slot = 0; slot < rig.slots.length; slot++) {
        placeSlot(rig, clip, frame, slot, fakePlacement(0, rig.slots[slot]), 1, 1, out)
      }
    }

    const bones = composePartMock.mock.calls.map((call) => call[0])
    expect(bones.length).toBe(clip.frames * rig.slots.length)
    expect(new Set(bones).size).toBe(1)
    const lastIndex = (clip.frames - 1) * rig.slots.length + (rig.slots.length - 1)
    expect(bones[bones.length - 1]).toEqual({
      x: clip.x[lastIndex],
      y: clip.y[lastIndex],
      angle: clip.angle[lastIndex],
      scaleX: clip.scaleX[lastIndex],
      scaleY: clip.scaleY[lastIndex],
    })
  })
})
