import { defineComponent } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { colors, fontSize, radius, rarityPalette, spacing } from "@/styles/tokens"
import type { Item, Rarity } from "@/types/item"
import { itemNameWithLevel } from "@/components/game/itemNameWithLevel"
import { ItemOptionsList } from "@/components/meta/ItemOptionsList"

const rarityLabel: Record<Rarity, string> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  epic: "Epic",
  legendary: "Legendary",
}

/**
 * RunItemsList — compact list of the items collected during the current run.
 *
 * Shared by PauseOverlay and ResumeRunModal. Rows carry `data-item-id` so tests match items
 * by id; the list scrolls inside a fixed maximum height so the action buttons stay on screen.
 */
export const RunItemsList = defineComponent({
  name: "RunItemsList",
  props: {
    items: { type: Array as PropType<ReadonlyArray<Item>>, required: true },
    emptyText: { type: String, required: true },
  },
  setup(props) {
    return () => (
      <div data-testid="run-items-list">
        {props.items.length === 0 ? (
          <p class={emptyStyle}>{props.emptyText}</p>
        ) : (
          <div class={listStyle}>
            {props.items.map((item) => {
              const palette = rarityPalette[item.rarity] ?? rarityPalette.common
              return (
                <div
                  key={item.id}
                  class={rowStyle(palette.bg, palette.glow)}
                  data-testid="run-item"
                  data-item-id={item.id}
                >
                  <div class={rowHeadStyle}>
                    <span class={dotStyle(palette.fg)} />
                    <span class={nameStyle} data-testid="run-item-name">
                      {itemNameWithLevel(item)}
                    </span>
                    <span data-testid="run-item-rarity" class={rarityStyle(palette.fg)}>{rarityLabel[item.rarity]}</span>
                  </div>
                  <ItemOptionsList options={item.dropOptions} variant="drop" />
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const emptyStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textDim,
  textAlign: "center",
  padding: spacing.md,
  fontStyle: "italic",
})

const listStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  maxHeight: "10rem",
  overflowY: "auto",
  paddingRight: spacing.xs,
  transform: "translateZ(0)",
})

const rowStyle = (bg: string, glow: string) =>
  css({
    display: "flex",
    flexDirection: "column",
    gap: spacing.xxs,
    padding: `${spacing.xs} ${spacing.md}`,
    background: bg,
    border: `0.0625rem solid ${glow}`,
    borderRadius: radius.md,
    flexShrink: 0,
  })

const rowHeadStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
})

const dotStyle = (color: string) =>
  css({
    width: "0.5rem",
    height: "0.5rem",
    borderRadius: "50%",
    background: color,
    flexShrink: 0,
  })

const nameStyle = css({
  flex: 1,
  minWidth: 0,
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.text,
  textTransform: "capitalize",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
})

const rarityStyle = (color: string) =>
  css({
    fontSize: fontSize.xs,
    fontWeight: 700,
    color,
    textTransform: "uppercase",
    letterSpacing: "0.08em",
    flexShrink: 0,
  })
