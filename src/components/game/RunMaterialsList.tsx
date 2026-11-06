import { computed, defineComponent } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { materialChipLinesOf } from "@/components/game/materialChip"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"
import type { MaterialCounts } from "@/types/material"

/**
 * RunMaterialsList — the scrolls (by rank, in rank order) and stones collected during the current
 * run, as wrapping chips in the style of the run result's loot chips (feature 025 T028). Renders
 * nothing for a run without materials. Rows carry `data-testid="run-material-<id>"`.
 */
export const RunMaterialsList = defineComponent({
  name: "RunMaterialsList",
  props: {
    materials: { type: Object as PropType<Readonly<MaterialCounts>>, required: true },
  },
  setup(props) {
    const lines = computed(() => materialChipLinesOf(props.materials))
    return () =>
      lines.value.length === 0 ? null : (
        <div class={rowStyle} data-testid="run-materials-list">
          {lines.value.map((line) => (
            <div key={line.id} class={chipStyle(line.color)} data-testid={`run-material-${line.id}`}>
              <span class={iconStyle}>{line.icon}</span>
              <span class={labelStyle}>
                {line.label} ×{line.count}
              </span>
            </div>
          ))}
        </div>
      )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const rowStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: spacing.sm,
  justifyContent: "center",
})

const chipStyle = (color: string) =>
  css({
    display: "flex",
    alignItems: "center",
    gap: spacing.xs,
    padding: `${spacing.xs} ${spacing.md}`,
    background: "rgba(0,0,0,0.3)",
    border: `0.125rem solid ${color}44`,
    borderRadius: radius.pill,
  })

const iconStyle = css({
  fontSize: fontSize.md,
})

const labelStyle = css({
  fontSize: fontSize.xs,
  color: colors.textMuted,
  textTransform: "uppercase" as const,
  letterSpacing: "0.08em",
})
