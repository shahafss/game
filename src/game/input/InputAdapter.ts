import * as Phaser from "phaser"
import { phaserBridge } from "@/game/PhaserBridge"

export interface InputVector {
  x: number
  y: number
}

/**
 * Unifies virtual joystick (via bridge) and keyboard (WASD/arrows) into a
 * single normalized vector read every frame by the scene.
 */
export class InputAdapter {
  private readonly joystick: InputVector = { x: 0, y: 0 }
  private readonly cursor: Phaser.Types.Input.Keyboard.CursorKeys | null
  private readonly wasd: {
    W: Phaser.Input.Keyboard.Key
    A: Phaser.Input.Keyboard.Key
    S: Phaser.Input.Keyboard.Key
    D: Phaser.Input.Keyboard.Key
  } | null
  private readonly keyboard: Phaser.Input.Keyboard.KeyboardPlugin | null
  private readonly unsubJoystick: () => void
  private readonly canvas: HTMLCanvasElement | null

  /**
   * A context menu swallows the key-up of a held key, so Phaser would keep the key down. Clears the
   * keys on any context menu, and suppresses the menu over the game canvas while a run is active.
   * (A window blur already resets the keys inside Phaser's KeyboardPlugin; a hidden tab does not,
   * so that case is handled by onVisibilityChange.)
   */
  private readonly onContextMenu = (event: Event): void => {
    this.keyboard?.resetKeys()
    if (this.canvas && event.target === this.canvas) event.preventDefault()
  }

  /** A hidden tab swallows the key-ups, and Phaser only pauses its loop, so clear the keys here. */
  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.keyboard?.resetKeys()
  }

  constructor(scene: Phaser.Scene) {
    const keyboard = scene.input.keyboard
    this.keyboard = keyboard ?? null
    this.cursor = keyboard ? keyboard.createCursorKeys() : null
    this.wasd = keyboard
      ? (keyboard.addKeys(
          {
            W: Phaser.Input.Keyboard.KeyCodes.W,
            A: Phaser.Input.Keyboard.KeyCodes.A,
            S: Phaser.Input.Keyboard.KeyCodes.S,
            D: Phaser.Input.Keyboard.KeyCodes.D,
          },
          // No key capture: a captured key calls preventDefault, so the account forms could not
          // type the letters w, a, s or d.
          false
        ) as InputAdapter["wasd"])
      : null

    // Phaser's captures are global (they call preventDefault on the page) and survive the scene,
    // so the lobby holds none: the account forms need space, the arrows and the letters.
    keyboard?.clearCaptures()

    this.canvas = scene.game?.canvas ?? null
    window.addEventListener("contextmenu", this.onContextMenu)
    document.addEventListener("visibilitychange", this.onVisibilityChange)

    this.unsubJoystick = phaserBridge.on("cmd:apply-joystick", (event) => {
      this.joystick.x = event.x
      this.joystick.y = event.y
    })
  }

  /**
   * Returns a normalized movement vector in screen space (y down).
   * The keys add to the joystick vector (opposite keys cancel); a sum longer than 1 is scaled
   * back to length 1.
   */
  readVector(out: InputVector = { x: 0, y: 0 }): InputVector {
    let x = this.joystick.x
    let y = this.joystick.y

    if (this.cursor || this.wasd) {
      const leftDown = (this.cursor?.left?.isDown ?? false) || (this.wasd?.A.isDown ?? false)
      const rightDown = (this.cursor?.right?.isDown ?? false) || (this.wasd?.D.isDown ?? false)
      const upDown = (this.cursor?.up?.isDown ?? false) || (this.wasd?.W.isDown ?? false)
      const downDown = (this.cursor?.down?.isDown ?? false) || (this.wasd?.S.isDown ?? false)

      x += (rightDown ? 1 : 0) - (leftDown ? 1 : 0)
      y += (downDown ? 1 : 0) - (upDown ? 1 : 0)
    }

    const magnitude = Math.hypot(x, y)
    if (magnitude > 1) {
      x /= magnitude
      y /= magnitude
    }

    out.x = x
    out.y = y
    return out
  }

  /** Zeroes the internal joystick vector so stale movement doesn't carry over on resume. */
  reset(): void {
    this.joystick.x = 0
    this.joystick.y = 0
  }

  /** Captures the arrow keys and space while a run is active; releases them otherwise. */
  setCapture(enabled: boolean): void {
    if (!this.keyboard) return
    if (enabled) {
      const { UP, DOWN, LEFT, RIGHT, SPACE } = Phaser.Input.Keyboard.KeyCodes
      this.keyboard.addCapture([UP, DOWN, LEFT, RIGHT, SPACE])
    } else {
      this.keyboard.clearCaptures()
    }
  }

  destroy(): void {
    this.keyboard?.clearCaptures()
    window.removeEventListener("contextmenu", this.onContextMenu)
    document.removeEventListener("visibilitychange", this.onVisibilityChange)
    this.unsubJoystick()
  }
}
