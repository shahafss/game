import { computed, defineComponent, h, ref, watch, type PropType } from "vue"
import { css, cx } from "@emotion/css"
import type { Item, EquipSlot } from "@/types/item"
import { MAX_ITEM_LEVEL } from "@/types/item"
import {
  colors,
  getGlowStep,
  getGlowStyle,
  radius,
  rarityPalette,
  spacing,
  transition,
} from "@/styles/tokens"
import { ITEM_ICONS } from "@/components/icons/items"
import { ITEM_IMAGES } from "@/assets/items"
import { getItemClassHero } from "@/data/items.catalog"
import { getHeroConfig } from "@/data/heroes.config"

export const SlotIcon = ({ slotType }: { slotType: EquipSlot }) => {
  const attrs = {
    "data-slot-icon": slotType,
    width: "22",
    height: "22",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.5",
    "stroke-linecap": "round" as const,
    "stroke-linejoin": "round" as const,
  }
  switch (slotType) {
    case "weapon":
      return (
        <svg {...attrs}>
          <line x1="4" y1="20" x2="20" y2="4" />
          <line x1="14" y1="10" x2="10" y2="14" />
          <circle cx="5" cy="19" r="2" fill="currentColor" stroke="none" />
        </svg>
      )
    case "armor":
      return (
        <svg {...attrs}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      )
    case "helmet":
      return (
        <svg {...attrs}>
          <path d="M4 14a8 8 0 0 1 16 0v3H4z" />
          <line x1="4" y1="17" x2="20" y2="17" />
          <line x1="12" y1="6" x2="12" y2="12" />
        </svg>
      )
    case "gloves":
      return (
        <svg {...attrs}>
          <path d="M7 21v-6l-2-3V7a1.5 1.5 0 0 1 3 0v3V4.5a1.5 1.5 0 0 1 3 0V10V4a1.5 1.5 0 0 1 3 0v6V6a1.5 1.5 0 0 1 3 0v8l-2 3v4z" />
        </svg>
      )
    case "boots":
      return (
        <svg {...attrs}>
          <path d="M8 3h6v9l6 3a2 2 0 0 1 1 2v3H5V3z" />
          <line x1="8" y1="8" x2="14" y2="8" />
        </svg>
      )
    case "amulet":
      return (
        <svg {...attrs}>
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      )
    case "ring":
      return (
        <svg {...attrs}>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4" />
        </svg>
      )
  }
}

/** The hero name an item of the given base matches, or undefined for an item without a class. */
export const matchLabelFor = (baseId: string): string | undefined => {
  const heroId = getItemClassHero(baseId)
  if (!heroId) return undefined
  const heroName = getHeroConfig(heroId)?.name
  return heroName ? `Matches ${heroName}` : undefined
}

/** Corner badge of an item that belongs to the shown hero's class (feature 009). */
export const ClassMatchBadge = ({
  label,
  inline = false,
}: {
  /** Precomputed by the caller (in a `computed`), so the badge does no lookup per render. */
  label: string | undefined
  inline?: boolean
}) => {
  if (!label) return null
  return (
    <span
      data-testid="class-match"
      aria-label={label}
      title={label}
      class={inline ? classMatchInlineStyle : classMatchBadgeStyle}
    >
      ★
    </span>
  )
}

export const ItemTile = defineComponent({
  name: "ItemTile",
  props: {
    item: { type: Object as PropType<Item>, required: true },
    selected: { type: Boolean, default: false },
    equipped: { type: Boolean, default: false },
    equippedByOther: { type: Boolean, default: false },
    /** Granted by a run that is still going (FR-010a): greyed out, and a tap only explains why. */
    locked: { type: Boolean, default: false },
    /** The item belongs to the shown hero's class (feature 009): draws a small corner badge. */
    classMatch: { type: Boolean, default: false },
  },
  emits: {
    activate: (_item: Item, _rect: DOMRect) => true,
  },
  setup(props, { emit }) {
    const imgError = ref(false)
    const imgLoaded = ref(false)

    watch(
      () => props.item.baseId,
      () => {
        imgError.value = false
        imgLoaded.value = false
      }
    )

    const matchLabel = computed(() => matchLabelFor(props.item.baseId))

    const handleClick = (e: MouseEvent) => {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      emit("activate", props.item, rect)
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return
      e.preventDefault()
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      emit("activate", props.item, rect)
    }

    const handleImgLoad = () => {
      imgLoaded.value = true
    }
    const handleImgError = () => {
      imgError.value = true
    }

    return () => {
      const pal = rarityPalette[props.item.rarity]
      const isMax = props.item.level >= MAX_ITEM_LEVEL
      const imgSrc = ITEM_IMAGES[props.item.baseId]
      const glowActive = !props.equippedByOther && !props.locked
      const glowStep = glowActive ? getGlowStep(props.item.level)?.level : undefined
      const hasDrop = (props.item.dropOptions?.length ?? 0) > 0
      const optionCount = (props.item.options?.length ?? 0) + (props.item.dropOptions?.length ?? 0)

      return (
        <div
          role="button"
          tabindex={0}
          class={cx(
            tileStyle(pal.fg, pal.bg, pal.glow, props.equipped),
            props.selected ? tileSelectedStyle(pal.fg) : undefined,
            props.equippedByOther ? tileOtherStyle : undefined,
            props.locked ? tileLockedStyle : undefined,
            glowActive ? getGlowStyle(props.item.level) : undefined
          )}
          aria-disabled={props.locked ? "true" : undefined}
          data-locked={props.locked ? "true" : undefined}
          data-glow-step={glowStep}
          onClick={handleClick}
          onKeydown={handleKeyDown}
        >
          {props.equipped && <span class={equippedBadgeStyle}>✓</span>}
          {props.equippedByOther && <span class={otherBadgeStyle(pal.fg)}>In Use</span>}
          <span class={gradeBadgeStyle(isMax)}>+{props.item.level}</span>
          {props.classMatch && <ClassMatchBadge label={matchLabel.value} />}
          {optionCount > 0 && (
            <span
              class={optionPipStyle}
              data-testid="item-option-pip"
              data-option-count={optionCount}
              aria-label={`${optionCount} ${optionCount === 1 ? "option" : "options"}`}
            >
              {hasDrop && <span data-testid="tile-drop-options">◆</span>}✧{optionCount}
            </span>
          )}

          {props.equippedByOther && <div class={otherOverlayStyle} />}

          {imgSrc !== undefined && !imgError.value ? (
            <img
              src={imgSrc}
              class={cx(
                tileImgStyle(imgLoaded.value),
                props.equippedByOther ? imgGrayscaleStyle : undefined
              )}
              alt=""
              onLoad={handleImgLoad}
              onError={handleImgError}
            />
          ) : (
            <div
              class={cx(
                iconWrapStyle(pal.fg),
                props.equippedByOther ? iconGrayscaleStyle : undefined
              )}
            >
              {ITEM_ICONS[props.item.baseId] ? (
                h(ITEM_ICONS[props.item.baseId])
              ) : (
                <SlotIcon slotType={props.item.slot} />
              )}
            </div>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const EQUIPPED_RING = "#2DD4BF"

const tileStyle = (fg: string, bg: string, glow: string, equipped: boolean) =>
  css({
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    aspectRatio: "1 / 1",
    minWidth: "4.5rem",
    background: `linear-gradient(135deg, ${bg}, rgba(0,0,0,0.4))`,
    border: `0.125rem solid ${equipped ? EQUIPPED_RING : `${fg}55`}`,
    borderRadius: radius.md,
    cursor: "pointer",
    userSelect: "none",
    overflow: "visible",
    boxShadow: equipped
      ? `inset 0 0 0.75rem ${glow}33, 0 0 0.5rem rgba(45,212,191,0.25)`
      : `inset 0 0 0.75rem ${glow}33`,
    transition: `border-color ${transition.fast}, box-shadow ${transition.fast}, transform ${transition.fast}`,
    "&:hover": {
      borderColor: equipped ? EQUIPPED_RING : `${fg}99`,
      boxShadow: equipped
        ? `inset 0 0 0.75rem ${glow}44, 0 0 0.75rem rgba(45,212,191,0.4)`
        : `inset 0 0 0.75rem ${glow}44, 0 0.25rem 0.75rem ${glow}33`,
      transform: "translateY(-0.0625rem)",
    },
    "&:focus-visible": {
      outline: `0.125rem solid ${fg}`,
      outlineOffset: "0.125rem",
    },
  })

const tileSelectedStyle = (fg: string) =>
  css({
    borderColor: fg,
    boxShadow: `inset 0 0 0.75rem ${fg}44, 0 0 0 0.125rem ${fg}, 0 0.25rem 1rem ${fg}55`,
    transform: "translateY(-0.0625rem)",
  })

const tileImgStyle = (loaded: boolean) =>
  css({
    width: "85%",
    height: "85%",
    maxWidth: "100%",
    objectFit: "contain",
    filter: "drop-shadow(0 4px 4px rgba(0,0,0,0.5))",
    display: "block",
    opacity: loaded ? 1 : 0,
    transition: `opacity ${transition.base}`,
  })

const equippedBadgeStyle = css({
  position: "absolute",
  top: spacing.xxs,
  left: spacing.xxs,
  width: "1rem",
  height: "1rem",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: "0.65rem",
  fontWeight: 900,
  letterSpacing: "0",
  color: "#0f2622",
  background: `linear-gradient(135deg, ${EQUIPPED_RING}, #17a897)`,
  borderRadius: radius.sm,
  lineHeight: 1,
  zIndex: 2,
})

const gradeBadgeStyle = (isMax: boolean) =>
  css({
    position: "absolute",
    top: spacing.xxs,
    right: spacing.xxs,
    fontSize: "0.625rem",
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1,
    color: isMax ? colors.gold : colors.textMuted,
    zIndex: 1,
  })

const classMatchBadgeStyle = css({
  position: "absolute",
  bottom: spacing.xxs,
  right: spacing.xxs,
  fontSize: "0.625rem",
  lineHeight: 1,
  color: colors.gold,
  textShadow: "0 0 0.25rem rgba(0,0,0,0.8)",
  zIndex: 2,
  pointerEvents: "none",
})

// Small gem pip at the bottom left: the tile belongs to an enhanced item (feature 011).
const optionPipStyle = css({
  position: "absolute",
  bottom: spacing.xxs,
  left: spacing.xxs,
  fontSize: "0.5625rem",
  fontWeight: 800,
  lineHeight: 1,
  color: "#7dd3fc",
  textShadow: "0 0 0.25rem rgba(0,0,0,0.8)",
  zIndex: 2,
  pointerEvents: "none",
  transform: "translateZ(0)",
})

// In a list row the badge sits in the flow instead of the tile corner.
const classMatchInlineStyle = css({
  fontSize: "0.75rem",
  lineHeight: 1,
  color: colors.gold,
})

const iconWrapStyle = (fg: string) =>
  css({
    color: fg,
    opacity: 0.85,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  })

const tileOtherStyle = css({
  opacity: 0.72,
  cursor: "pointer",
})

const tileLockedStyle = css({
  opacity: 0.45,
  filter: "grayscale(1)",
  cursor: "not-allowed",
  // Touch devices have no hover; the tile must not lift on a tap either.
  "&:hover": {
    transform: "none",
  },
})

const otherOverlayStyle = css({
  position: "absolute",
  inset: 0,
  background: "rgba(0,0,0,0.35)",
  borderRadius: "inherit",
  pointerEvents: "none",
  zIndex: 1,
})

const imgGrayscaleStyle = css({
  filter: "grayscale(0.75) drop-shadow(0 4px 4px rgba(0,0,0,0.5))",
})

const iconGrayscaleStyle = css({
  filter: "grayscale(0.75)",
})

const otherBadgeStyle = (rarityFg: string) =>
  css({
    position: "absolute",
    bottom: spacing.xxs,
    left: "50%",
    transform: "translateX(-50%)",
    fontSize: "0.5rem",
    fontWeight: 900,
    letterSpacing: "0.04em",
    color: rarityFg,
    opacity: 0.7,
    background: "rgba(0,0,0,0.6)",
    borderRadius: radius.sm,
    padding: `0.0625rem ${spacing.xs}`,
    whiteSpace: "nowrap",
    zIndex: 2,
    pointerEvents: "none",
  })
