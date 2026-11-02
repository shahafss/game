import type * as Phaser from "phaser"
import { ARENA_RADIUS_PX, arenaCentre, clampToCircle } from "@/data/arena.rules"
import type { Player } from "@/game/entities/Player"

// Feature 015 T017 (research R5; FR-011, FR-012): the boss arena. While a boss fight lasts, a
// circular wall keeps the hero and the boss inside. XP gems, gear drops and chests are never
// clamped, so loot outside the wall is still collected.

const WALL_COLOUR = 0xff5030
const WALL_LINE_WIDTH = 6
const WALL_ALPHA = 0.85
const WALL_DEPTH = 7
const CLOSE_TWEEN_MS = 450

/**
 * Feature 021 (research R6): what the arena asks of the stage's obstacles. `closeArena` makes the
 * obstacles inside the circle stop blocking at once and fades them out (`instant`: hides them);
 * `openArena` gives them back and returns true when any came back.
 */
export interface ArenaObstacleLink {
  closeArena(cx: number, cy: number, radius: number, instant: boolean): void
  openArena(): boolean
}

export interface ArenaSystemOptions {
  worldMin: number
  worldMax: number
  /** The hero's body radius: the hero's centre stays this far inside the wall. */
  heroRadius: number
  /** How far inside the wall a boss centre stays. */
  bossMargin: number
  radius?: number
}

/** The part of a boss the arena moves. */
export interface ArenaBody {
  alive: boolean
  sprite: { x: number; y: number }
}

const noop = (): void => {}

export class ArenaSystem {
  private readonly scene: Phaser.Scene
  private readonly worldMin: number
  private readonly worldMax: number
  private readonly heroRadius: number
  private readonly bossMargin: number
  private readonly radius: number

  private wall: Phaser.GameObjects.Graphics | null = null
  private closed = false
  private obstacleLink: ArenaObstacleLink | null = null
  private onObstaclesReturned: () => void = noop
  private readonly centre = { x: 0, y: 0 }
  // Scratch output of the clamp: no allocation per frame.
  private readonly clamped = { x: 0, y: 0 }

  constructor(scene: Phaser.Scene, opts: ArenaSystemOptions) {
    this.scene = scene
    this.worldMin = opts.worldMin
    this.worldMax = opts.worldMax
    this.heroRadius = opts.heroRadius
    this.bossMargin = opts.bossMargin
    this.radius = opts.radius ?? ARENA_RADIUS_PX
  }

  /**
   * Feature 021: the stage's obstacles follow the arena (null = none, today's behaviour).
   * `onObstaclesReturned` runs when `open()` gave obstacles back (RunScene moves the loot out of
   * them).
   */
  setObstacleLink(link: ArenaObstacleLink | null, onObstaclesReturned: () => void): void {
    this.obstacleLink = link
    this.onObstaclesReturned = onObstaclesReturned
  }

  get isClosed(): boolean {
    return this.closed
  }

  get centreX(): number {
    return this.centre.x
  }

  get centreY(): number {
    return this.centre.y
  }

  /** Closes the arena around the hero (the centre is moved inward to fit the world) and shows the wall. */
  close(heroX: number, heroY: number): void {
    arenaCentre(heroX, heroY, this.worldMin, this.worldMax, this.radius, this.centre)
    this.closed = true
    const wall = this.ensureWall()
    wall.setPosition(this.centre.x, this.centre.y)
    wall.setVisible(true)
    wall.setAlpha(0)
    this.scene.tweens.add({ targets: wall, alpha: WALL_ALPHA, duration: CLOSE_TWEEN_MS })
    this.obstacleLink?.closeArena(this.centre.x, this.centre.y, this.radius, false)
  }

  /**
   * Resume path (FR-040): closes the arena at the saved centre as is (it was already fitted to the
   * world when the fight began) and shows the wall at once, without the close animation.
   */
  restore(centreX: number, centreY: number): void {
    this.centre.x = centreX
    this.centre.y = centreY
    this.closed = true
    const wall = this.ensureWall()
    wall.setPosition(centreX, centreY)
    wall.setVisible(true)
    wall.setAlpha(WALL_ALPHA)
    this.obstacleLink?.closeArena(centreX, centreY, this.radius, true)
  }

  /** Opens the arena: nothing is clamped any more and the wall is hidden. */
  open(): void {
    const wasClosed = this.closed
    this.closed = false
    this.wall?.setVisible(false)
    if (!wasClosed || this.obstacleLink === null) return
    if (this.obstacleLink.openArena()) this.onObstaclesReturned()
  }

  /**
   * Per frame, after the hero moved and the boss moved: keeps the hero and every live boss inside
   * the wall. Does nothing while the arena is open.
   */
  constrain(player: Player, bosses: ReadonlyArray<ArenaBody>): void {
    if (!this.closed) return
    const container = player.container
    if (
      clampToCircle(
        container.x,
        container.y,
        this.centre.x,
        this.centre.y,
        this.radius - this.heroRadius,
        this.clamped
      )
    ) {
      container.x = this.clamped.x
      container.y = this.clamped.y
    }
    for (let i = 0; i < bosses.length; i++) {
      const boss = bosses[i]
      if (!boss.alive) continue
      const sprite = boss.sprite
      if (
        clampToCircle(
          sprite.x,
          sprite.y,
          this.centre.x,
          this.centre.y,
          this.radius - this.bossMargin,
          this.clamped
        )
      ) {
        sprite.x = this.clamped.x
        sprite.y = this.clamped.y
      }
    }
  }

  /** Destroys the wall graphics (scene shutdown). */
  destroy(): void {
    this.wall?.destroy()
    this.wall = null
    this.closed = false
    this.obstacleLink = null
    this.onObstaclesReturned = noop
  }

  private ensureWall(): Phaser.GameObjects.Graphics {
    if (this.wall) return this.wall
    const wall = this.scene.add.graphics()
    wall.lineStyle(WALL_LINE_WIDTH, WALL_COLOUR, 1)
    wall.strokeCircle(0, 0, this.radius)
    wall.setDepth(WALL_DEPTH)
    this.wall = wall
    return wall
  }
}
