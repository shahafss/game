import type * as Phaser from "phaser"
import { buildEdgeTorchLayout } from "@/data/stageLayout.rules"
import { TORCH_DEPTH } from "@/data/stageLooks.config"
import type { EdgeTorchArt, LookArt } from "@/types/stageLooks"

// Feature 022 (contracts/stage-looks-in-run.md "EdgeTorches"; research R5): the crypt's wall
// torches. Per layout point one handle image and one fire image standing on it, drawn outside the
// field on the edge band. The fire plays the built fire frames in a loop, each torch a few frames
// ahead of its neighbour. No light, no glow and no physics body: the torches never block.
// Everything is created in the constructor; `update` only sets a frame name when a torch's frame
// changed, so it allocates nothing (FR-020, Principle V).

const TORCH_ORIGIN_X = 0.5
// Bottom centre: the flame stands on the handle, and the handle stands on its bottom edge.
const TORCH_ORIGIN_Y = 1
// Torch i starts this many frames after torch i - 1, so neighbours do not flicker in step.
const PHASE_STEP = 3

export class EdgeTorches {
  private readonly handles: Phaser.GameObjects.Image[] = []
  private readonly fires: Phaser.GameObjects.Image[] = []
  private readonly fireFrames: readonly string[]
  private readonly frameMs: number
  // The start frame of every torch, and the frame index each fire shows now.
  private readonly phase: Uint8Array
  private readonly shownIndex: Uint8Array
  // Time into the loop, kept below one loop so it never loses precision.
  private clockMs = 0
  private readonly loopMs: number

  constructor(
    scene: Phaser.Scene,
    propsKey: string,
    art: LookArt,
    torches: EdgeTorchArt,
    tint: number
  ) {
    this.fireFrames = torches.fireFrames
    this.frameMs = torches.frameMs
    this.loopMs = torches.frameMs * torches.fireFrames.length
    const handleHeight = frameHeight(scene, propsKey, torches.handleFrame)
    const fireHeight = frameHeight(scene, propsKey, torches.fireFrames[0])
    // The whole torch is centred on its layout point, so it stays inside the strip.
    const halfExtent = (handleHeight + fireHeight) / 2

    const layout = buildEdgeTorchLayout(art.edgeWidthPx, torches.spacingPx)
    this.phase = new Uint8Array(layout.length)
    this.shownIndex = new Uint8Array(layout.length)
    for (let index = 0; index < layout.length; index++) {
      const placement = layout[index]
      const startIndex = (index * PHASE_STEP) % this.fireFrames.length
      this.phase[index] = startIndex
      this.shownIndex[index] = startIndex
      const handleBottom = placement.y + halfExtent

      const handle = scene.add.image(placement.x, handleBottom, propsKey, torches.handleFrame)
      handle.setOrigin(TORCH_ORIGIN_X, TORCH_ORIGIN_Y)
      handle.setDepth(TORCH_DEPTH)
      handle.setTint(tint)
      this.handles.push(handle)

      const fire = scene.add.image(
        placement.x,
        handleBottom - handleHeight,
        propsKey,
        this.fireFrames[startIndex]
      )
      fire.setOrigin(TORCH_ORIGIN_X, TORCH_ORIGIN_Y)
      fire.setDepth(TORCH_DEPTH)
      fire.setTint(tint)
      this.fires.push(fire)
    }
  }

  /** Per-frame step: moves every flame to the frame of the clock. Allocation-free. */
  update(deltaMs: number): void {
    if (this.fires.length === 0) return
    this.clockMs = (this.clockMs + deltaMs) % this.loopMs
    const boundaries = Math.floor(this.clockMs / this.frameMs)
    const frameCount = this.fireFrames.length
    for (let index = 0; index < this.fires.length; index++) {
      const frameIndex = (boundaries + this.phase[index]) % frameCount
      if (frameIndex === this.shownIndex[index]) continue
      this.shownIndex[index] = frameIndex
      this.fires[index].setFrame(this.fireFrames[frameIndex])
    }
  }

  /** Destroys every image. Safe to call again. */
  destroy(): void {
    for (const handle of this.handles) handle.destroy()
    for (const fire of this.fires) fire.destroy()
    this.handles.length = 0
    this.fires.length = 0
  }
}

/** The source height of a frame of the loaded props atlas; a missing frame is a build error. */
const frameHeight = (scene: Phaser.Scene, propsKey: string, frame: string): number => {
  const textureFrame = scene.textures.getFrame(propsKey, frame) as
    | Phaser.Textures.Frame
    | null
    | undefined
  if (textureFrame === null || textureFrame === undefined) {
    throw new Error(`The props atlas "${propsKey}" has no frame "${frame}"`)
  }
  return textureFrame.realHeight
}
