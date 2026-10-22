import type { ItemOption } from "@/types/item"
import { css } from "@emotion/css"
import { colors, fontSize, spacing } from "@/styles/tokens"
import { formatItemOption } from "@/data/itemOptions.config"

/**
 * The options of an enhanced item, one line each (FR-015). Renders nothing for an item without
 * options. Shared by the item card, the tooltip and the Blacksmith.
 */
export const ItemOptionsList = ({
  options,
  testId = "item-options",
}: {
  options: readonly ItemOption[] | undefined
  testId?: string
}) => {
  if (!options || options.length === 0) return null
  return (
    <ul class={listStyle} data-testid={testId}>
      {options.map((option) => (
        <li key={option.kind} class={lineStyle}>
          <span class={markStyle}>✧</span> {formatItemOption(option)}
        </li>
      ))}
    </ul>
  )
}

const listStyle = css({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
})

const lineStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 600,
  color: colors.text,
})

const markStyle = css({
  color: colors.gold,
})
