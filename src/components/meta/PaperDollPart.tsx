import { defineComponent, h, ref, watch } from "vue"
import { css } from "@emotion/css"
import type { Rarity } from "@/types/item"
import {
  GLOW_FIRST_LEVEL,
  getGlowStep,
  getHeroItemGlowStyle,
  rarityPalette,
  transition,
} from "@/styles/tokens"
import { ITEM_ICONS } from "@/components/icons/items"
import { ITEM_IMAGES } from "@/assets/items"

// ─── Types ────────────────────────────────────────────────────────────────────

export type PartType = "body" | "armor" | "weapon"

// ─── Anchor map ───────────────────────────────────────────────────────────────
//
// All values are percentages relative to the HeroComposite container.
// Body SVG: viewBox="0 0 100 200", preserveAspectRatio="xMidYMax meet".
//   At a typical mobile composite ~163 px wide × ~230 px tall,
//   scale ≈ 1.15 (height-constrained), x_offset ≈ (163 - 115) / 2 ≈ 24 px.
//   Left-arm terminus (x≈9, y≈91 in SVG units):
//     composite_x = 24 + 9 * 1.15 ≈ 34 px → ~21 %
//     composite_y = 91 * 1.15 ≈ 105 px → ~46 %
//   Weapon crossguard sits at 67.7 % of weapon SVG height (y=88/130).
//   So weapon top ≈ 46 % − 0.677 × 50 % ≈ 12 %.  Left: center on 21 % → 21 % − 16 % = 5 %.
//   transformOrigin "50% 67%" pins the rotation axis to the crossguard.
//
// When real sprites arrive, adjust top/left/width/height to align pivots.

interface PartAnchor {
  readonly top: string
  readonly left: string
  readonly width: string
  readonly height: string
  readonly zIndex: number
  readonly transform?: string
  readonly transformOrigin?: string
}

const PART_ANCHORS: Record<PartType, PartAnchor> = {
  body: {
    top: "0",
    left: "0",
    width: "100%",
    height: "100%",
    zIndex: 1,
  },
  armor: {
    top: "18%",
    left: "14%",
    width: "72%",
    height: "33%",
    zIndex: 2,
  },
  weapon: {
    top: "12%",
    left: "5%",
    width: "32%",
    height: "50%",
    zIndex: 3,
    transform: "rotate(-15deg)",
    transformOrigin: "50% 67%",
  },
}

// ─── Ghost fallback color (no item equipped) ──────────────────────────────────

const GHOST_COLOR = "rgba(140, 115, 80, 0.6)"

// ─── SVG shape components (procedural fallbacks) ─────────────────────────────
//
// All paths use fill="currentColor" so the parent's CSS `color` property drives
// the hue — enabling smooth color transitions when rarity changes.

const BodySvg = () => (
  <svg
    viewBox="0 0 100 200"
    width="100%"
    height="100%"
    preserveAspectRatio="xMidYMax meet"
    aria-hidden="true"
  >
    {/* Head */}
    <ellipse cx="50" cy="20" rx="12" ry="13" fill="currentColor" opacity="0.9" />
    {/* Neck */}
    <rect x="44" y="32" width="12" height="8" rx="2" fill="currentColor" opacity="0.8" />
    {/* Torso */}
    <path
      d="M26 40 Q35 37 50 37 Q65 37 74 40 L79 97 Q50 102 21 97 Z"
      fill="currentColor"
      opacity="0.85"
    />
    {/* Left arm */}
    <path d="M26 43 L9 56 L7 91 L18 91 L20 59 L31 48 Z" fill="currentColor" opacity="0.72" />
    {/* Right arm */}
    <path d="M74 43 L91 56 L93 91 L82 91 L80 59 L69 48 Z" fill="currentColor" opacity="0.72" />
    {/* Belt */}
    <rect x="22" y="89" width="56" height="8" rx="2" fill="currentColor" opacity="0.5" />
    {/* Left leg */}
    <path d="M29 97 L23 170 L37 170 L42 107 Z" fill="currentColor" opacity="0.72" />
    {/* Right leg */}
    <path d="M71 97 L77 170 L63 170 L58 107 Z" fill="currentColor" opacity="0.72" />
  </svg>
)

const ArmorSvg = () => (
  <svg
    viewBox="0 0 100 90"
    width="100%"
    height="100%"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
  >
    {/* Main chest plate */}
    <path d="M18 10 L82 10 L87 74 L50 87 L13 74 Z" fill="currentColor" opacity="0.92" />
    {/* Left pauldron */}
    <path d="M18 10 L2 6 L0 32 L18 37 Z" fill="currentColor" opacity="0.86" />
    {/* Right pauldron */}
    <path d="M82 10 L98 6 L100 32 L82 37 Z" fill="currentColor" opacity="0.86" />
    {/* Collar trim */}
    <path
      d="M18 10 Q50 4 82 10"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      opacity="0.55"
    />
    {/* Center ridge */}
    <line x1="50" y1="12" x2="50" y2="80" stroke="currentColor" stroke-width="2" opacity="0.3" />
    {/* Abs plate lines */}
    <path
      d="M28 50 Q50 57 72 50"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      opacity="0.4"
    />
    <path
      d="M25 64 Q50 71 75 64"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      opacity="0.3"
    />
  </svg>
)

const WeaponSvg = () => (
  <svg
    viewBox="0 0 50 130"
    width="100%"
    height="100%"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
  >
    {/* Blade */}
    <path d="M25 5 L32 88 L25 102 L18 88 Z" fill="currentColor" opacity="0.92" />
    {/* Blade edge highlight */}
    <path
      d="M25 5 L18 88"
      fill="none"
      stroke="currentColor"
      stroke-width="1"
      stroke-linecap="round"
      opacity="0.42"
    />
    {/* Crossguard */}
    <rect x="5" y="88" width="40" height="8" rx="3" fill="currentColor" opacity="0.95" />
    {/* Grip */}
    <rect x="21" y="96" width="8" height="24" rx="4" fill="currentColor" opacity="0.82" />
    {/* Grip wraps */}
    <line x1="21" y1="105" x2="29" y2="105" stroke="currentColor" stroke-width="1" opacity="0.38" />
    <line x1="21" y1="113" x2="29" y2="113" stroke="currentColor" stroke-width="1" opacity="0.38" />
    {/* Pommel */}
    <ellipse cx="25" cy="125" rx="6" ry="5" fill="currentColor" opacity="0.9" />
  </svg>
)

// ─── Component ────────────────────────────────────────────────────────────────

export const PaperDollPart = defineComponent({
  name: "PaperDollPart",
  props: {
    partType: { type: String as unknown as () => PartType, required: true },
    rarity: { type: String as unknown as () => Rarity | undefined, default: undefined },
    /** item.baseId — used to construct the image asset path. */
    itemId: { type: String, default: undefined },
    /** Drives the body silhouette color; ignored for armor/weapon. */
    heroAccent: { type: String, default: undefined },
    /** Item level; weapon and armor from +6 get an outline glow (feature 010, R12). */
    level: { type: Number, default: undefined },
  },
  setup(props) {
    const imgError = ref(false)
    const imgLoaded = ref(false)

    watch(
      () => props.itemId,
      () => {
        imgError.value = false
        imgLoaded.value = false
      }
    )

    const handleImgLoad = () => {
      imgLoaded.value = true
    }
    const handleImgError = () => {
      imgError.value = true
    }

    return () => {
      const { partType, rarity, itemId, heroAccent, level } = props

      const isBody = partType === "body"
      const hasItem = isBody || rarity !== undefined

      const color = isBody
        ? (heroAccent ?? "#d4842a")
        : rarity
          ? rarityPalette[rarity].fg
          : GHOST_COLOR

      // Non-body parts load from src/assets/items via Vite import.
      // Body is always the procedural silhouette.
      const imgSrc = !isBody && itemId != null ? (ITEM_IMAGES[itemId] ?? null) : null

      const showImg = imgSrc !== null && !imgError.value

      // What the part draws: the PNG, the item's icon component, or the SVG fallback.
      const renderArt = (withImgHandlers: boolean) =>
        showImg ? (
          <img
            src={imgSrc}
            class={partImgStyle(imgLoaded.value)}
            alt=""
            onLoad={withImgHandlers ? handleImgLoad : undefined}
            onError={withImgHandlers ? handleImgError : undefined}
          />
        ) : (
          <>
            {partType === "body" && <BodySvg />}
            {partType !== "body" &&
              (itemId != null && ITEM_ICONS[itemId] ? (
                h(ITEM_ICONS[itemId])
              ) : partType === "armor" ? (
                <ArmorSvg />
              ) : (
                <WeaponSvg />
              ))}
          </>
        )

      // Outline glow: weapon and armor only, from +6, and only with an item equipped.
      const glowStep =
        !isBody && hasItem && level !== undefined && level >= GLOW_FIRST_LEVEL
          ? getGlowStep(level)
          : null

      return (
        <div
          class={partContainerStyle(partType, color, !hasItem)}
          data-part-type={partType}
          data-glow-step={glowStep ? glowStep.level : undefined}
        >
          {glowStep ? (
            <div
              class={[glowCopyStyle, getHeroItemGlowStyle(glowStep.level)]}
              data-testid="hero-item-glow"
              aria-hidden="true"
            >
              {renderArt(false)}
            </div>
          ) : null}
          <div class={plainContentStyle} data-testid="part-plain">
            {renderArt(true)}
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const partContainerStyle = (type: PartType, color: string, isGhost: boolean) => {
  const anchor = PART_ANCHORS[type]
  return css({
    position: "absolute",
    top: anchor.top,
    left: anchor.left,
    width: anchor.width,
    height: anchor.height,
    zIndex: anchor.zIndex,
    transform: anchor.transform,
    transformOrigin: anchor.transformOrigin,
    color: color,
    opacity: isGhost ? 0.14 : 1,
    // Smooth rarity colour swap and equip/unequip fade — transform intentionally excluded
    transition: "color 300ms ease-out, opacity 300ms ease-out",
    pointerEvents: "none",
  })
}

const partImgStyle = (loaded: boolean) =>
  css({
    width: "100%",
    height: "100%",
    maxWidth: "100%",
    objectFit: "contain",
    display: "block",
    opacity: loaded ? 1 : 0,
    transition: `opacity ${transition.base}`,
  })

// The plain content sits above the glow copy (a positioned element paints over its siblings).
const plainContentStyle = css({
  position: "relative",
  width: "100%",
  height: "100%",
})

// The glow copy fills the part; the step's class adds the drop-shadow outline and the pulse.
const glowCopyStyle = css({
  position: "absolute",
  inset: 0,
})
