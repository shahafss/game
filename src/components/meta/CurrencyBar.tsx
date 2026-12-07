import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { colors, fontSize, spacing } from "@/styles/tokens"
import { useGameState } from "@/composables/useGameState"
import { itemIconUrl } from "@/assets/items"
import { currencyArtKey } from "@/itemArt/art"
import { clearFallbackFlag, swapToFallbackOnce } from "@/components/meta/itemImage"

export const CurrencyBar = defineComponent({
  name: "CurrencyBar",
  setup() {
    const { state } = useGameState()
    return () => (
      <div class={rootStyle} data-testid="currency-bar">
        <div class={countStyle} data-testid="currency-gold">
          <img
            class={iconStyle}
            src={itemIconUrl(currencyArtKey("gold"))}
            alt="Gold"
            draggable={false}
            onError={swapToFallbackOnce}
            onLoad={clearFallbackFlag}
          />
          <span class={valueStyle}>{formatNumber(state.gold)}</span>
        </div>
        <div class={countStyle} data-testid="currency-diamonds">
          <img
            class={iconStyle}
            src={itemIconUrl(currencyArtKey("diamonds"))}
            alt="Diamonds"
            draggable={false}
            onError={swapToFallbackOnce}
            onLoad={clearFallbackFlag}
          />
          <span class={valueStyle}>{formatNumber(state.diamonds)}</span>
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

const countStyle = css({
  display: "inline-flex",
  alignItems: "center",
  gap: spacing.sm,
  color: colors.text,
  fontSize: fontSize.sm,
  fontWeight: 600,
})

const iconStyle = css({
  width: "1.375rem",
  height: "1.375rem",
  objectFit: "contain",
  flexShrink: 0,
})

const valueStyle = css({
  fontVariantNumeric: "tabular-nums",
})
