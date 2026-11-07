import * as Phaser from "phaser"
import { RUN_ATLAS_KEY, weaponTextureKey } from "@/heroArt/assets"
import {
  buildWeaponStill,
  clipDurationMs,
  frameAt,
  pickFacing,
  placeSlot,
  placeWeapon,
  setArmPose,
  weaponImagePointToParts,
} from "@/heroArt/frames"
import type { StillPose, WeaponStill } from "@/heroArt/frames"
import { EMPTY_LOOKS, HERO_BASE_LOOK, frameNameFor, lookForSlot } from "@/heroArt/looks"
import {
  LOCOMOTION_CLIP,
  NO_ARM_POSE,
  RUN_DRAW_SCALE,
  SKILL_CLIP_HOLDS_WEAPON_ARM,
  WEAPON_ARM,
  WEAPON_ARM_POSE,
  WEAPON_ART,
  WEAPON_HAND,
  WEAPON_IMAGE_PX,
} from "@/data/heroArt.config"
import { ITEM_GLOW_DISTANCE } from "@/game/entities/player/HeroItemGlow"
import type {
  ClipData,
  Facing,
  HeroClip,
  HeroId,
  HeroLooks,
  HeroRigFile,
  PartPlacement,
  PartsFile,
  PartTransform,
  RigSlot,
  SkillClip,
  SwingOffset,
  WeaponArt,
  WeaponArtId,
} from "@/types/heroArt"

/**
 * The run hero (feature 017, research R10, R19): one sprite per rig slot plus the weapon, all from
 * the run atlas, inside a child container `parts` of the Player container, and the armor outline
 * copy inside `parts` too, directly below the Head and Face (research R19.11). The art is a 3/4
 * view facing right; moving left mirrors `parts` (`scaleX = -1`), and with it the copy inside it,
 * never the Player container (R19.4). Transforms are written only when the 15 fps frame, the clip or the
 * looks change; the weapon is placed every update because the swing tween moves it. No strings are
 * built and nothing is allocated in `update`: frame names and placements come from tables built
 * in the constructor and in `setLooks`.
 */

const FLASH_TINT = 0xffffff
const FACE_COUNT = 3
const NO_SWING: SwingOffset = { x: 0, y: 0, rotation: 0, scaleMul: 1 }

// The armor glow copy mirrors these slots of the armor look: the body and both arms (R19.7).
const ARMOR_COPY_SLOTS: readonly RigSlot[] = ["Body", "Left_Arm", "Right_Arm"]

/** Skill clips already reported missing from a rig file (a stale build), so each warns once. */
const reportedMissingClips = new Set<string>()

/** Reads the atlas source scale (`meta.scale`) Phaser keeps in the texture's `customData`. */
export const readAtlasScale = (texture: { customData: object }): number => {
  const meta = (texture.customData as { meta?: { scale?: unknown } }).meta
  const scale = meta?.scale
  if (typeof scale !== "number" || !(scale > 0)) {
    throw new Error("The run atlas has no meta.scale")
  }
  return scale
}

export class HeroRig {
  readonly weaponSprite: Phaser.GameObjects.Sprite
  readonly armorGlowCopy: Phaser.GameObjects.Container

  private readonly parts: Phaser.GameObjects.Container
  private readonly heroId: HeroId
  private readonly rigFile: HeroRigFile
  private readonly placements: PartsFile
  private readonly swing: SwingOffset
  private readonly pxPerUnit: number
  /**
   * Where the hero's drawn middle is, px above (negative) or below the container: the middle of
   * the rig's `idleBounds` (y, anchor-relative) times the px per unit the rig draws with. Computed
   * once (feature 028 revision 2: the Golden Ward orbits around it).
   */
  readonly drawnCentreOffsetY: number

  /** One sprite per slot of the rig file, in its slot order. */
  private readonly slotNames: readonly RigSlot[]
  private readonly slotSprites: Phaser.GameObjects.Sprite[] = []
  private readonly faceSlot: number
  private readonly headSlot: number
  /**
   * The holding hand and its arm keep their Idle-frame-0 pose in the Body's frame in every clip
   * but Died (R19.11, R19.12). `weaponStill` holds the poses with the weapon's arm adjustment
   * applied; it is built once and rewritten in place when the weapon type changes.
   */
  private readonly handSlot: number
  private readonly armSlot: number
  private readonly weaponStill: WeaponStill
  private readonly copySprites: Phaser.GameObjects.Sprite[] = []
  /** The rig slot each copy sprite mirrors, or -1. */
  private readonly copySourceSlots: number[]
  private readonly appliedCopyNames: (string | null)[]

  /** Per slot: atlas frame name (null for Face and for hidden slots); rebuilt in setLooks. */
  private nameTable: (string | null)[]
  /** Face expression 1..3 -> atlas frame name or null (the head look has no faces). */
  private readonly faceTable: (string | null)[] = []
  /** Per slot: the placement of the slot's look, or null when it has none (a Face without faces). */
  private placementTable: (PartPlacement | null)[]
  private readonly appliedNames: (string | null)[]
  /** Per slot: drawn in the last write (read by the glow copy). */
  private readonly slotShown: boolean[]
  /** An armor look is equipped: the glow copy shows. */
  private hasArmorLook = false

  /** The held weapon type and its art (set in setLooks; null = bare hands). */
  private weaponId: WeaponArtId | null = null
  private weaponArt: WeaponArt | null = null

  private facing: Facing = 1
  /** The clip playing now: a skill clip while one runs, else the locomotion choice. */
  private clipName: HeroClip = "Idle"
  /** The locomotion clip `setMovement` last chose (Idle or the locomotion clip). */
  private locomotionName: HeroClip = "Idle"
  /** The running skill clip (feature 027), or null. */
  private skillClip: SkillClip | null = null
  /** The skill clip that follows `skillClip` when it ends, or null for the locomotion clip. */
  private skillThen: SkillClip | null = null
  /** The weapon sprite is kept invisible while the Arrow Storm has thrown the bow. */
  private weaponHidden = false
  private clipTimeMs = 0
  private dying = false
  private looksVersion = 0

  private lastFrame = -1
  private lastClip: HeroClip | null = null
  private lastLooksVersion = -1

  private readonly scratch: PartTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1, alpha: 1 }
  /** The weapon sprite's drawn transform, rewritten by writeWeaponPoint (feature 018). */
  private readonly weaponTransform = { x: 0, y: 0, angle: 0, scaleX: 1, scaleY: 1 }
  private readonly orderKeys: Float64Array
  private readonly orderItems: Int16Array

  constructor(
    scene: Phaser.Scene,
    container: Phaser.GameObjects.Container,
    heroId: string,
    rigFile: HeroRigFile,
    parts: PartsFile,
    atlasScale: number,
    swing: SwingOffset = NO_SWING
  ) {
    if (!(Object.keys(HERO_BASE_LOOK) as string[]).includes(heroId)) {
      throw new Error(`Unknown hero "${heroId}"`)
    }
    this.heroId = heroId as HeroId
    this.rigFile = rigFile
    this.placements = parts
    this.swing = swing
    this.pxPerUnit = atlasScale * RUN_DRAW_SCALE
    this.drawnCentreOffsetY =
      ((rigFile.idleBounds.minY + rigFile.idleBounds.maxY) / 2) * this.pxPerUnit

    this.slotNames = rigFile.slots
    const slotCount = this.slotNames.length
    this.faceSlot = this.slotNames.indexOf("Face")
    this.headSlot = this.slotNames.indexOf("Head")
    this.handSlot = this.slotNames.indexOf(WEAPON_HAND)
    this.armSlot = this.slotNames.indexOf(WEAPON_ARM)
    this.weaponStill = buildWeaponStill(rigFile, NO_ARM_POSE)
    this.copySourceSlots = ARMOR_COPY_SLOTS.map((slot) => this.slotNames.indexOf(slot))
    this.appliedCopyNames = new Array<string | null>(ARMOR_COPY_SLOTS.length).fill(null)
    this.appliedNames = new Array<string | null>(slotCount).fill(null)
    this.slotShown = new Array<boolean>(slotCount).fill(false)
    this.nameTable = new Array<string | null>(slotCount).fill(null)
    this.placementTable = new Array<PartPlacement | null>(slotCount).fill(null)

    // Aura slot (added later by Player at index 0), then the parts; the glow copy is a child of the
    // parts, placed in the draw order by `reorder`.
    this.armorGlowCopy = scene.add.container(0, 0)
    for (let copy = 0; copy < ARMOR_COPY_SLOTS.length; copy++) {
      const sprite = scene.add.sprite(0, 0, RUN_ATLAS_KEY)
      sprite.setVisible(false)
      this.copySprites.push(sprite)
      this.armorGlowCopy.add(sprite)
    }
    this.armorGlowCopy.setVisible(false)
    // A Container's filter area is centred on its origin, and the armor box is lopsided around
    // the anchor: size it symmetrically before any filter is enabled (research R11). The
    // symmetric size also keeps the mirrored copy (scaleX = -1) centred.
    const armor = rigFile.armorBounds
    this.armorGlowCopy.setSize(
      2 * Math.max(Math.abs(armor.minX), Math.abs(armor.maxX)) * this.pxPerUnit +
        2 * ITEM_GLOW_DISTANCE,
      2 * Math.max(Math.abs(armor.minY), Math.abs(armor.maxY)) * this.pxPerUnit +
        2 * ITEM_GLOW_DISTANCE
    )

    this.parts = scene.add.container(0, 0)
    for (let slot = 0; slot < slotCount; slot++) {
      const sprite = scene.add.sprite(0, 0, RUN_ATLAS_KEY)
      sprite.setVisible(false)
      this.slotSprites.push(sprite)
      this.parts.add(sprite)
    }
    this.parts.add(this.armorGlowCopy)
    this.weaponSprite = scene.add.sprite(0, 0, RUN_ATLAS_KEY)
    this.weaponSprite.setVisible(false)
    this.parts.add(this.weaponSprite)

    // The armor outline copy is drawn directly below the Head and Face (the head covers it) and
    // above the parts before them; only the weapon glow is above everything: the weapon, which
    // carries it, is the last child of the parts (research R19.11). `reorder` places the copy.
    container.add(this.parts)

    this.orderKeys = new Float64Array(slotCount)
    this.orderItems = new Int16Array(slotCount)

    this.setLooks(EMPTY_LOOKS)
  }

  /**
   * The weapon's constant scale before any swing (heightPx / PNG height), so the weapon glow can
   * undo it (research R11, R17). It changes with the weapon type only, never during a swing.
   */
  get weaponBaseScale(): number {
    return (this.weaponArt ?? WEAPON_ART.sword).heightPx / WEAPON_IMAGE_PX
  }

  /**
   * Call on a loadout change only: rebuilds the frame-name and placement tables and sets every
   * slot sprite's and armor copy sprite's origin to its placement pivot (the parts' top-left
   * corner in these packs, plan review C1).
   */
  setLooks(looks: HeroLooks): void {
    for (let slot = 0; slot < this.slotNames.length; slot++) {
      const slotName = this.slotNames[slot]
      this.nameTable[slot] =
        slotName === "Face" ? null : frameNameFor(slotName, this.heroId, looks, 1)
      const look = lookForSlot(slotName, this.heroId, looks)
      const placement = this.placements[look]?.[slotName] ?? null
      this.placementTable[slot] = placement
      if (placement !== null) {
        this.slotSprites[slot].setOrigin(placement.pivotX, placement.pivotY)
      }
    }
    this.faceTable.length = 0
    this.faceTable.push(null)
    for (let face = 1; face <= FACE_COUNT; face++) {
      this.faceTable.push(frameNameFor("Face", this.heroId, looks, face))
    }
    for (let copy = 0; copy < this.copySprites.length; copy++) {
      const sourceSlot = this.copySourceSlots[copy]
      const placement = sourceSlot < 0 ? null : this.placementTable[sourceSlot]
      if (placement !== null) {
        this.copySprites[copy].setOrigin(placement.pivotX, placement.pivotY)
      }
    }
    this.hasArmorLook = looks.armor !== null

    if (looks.weapon !== this.weaponId) {
      this.weaponId = looks.weapon
      this.weaponArt = looks.weapon === null ? null : WEAPON_ART[looks.weapon]
      if (looks.weapon !== null && this.weaponArt !== null) {
        this.weaponSprite.setTexture(weaponTextureKey(looks.weapon))
        this.weaponSprite.setOrigin(this.weaponArt.handleX, this.weaponArt.handleY)
      }
      // The arm's adjustment follows the weapon type (no weapon: none); written in place
      setArmPose(
        this.rigFile,
        this.weaponStill,
        looks.weapon === null ? NO_ARM_POSE : WEAPON_ARM_POSE[looks.weapon]
      )
    }
    this.looksVersion++
  }

  /**
   * Picks the facing from the movement (mirrors `parts`, and the glow copy inside it, only when it
   * changes) and the clip (locomotion or Idle). Ignored once the hero is dying.
   */
  setMovement(vx: number, vy: number): void {
    if (this.dying) return
    const nextFacing = pickFacing(this.facing, vx, vy)
    if (nextFacing !== this.facing) {
      this.facing = nextFacing
      this.parts.scaleX = nextFacing
    }
    const next: HeroClip = vx !== 0 || vy !== 0 ? LOCOMOTION_CLIP : "Idle"
    this.locomotionName = next
    // A skill clip is not replaced; the choice is used when it ends
    if (this.skillClip === null && next !== this.clipName) {
      this.clipName = next
      this.clipTimeMs = 0
    }
  }

  /**
   * Plays the skill clip `first` from frame 0 over the locomotion clip (feature 027). When a
   * non-looping `first` ends it switches to `then` (from frame 0), or back to the locomotion clip
   * when `then` is null; a looping clip plays until `endSkillClip()`. Ignored once dying. A rig
   * file without the clip (a stale build) does nothing and warns once in development.
   */
  playSkillClip(first: SkillClip, then: SkillClip | null): void {
    if (this.dying) return
    if (!this.hasClip(first)) return
    this.skillClip = first
    this.skillThen = then
    this.clipName = first
    this.clipTimeMs = 0
  }

  /** Back to the locomotion clip `setMovement` last chose. No-op without a skill clip. */
  endSkillClip(): void {
    if (this.skillClip === null) return
    this.skillClip = null
    this.skillThen = null
    this.clipName = this.locomotionName
    this.clipTimeMs = 0
  }

  /**
   * Hides the weapon sprite (and with it its glow filter) while true, and makes the weapon point
   * getters return false. Used while the Arrow Storm's bow is in flight.
   */
  setWeaponHidden(hidden: boolean): void {
    this.weaponHidden = hidden
    if (hidden) this.weaponSprite.setVisible(false)
  }

  /** Lifts the drawn parts by `px` game px; the Player container and its body stay. */
  setLift(px: number): void {
    this.parts.y = -px
  }

  /** The hero's current facing (1 = as drawn, facing right; -1 = mirrored). Feature 023. */
  getFacing(): Facing {
    return this.facing
  }

  /** Starts the Died clip (once) and returns its length in ms. */
  playDied(): number {
    if (!this.dying) {
      this.dying = true
      this.skillClip = null
      this.skillThen = null
      this.clipName = "Died"
      this.clipTimeMs = 0
    }
    return clipDurationMs(this.clipOf("Died"))
  }

  update(deltaMs: number): void {
    this.clipTimeMs += deltaMs
    if (this.skillClip !== null) this.advanceSkillClip()
    const clip = this.clipOf(this.clipName)
    const frame = frameAt(clip, this.clipTimeMs)
    if (!clip.loop) {
      // Died holds its last frame; keep the clock from growing without bound
      this.clipTimeMs = Math.min(this.clipTimeMs, clip.durationMs)
    } else {
      this.clipTimeMs %= clip.durationMs
    }

    const changed =
      frame !== this.lastFrame ||
      this.clipName !== this.lastClip ||
      this.looksVersion !== this.lastLooksVersion
    if (changed) {
      this.writeSlots(clip, frame)
      this.lastFrame = frame
      this.lastClip = this.clipName
      this.lastLooksVersion = this.looksVersion
    }
    this.writeWeapon(clip, frame)
  }

  /**
   * Writes the position of the held weapon's image point (u, v) (0-1, y from the top) into `out`,
   * relative to the Player container, as the weapon is drawn this frame (arm pose, swing and pulse
   * included) and mirrored with the facing (feature 018, research R4). Returns false, leaving
   * `out` alone, when no weapon is shown. Allocates nothing.
   */
  writeWeaponPoint(u: number, v: number, out: { x: number; y: number }): boolean {
    const art = this.weaponArt
    if (art === null || this.weaponHidden || !this.weaponSprite.visible) return false
    const transform = this.weaponTransform
    const sprite = this.weaponSprite
    transform.x = sprite.x
    transform.y = sprite.y
    transform.angle = sprite.rotation
    transform.scaleX = sprite.scaleX
    transform.scaleY = sprite.scaleY
    weaponImagePointToParts(transform, art, u, v, out)
    // The parts container sits at (0, 0) of the Player container; its scaleX is the facing
    out.x *= this.parts.scaleX
    return true
  }

  /**
   * Writes the beam's start (the held weapon art's `beamStart`) into `out`, relative to the Player
   * container. Returns false when no weapon is shown or its art has no beam start.
   */
  writeBeamStart(out: { x: number; y: number }): boolean {
    const beamStart = this.weaponArt?.beamStart
    if (beamStart === undefined) return false
    return this.writeWeaponPoint(beamStart.x, beamStart.y, out)
  }

  /**
   * Writes the bow's arrow start (the held weapon art's `arrowStart`) into `out`, relative to the
   * Player container (feature 019). Returns false when no weapon is shown or its art has none.
   */
  writeArrowStart(out: { x: number; y: number }): boolean {
    const arrowStart = this.weaponArt?.arrowStart
    if (arrowStart === undefined) return false
    return this.writeWeaponPoint(arrowStart.x, arrowStart.y, out)
  }

  /** White fill on every hero sprite (not on the glow copy). */
  setFlash(on: boolean): void {
    for (const sprite of this.slotSprites) this.flashSprite(sprite, on)
    this.flashSprite(this.weaponSprite, on)
  }

  destroy(): void {
    this.armorGlowCopy.destroy()
    this.parts.destroy()
  }

  private flashSprite(sprite: Phaser.GameObjects.Sprite, on: boolean): void {
    if (on) sprite.setTint(FLASH_TINT).setTintMode(Phaser.TintModes.FILL)
    else sprite.clearTint()
  }

  private clipOf(clipName: HeroClip): ClipData {
    const clip = this.rigFile.clips[clipName]
    if (!clip) throw new Error(`The ${this.heroId} rig has no ${clipName} clip`)
    return clip
  }

  private writeSlots(clip: ClipData, frame: number): void {
    const slotCount = this.slotNames.length
    const out = this.scratch
    const faceValue = clip.face[frame] ?? 0
    const armHeld = this.holdsArmStill()

    for (let slot = 0; slot < slotCount; slot++) {
      const sprite = this.slotSprites[slot]
      const order = clip.order[frame * slotCount + slot]
      this.orderKeys[slot] = order
      this.orderItems[slot] = slot
      const name =
        slot === this.faceSlot ? (this.faceTable[faceValue] ?? null) : this.nameTable[slot]
      const placement = this.placementTable[slot]
      if (order < 0 || name === null || placement === null) {
        sprite.setVisible(false)
        this.slotShown[slot] = false
        continue
      }
      if (name !== this.appliedNames[slot]) {
        sprite.setFrame(name)
        this.appliedNames[slot] = name
      }
      // Except in Died the holding hand and its arm keep their Idle pose in the Body's frame
      placeSlot(
        this.rigFile,
        clip,
        frame,
        slot,
        placement,
        this.pxPerUnit,
        RUN_DRAW_SCALE,
        out,
        armHeld ? this.stillPoseOf(slot) : null
      )
      sprite.setPosition(out.x, out.y)
      sprite.setRotation(out.angle)
      sprite.setScale(out.scaleX, out.scaleY)
      sprite.setAlpha(out.alpha)
      sprite.setVisible(true)
      this.slotShown[slot] = true
    }

    // The armor glow copy follows the armor look's body and arms, placed in the same pass
    for (let copy = 0; copy < this.copySprites.length; copy++) {
      const copySprite = this.copySprites[copy]
      const sourceSlot = this.copySourceSlots[copy]
      if (!this.hasArmorLook || sourceSlot < 0 || !this.slotShown[sourceSlot]) {
        copySprite.setVisible(false)
        continue
      }
      const name = this.appliedNames[sourceSlot]
      if (name !== null && name !== this.appliedCopyNames[copy]) {
        copySprite.setFrame(name)
        this.appliedCopyNames[copy] = name
      }
      const sourceSprite = this.slotSprites[sourceSlot]
      copySprite.setPosition(sourceSprite.x, sourceSprite.y)
      copySprite.setRotation(sourceSprite.rotation)
      copySprite.setScale(sourceSprite.scaleX, sourceSprite.scaleY)
      copySprite.setAlpha(sourceSprite.alpha)
      copySprite.setVisible(true)
    }

    this.reorder()
  }

  private writeWeapon(clip: ClipData, frame: number): void {
    const art = this.weaponArt
    if (art === null || this.weaponHidden) {
      this.weaponSprite.setVisible(false)
      return
    }
    const out = this.scratch
    // The weapon follows the holding hand, which is held still in every clip but Died; the swing
    // is added in every clip, so an attack always plays in full (research R19.11, R19.12)
    placeWeapon(
      this.rigFile,
      clip,
      frame,
      art,
      this.swing,
      this.pxPerUnit,
      out,
      this.holdsArmStill() ? this.weaponStill.hand : null
    )
    this.weaponSprite.setPosition(out.x, out.y)
    this.weaponSprite.setRotation(out.angle)
    this.weaponSprite.setScale(out.scaleX, out.scaleY)
    this.weaponSprite.setAlpha(out.alpha)
    this.weaponSprite.setVisible(true)
  }

  /**
   * The weapon arm is held still in Idle, Walk, Run and the jumps (research R19.11, R19.12);
   * Died and Throwing keep the clip's own motion.
   */
  private holdsArmStill(): boolean {
    if (this.skillClip !== null) return SKILL_CLIP_HOLDS_WEAPON_ARM[this.skillClip]
    return this.clipName !== "Died"
  }

  /** Moves a finished non-looping skill clip on to its follow-up, or back to locomotion. */
  private advanceSkillClip(): void {
    const clip = this.clipOf(this.clipName)
    if (clip.loop || this.clipTimeMs < clip.durationMs) return
    const next = this.skillThen
    if (next !== null && this.rigFile.clips[next] !== undefined) {
      this.skillClip = next
      this.skillThen = null
      this.clipName = next
      this.clipTimeMs = 0
    } else {
      this.endSkillClip()
    }
  }

  /** Whether the rig file has the clip; a missing one is reported once in development. */
  private hasClip(clipName: SkillClip): boolean {
    if (this.rigFile.clips[clipName] !== undefined) return true
    const key = `${this.heroId}/${clipName}`
    if (import.meta.env.DEV && !reportedMissingClips.has(key)) {
      reportedMissingClips.add(key)
      console.warn(`The ${this.heroId} rig has no ${clipName} clip (stale hero-art build?)`)
    }
    return false
  }

  /** The still pose of a slot: the holding hand and its arm (with the arm pose), else none. */
  private stillPoseOf(slot: number): StillPose | null {
    if (slot === this.handSlot) return this.weaponStill.hand
    if (slot === this.armSlot) return this.weaponStill.arm
    return null
  }

  /**
   * Orders `parts` by the frame's draw order with an insertion sort over preallocated arrays. The
   * armor glow copy goes directly below the first visible of Head and Face, so the head covers
   * the armor outline; the weapon sprite is always the last child, above every part and the copy
   * (spec FR-012, research R19.11). The container's own list is rewritten in place.
   */
  private reorder(): void {
    const slotCount = this.slotNames.length
    for (let position = 1; position < slotCount; position++) {
      const item = this.orderItems[position]
      const key = this.orderKeys[item]
      let cursor = position - 1
      while (cursor >= 0 && this.orderKeys[this.orderItems[cursor]] > key) {
        this.orderItems[cursor + 1] = this.orderItems[cursor]
        cursor--
      }
      this.orderItems[cursor + 1] = item
    }

    const list = this.parts.list as Phaser.GameObjects.GameObject[]
    let written = 0
    let copyPlaced = false
    for (let position = 0; position < slotCount; position++) {
      const item = this.orderItems[position]
      const isHeadOrFace = item === this.headSlot || item === this.faceSlot
      if (!copyPlaced && isHeadOrFace && this.orderKeys[item] >= 0) {
        list[written++] = this.armorGlowCopy
        copyPlaced = true
      }
      list[written++] = this.slotSprites[item]
    }
    if (!copyPlaced) list[written++] = this.armorGlowCopy
    list[written] = this.weaponSprite
  }
}
