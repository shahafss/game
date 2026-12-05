import type * as Phaser from "phaser"
import { LOOT_ATLAS_KEY } from "@/game/entities/GearDrop"
import { PICKUP_DEPTH } from "@/game/entities/KillCoin"
import { LOOT_DISPLAY_PX, LOOT_TEXTURE_PX } from "@/data/groundLoot.config"
import {
  ELIXIR_HERO_CLEARANCE_PX,
  ELIXIR_OFFSET_PX,
  HEAL_ARROW_ELIXIR_TINT,
  HEAL_ARROW_ICON_PX,
  HEAL_ARROW_MEAT_TINT,
  HEAL_ARROW_SIZE_PX,
  HEAL_OBJECT_CAPACITY,
  HEAL_PICKUP_SLOTS,
} from "@/data/healing.config"
import { healArrowPlacement } from "@/data/healArrow.rules"
import type { HealArrowPlacement } from "@/data/healArrow.rules"
import {
  entryDrops,
  healAmount,
  healCursorAfterJump,
  healCursorAt,
  nextDueEntry,
  touchesPickup,
} from "@/data/healing.rules"
import { healEntryRng, pickHealSpot } from "@/data/healPlacement.rules"
import type { HealPlacementInput } from "@/data/healPlacement.rules"
import { resolveDropPoint } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { VIGNETTE_DEPTH } from "@/data/stageLooks.config"
import type { ViewRect } from "@/data/visibleView.rules"
import type { HealEntry, HealKind } from "@/types/healing"
import type { ItemArtKey } from "@/types/itemArt"
import type { HealLootSnapshot } from "@/types/save"

// Feature 043 (T005; research R1-R3, R9): the healing pickups on the ground. A fixed set of loot
// atlas sprites created once, no physics body, no per-frame allocation. The schedule step drops
// pickups, the touch step eats them; both are driven by RunScene.

const FALLBACK_FRAME: ItemArtKey = "fallback"
/** Generated texture of the edge arrow: a white triangle pointing right (Revision 3). */
const ARROW_TEXTURE_KEY = "heal-arrow"
const ARROW_OUTLINE_PX = 2
const ARROW_OUTLINE_COLOR = 0x1a1008

/** What the system needs of the hero: narrow so tests pass a plain stub. */
export interface HealTarget {
  hp: number
  maxHp: number
  heal(amount: number): boolean
}

export interface HealPickupOptions {
  scene: Phaser.Scene
  schedule: readonly HealEntry[]
  runSeed: string
  worldMin: number
  worldMax: number
  /** [centreX, centreY, halfWidth, halfHeight] per prop. */
  propBoxes: Float32Array | readonly number[]
  /** Every obstacle of the stage, the active flag ignored; used only by `pickHealSpot`. */
  overlapsObstacle: (x: number, y: number, radius: number) => boolean
  /** Fills [x, y] pairs of objects on the ground into `out` and returns the count. */
  collectObjects: (out: Float32Array) => number
  /** Called after a pickup is eaten, with the HP it gave (0 at full HP). */
  onHealed: (amount: number) => void
}

interface HealSlot {
  sprite: Phaser.GameObjects.Sprite
  /** Revision 3: the screen-fixed edge arrow and the pickup icon beside it. */
  arrow: Phaser.GameObjects.Sprite
  arrowIcon: Phaser.GameObjects.Sprite
  active: boolean
  kind: HealKind
  x: number
  y: number
}

const isHealKind = (value: unknown): value is HealKind => value === "meat" || value === "elixir"

export class HealPickupSystem {
  private readonly slots: HealSlot[] = []
  private readonly schedule: readonly HealEntry[]
  private readonly runSeed: string
  private readonly collectObjects: HealPickupOptions["collectObjects"]
  private readonly onHealed: HealPickupOptions["onHealed"]
  private readonly atlas: Phaser.Textures.Texture
  private obstacles: ObstacleField | null = null
  private cursor = 0
  // Scratch state, allocated once.
  private readonly objectBuffer = new Float32Array(HEAL_OBJECT_CAPACITY * 2)
  private readonly spot = { x: 0, y: 0 }
  private readonly dropPoint = { x: 0, y: 0 }
  private readonly placementInput: HealPlacementInput
  private readonly arrowPlacement: HealArrowPlacement = { x: 0, y: 0, angle: 0, iconX: 0, iconY: 0 }

  constructor(options: HealPickupOptions) {
    const { scene } = options
    this.schedule = options.schedule
    this.runSeed = options.runSeed
    this.collectObjects = options.collectObjects
    this.onHealed = options.onHealed
    this.atlas = scene.textures.get(LOOT_ATLAS_KEY)
    this.placementInput = {
      heroX: 0,
      heroY: 0,
      worldMin: options.worldMin,
      worldMax: options.worldMax,
      overlapsObstacle: options.overlapsObstacle,
      propBoxes: options.propBoxes,
      objects: this.objectBuffer,
      objectCount: 0,
    }
    const scale = LOOT_DISPLAY_PX / LOOT_TEXTURE_PX
    const sprites: Phaser.GameObjects.Sprite[] = []
    for (let index = 0; index < HEAL_PICKUP_SLOTS; index++) {
      const sprite = scene.add.sprite(0, 0, LOOT_ATLAS_KEY, FALLBACK_FRAME)
      sprite.setDepth(PICKUP_DEPTH)
      sprite.setScale(scale)
      sprite.setActive(false)
      sprite.setVisible(false)
      sprites.push(sprite)
    }
    this.buildArrowTexture(scene)
    const arrows: Phaser.GameObjects.Sprite[] = []
    for (let index = 0; index < HEAL_PICKUP_SLOTS; index++) {
      arrows.push(this.createScreenSprite(scene, ARROW_TEXTURE_KEY, undefined))
    }
    for (let index = 0; index < HEAL_PICKUP_SLOTS; index++) {
      const arrowIcon = this.createScreenSprite(scene, LOOT_ATLAS_KEY, FALLBACK_FRAME)
      arrowIcon.setDisplaySize(HEAL_ARROW_ICON_PX, HEAL_ARROW_ICON_PX)
      this.slots.push({
        sprite: sprites[index],
        arrow: arrows[index],
        arrowIcon,
        active: false,
        kind: "meat",
        x: 0,
        y: 0,
      })
    }
  }

  /** Same as `SkillChestSystem.setObstacles`: the field used to push a spot out of obstacles. */
  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  /** Moves every pickup on the ground out of the active obstacles (an arena that gave them back). */
  resolveObstacles(): void {
    const field = this.obstacles
    if (field === null) return
    const point = this.dropPoint
    for (const slot of this.slots) {
      if (!slot.active) continue
      if (resolveDropPoint(field, slot.x, slot.y, point))
        this.setSlotPosition(slot, point.x, point.y)
    }
  }

  /** Drops every entry that is due. Called only while the stage clock is playing. */
  updateSchedule(stageTimeMs: number, heroX: number, heroY: number): void {
    let entry = nextDueEntry(this.schedule, this.cursor, stageTimeMs)
    while (entry !== null) {
      if (entryDrops(entry.kind, this.activeCount("meat"))) {
        const slot = this.freeSlot()
        if (slot !== null) {
          this.pickSpot(this.cursor, heroX, heroY)
          this.show(slot, entry.kind, this.spot.x, this.spot.y)
        }
      }
      this.cursor++
      entry = nextDueEntry(this.schedule, this.cursor, stageTimeMs)
    }
  }

  /**
   * Eats every pickup the hero touches. Called every frame that is not paused, boss fights included.
   * Does nothing for a dead hero, so a pickup touched on the killing frame cannot revive it.
   */
  updateTouch(heroX: number, heroY: number, player: HealTarget): void {
    if (player.hp <= 0) return
    for (let index = 0; index < this.slots.length; index++) {
      const slot = this.slots[index]
      if (!slot.active) continue
      if (!touchesPickup(heroX, heroY, slot.x, slot.y)) continue
      this.hide(slot)
      const amount = healAmount(slot.kind, player.maxHp, player.hp)
      player.heal(amount)
      this.onHealed(amount)
    }
  }

  /**
   * Revision 3 (FR-032): an edge arrow with the pickup's icon for every pickup outside the view,
   * hidden for the ones inside it. `view` is the camera's world view; the hero's screen position is
   * given in the same units as the screen size. Called every frame that is not paused, after
   * `updateTouch`; allocates nothing.
   */
  updateArrows(
    view: ViewRect,
    heroX: number,
    heroY: number,
    screenWidth: number,
    screenHeight: number
  ): void {
    const placement = this.arrowPlacement
    const originX = heroX - view.left
    const originY = heroY - view.top
    for (let index = 0; index < this.slots.length; index++) {
      const slot = this.slots[index]
      if (!slot.active) continue
      const shown = healArrowPlacement(
        originX,
        originY,
        slot.x - view.left,
        slot.y - view.top,
        screenWidth,
        screenHeight,
        placement
      )
      if (!shown) {
        this.hideArrow(slot)
        continue
      }
      slot.arrow.setPosition(placement.x, placement.y)
      slot.arrow.setRotation(placement.angle)
      slot.arrow.setVisible(true)
      slot.arrowIcon.setPosition(placement.iconX, placement.iconY)
      slot.arrowIcon.setVisible(true)
    }
  }

  /** The elixir of a killed boss: beside the boss, never under the hero. Ignored without a free slot. */
  dropElixir(bossX: number, bossY: number, heroX: number, heroY: number): void {
    const slot = this.freeSlot()
    if (slot === null) return
    const candidates: ReadonlyArray<readonly [number, number]> = [
      [bossX - ELIXIR_OFFSET_PX, bossY],
      [bossX, bossY + ELIXIR_OFFSET_PX],
      [bossX, bossY - ELIXIR_OFFSET_PX],
    ]
    let chosen = candidates[0]
    for (const candidate of candidates) {
      const deltaX = candidate[0] - heroX
      const deltaY = candidate[1] - heroY
      if (Math.hypot(deltaX, deltaY) >= ELIXIR_HERO_CLEARANCE_PX) {
        chosen = candidate
        break
      }
    }
    this.placeResolved(slot, "elixir", chosen[0], chosen[1])
  }

  /** Resume: the cursor after the entries already due at `stageTimeMs`. */
  setCursorFromStageTime(stageTimeMs: number): void {
    this.cursor = healCursorAt(this.schedule, stageTimeMs)
  }

  /** Dev jump: entries before the target are passed without dropping. */
  jumpTo(targetMs: number): void {
    this.cursor = healCursorAfterJump(this.schedule, targetMs)
  }

  /** The pickups on the ground, for the heartbeat snapshot. A new array every call. */
  snapshot(): HealLootSnapshot[] {
    const pickups: HealLootSnapshot[] = []
    for (const slot of this.slots) {
      if (slot.active) pickups.push({ type: "heal", kind: slot.kind, x: slot.x, y: slot.y })
    }
    return pickups
  }

  /** Resume path: puts the saved pickups back, skipping malformed entries and any beyond the slots. */
  restore(entries: ReadonlyArray<HealLootSnapshot>): void {
    for (const entry of entries) {
      if (!isHealKind(entry.kind)) continue
      if (!Number.isFinite(entry.x) || !Number.isFinite(entry.y)) continue
      const slot = this.freeSlot()
      if (slot === null) return
      this.placeResolved(slot, entry.kind, entry.x, entry.y)
    }
  }

  /** Hides every pickup (victory and teardown). */
  clear(): void {
    for (const slot of this.slots) this.hide(slot)
  }

  /** The number of pickups of `kind` on the ground. */
  activeCount(kind: HealKind): number {
    let count = 0
    for (let index = 0; index < this.slots.length; index++) {
      const slot = this.slots[index]
      if (slot.active && slot.kind === kind) count++
    }
    return count
  }

  // ─── private ──────────────────────────────────────────────────────────────

  private freeSlot(): HealSlot | null {
    for (let index = 0; index < this.slots.length; index++) {
      if (!this.slots[index].active) return this.slots[index]
    }
    return null
  }

  /** Seeded spot for schedule entry `entryIndex`, pushed out of the current obstacles, into `this.spot`. */
  private pickSpot(entryIndex: number, heroX: number, heroY: number): void {
    const input = this.placementInput
    input.heroX = heroX
    input.heroY = heroY
    let count = this.collectObjects(this.objectBuffer)
    for (let index = 0; index < this.slots.length; index++) {
      const slot = this.slots[index]
      if (!slot.active || count >= HEAL_OBJECT_CAPACITY) continue
      this.objectBuffer[count * 2] = slot.x
      this.objectBuffer[count * 2 + 1] = slot.y
      count++
    }
    input.objectCount = count
    pickHealSpot(healEntryRng(this.runSeed, entryIndex), input, this.spot)
    if (this.obstacles !== null) {
      this.dropPoint.x = this.spot.x
      this.dropPoint.y = this.spot.y
      if (resolveDropPoint(this.obstacles, this.spot.x, this.spot.y, this.dropPoint)) {
        this.spot.x = this.dropPoint.x
        this.spot.y = this.dropPoint.y
      }
    }
  }

  private placeResolved(slot: HealSlot, kind: HealKind, x: number, y: number): void {
    const point = this.dropPoint
    point.x = x
    point.y = y
    if (this.obstacles !== null) resolveDropPoint(this.obstacles, x, y, point)
    this.show(slot, kind, point.x, point.y)
  }

  private show(slot: HealSlot, kind: HealKind, x: number, y: number): void {
    slot.active = true
    slot.kind = kind
    const { sprite } = slot
    sprite.setFrame(this.atlas.has(kind) ? kind : FALLBACK_FRAME)
    this.setSlotPosition(slot, x, y)
    sprite.setActive(true)
    sprite.setVisible(true)
    slot.arrow.setTint(kind === "elixir" ? HEAL_ARROW_ELIXIR_TINT : HEAL_ARROW_MEAT_TINT)
    slot.arrowIcon.setFrame(this.atlas.has(kind) ? kind : FALLBACK_FRAME)
  }

  private setSlotPosition(slot: HealSlot, x: number, y: number): void {
    slot.x = x
    slot.y = y
    slot.sprite.setPosition(x, y)
  }

  private hide(slot: HealSlot): void {
    if (!slot.active) return
    slot.active = false
    slot.sprite.setActive(false)
    slot.sprite.setVisible(false)
    this.hideArrow(slot)
  }

  private hideArrow(slot: HealSlot): void {
    slot.arrow.setVisible(false)
    slot.arrowIcon.setVisible(false)
  }

  /** A hidden sprite fixed to the screen, above the vignette. */
  private createScreenSprite(
    scene: Phaser.Scene,
    textureKey: string,
    frame: string | undefined
  ): Phaser.GameObjects.Sprite {
    const sprite = scene.add.sprite(0, 0, textureKey, frame)
    sprite.setScrollFactor(0)
    sprite.setDepth(VIGNETTE_DEPTH + 1)
    sprite.setVisible(false)
    return sprite
  }

  /** A white right-pointing triangle with a dark outline, drawn once; tinted per kind. */
  private buildArrowTexture(scene: Phaser.Scene): void {
    if (scene.textures.exists(ARROW_TEXTURE_KEY)) return
    const size = HEAL_ARROW_SIZE_PX
    const inset = ARROW_OUTLINE_PX
    const generator = scene.make.graphics({ x: 0, y: 0 }, false)
    // Dark outline: the full triangle, then the white one inset by the outline width.
    generator.fillStyle(ARROW_OUTLINE_COLOR, 1)
    generator.fillTriangle(0, 0, size, size / 2, 0, size)
    generator.fillStyle(0xffffff, 1)
    generator.fillTriangle(
      inset * 1.5,
      inset * 1.5,
      size - inset * 1.5,
      size / 2,
      inset * 1.5,
      size - inset * 1.5
    )
    generator.generateTexture(ARROW_TEXTURE_KEY, size, size)
    generator.destroy()
  }
}
