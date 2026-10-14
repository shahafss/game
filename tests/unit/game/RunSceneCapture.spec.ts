import { describe, it, expect, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"

// RunScene needs a real Phaser game to run, so these tests call its private methods on a bare
// instance. Both methods call `input$.setCapture` before anything else, so the later code,
// which needs the full scene, may throw and the call is still observable.
type SceneProbe = {
  input$: { setCapture: ReturnType<typeof vi.fn> }
  beginRun: () => void
  endRun: (victory: boolean) => void
}

const callAndIgnoreLaterFailure = (action: () => void): void => {
  try {
    action()
  } catch {
    // the rest of the method needs a booted scene
  }
}

const createProbe = () => {
  const scene = Object.create(RunScene.prototype) as SceneProbe
  scene.input$ = { setCapture: vi.fn() }
  return scene
}

describe("RunScene keyboard capture", () => {
  it("enables capture when a run begins", () => {
    const scene = createProbe()

    callAndIgnoreLaterFailure(() => scene.beginRun())

    expect(scene.input$.setCapture).toHaveBeenCalledWith(true)
  })

  it("releases capture when a run ends", () => {
    const scene = createProbe()

    callAndIgnoreLaterFailure(() => scene.endRun(false))

    expect(scene.input$.setCapture).toHaveBeenCalledWith(false)
  })
})
