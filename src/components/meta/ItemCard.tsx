import { defineComponent, computed, type PropType } from "vue"
import { css, cx } from "@emotion/css"
import type { Item } from "@/types/item"
import { MAX_ITEM_LEVEL } from "@/types/item"
import {
  colors,
  fontSize,
  getGlowStep,
  getGlowStyle,
  radius,
  rarityPalette,
  spacing,
  transition,
} from "@/styles/tokens"
import { RARITY_CONFIG } from "@/data/rarity.config"
import { getItemBase } from "@/data/items.catalog"
import { formatSignedPercent } from "@/data/statFormat"
import { LEVEL_SCALE_PER_LEVEL, scaleItemStats } from "@/composables/useCharacterStats"
import { getGearThemeLine } from "@/components/meta/gearThemeLine"
import { ItemOptionGroups } from "@/components/meta/ItemOptionsList"

/**
 * ItemCard
 *
 * Layout decisions:
 *  - Outer wrapper is a <div role="button"> (NOT a <button>) so we can nest a
 *    real <button> inside for the equip action without producing invalid HTML
 *    (which previously caused the inner element to be invisible / inert).
 *  - Stats are sourced from `scaleItemStats(item)` so what you see on the card
 *    is the same number that flows into useCharacterStats / the in-run HUD.
 *  - The Equip button is a full-width footer band — impossible to miss.
 */
export const ItemCard = defineComponent({
  name: "ItemCard",
  props: {
    item: {
      type: Object as PropType<Item>,
      required: true,
    },
    selected: {
      type: Boolean,
      default: false,
    },
    compact: {
      type: Boolean,
      default: false,
    },
    equipped: {
      type: Boolean,
      default: false,
    },
    showEquipAction: {
      type: Boolean,
      default: false,
    },
    /** Keeps the upgrade glow but stops its pulse (the anvil shows the item at rest). */
    staticGlow: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    select: (_item: Item) => true,
    equipToggle: (_item: Item) => true,
  },
  setup(props, { emit }) {
    const base = computed(() => getItemBase(props.item.baseId))
    const palette = computed(() => rarityPalette[props.item.rarity])
    const themeLine = computed(() => getGearThemeLine(props.item.baseId))

    // Stats shown on the card MUST be the same numbers fed to in-run stats.
    // computed(scaleItemStats) re-runs reactively as item.level changes, so
    // upgrading a piece visibly bumps the values right here.
    const scaled = computed(() => scaleItemStats(props.item))
    const statsList = computed(() =>
      Object.entries(scaled.value)
        .filter(([, value]) => typeof value === "number" && value !== 0)
        .map(([key, value]) => {
          const statKey = key as keyof Item["baseStats"]
          return {
            key,
            current: value as number,
            base: (props.item.baseStats[statKey] ?? 0) as number,
          }
        })
    )

    const multiplier = computed(() => 1 + props.item.level * LEVEL_SCALE_PER_LEVEL)

    const handleSelect = (): void => {
      emit("select", props.item)
    }

    const handleSelectKey = (event: KeyboardEvent): void => {
      if (event.key !== "Enter" && event.key !== " ") return
      event.preventDefault()
      emit("select", props.item)
    }

    const handleEquipClick = (event: MouseEvent): void => {
      event.stopPropagation()
      emit("equipToggle", props.item)
    }

    return () => (
      <div
        role="button"
        tabindex={0}
        class={cx(
          cardStyle(palette.value.fg, palette.value.bg, palette.value.glow),
          props.selected ? selectedStyle(palette.value.fg) : undefined,
          props.compact ? compactStyle : undefined,
          getGlowStyle(props.item.level),
          props.staticGlow ? staticGlowStyle : undefined
        )}
        data-glow-step={getGlowStep(props.item.level)?.level}
        onClick={handleSelect}
        onKeydown={handleSelectKey}
      >
        <header class={headerStyle}>
          <span class={rarityTagStyle(palette.value.fg, palette.value.bg)}>
            {RARITY_CONFIG[props.item.rarity].label}
          </span>
          <div class={headerRightStyle}>
            {props.equipped && <span class={equippedBadgeStyle}>EQUIPPED</span>}
            <span class={levelStyle(props.item.level)}>+{props.item.level}</span>
          </div>
        </header>

        <div class={titleStyle}>{base.value?.displayName ?? props.item.baseId}</div>

        {themeLine.value && (
          <div class={themeLineStyle} data-testid="item-theme">
            {themeLine.value}
          </div>
        )}

        <div class={metaRowStyle}>
          <span class={slotStyle}>{props.item.slot}</span>
          {props.item.level > 0 && (
            <span class={multiplierStyle}>×{multiplier.value.toFixed(1)}</span>
          )}
        </div>

        {!props.compact && (
          <ul class={statsStyle}>
            {statsList.value.map((stat) => (
              <li key={stat.key} class={statRowStyle}>
                <span class={statKeyStyle}>{formatStatKey(stat.key)}</span>
                <span class={statValueStyle}>
                  {formatStatValue(stat.key, stat.current)}
                  {props.item.level > 0 && stat.base !== stat.current && (
                    <span class={baselineStyle}>
                      {" "}
                      (base {formatStatValue(stat.key, stat.base)})
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        {!props.compact && (
          <ItemOptionGroups dropOptions={props.item.dropOptions} options={props.item.options} />
        )}

        <footer class={footerStyle}>
          <span class={investedStyle}>
            Invested: <strong>{props.item.investedDiamonds}</strong>
          </span>
          {props.item.level >= MAX_ITEM_LEVEL && <span class={maxBadgeStyle}>MAX</span>}
        </footer>

        {props.showEquipAction && (
          <button
            type="button"
            class={cx(equipButtonStyle, props.equipped ? equipButtonActiveStyle : undefined)}
            onClick={handleEquipClick}
          >
            {props.equipped ? "✓ Equipped — Tap to Unequip" : "Equip"}
          </button>
        )}
      </div>
    )
  },
})

const formatStatKey = (key: string): string =>
  key
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim()

const formatStatValue = (key: string, value: number): string => {
  const isPercent = key === "critChance" || key === "critDmg" || key === "attackSpeed"
  if (isPercent) return formatSignedPercent(value)
  const rounded = Math.round(value * 100) / 100
  return rounded >= 0 ? `+${rounded}` : `${rounded}`
}

const cardStyle = (fg: string, bg: string, glow: string) =>
  css({
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: spacing.xs,
    padding: spacing.md,
    background: `linear-gradient(180deg, ${bg}, rgba(0,0,0,0.35))`,
    border: `0.125rem solid ${fg}55`,
    borderRadius: radius.lg,
    color: colors.text,
    textAlign: "left",
    minHeight: "7.5rem",
    cursor: "pointer",
    overflow: "visible",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}, border-color ${transition.fast}`,
    boxShadow: `0 0 0 0 ${glow}`,
    "&:hover": {
      transform: "translateY(-0.125rem)",
      boxShadow: `0 0.625rem 1.5rem -0.875rem ${glow}`,
      borderColor: `${fg}aa`,
    },
    "&:focus-visible": {
      outline: `0.125rem solid ${fg}`,
      outlineOffset: "0.125rem",
    },
  })

const selectedStyle = (fg: string) =>
  css({
    borderColor: fg,
    boxShadow: `0 0 0 0.125rem ${fg}, 0 0.75rem 2rem -0.75rem ${fg}88`,
    transform: "translateY(-0.125rem)",
  })

// The glow's pulse lives on its `::after` overlay; holding it at full strength keeps the glow.
const staticGlowStyle = css({
  "&::after": {
    animation: "none !important",
    opacity: "1 !important",
  },
})

const compactStyle = css({
  minHeight: "4.5rem",
})

const headerStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
})

const headerRightStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xs,
})

const equippedBadgeStyle = css({
  padding: "0.125rem 0.375rem",
  fontSize: "0.625rem",
  fontWeight: 700,
  letterSpacing: "0.14em",
  color: colors.stoneDark,
  background: `linear-gradient(135deg, ${colors.gold}, #a97728)`,
  borderRadius: "0.185rem",
  boxShadow: "0 0.125rem 0.185rem rgba(0,0,0,0.4)",
})

const rarityTagStyle = (fg: string, bg: string) =>
  css({
    padding: `${spacing.xxs} ${spacing.sm}`,
    borderRadius: radius.pill,
    fontSize: fontSize.xs,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    background: bg,
    color: fg,
  })

const levelStyle = (level: number) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    color: level >= MAX_ITEM_LEVEL ? colors.gold : colors.text,
  })

const titleStyle = css({
  fontSize: fontSize.md,
  fontWeight: 600,
})

const metaRowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: spacing.sm,
})

const slotStyle = css({
  fontSize: fontSize.xs,
  textTransform: "uppercase",
  letterSpacing: "0.12em",
  color: colors.textMuted,
})

const themeLineStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
})

const multiplierStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.gold,
  fontVariantNumeric: "tabular-nums",
})

const statsStyle = css({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
  marginTop: spacing.xs,
})

const statRowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  fontSize: fontSize.xs,
  color: colors.textMuted,
})

const statKeyStyle = css({
  color: colors.textDim,
})

const statValueStyle = css({
  color: colors.success,
  fontWeight: 600,
  textAlign: "right",
})

const baselineStyle = css({
  color: colors.textDim,
  fontWeight: 400,
})

const footerStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  marginTop: "auto",
  paddingTop: spacing.xs,
  borderTop: `0.125rem dashed ${colors.border}`,
  fontSize: fontSize.xs,
  color: colors.textMuted,
})

const investedStyle = css({
  display: "inline-flex",
  gap: spacing.xs,
  "& strong": { color: colors.diamond, fontWeight: 700 },
})

const maxBadgeStyle = css({
  padding: `0 ${spacing.sm}`,
  borderRadius: radius.pill,
  background: `${colors.gold}22`,
  color: colors.gold,
  fontWeight: 700,
  letterSpacing: "0.1em",
})

const equipButtonStyle = css({
  display: "block",
  width: "100%",
  marginTop: spacing.sm,
  padding: `${spacing.sm} ${spacing.md}`,
  fontSize: fontSize.sm,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: colors.gold,
  background: "rgba(0,0,0,0.5)",
  border: `0.125rem solid ${colors.gold}`,
  borderRadius: radius.md,
  cursor: "pointer",
  position: "relative",
  zIndex: 2,
  transition: `background ${transition.fast}, color ${transition.fast}, transform ${transition.fast}`,
  "&:hover": {
    background: colors.accentSoft,
  },
  "&:active": {
    transform: "scale(0.98)",
  },
})

const equipButtonActiveStyle = css({
  color: colors.stoneDark,
  background: `linear-gradient(135deg, ${colors.gold}, #a97728)`,
  borderColor: colors.gold,
  "&:hover": {
    filter: "brightness(0.95)",
    background: `linear-gradient(135deg, ${colors.gold}, #a97728)`,
  },
})
