import { defineComponent, computed, type PropType } from "vue"
import { css, cx } from "@emotion/css"
import type { Item } from "@/types/item"
import { MAX_ITEM_LEVEL } from "@/types/item"
import {
  colors,
  fontSize,
  radius,
  rarityPalette,
  shadow,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"
import { RARITY_CONFIG } from "@/data/rarity.config"
import { getItemBase } from "@/data/items.catalog"
import { formatPercent, formatSignedPercent } from "@/data/statFormat"
import { LEVEL_SCALE_PER_LEVEL, scaleItemStats } from "@/composables/useCharacterStats"
import { getGearThemeLine } from "@/components/meta/gearThemeLine"
import { ItemOptionGroups } from "@/components/meta/ItemOptionsList"
import type { StatBlock } from "@/types/character"

export const TOOLTIP_WIDTH_PX = 240 // 15rem

export type TooltipLabel = "EQUIPPED" | "SELECTED"

const STAT_BETTER = "#6dbb40"
const STAT_WORSE = "#d94040"

export const ItemTooltip = defineComponent({
  name: "ItemTooltip",
  props: {
    item: { type: Object as PropType<Item>, required: true },
    left: { type: Number, required: true },
    top: { type: Number, required: true },
    equipped: { type: Boolean, default: false },
    showEquipAction: { type: Boolean, default: false },
    label: { type: String as PropType<TooltipLabel>, default: undefined },
    compareWith: { type: Object as PropType<Item>, default: undefined },
    /** Why the shown hero cannot equip the item; replaces the Equip button (feature 031). */
    equipBlockedText: { type: String, default: undefined },
  },
  emits: {
    equipToggle: (_item: Item) => true,
  },
  setup(props, { emit }) {
    const base = computed(() => getItemBase(props.item.baseId))
    const palette = computed(() => rarityPalette[props.item.rarity])
    const themeLine = computed(() => getGearThemeLine(props.item.baseId))
    const multiplier = computed(() => 1 + props.item.level * LEVEL_SCALE_PER_LEVEL)

    const compareScaled = computed(() =>
      props.compareWith ? scaleItemStats(props.compareWith) : null
    )

    const statsList = computed(() => {
      const scaled = scaleItemStats(props.item)
      return Object.entries(scaled)
        .filter(([, v]) => typeof v === "number" && v !== 0)
        .map(([key, v]) => {
          const current = v as number
          const compVal = compareScaled.value
            ? (compareScaled.value[key as keyof StatBlock] ?? undefined)
            : undefined

          const diff = typeof compVal === "number" ? current - compVal : null

          let sentiment: "better" | "worse" | "new" | "neutral" = "neutral"
          if (diff !== null) {
            if (diff > 0.001) sentiment = "better"
            else if (diff < -0.001) sentiment = "worse"
          } else if (props.compareWith && compVal === undefined) {
            sentiment = "new"
          }

          return { key, current, diff, sentiment }
        })
    })

    return () => {
      const pal = palette.value
      const isMax = props.item.level >= MAX_ITEM_LEVEL

      return (
        <div
          class={tooltipStyle(pal.fg)}
          style={{ left: `${props.left}px`, top: `${props.top}px` }}
        >
          {props.label && (
            <div class={labelBadgeStyle(props.label === "EQUIPPED")}>{props.label}</div>
          )}

          <div class={headerStyle}>
            <span class={rarityTagStyle(pal.fg, pal.bg)}>
              {RARITY_CONFIG[props.item.rarity].label}
            </span>
            <span class={levelStyle(isMax)}>+{props.item.level}</span>
          </div>

          <div class={nameStyle}>{base.value?.displayName ?? props.item.baseId}</div>

          {themeLine.value && (
            <div class={themeLineStyle} data-testid="item-theme">
              {themeLine.value}
            </div>
          )}

          <div class={metaRowStyle}>
            <span class={slotLabelStyle}>{props.item.slot}</span>
            {props.item.level > 0 && (
              <span class={multiplierStyle}>×{multiplier.value.toFixed(1)}</span>
            )}
          </div>

          <div class={dividerStyle} />

          <ul class={statsListStyle}>
            {statsList.value.map((stat) => (
              <li key={stat.key} class={statRowStyle}>
                <span class={statKeyStyle}>{formatStatKey(stat.key)}</span>
                <span class={statValStyle(stat.sentiment)}>
                  {formatStatValue(stat.key, stat.current)}
                  {stat.diff !== null && Math.abs(stat.diff) > 0.001 && (
                    <span class={deltaStyle(stat.sentiment)}>
                      {" "}
                      {stat.sentiment === "better" ? "▲" : "▼"}
                      {formatDeltaAbs(stat.key, Math.abs(stat.diff))}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>

          {(props.item.options?.length ?? 0) + (props.item.dropOptions?.length ?? 0) > 0 && (
            <div class={dividerStyle} />
          )}
          <ItemOptionGroups dropOptions={props.item.dropOptions} options={props.item.options} />

          <div class={dividerStyle} />

          <div class={footerRowStyle}>
            <span class={diamondRowStyle}>
              <span class={diamondIconStyle}>◆</span>
              {props.item.investedDiamonds} invested
            </span>
            {isMax && <span class={maxBadgeStyle}>MAX</span>}
          </div>

          {props.showEquipAction && props.equipBlockedText && (
            <div class={classLockStyle} data-testid="item-class-lock">
              {props.equipBlockedText}
            </div>
          )}

          {props.showEquipAction && !props.equipBlockedText && (
            <button
              type="button"
              class={cx(equipBtnStyle, props.equipped ? equipBtnActiveStyle : undefined)}
              onClick={() => emit("equipToggle", props.item)}
            >
              {props.equipped ? "✓ Unequip" : "Equip"}
            </button>
          )}
        </div>
      )
    }
  },
})

// ─── Helpers ─────────────────────────────────────────────────────────────────

const formatStatKey = (key: string): string =>
  key
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim()

const formatStatValue = (key: string, value: number): string => {
  const isPct = key === "critChance" || key === "critDmg" || key === "attackSpeed"
  if (isPct) return formatSignedPercent(value)
  const rounded = Math.round(value * 100) / 100
  return rounded >= 0 ? `+${rounded}` : `${rounded}`
}

const formatDeltaAbs = (key: string, abs: number): string => {
  const isPct = key === "critChance" || key === "critDmg" || key === "attackSpeed"
  if (isPct) return formatPercent(abs)
  return `${Math.round(abs * 100) / 100}`
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const tooltipStyle = (fg: string) =>
  css({
    position: "fixed",
    width: `${TOOLTIP_WIDTH_PX}px`,
    maxHeight: "82vh",
    overflowY: "auto",
    zIndex: zIndex.modal + 1,
    display: "flex",
    flexDirection: "column",
    gap: spacing.xs,
    padding: spacing.md,
    background: colors.bgElevated,
    border: `0.125rem solid ${fg}99`,
    borderRadius: radius.lg,
    boxShadow: shadow.floating,
    pointerEvents: "auto",
  })

const labelBadgeStyle = (isEquipped: boolean) =>
  css({
    display: "inline-block",
    padding: `${spacing.xxs} ${spacing.sm}`,
    borderRadius: radius.sm,
    fontSize: "0.6rem",
    fontWeight: 900,
    letterSpacing: "0.16em",
    textTransform: "uppercase",
    color: isEquipped ? colors.stoneDark : colors.parchment,
    background: isEquipped
      ? `linear-gradient(135deg, ${colors.gold}, #a97728)`
      : `rgba(91, 146, 196, 0.9)`,
  })

const headerStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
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

const levelStyle = (isMax: boolean) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    color: isMax ? colors.gold : colors.text,
  })

const nameStyle = css({
  fontSize: fontSize.md,
  fontWeight: 700,
  color: colors.parchment,
  lineHeight: 1.2,
})

const metaRowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
})

const slotLabelStyle = css({
  fontSize: fontSize.xs,
  textTransform: "uppercase",
  letterSpacing: "0.1em",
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

const dividerStyle = css({
  height: "0.0625rem",
  background: "rgba(166,122,66,0.25)",
  margin: `${spacing.xxs} 0`,
})

const statsListStyle = css({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
})

const statRowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "baseline",
  fontSize: fontSize.xs,
})

const statKeyStyle = css({
  color: colors.textDim,
})

const statValStyle = (sentiment: "better" | "worse" | "new" | "neutral") =>
  css({
    fontWeight: 600,
    textAlign: "right",
    color:
      sentiment === "better" || sentiment === "new"
        ? STAT_BETTER
        : sentiment === "worse"
          ? STAT_WORSE
          : colors.success,
  })

const deltaStyle = (sentiment: "better" | "worse" | "new" | "neutral") =>
  css({
    fontSize: "0.625rem",
    fontWeight: 700,
    color:
      sentiment === "better" || sentiment === "new"
        ? STAT_BETTER
        : sentiment === "worse"
          ? STAT_WORSE
          : colors.textDim,
  })

const footerRowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  fontSize: fontSize.xs,
  color: colors.textMuted,
})

const diamondRowStyle = css({
  display: "inline-flex",
  alignItems: "center",
  gap: spacing.xxs,
})

const diamondIconStyle = css({
  color: colors.diamond,
  fontSize: "0.625rem",
})

const maxBadgeStyle = css({
  padding: `0 ${spacing.sm}`,
  borderRadius: radius.pill,
  background: `${colors.gold}22`,
  color: colors.gold,
  fontWeight: 700,
  fontSize: fontSize.xs,
  letterSpacing: "0.1em",
})

const classLockStyle = css({
  marginTop: spacing.xxs,
  padding: `${spacing.sm} ${spacing.md}`,
  fontSize: fontSize.xs,
  fontWeight: 700,
  textAlign: "center",
  color: STAT_WORSE,
})

const equipBtnStyle = css({
  display: "block",
  width: "100%",
  marginTop: spacing.xxs,
  padding: `${spacing.sm} ${spacing.md}`,
  fontSize: fontSize.xs,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: colors.gold,
  background: "rgba(0,0,0,0.3)",
  border: `0.125rem solid ${colors.gold}`,
  borderRadius: radius.md,
  cursor: "pointer",
  transition: `background ${transition.fast}, transform ${transition.fast}`,
  "&:hover": {
    background: "rgba(212,165,72,0.18)",
  },
  "&:active": {
    transform: "scale(0.98)",
  },
})

const equipBtnActiveStyle = css({
  color: colors.stoneDark,
  background: `linear-gradient(135deg, ${colors.gold}, #a97728)`,
  borderColor: colors.gold,
  "&:hover": {
    filter: "brightness(0.95)",
    background: `linear-gradient(135deg, ${colors.gold}, #a97728)`,
  },
})
