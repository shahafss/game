import type { ItemOption } from "@/types/item"
import { css } from "@emotion/css"
import { colors, fontSize, spacing } from "@/styles/tokens"
import { formatItemOption } from "@/data/itemOptions.config"

export type ItemOptionsVariant = "drop" | "stone"

/**
 * One group of an item's options, one line each (FR-015, feature 014 FR-008): "stone" options come
 * from enhancement (✧), "drop" options from a boss chest (◆, with a heading). Renders nothing for an
 * empty group. Shared by the item card, the tooltip and the Blacksmith.
 */
export const ItemOptionsList = ({
  options,
  variant = "stone",
  testId = variant === "drop" ? "item-drop-options" : "item-options",
}: {
  options: readonly ItemOption[] | undefined
  variant?: ItemOptionsVariant
  testId?: string
}) => {
  if (!options || options.length === 0) return null
  const mark = variant === "drop" ? "◆" : "✧"
  return (
    <div class={groupStyle} data-testid={testId}>
      {variant === "drop" && <span class={headingStyle}>Drop options</span>}
      <ul class={listStyle}>
        {options.map((option) => (
          <li key={option.kind} class={lineStyle}>
            <span class={markStyle}>{mark}</span> {formatItemOption(option)}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Both groups, drop options first. */
export const ItemOptionGroups = ({
  dropOptions,
  options,
  stoneTestId,
}: {
  dropOptions: readonly ItemOption[] | undefined
  options: readonly ItemOption[] | undefined
  stoneTestId?: string
}) => (
  <>
    <ItemOptionsList options={dropOptions} variant="drop" />
    <ItemOptionsList options={options} testId={stoneTestId} />
  </>
)

const groupStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
})

const headingStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: colors.textMuted,
})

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
