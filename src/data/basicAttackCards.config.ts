import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import { INFERNO_EMBER_POOL_SIZE, INFERNO_SHADOW_POOL_SIZE } from "@/data/effectArt.config"
import { WEAPON_TYPE_HERO } from "@/data/items.catalog"
import type { WeaponType } from "@/types/item"
import type { BasicCardId } from "@/types/skills"

// Feature 040 (data-model §3, research R5): what each level of a hero's basic-attack card does.
// One frozen table per hero, index = level - 1. Level 1 is the plain attack, so a run without
// the card plays as before. All values are start values the play check may tune.

/**
 * How the staff's beams and halos are drawn (feature 040 Revision 1, research R16): `"plain"` is
 * today's cyan lightning, `"void"` the Void Storm "Dark void" look (recoloured frames, violet
 * halos, black-purple shadows).
 */
export type LightningLook = "plain" | "void"

/** Mage: bolts per cast, hits per bolt (the first target and its bounces), look of the bolts. */
export interface StaffShape {
  readonly bolts: number
  readonly hitsPerBolt: number
  readonly look: LightningLook
}

/**
 * How the bow's arrows are drawn (feature 040 Revision 1, research R17): `"plain"` is today's
 * arrow, `"volley"` the Hunter's Volley "Gold comet + sparkles" look (a gold-filled bigger arrow
 * with a glow, a light trail and sparkles; the hit size stays the plain one).
 */
export type ArrowLook = "plain" | "volley"

/** Archer: arrows per shot, extra enemies each arrow pierces, look of the arrows. */
export interface BowShape {
  readonly arrows: number
  readonly piercing: number
  readonly look: ArrowLook
}

/**
 * How the sword's fire slashes are drawn (feature 040 Revision 2, research R20): `"plain"` is
 * today's orange fire slash, `"inferno"` the Trinity Slash "Inferno + ember sparks" look (the
 * frames recoloured red-black with a hot white-yellow core, gold ember sparks along each slash and
 * a soft dark-red shadow on the ground).
 */
export type SlashLook = "plain" | "inferno"

/**
 * Warrior: sweep arc, reach multiplier of the sword range, slash behind too, the chance (0..1)
 * that a hit pushes a regular enemy back, and the look of every slash of the swing. The push
 * distance is always the sword's own (`BASIC_ATTACK_CONFIG.sword.knockback`, 24 px; feature 040
 * Revision 1, research R18).
 */
export interface SwordShape {
  readonly arcDeg: number
  readonly reachScale: number
  readonly backSlash: boolean
  readonly pushChance: number
  readonly look: SlashLook
}

/**
 * Angle between side arrows that have no target of their own. Feature 040 Revision 2 (spec
 * FR-015b, research R21): 16° (was 14°), so a volley spreads a little wider.
 */
export const ARROW_SIDE_STEP_DEG = 16
/**
 * Feature 040 Revision 2 (spec FR-015b, research R21): the arrows of one shot leave side by side,
 * this far apart across the first arrow's direction (lanes 0, +1, -1, +2, -2). A start value: the
 * volley glow is 28 px tall, so 24 px keeps the arrows and most of their glows apart.
 */
export const ARROW_LANE_SPACING_PX = 24
/**
 * A targeted arrow whose lane point is closer than this to its target keeps the first arrow's
 * angle (the aim from so close would be unstable).
 */
export const ARROW_LANE_MIN_TARGET_PX = 24
/**
 * Without a bow start point, an arrow leaves this far ahead of its start point along its own
 * direction (was a private constant of `ProjectileAttack`; the lane rule needs it too).
 */
export const HERO_ARROW_OFFSET_PX = 18
/**
 * Trinity Slash (Warrior Mega) slash visuals per swing, spaced 120° apart. Feature 040 Revision 2
 * (research R19): named after the Mega the player sees (was WHIRLWIND_SLASHES).
 */
export const TRINITY_SLASHES = 3
/** The most arrows one shot fires; sizes the per-shot target storage. */
export const MAX_BOW_ARROWS = 5
/**
 * Feature 040 Revision 3 (spec FR-015c, FR-015d, research R23): an arrow of a shot with 2 or more
 * arrows is locked on one of the shot's enemies. It flies straight for this long after it leaves
 * (the fan shows), then turns toward its enemy's current position.
 */
export const ARROW_HOMING_DELAY_MS = 100
/** How fast a locked arrow may turn right after the delay, degrees per second. */
export const ARROW_HOMING_TURN_START_DEG_PER_S = 300
/**
 * How much the turn rate grows per second of flight after the delay, degrees per second squared:
 * the turn tightens the longer the arrow flies, so it cannot circle its enemy for long. The three
 * homing values are start values; the reach simulation in the targeting rules' tests is the
 * contract they must meet.
 */
export const ARROW_HOMING_TURN_GROWTH_DEG_PER_S2 = 1200
/** The highest sword push chance of any level (spec FR-017b): at most every other hit pushes. */
export const MAX_PUSH_CHANCE = 0.5

const freezeRows = <T extends object>(rows: readonly T[]): readonly T[] =>
  Object.freeze(rows.map((row) => Object.freeze(row)))

export const STAFF_SHAPES: readonly StaffShape[] = freezeRows<StaffShape>([
  { bolts: 1, hitsPerBolt: 1, look: "plain" },
  { bolts: 1, hitsPerBolt: 2, look: "plain" },
  { bolts: 1, hitsPerBolt: 3, look: "plain" },
  { bolts: 2, hitsPerBolt: 3, look: "plain" },
  // Void Storm: the "Dark void" look (Revision 1; was a purple tint)
  { bolts: 3, hitsPerBolt: 4, look: "void" },
])

export const BOW_SHAPES: readonly BowShape[] = freezeRows<BowShape>([
  { arrows: 1, piercing: 0, look: "plain" },
  { arrows: 2, piercing: 0, look: "plain" },
  { arrows: 3, piercing: 0, look: "plain" },
  { arrows: 3, piercing: 1, look: "plain" },
  // Hunter's Volley: the "Gold comet + sparkles" look (Revision 1; was a gold tint)
  { arrows: 5, piercing: 3, look: "volley" },
])

// Feature 040 Revision 1 (spec FR-017a, FR-017b, research R18): the Warrior was unbeatable at
// levels 4 and 5, so the reach stays at most x1.15 (was x1.35 and x1.5) and a hit pushes by chance,
// 30% rising to 50% (was every hit, 36 px at level 4 and 48 px at level 5).
// Feature 040 Revision 2 (spec FR-019a, research R20): levels 1-4 keep today's fire slash; Trinity
// Slash has the "Inferno + ember sparks" look.
export const SWORD_SHAPES: readonly SwordShape[] = freezeRows<SwordShape>([
  // Level 1 is today's swing: one source for the plain arc. It pushes by chance too.
  {
    arcDeg: BASIC_ATTACK_CONFIG.sword.arcDeg,
    reachScale: 1.0,
    backSlash: false,
    pushChance: 0.3,
    look: "plain",
  },
  { arcDeg: 130, reachScale: 1.15, backSlash: false, pushChance: 0.35, look: "plain" },
  { arcDeg: 130, reachScale: 1.15, backSlash: true, pushChance: 0.4, look: "plain" },
  // As level 3, pushing more often
  { arcDeg: 130, reachScale: 1.15, backSlash: true, pushChance: 0.45, look: "plain" },
  // Trinity Slash
  {
    arcDeg: 360,
    reachScale: 1.15,
    backSlash: false,
    pushChance: MAX_PUSH_CHANCE,
    look: "inferno",
  },
])

/**
 * How many Trinity Slash ember sparks and ground shadows the sword's slash system builds (feature
 * 040 Revision 2, research R20 "Pools"; Principle V: fixed pools made with the scene).
 */
export interface SwordSlashPoolSizes {
  readonly embers: number
  readonly shadows: number
}

const CLEAVE_SLASH_POOL_SIZES: SwordSlashPoolSizes = Object.freeze({
  embers: INFERNO_EMBER_POOL_SIZE,
  shadows: INFERNO_SHADOW_POOL_SIZE,
})

const PLAIN_SLASH_POOL_SIZES: SwordSlashPoolSizes = Object.freeze({ embers: 0, shadows: 0 })

/**
 * The slash system's pool sizes for a run (only the run that needs them): the embers and shadows,
 * and with them the inferno textures, only on a Cleave run, the only run that can reach Trinity
 * Slash; 0 + 0 otherwise.
 */
export const swordSlashPoolSizes = (basicCardKey: BasicCardId | null): SwordSlashPoolSizes =>
  basicCardKey === "cleave" ? CLEAVE_SLASH_POOL_SIZES : PLAIN_SLASH_POOL_SIZES

const MIN_SHAPE_LEVEL = 1
const MAX_SHAPE_LEVEL = 5

/** Clamps a card level to 1..5; a non-finite level (NaN, Infinity) gives 1. */
export const shapeLevel = (level: number): number => {
  if (!Number.isFinite(level)) return MIN_SHAPE_LEVEL
  return Math.min(MAX_SHAPE_LEVEL, Math.max(MIN_SHAPE_LEVEL, Math.floor(level)))
}

const HERO_BASIC_CARD: Readonly<Record<string, BasicCardId>> = Object.freeze({
  warrior: "cleave",
  archer: "multishot",
  mage: "chain_lightning",
})

/**
 * The card a hero offers: its own, when it holds its class weapon. Fists (`"none"`), an unknown
 * hero or another hero's weapon give null.
 */
export const basicCardFor = (heroId: string, weaponType: WeaponType): BasicCardId | null => {
  if (WEAPON_TYPE_HERO[weaponType] !== heroId) return null
  return HERO_BASIC_CARD[heroId] ?? null
}

/**
 * The run's card. A resumed run's saved weapon wins over the start loadout's, because the level-up
 * director is built before the saved weapon is put back; without either the hero has no weapon.
 */
export const runBasicCardKey = (
  heroId: string,
  resumeWeaponType: WeaponType | null,
  startWeaponType: WeaponType | null
): BasicCardId | null => basicCardFor(heroId, resumeWeaponType ?? startWeaponType ?? "none")
