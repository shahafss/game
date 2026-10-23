import { computed, defineComponent, type PropType } from "vue"
import { css } from "@emotion/css"
import { colors, fontSize, radius, rarityPalette, spacing, transition } from "@/styles/tokens"
import { MATERIALS } from "@/data/materials.config"
import { scrollRankLabel, scrollRankRarity } from "@/data/materials.rules"
import type { MaterialStack } from "@/types/material"

// Stones keep the colours of feature 011's stone UI.
const STONE_COLORS = {
  enhancement_stone: {
    fg: "#7dd3fc",
    bg: "rgba(125, 211, 252, 0.14)",
    glow: "rgba(125, 211, 252, 0.35)",
  },
  purity_stone: {
    fg: "#c4b5fd",
    bg: "rgba(196, 181, 253, 0.14)",
    glow: "rgba(196, 181, 253, 0.35)",
  },
} as const

const STONE_SHORT_NAMES = { enhancement_stone: "Stone", purity_stone: "Purity" } as const

/** One inventory tile of up to five of one material (feature 012, contracts/inventory-ui.md). */
export const MaterialTile = defineComponent({
  name: "MaterialTile",
  props: {
    stack: { type: Object as PropType<MaterialStack>, required: true },
  },
  emits: {
    open: (_stack: MaterialStack, _rect: DOMRect) => true,
  },
  setup(props, { emit }) {
    const definition = computed(() => MATERIALS.find((entry) => entry.id === props.stack.material))
    const palette = computed(() => {
      const material = props.stack.material
      if (material === "enhancement_stone" || material === "purity_stone") {
        return STONE_COLORS[material]
      }
      return rarityPalette[scrollRankRarity(material)]
    })
    const shortName = computed(() => {
      const material = props.stack.material
      if (material === "enhancement_stone" || material === "purity_stone") {
        return STONE_SHORT_NAMES[material]
      }
      return scrollRankLabel(material)
    })

    const open = (element: HTMLElement): void => {
      emit("open", props.stack, element.getBoundingClientRect())
    }

    return () => {
      const pal = palette.value
      return (
        <div
          role="button"
          tabindex={0}
          class={tileStyle(pal.fg, pal.bg, pal.glow)}
          data-testid="material-tile"
          data-material={props.stack.material}
          data-count={props.stack.count}
          onClick={(event: MouseEvent) => open(event.currentTarget as HTMLElement)}
          onKeydown={(event: KeyboardEvent) => {
            if (event.key !== "Enter" && event.key !== " ") return
            event.preventDefault()
            open(event.currentTarget as HTMLElement)
          }}
        >
          <span class={countBadgeStyle}>×{props.stack.count}</span>
          <span class={iconStyle(pal.fg)} aria-hidden="true">
            {definition.value?.icon}
          </span>
          <span class={nameStyle(pal.fg)}>{shortName.value}</span>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

// Same size and frame as ItemTile.
const tileStyle = (fg: string, bg: string, glow: string) =>
  css({
    position: "relative",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xxs,
    aspectRatio: "1 / 1",
    minWidth: "4.5rem",
    background: `linear-gradient(135deg, ${bg}, rgba(0,0,0,0.4))`,
    border: `0.125rem solid ${fg}55`,
    borderRadius: radius.md,
    cursor: "pointer",
    userSelect: "none",
    boxShadow: `inset 0 0 0.75rem ${glow}33`,
    transition: `border-color ${transition.fast}, box-shadow ${transition.fast}`,
    "&:hover": {
      borderColor: `${fg}99`,
    },
    "&:focus-visible": {
      outline: `0.125rem solid ${fg}`,
      outlineOffset: "0.125rem",
    },
  })

const iconStyle = (fg: string) =>
  css({
    fontSize: "1.75rem",
    lineHeight: 1,
    color: fg,
  })

const nameStyle = (fg: string) =>
  css({
    fontSize: fontSize.xs,
    fontWeight: 700,
    lineHeight: 1,
    color: fg,
  })

const countBadgeStyle = css({
  position: "absolute",
  top: spacing.xxs,
  right: spacing.xxs,
  fontSize: "0.625rem",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1,
  color: colors.text,
})
