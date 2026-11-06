import type * as Phaser from "phaser"
import { phaserBridge } from "@/game/PhaserBridge"
import { pickGroundDrop } from "@/game/util/groundPick"
import type { PickableDrop } from "@/game/util/groundPick"
import { CLICK_HIT_RADIUS_PX } from "@/data/groundLoot.config"
import type { GroundDropArt } from "@/types/itemArt"

/** Scene event names (Phaser.Scenes.Events.RENDER is "render"); strings keep Phaser out of imports. */
const POINTER_DOWN_EVENT = "pointerdown"
const RENDER_EVENT = "render"
/** The label follows its drop only when the screen position changed by at least this much. */
const MOVE_EPSILON_PX = 0.5

/** What the tooltip reads of a ground drop; `GearDrop` satisfies it structurally. */
export interface TooltipDrop extends PickableDrop {
  readonly art: GroundDropArt
  readonly spawnSerial: number
}

export interface GroundTooltipOptions {
  /** The drop pool's array (`GearDropSystem.drops`). */
  drops: readonly TooltipDrop[]
  /** The main camera: the label's position is `sprite - worldView`. */
  view: { readonly worldView: { readonly x: number; readonly y: number } }
  /** False before the run starts, while paused and from the moment the run has ended or the hero dies. */
  isInteractive: () => boolean
  isAimingBlink: () => boolean
  getBlinkAimDownTime: () => number
}

interface MovedPayload {
  x: number
  y: number
}

/**
 * Mouse-only ground tooltip (feature 025, US3; research R10-R12). A left mouse click on a ground
 * drop opens a label (Vue draws it) through three bridge events; a touch never opens one. Phaser
 * decides which drop is selected and where it is, and closes the label as soon as the drop is
 * collected, released, re-used or hidden. The run is never paused.
 */
export class GroundTooltipSystem {
  private readonly scene: Phaser.Scene
  private readonly options: GroundTooltipOptions
  private selected: TooltipDrop | null = null
  private selectedSerial = 0
  private lastX = 0
  private lastY = 0
  /** The one payload object of every `run:ground-tooltip-moved` (the hot path allocates nothing). */
  private readonly movedPayload: MovedPayload = { x: 0, y: 0 }
  private readonly pointerHandler = (pointer: Phaser.Input.Pointer): void =>
    this.onPointerDown(pointer)
  private readonly renderHandler = (): void => this.onRender()

  constructor(scene: Phaser.Scene, options: GroundTooltipOptions) {
    this.scene = scene
    this.options = options
    scene.input.on(POINTER_DOWN_EVENT, this.pointerHandler)
    scene.events.on(RENDER_EVENT, this.renderHandler)
  }

  /**
   * Closes the label when its drop was collected, released, re-used or hidden. Called after the drop
   * system's update on every update path of the scene.
   */
  update(): void {
    const drop = this.selected
    if (drop === null) return
    if (
      !drop.alive ||
      drop.state === "collected" ||
      drop.spawnSerial !== this.selectedSerial ||
      !drop.sprite.visible
    ) {
      this.close()
    }
  }

  /** Closes the label (pause, run end, hero death, teardown); emits only when one is open. */
  close(): void {
    if (this.selected === null) return
    this.selected = null
    phaserBridge.emit("run:ground-tooltip-closed", {})
  }

  /** Removes both scene handlers and closes an open label. */
  destroy(): void {
    this.scene.input.off(POINTER_DOWN_EVENT, this.pointerHandler)
    this.scene.events.off(RENDER_EVENT, this.renderHandler)
    this.close()
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    // Mouse only: every touch stays hero movement (FR-018).
    if (pointer.wasTouch || !pointer.leftButtonDown()) return
    if (!this.options.isInteractive()) return
    // The press that aims the Void Blink opens no tooltip, whichever handler runs first.
    if (this.options.isAimingBlink() || pointer.downTime === this.options.getBlinkAimDownTime()) {
      return
    }

    const drop = pickGroundDrop(
      this.options.drops,
      pointer.worldX,
      pointer.worldY,
      CLICK_HIT_RADIUS_PX
    )
    if (drop === null) {
      this.close()
      return
    }
    this.selected = drop
    this.selectedSerial = drop.spawnSerial
    const worldView = this.options.view.worldView
    this.lastX = drop.sprite.x - worldView.x
    this.lastY = drop.sprite.y - worldView.y
    // A fresh copy: Vue never sees the pooled object.
    phaserBridge.emit("run:ground-tooltip-opened", {
      art: { ...drop.art },
      x: this.lastX,
      y: this.lastY,
    })
  }

  /** After the camera follow, so the label matches the frame that was drawn. */
  private onRender(): void {
    const drop = this.selected
    if (drop === null) return
    const worldView = this.options.view.worldView
    const x = drop.sprite.x - worldView.x
    const y = drop.sprite.y - worldView.y
    if (Math.abs(x - this.lastX) < MOVE_EPSILON_PX && Math.abs(y - this.lastY) < MOVE_EPSILON_PX) {
      return
    }
    this.lastX = x
    this.lastY = y
    this.movedPayload.x = x
    this.movedPayload.y = y
    phaserBridge.emit("run:ground-tooltip-moved", this.movedPayload)
  }
}
