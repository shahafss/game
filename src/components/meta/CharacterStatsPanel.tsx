import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { useCharacterStats } from "@/composables/useCharacterStats"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"
import type { StatKey } from "@/types/character"

interface StatRow {
  key: StatKey
  label: string
  icon: string
  format: (v: number) => string
}

const STAT_ROWS: StatRow[] = [
  { key: "atk", label: "Attack", icon: "⚔", format: (v) => v.toFixed(0) },
  { key: "hp", label: "HP", icon: "❤", format: (v) => v.toFixed(0) },
  { key: "def", label: "Defense", icon: "🛡", format: (v) => v.toFixed(0) },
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

export const CharacterStatsPanel = defineComponent({
  name: "CharacterStatsPanel",
  setup() {
    const { stats, breakdown } = useCharacterStats()

    return () => (
      <div class={panelStyle}>
        <h3 class={titleStyle}>Character Stats</h3>
        <div class={gridStyle}>
          {STAT_ROWS.map((row) => {
            const contrib = breakdown.value.find((b) => b.key === row.key)
            const total = stats.value[row.key]
            const fromGear = contrib ? contrib.fromGear : 0
            const fromTree = contrib ? contrib.fromPassiveTree : 0

            return (
              <div key={row.key} class={rowStyle}>
                <span class={iconStyle}>{row.icon}</span>
                <span class={labelStyle}>{row.label}</span>
                <span class={valueStyle}>
                  {row.format(total)}
                  {fromGear !== 0 && (
                    <span class={bonusStyle(fromGear > 0, "gear")}>
                      {fromGear > 0 ? "+" : ""}
                      {row.format(fromGear)}
                    </span>
                  )}
                  {fromTree !== 0 && (
                    <span class={bonusStyle(fromTree > 0, "tree")}>
                      {fromTree > 0 ? "+" : ""}
                      {row.format(fromTree)}✦
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const panelStyle = css({
  background: `rgba(20, 16, 10, 0.7)`,
  border: `1px solid ${colors.border}`,
  borderRadius: radius.lg,
  padding: spacing.lg,
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
  borderBottom: `1px solid ${colors.border}`,
  paddingBottom: spacing.sm,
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
  width: "20px",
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

const bonusStyle = (positive: boolean, source: "gear" | "tree") =>
  css({
    fontSize: fontSize.xs,
    color:
      source === "tree"
        ? positive
          ? "#d4a548"
          : colors.danger
        : positive
          ? "#6ea74a"
          : colors.danger,
    fontWeight: 600,
  })
