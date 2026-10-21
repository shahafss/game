import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { useCharacterStats } from "@/composables/useCharacterStats"
import { useGameState } from "@/composables/useGameState"
import { getHeroConfig } from "@/data/heroes.config"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"
import type { StatKey } from "@/types/character"
import { ItemOptionsList } from "@/components/meta/ItemOptionsList"

interface StatRow {
  key: StatKey
  label: string
  icon: string
  format: (v: number) => string
}

const STAT_ROWS: StatRow[] = [
  { key: "atk", label: "Attack", icon: "⚔", format: (v) => v.toFixed(0) },
  { key: "hp", label: "HP", icon: "❤", format: (v) => v.toFixed(0) },
  { key: "def", label: "Defense", icon: "🛡", format: (v) => String(Number(v.toFixed(1))) },
  { key: "moveSpeed", label: "Speed", icon: "💨", format: (v) => v.toFixed(0) },
  { key: "attackSpeed", label: "Atk Speed", icon: "⚡", format: (v) => `${v.toFixed(2)}x` },
  {
    key: "critChance",
    label: "Crit Chance",
    icon: "🎯",
    format: (v) => `${(v * 100).toFixed(0)}%`,
  },
  { key: "critDmg", label: "Crit Dmg", icon: "💥", format: (v) => `${v.toFixed(2)}x` },
  { key: "pickupRadius", label: "Pickup Radius", icon: "🧲", format: (v) => v.toFixed(0) },
]

const HERO_ACCENT: Record<string, string> = {
  warrior: "#d4842a",
  mage: "#a560ff",
  archer: "#4ec84e",
}

export const CharacterStatsPanel = defineComponent({
  name: "CharacterStatsPanel",
  setup() {
    const { stats, breakdown, effects } = useCharacterStats()
    const game = useGameState()

    return () => {
      const hero = getHeroConfig(game.shownHeroId.value)
      const heroName = hero?.name ?? "Character"
      const accentColor = HERO_ACCENT[game.shownHeroId.value] ?? colors.accent

      return (
        <div class={panelStyle}>
          <div class={titleRowStyle}>
            <h3 class={titleStyle}>Character Stats</h3>
            <span class={heroBadgeStyle(accentColor)}>{heroName}</span>
          </div>
          <div class={gridStyle}>
            {STAT_ROWS.map((row) => {
              const contrib = breakdown.value.find((b) => b.key === row.key)
              const total = stats.value[row.key]
              const fromGear = contrib ? contrib.fromGear : 0
              const fromLevel = contrib ? contrib.fromLevel : 0
              const fromTree = contrib ? contrib.fromPassiveTree : 0
              const fromOptions = contrib ? contrib.fromOptions : 0

              return (
                <div key={row.key} class={rowStyle}>
                  <span class={iconStyle}>{row.icon}</span>
                  <span class={labelStyle}>{row.label}</span>
                  <span class={valueStyle}>
                    <span data-testid={`stat-total-${row.key}`}>{row.format(total)}</span>
                    {fromGear !== 0 && (
                      <span class={bonusStyle(fromGear > 0, "gear")}>
                        {fromGear > 0 ? "+" : ""}
                        {row.format(fromGear)}
                      </span>
                    )}
                    {fromLevel !== 0 && (
                      <span
                        class={bonusStyle(fromLevel > 0, "level")}
                        data-testid={`stat-level-${row.key}`}
                      >
                        {fromLevel > 0 ? "+" : ""}
                        {row.format(fromLevel)} Lv
                      </span>
                    )}
                    {fromTree !== 0 && (
                      <span
                        class={bonusStyle(fromTree > 0, "tree")}
                        data-testid={`stat-tree-${row.key}`}
                      >
                        {fromTree > 0 ? "+" : ""}
                        {row.format(fromTree)}✦
                      </span>
                    )}
                    {fromOptions !== 0 && (
                      <span
                        class={bonusStyle(fromOptions > 0, "options")}
                        data-testid={`stat-options-${row.key}`}
                      >
                        {fromOptions > 0 ? "+" : ""}
                        {row.format(fromOptions)}✧
                      </span>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
          {effects.value.length > 0 && (
            <div class={effectsStyle}>
              <span class={effectsTitleStyle}>Gear effects</span>
              <ItemOptionsList options={effects.value} testId="hero-effects" />
            </div>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const panelStyle = css({
  background: `rgba(20, 16, 10, 0.7)`,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.lg,
  padding: spacing.lg,
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
})

const titleRowStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  borderBottom: `0.125rem solid ${colors.border}`,
  paddingBottom: spacing.sm,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
})

const heroBadgeStyle = (accentColor: string) =>
  css({
    fontSize: fontSize.xs,
    fontWeight: 700,
    color: accentColor,
    background: `${accentColor}18`,
    border: `0.125rem solid ${accentColor}44`,
    borderRadius: radius.pill,
    padding: `0.125rem ${spacing.sm}`,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
  })

const gridStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
})

const rowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  padding: `${spacing.xxs} 0`,
})

const iconStyle = css({
  fontSize: fontSize.sm,
  width: "1.25rem",
  flexShrink: 0,
  textAlign: "center",
})

const labelStyle = css({
  flex: 1,
  fontSize: fontSize.xs,
  color: colors.textMuted,
  fontWeight: 500,
})

const valueStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xxs,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.text,
})

const BONUS_COLORS: Record<"gear" | "level" | "tree" | "options", string> = {
  gear: "#6ea74a",
  options: "#7dd3fc",
  level: "#5aa9d6",
  tree: "#d4a548",
}

const bonusStyle = (positive: boolean, source: "gear" | "level" | "tree" | "options") =>
  css({
    fontSize: fontSize.xs,
    color: positive ? BONUS_COLORS[source] : colors.danger,
    fontWeight: 600,
  })

const effectsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  borderTop: `0.0625rem solid ${colors.border}`,
  paddingTop: spacing.sm,
})

const effectsTitleStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: colors.textMuted,
})
