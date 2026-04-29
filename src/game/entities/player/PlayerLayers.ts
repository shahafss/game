import * as Phaser from "phaser"
import type { Rarity } from "@/types/item"

export type LayerKind = "boots" | "armor" | "body" | "head" | "weapon"

export interface LayerLocal {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

export interface GlowAnchor {
  x: number
  y: number
  baseScale: number
}

const RARITY_TINT: Record<Rarity, number> = {
  common: 0xb5a992,
  uncommon: 0x6ea74a,
  rare: 0x5b92c4,
  epic: 0xa876d8,
  legendary: 0xe8a23a,
}

const IRON_TINT = 0x7c7f85
const LEATHER_TINT = 0x5a3a1e
const FLESH_TINT = 0xd9a47a
const TUNIC_TINT = 0x8a1c1c

const MAGE_ROBE = 0x3d1a6e
const MAGE_ACCENT = 0x7b3dbf
const MAGE_HAT = 0x1a0a38
const MAGE_ORB = 0x9b59b6
const STAFF_WOOD = 0x8b6914

const ARCHER_TUNIC = 0x3a2010
const ARCHER_LEATHER = 0x5c3a1e
const ARCHER_HOOD = 0x2a4a2a
const BOW_WOOD = 0x7a4a2a

export const tintForRarity = (rarity: Rarity | null): number =>
  rarity ? RARITY_TINT[rarity] : IRON_TINT

export interface PlayerLayer {
  readonly kind: LayerKind
  readonly children: Phaser.GameObjects.GameObject[]
  readonly restX: number
  readonly restY: number
  readonly restRotation: number
  readonly glowAnchor: GlowAnchor | null
  applyTransform(local: LayerLocal): void
  setTint(color: number): void
  setVisible(visible: boolean): void
  attachGlowSprite(sprite: Phaser.GameObjects.Sprite | null): void
}

const asDisplayObject = (
  obj: Phaser.GameObjects.GameObject
): Phaser.GameObjects.Components.Transform & Phaser.GameObjects.Components.Visible => {
  return obj as unknown as Phaser.GameObjects.Components.Transform &
    Phaser.GameObjects.Components.Visible
}

const setFill = (obj: Phaser.GameObjects.GameObject, color: number): void => {
  const shape = obj as unknown as { fillColor?: number }
  if (typeof shape.fillColor === "number") {
    shape.fillColor = color
  }
}

const makeLayer = (
  kind: LayerKind,
  restX: number,
  restY: number,
  restRotation: number,
  children: Phaser.GameObjects.GameObject[],
  tintTargets: Phaser.GameObjects.GameObject[],
  glowAnchor: GlowAnchor | null
): PlayerLayer => {
  let glowSprite: Phaser.GameObjects.Sprite | null = null

  return {
    kind,
    children,
    restX,
    restY,
    restRotation,
    glowAnchor,
    applyTransform(local) {
      for (let i = 0; i < children.length; i++) {
        const child = asDisplayObject(children[i])
        const baseX = (child as unknown as { __baseX: number }).__baseX
        const baseY = (child as unknown as { __baseY: number }).__baseY
        const baseRot = (child as unknown as { __baseRot: number }).__baseRot
        child.x = baseX + restX + local.x
        child.y = baseY + restY + local.y
        ;(child as unknown as { rotation: number }).rotation =
          baseRot + restRotation + local.rotation
      }

      if (glowSprite && glowSprite.active && glowAnchor) {
        const sprite = asDisplayObject(glowSprite)
        sprite.x = glowAnchor.x + restX + local.x
        sprite.y = glowAnchor.y + restY + local.y
      }
    },
    setTint(color) {
      for (const target of tintTargets) setFill(target, color)
    },
    setVisible(visible) {
      for (let i = 0; i < children.length; i++) {
        asDisplayObject(children[i]).visible = visible
      }
    },
    attachGlowSprite(sprite) {
      glowSprite = sprite
    },
  }
}

const pinBase = (
  obj: Phaser.GameObjects.GameObject,
  x: number,
  y: number,
  rot = 0
): Phaser.GameObjects.GameObject => {
  ;(obj as unknown as { __baseX: number }).__baseX = x
  ;(obj as unknown as { __baseY: number }).__baseY = y
  ;(obj as unknown as { __baseRot: number }).__baseRot = rot
  return obj
}

export interface BuiltLayers {
  boots: PlayerLayer
  armor: PlayerLayer
  body: PlayerLayer
  head: PlayerLayer
  weapon: PlayerLayer
  all: PlayerLayer[]
}

const buildWarriorLayers = (scene: Phaser.Scene): BuiltLayers => {
  const bootsLeft = pinBase(
    scene.add.rectangle(0, 0, 8, 6, IRON_TINT).setStrokeStyle(1, 0x2b2b2b),
    -5,
    18
  )
  const bootsRight = pinBase(
    scene.add.rectangle(0, 0, 8, 6, IRON_TINT).setStrokeStyle(1, 0x2b2b2b),
    5,
    18
  )
  const boots = makeLayer("boots", 0, 0, 0, [bootsLeft, bootsRight], [bootsLeft, bootsRight], null)

  const bodyTorso = pinBase(
    scene.add.rectangle(0, 0, 22, 26, TUNIC_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    2
  )
  const bodyBelt = pinBase(scene.add.rectangle(0, 0, 24, 3, LEATHER_TINT), 0, 13)
  const bodyFace = pinBase(
    scene.add.circle(0, 0, 8, FLESH_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    -14
  )
  const body = makeLayer("body", 0, 0, 0, [bodyTorso, bodyBelt, bodyFace], [bodyTorso], null)

  const armorChest = pinBase(
    scene.add.rectangle(0, 0, 20, 14, IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    0,
    -2
  )
  const armorPauldronL = pinBase(
    scene.add.polygon(0, 0, [-6, -3, 6, -3, 4, 3, -4, 3], IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    -10,
    -6
  )
  const armorPauldronR = pinBase(
    scene.add.polygon(0, 0, [-6, -3, 6, -3, 4, 3, -4, 3], IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    10,
    -6
  )
  const armor = makeLayer(
    "armor",
    0,
    0,
    0,
    [armorChest, armorPauldronL, armorPauldronR],
    [armorChest, armorPauldronL, armorPauldronR],
    { x: 0, y: -2, baseScale: 0.85 }
  )

  const headHelm = pinBase(
    scene.add.polygon(0, 0, [-8, 2, 8, 2, 6, -6, -6, -6], IRON_TINT).setStrokeStyle(1, 0x1a1a1a),
    0,
    -18
  )
  const head = makeLayer("head", 0, 0, 0, [headHelm], [headHelm], null)

  const weaponHilt = pinBase(scene.add.rectangle(0, 0, 3, 8, LEATHER_TINT), 14, 4)
  const weaponGuard = pinBase(scene.add.rectangle(0, 0, 10, 2, 0xe8dfbc), 14, 0)
  const weaponBlade = pinBase(
    scene.add.rectangle(0, 0, 3, 20, IRON_TINT).setStrokeStyle(1, 0xf5f0e0),
    14,
    -10
  )
  const weapon = makeLayer(
    "weapon",
    0,
    0,
    0,
    [weaponHilt, weaponGuard, weaponBlade],
    [weaponBlade],
    { x: 14, y: -6, baseScale: 0.75 }
  )

  const all: PlayerLayer[] = [boots, body, armor, head, weapon]
  return { boots, armor, body, head, weapon, all }
}

const buildMageLayers = (scene: Phaser.Scene): BuiltLayers => {
  const mageBootLeft = pinBase(
    scene.add.rectangle(0, 0, 6, 6, MAGE_ROBE).setStrokeStyle(1, 0x1a0a38),
    -4,
    18
  )
  const mageBootRight = pinBase(
    scene.add.rectangle(0, 0, 6, 6, MAGE_ROBE).setStrokeStyle(1, 0x1a0a38),
    4,
    18
  )
  const boots = makeLayer(
    "boots",
    0,
    0,
    0,
    [mageBootLeft, mageBootRight],
    [mageBootLeft, mageBootRight],
    null
  )

  const mageRobe = pinBase(
    scene.add.rectangle(0, 0, 12, 26, MAGE_ROBE).setStrokeStyle(1, 0x1a0a38),
    0,
    2
  )
  const mageSash = pinBase(scene.add.rectangle(0, 0, 14, 3, MAGE_ACCENT), 0, 13)
  const mageFace = pinBase(
    scene.add.circle(0, 0, 7, FLESH_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    -14
  )
  const body = makeLayer("body", 0, 0, 0, [mageRobe, mageSash, mageFace], [mageRobe], null)

  const mageVestment = pinBase(
    scene.add.rectangle(0, 0, 10, 12, MAGE_ACCENT).setStrokeStyle(1, 0x3d1a6e),
    0,
    -1
  )
  const armor = makeLayer(
    "armor",
    0,
    0,
    0,
    [mageVestment],
    [mageVestment],
    { x: 0, y: -1, baseScale: 0.7 }
  )

  // Pointed wizard hat: base at y=-10 in container space, tip at y=-34
  const mageHat = pinBase(
    scene.add
      .polygon(0, 0, [-8, 10, 8, 10, 5, 4, 1, -14, -1, -14, -5, 4], MAGE_HAT)
      .setStrokeStyle(1, 0x0a0320),
    0,
    -20
  )
  const head = makeLayer("head", 0, 0, 0, [mageHat], [mageHat], null)

  const magePole = pinBase(
    scene.add.rectangle(0, 0, 2, 30, STAFF_WOOD).setStrokeStyle(1, 0x5a3a06),
    14,
    -5
  )
  const mageOrb = pinBase(
    scene.add.circle(0, 0, 6, MAGE_ORB).setStrokeStyle(1, 0x5b2fa8),
    14,
    -21
  )
  const weapon = makeLayer(
    "weapon",
    0,
    0,
    0,
    [magePole, mageOrb],
    [mageOrb],
    { x: 14, y: -12, baseScale: 0.75 }
  )

  const all: PlayerLayer[] = [boots, body, armor, head, weapon]
  return { boots, armor, body, head, weapon, all }
}

const buildArcherLayers = (scene: Phaser.Scene): BuiltLayers => {
  const archerBootLeft = pinBase(
    scene.add.rectangle(0, 0, 6, 5, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    -4,
    18
  )
  const archerBootRight = pinBase(
    scene.add.rectangle(0, 0, 6, 5, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    4,
    18
  )
  const boots = makeLayer(
    "boots",
    0,
    0,
    0,
    [archerBootLeft, archerBootRight],
    [archerBootLeft, archerBootRight],
    null
  )

  const archerTorso = pinBase(
    scene.add.rectangle(0, 0, 16, 22, ARCHER_TUNIC).setStrokeStyle(1, 0x1a0e04),
    0,
    3
  )
  const archerBelt = pinBase(scene.add.rectangle(0, 0, 18, 3, ARCHER_LEATHER), 0, 12)
  const archerFace = pinBase(
    scene.add.circle(0, 0, 7, FLESH_TINT).setStrokeStyle(1, 0x2b0e0e),
    0,
    -14
  )
  const body = makeLayer(
    "body",
    0,
    0,
    0,
    [archerTorso, archerBelt, archerFace],
    [archerTorso],
    null
  )

  const archerVest = pinBase(
    scene.add.rectangle(0, 0, 14, 10, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    0,
    -1
  )
  const archerPad = pinBase(
    scene.add.rectangle(0, 0, 6, 4, ARCHER_LEATHER).setStrokeStyle(1, 0x2a1a08),
    -9,
    -8
  )
  const armor = makeLayer(
    "armor",
    0,
    0,
    0,
    [archerVest, archerPad],
    [archerVest, archerPad],
    { x: 0, y: -2, baseScale: 0.75 }
  )

  // Rounded ranger hood: base at y=-12, crown at y=-31
  const archerHood = pinBase(
    scene.add
      .polygon(0, 0, [-9, 6, 9, 6, 10, 0, 7, -7, 2, -13, -2, -13, -7, -7, -10, 0], ARCHER_HOOD)
      .setStrokeStyle(1, 0x0f1f0f),
    0,
    -18
  )
  const head = makeLayer("head", 0, 0, 0, [archerHood], [archerHood], null)

  // Bow: two angled limbs, string, and nocked arrow
  const bowUpper = pinBase(
    scene.add.rectangle(0, 0, 3, 13, BOW_WOOD).setStrokeStyle(1, 0x3a1e0a),
    14,
    -8,
    -0.3
  )
  const bowLower = pinBase(
    scene.add.rectangle(0, 0, 3, 13, BOW_WOOD).setStrokeStyle(1, 0x3a1e0a),
    14,
    8,
    0.3
  )
  const bowString = pinBase(scene.add.rectangle(0, 0, 1, 22, 0xf5f0e0), 16, 0)
  const bowArrow = pinBase(scene.add.rectangle(0, 0, 14, 2, 0x8b6014), 7, 0)
  const weapon = makeLayer(
    "weapon",
    0,
    0,
    0,
    [bowUpper, bowLower, bowString, bowArrow],
    [bowUpper, bowLower],
    { x: 14, y: 0, baseScale: 0.75 }
  )

  const all: PlayerLayer[] = [boots, body, armor, head, weapon]
  return { boots, armor, body, head, weapon, all }
}

export const buildPlayerLayers = (scene: Phaser.Scene, heroId = "warrior"): BuiltLayers => {
  if (heroId === "mage") return buildMageLayers(scene)
  if (heroId === "archer") return buildArcherLayers(scene)
  return buildWarriorLayers(scene)
}
