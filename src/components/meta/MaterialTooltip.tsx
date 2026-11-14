import { computed, defineComponent, Teleport, type PropType } from "vue"
import { css } from "@emotion/css"
import {
  colors,
  fontSize,
  materialPalette,
  radius,
  rarityPalette,
  shadow,
  spacing,
  zIndex,
} from "@/styles/tokens"
import { itemIconUrl } from "@/assets/items"
import { materialArtKey } from "@/itemArt/art"
import { clearFallbackFlag, swapToFallbackOnce } from "@/components/meta/itemImage"
import { useGameState } from "@/composables/useGameState"
import { useStageManager } from "@/composables/useStageManager"
import { scrollRankOdds } from "@/data/materialDrops.rules"
import { MATERIALS } from "@/data/materials.config"
import { scrollRankRarity } from "@/data/materials.rules"
import { getStageById, stageNumberOf } from "@/data/stages.config"
import type { MaterialStack } from "@/types/material"

const RANK_ORDER = ["low", "medium", "high", "highest"] as const

/** Whole percent at 10% and above, one decimal below: "85%", "3.5%", "0.5%". */
export const formatOddsPercent = (share: number): string => {
  // Round to one decimal first, so 9.96% reads "10%" and never "10.0%".
  const percent = Math.round(share * 1000) / 10
  return percent >= 10 ? `${Math.round(percent)}%` : `${percent.toFixed(1)}%`
}

/**
 * Details of one material stack (feature 012 FR-011): name, count, use and sources. Its only
 * button is Close; a material has no Equip. Like ItemTooltip it is teleported to <body> and sits
 * above the bottom tab bar (a parent panel with a backdrop filter would trap it underneath).
 */
export const MaterialTooltip = defineComponent({
  name: "MaterialTooltip",
  props: {
    stack: { type: Object as PropType<MaterialStack>, required: true },
    /** Everything the player owns of this material (all stacks together). */
    owned: { type: Number, required: true },
  },
  emits: {
    close: () => true,
  },
  setup(props, { emit }) {
    const definition = computed(() => MATERIALS.find((entry) => entry.id === props.stack.material))
    const iconUrl = computed(() => itemIconUrl(materialArtKey(props.stack.material)))
    const accent = computed(() => {
      const material = props.stack.material
      if (material === "enhancement_stone" || material === "purity_stone")
        return materialPalette[material].fg
      return rarityPalette[scrollRankRarity(material)].fg
    })

    // Scroll tooltips list the rank odds of the stage shown in the Home carousel (FR-005b, feature
    // 032), or of the selected stage before the carousel has shown any.
    const { state } = useGameState()
    const stageManager = useStageManager()
    const rankOddsText = computed((): string | null => {
      if (definition.value?.kind !== "scroll") return null
      const stage = getStageById(stageManager.viewedStageId.value ?? state.selectedStage)
      if (!stage) return null
      const odds = scrollRankOdds(stageNumberOf(stage.id))
      const parts = RANK_ORDER.map(
        (rank) => `${rank.charAt(0).toUpperCase()}${rank.slice(1)} ${formatOddsPercent(odds[rank])}`
      )
      return `On ${stage.name}: ${parts.join(" · ")}`
    })

    return () => {
      const material = definition.value
      if (!material) return null
      return (
        <Teleport to="body">
          <div
            class={backdropStyle}
            data-testid="material-tooltip-backdrop"
            onClick={(event: MouseEvent) => {
              if (event.target === event.currentTarget) emit("close")
            }}
          >
            <div
              class={panelStyle(accent.value)}
              role="dialog"
              aria-label={material.name}
              data-testid="material-tooltip"
            >
              <div class={nameStyle(accent.value)}>
                <img
                  src={iconUrl.value}
                  class={titleIconStyle}
                  alt=""
                  onLoad={clearFallbackFlag}
                  onError={swapToFallbackOnce}
                />
                {material.name}
              </div>
              <div class={countStyle} data-testid="material-tooltip-count">
                ×{props.stack.count} in this stack · {props.owned} owned
              </div>
              <div class={lineStyle}>{material.description}</div>
              <div class={lineStyle}>{material.uses}</div>
              <div class={lineStyle}>{material.sources}</div>
              {rankOddsText.value !== null && (
                <div class={lineStyle} data-testid="material-rank-odds">
                  {rankOddsText.value}
                </div>
              )}
              <button type="button" class={closeButtonStyle} onClick={() => emit("close")}>
                Close
              </button>
            </div>
          </div>
        </Teleport>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const backdropStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal + 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: spacing.lg,
  background: "rgba(0, 0, 0, 0.5)",
  transform: "translateZ(0)",
})

const panelStyle = (accent: string) =>
  css({
    width: "100%",
    maxWidth: "20rem",
    maxHeight: "82vh",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: spacing.sm,
    padding: spacing.md,
    background: colors.bgElevated,
    border: `0.125rem solid ${accent}99`,
    borderRadius: radius.lg,
    boxShadow: shadow.floating,
  })

const nameStyle = (accent: string) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 700,
    lineHeight: 1.2,
    color: accent,
  })

const titleIconStyle = css({
  width: "1.5rem",
  height: "1.5rem",
  objectFit: "contain",
  verticalAlign: "middle",
  marginRight: spacing.xs,
})

const countStyle = css({
  fontSize: fontSize.sm,
  fontVariantNumeric: "tabular-nums",
  color: colors.text,
})

const lineStyle = css({
  fontSize: fontSize.xs,
  lineHeight: 1.4,
  color: colors.textMuted,
})

const closeButtonStyle = css({
  minHeight: "2.75rem",
  marginTop: spacing.xs,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.text,
  background: "rgba(36, 25, 15, 0.8)",
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.md,
  cursor: "pointer",
})
