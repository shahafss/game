import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"

export const ShopView = defineComponent({
  name: "ShopView",
  setup() {
    const game = useGameState()

    return () => (
      <div class={containerStyle}>
        <div class={headerStyle}>
          <h1 class={titleStyle}>Shop</h1>
        </div>

        <div class={currencyRowStyle}>
          <div class={currencyChipStyle}>
            <span>⚙</span>
            <span class={currencyValueStyle}>{game.state.gold}</span>
            <span class={currencyLabelStyle}>Gold</span>
          </div>
          <div class={currencyChipStyle}>
            <span>◆</span>
            <span class={currencyValueStyle}>{game.state.diamonds}</span>
            <span class={currencyLabelStyle}>Diamonds</span>
          </div>
        </div>

        <div class={comingSoonStyle}>
          <span class={comingSoonIconStyle}>🛒</span>
          <h2 class={comingSoonTitleStyle}>Coming in M11</h2>
          <p class={comingSoonDescStyle}>
            Buy items, open chests, and find rare treasures with your hard-earned Gold and Diamonds.
          </p>
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  padding: `${spacing.lg} ${spacing.lg} calc(env(safe-area-inset-bottom, 0) + 5.625rem)`,
  overflowY: "auto",
  height: "100%",
  boxSizing: "border-box",
})

const headerStyle = css({
  paddingTop: spacing.xl,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: "0 0.125rem 0.75rem rgba(212,165,72,0.3)",
})

const currencyRowStyle = css({
  display: "flex",
  gap: spacing.md,
})

const currencyChipStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xs,
  padding: `${spacing.sm} ${spacing.lg}`,
  background: `rgba(20,16,10,0.7)`,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.pill,
  fontSize: fontSize.md,
})

const currencyValueStyle = css({
  fontWeight: 900,
  color: colors.text,
})

const currencyLabelStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
})

const comingSoonStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: spacing.lg,
  flex: 1,
  padding: spacing.xxxl,
  background: `rgba(20,16,10,0.4)`,
  border: `0.0625rem dashed ${colors.border}`,
  borderRadius: radius.xl,
  textAlign: "center",
})

const comingSoonIconStyle = css({
  fontSize: "3rem",
  opacity: 0.5,
})

const comingSoonTitleStyle = css({
  margin: 0,
  fontSize: fontSize.lg,
  fontWeight: 700,
  color: colors.textMuted,
})

const comingSoonDescStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textDim,
  lineHeight: 1.6,
  maxWidth: "18.75rem",
})
