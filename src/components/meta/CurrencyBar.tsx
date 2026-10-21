import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { colors, fontSize, radius, rarityPalette, spacing } from "@/styles/tokens"
import { useGameState } from "@/composables/useGameState"

export const CurrencyBar = defineComponent({
  name: "CurrencyBar",
  setup() {
    const { state } = useGameState()
    return () => (
      <div class={rootStyle}>
        <div class={pillStyle(colors.gold)}>
          <span class={iconStyle}>G</span>
          <span class={valueStyle}>{formatNumber(state.gold)}</span>
        </div>
        <div class={pillStyle(colors.diamond)}>
          <span class={iconStyle}>D</span>
          <span class={valueStyle}>{formatNumber(state.diamonds)}</span>
        </div>
        <div class={pillStyle(rarityPalette.epic.fg)} data-testid="currency-rare-scrolls">
          <span class={iconStyle}>📜</span>
          <span class={valueStyle}>{formatNumber(state.rareScrolls)}</span>
        </div>
      </div>
    )
  },
})

const formatNumber = (n: number): string => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`
  return n.toLocaleString()
}

const rootStyle = css({
  minHeight: "3.125rem",
  display: "flex",
  gap: spacing.sm,
  padding: spacing.sm,
})

const pillStyle = (accentColor: string) =>
  css({
    display: "inline-flex",
    alignItems: "center",
    gap: spacing.sm,
    padding: `${spacing.xs} ${spacing.md}`,
    background: colors.bgPanel,
    border: `0.125rem solid ${colors.border}`,
    borderRadius: radius.pill,
    color: colors.text,
    fontSize: fontSize.sm,
    fontWeight: 600,
    backdropFilter: "blur(0.375rem)",
    boxShadow: `inset 0 0 0 0.125rem ${accentColor}22`,
  })

const iconStyle = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "1.375rem",
  height: "1.375rem",
  borderRadius: radius.pill,
  background: "rgba(255, 255, 255, 0.06)",
  fontSize: fontSize.xs,
  fontWeight: 700,
  letterSpacing: "0.05em",
})

const valueStyle = css({
  fontVariantNumeric: "tabular-nums",
})
