import { computed, defineComponent, ref, watch } from "vue"
import type { PropType } from "vue"
import { css, keyframes } from "@emotion/css"
import type { Item, ItemOption } from "@/types/item"
import { colors, fontSize, radius, shadow, spacing } from "@/styles/tokens"
import { Button } from "@/components/shared/Button"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { ConfirmDialog } from "@/components/meta/ConfirmDialog"
import { ItemCard } from "@/components/meta/ItemCard"
import { ItemOptionGroups } from "@/components/meta/ItemOptionsList"
import { useGameState } from "@/composables/useGameState"
import { useEnhancement } from "@/composables/useEnhancement"
import type {
  EnhanceErrorReason,
  EnhancePreview,
  ResetErrorReason,
  ResetPreview,
} from "@/composables/useEnhancement"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useDevTools } from "@/composables/useDevTools"
import {
  DROP_OPTION_CHANCE,
  ITEM_OPTIONS,
  OPTION_COUNT_CHANCES,
  formatItemOption,
} from "@/data/itemOptions.config"
import type { ItemOptionDefinition } from "@/data/itemOptions.config"
import { hasDropOptions, hasOptions, isEnhanceable } from "@/data/itemOptions.rules"

const BLOCKED_REASONS: Partial<Record<EnhanceErrorReason, string>> = {
  "no-stone": "You need an Enhancement Stone.",
  jewelry: "Jewelry can't be enhanced.",
  "has-options": "Reset this item first.",
}

const RESET_BLOCKED_REASONS: Partial<Record<ResetErrorReason, string>> = {
  "no-options": "This item has no stone options",
  "no-purity-stone": "You need a Purity Stone.",
  // Jewelry: the Enhance reason above already says it; it is not repeated under Reset.
}

const RESET_CONFIRM_MESSAGE =
  "Reset this item? Its stone options are lost and one Purity Stone is used."

const NOTHING_TO_ENHANCE =
  "Nothing to enhance: jewelry can't take stones, and enhanced items need a reset first."

const DROP_OPTIONS_STAY_NOTE =
  "Drop options stay; a stone never rolls an option the item already has."

const DROP_OPTION_CHANCE_NOTE = `Chest gear has a ${Math.round(DROP_OPTION_CHANCE * 100)}% chance to come with 1–3 drop options.`

const EQUAL_CHANCE_NOTE =
  "Each option is equally likely (1 in 12, never twice on one item); values are random within the range."

const percentText = (chance: number): string => `${Math.round(chance * 100)}%`

// "Attack +4–10% (max +30%)" for the stat options; the effect options carry their unit in the
// label, so they read "Lifesteal (% of damage dealt): 0.5–1.5 (max 5)".
const optionRangeLine = (definition: ItemOptionDefinition): string =>
  definition.group === "stat"
    ? `${definition.label} +${definition.min}–${definition.max}% (max +${definition.cap}%)`
    : `${definition.label}: ${definition.min}–${definition.max} (max ${definition.cap})`

/**
 * The Enhance side of the Blacksmith (feature 011, FR-014): the odds and the ranges are shown
 * before a stone is spent, and the rolled options are revealed one by one afterwards.
 */
export const EnhanceAnvil = defineComponent({
  name: "EnhanceAnvil",
  props: {
    item: { type: Object as PropType<Item | null>, default: null },
  },
  setup(props) {
    const gameState = useGameState()
    const enhancement = useEnhancement()
    const actions = usePlayerActions()
    const devTools = useDevTools()

    const busy = ref(false)
    const rolled = ref<ItemOption[] | null>(null)
    const errorText = ref("")

    const clearOutcome = (): void => {
      rolled.value = null
      errorText.value = ""
    }

    // A result belongs to the item it was rolled for, and so does the scope's notice (feature 032).
    watch(
      () => props.item?.id,
      () => {
        clearOutcome()
        actions.clearNotice("enhancement")
      }
    )

    /**
     * Feature 032 (FR-014, research R11): an error shows once. When its text is the notice the
     * action wrote for this scope, the notice is the display and `enhance-error` stays empty. An
     * error that wrote no notice (a local check) shows in `enhance-error`, and an older notice
     * goes first.
     */
    const showOwnError = (message: string): void => {
      if (message === actions.noticeFor("enhancement")) return
      actions.clearNotice("enhancement")
      errorText.value = message
    }

    // The prop is the item as selected; the player's state has its current options, and they change
    // after an enhance or a reset.
    const currentItem = computed<Item | null>(() => {
      const item = props.item
      return item ? (gameState.findItem(item.id) ?? item) : null
    })

    const preview = computed<EnhancePreview | null>(() => {
      const item = currentItem.value
      return item ? enhancement.previewEnhance(item.id) : null
    })

    const resetPreview = computed<ResetPreview | null>(() => {
      const item = currentItem.value
      return item ? enhancement.previewReset(item.id) : null
    })

    const resetBlockedReason = computed<string>(() => {
      const reason = resetPreview.value?.reason
      return reason ? (RESET_BLOCKED_REASONS[reason] ?? "") : ""
    })

    const blockedReason = computed<string>(() => {
      const reason = preview.value?.reason
      return reason ? (BLOCKED_REASONS[reason] ?? "") : ""
    })

    const nothingToEnhance = computed<boolean>(
      () => !gameState.state.inventory.some((item) => isEnhanceable(item) && !hasOptions(item))
    )

    const handleEnhance = async (): Promise<void> => {
      const item = currentItem.value
      if (!item || busy.value || preview.value?.canEnhance !== true) return
      busy.value = true
      clearOutcome()
      try {
        const result = await enhancement.enhanceItem(item.id)
        // The player may have picked another item while the request was in flight.
        if (props.item?.id !== item.id) {
          actions.clearNotice("enhancement")
          return
        }
        if (result.kind === "success") rolled.value = result.options
        else showOwnError(result.message)
      } finally {
        busy.value = false
      }
    }

    const confirmingReset = ref(false)

    // A confirmation belongs to the item it was opened for.
    watch(
      () => props.item?.id,
      () => {
        confirmingReset.value = false
      }
    )

    const openResetConfirm = (): void => {
      if (busy.value || resetPreview.value?.canReset !== true) return
      confirmingReset.value = true
    }

    const handleResetConfirmed = async (): Promise<void> => {
      const item = currentItem.value
      if (!item || busy.value || resetPreview.value?.canReset !== true) return
      busy.value = true
      clearOutcome()
      try {
        const result = await enhancement.resetItemOptions(item.id)
        confirmingReset.value = false
        if (props.item?.id !== item.id) {
          actions.clearNotice("enhancement")
          return
        }
        if (result.kind === "error") showOwnError(result.message)
      } finally {
        busy.value = false
      }
    }

    // Developer grants (DEV only): the server writes them to the ledger with reason `dev`.
    const grantDebugStones = (): void => {
      void devTools.grant({ materials: { enhancement_stone: 5 } })
    }
    const grantDebugPurity = (): void => {
      void devTools.grant({ materials: { purity_stone: 2 } })
    }

    return () => {
      const item = currentItem.value
      const previewValue = preview.value
      const options = rolled.value
      const canEnhance = previewValue?.canEnhance === true

      const itemOptions = item?.options ?? []
      const excludedKinds = (item?.dropOptions ?? []).map((option) => option.kind)

      return (
        <>
          <aside class={anvilStyle} data-testid="enhance-anvil" data-tutorial-target="blacksmithAnvil">
            <div class={panelHeaderStyle}>
              <span>Anvil</span>
            </div>

            <div class={slotStyle}>
              {item ? (
                // Compact: the options are listed once, in `enhance-item-options` below.
                <ItemCard item={item} selected compact staticGlow />
              ) : (
                <div class={emptySlotStyle}>Select an item to enhance</div>
              )}
            </div>

            {nothingToEnhance.value && (
              <p class={noteStyle} data-testid="enhance-nothing">
                {NOTHING_TO_ENHANCE}
              </p>
            )}

            {item && (
              <div class={sectionStyle}>
                <span class={sectionTitleStyle}>Options</span>
                <div data-testid="enhance-item-options">
                  <ItemOptionGroups
                    dropOptions={item.dropOptions}
                    options={item.options}
                    stoneTestId="enhance-item-options-list"
                  />
                  {!hasOptions(item) && !hasDropOptions(item) && (
                    <span class={mutedLineStyle}>No options yet</span>
                  )}
                </div>
              </div>
            )}

            <div class={countsStyle}>
              <span data-testid="enhance-stone-count">
                Enhancement Stones: {gameState.state.materials.enhancement_stone}
              </span>
              <span data-testid="enhance-purity-count">
                Purity Stones: {gameState.state.materials.purity_stone}
              </span>
            </div>

            <div class={sectionStyle}>
              <span class={sectionTitleStyle}>One stone gives</span>
              <span data-testid="enhance-count-chances" class={chancesStyle}>
                {OPTION_COUNT_CHANCES.map(
                  (chance, index) =>
                    `${index + 1} ${index === 0 ? "option" : "options"} ${percentText(chance)}`
                ).join(" · ")}
              </span>
              <span class={noteStyle} data-testid="drop-option-chance">
                {DROP_OPTION_CHANCE_NOTE}
              </span>
            </div>

            <div class={sectionStyle}>
              <span class={sectionTitleStyle}>Possible options</span>
              <div data-testid="enhance-option-list">
                <ul class={optionListStyle}>
                  {ITEM_OPTIONS.map((definition) => (
                    <li
                      key={definition.kind}
                      class={
                        excludedKinds.includes(definition.kind) ? excludedRowStyle : optionRowStyle
                      }
                      data-excluded={excludedKinds.includes(definition.kind) ? "true" : undefined}
                    >
                      {optionRangeLine(definition)}
                    </li>
                  ))}
                </ul>
                {excludedKinds.length > 0 && <p class={noteStyle}>{DROP_OPTIONS_STAY_NOTE}</p>}
                <p class={noteStyle}>{EQUAL_CHANCE_NOTE}</p>
              </div>
            </div>

            {options && (
              <div
                class={resultStyle}
                data-testid="enhance-result"
                data-option-count={options.length}
              >
                {options.map((option, index) => (
                  <div key={option.kind} class={revealLineStyle(index)}>
                    <span class={revealMarkStyle}>✧</span> {formatItemOption(option)}
                  </div>
                ))}
              </div>
            )}

            {errorText.value !== "" && (
              <p class={errorStyle} role="alert" data-testid="enhance-error">
                {errorText.value}
              </p>
            )}

            <PlayerActionNotice scope="enhancement" />

            <Button
              variant="primary"
              size="lg"
              fullWidth
              disabled={!canEnhance}
              pending={busy.value || actions.isPending("enhancement")}
              onClick={handleEnhance}
              data-testid="enhance-button"
            >
              Enhance
            </Button>
            {item && blockedReason.value !== "" && (
              <p class={blockedStyle} data-testid="enhance-blocked-reason">
                {blockedReason.value}
              </p>
            )}

            <Button
              variant="secondary"
              size="md"
              fullWidth
              disabled={resetPreview.value?.canReset !== true}
              pending={busy.value || actions.isPending("enhancement")}
              onClick={openResetConfirm}
              data-testid="reset-button"
            >
              Reset (Purity Stone)
            </Button>
            {item && resetBlockedReason.value !== "" && (
              <p class={blockedStyle} data-testid="reset-blocked-reason">
                {resetBlockedReason.value}
              </p>
            )}

            {import.meta.env.DEV && (
              <div class={debugRowStyle}>
                <Button variant="ghost" size="sm" onClick={grantDebugStones}>
                  +5 Stones
                </Button>
                <Button variant="ghost" size="sm" onClick={grantDebugPurity}>
                  +2 Purity
                </Button>
              </div>
            )}
          </aside>
          {confirmingReset.value && (
            <ConfirmDialog
              message={RESET_CONFIRM_MESSAGE}
              acceptLabel="Reset"
              cancelDisabled={busy.value}
              acceptDisabled={busy.value}
              onCancel={() => {
                confirmingReset.value = false
              }}
              onAccept={handleResetConfirmed}
            >
              <ul class={confirmListStyle} data-testid="reset-confirm-options">
                {itemOptions.map((option) => (
                  <li key={option.kind} class={optionRowStyle}>
                    <span class={revealMarkStyle}>✧</span> {formatItemOption(option)}
                  </li>
                ))}
              </ul>
              {excludedKinds.length > 0 && <p class={noteStyle}>Drop options are kept.</p>}
            </ConfirmDialog>
          )}
        </>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const anvilStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  padding: spacing.md,
  overflowY: "auto",
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.lg,
  boxShadow: shadow.panel,
  backdropFilter: "blur(0.375rem)",
})

const panelHeaderStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  fontSize: fontSize.sm,
  fontWeight: 600,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
  color: colors.textMuted,
})

const slotStyle = css({
  display: "flex",
  flexDirection: "column",
  minHeight: "7.5rem",
  padding: spacing.sm,
  border: `0.125rem dashed ${colors.border}`,
  borderRadius: radius.md,
})

const emptySlotStyle = css({
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: colors.textMuted,
  fontSize: fontSize.sm,
  letterSpacing: "0.06em",
})

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
})

const sectionTitleStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  letterSpacing: "0.1em",
  textTransform: "uppercase",
  color: colors.textMuted,
})

const mutedLineStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
})

const countsStyle = css({
  display: "flex",
  justifyContent: "space-between",
  gap: spacing.md,
  flexWrap: "wrap",
  fontSize: fontSize.sm,
  fontWeight: 600,
  color: colors.text,
  fontVariantNumeric: "tabular-nums",
})

const chancesStyle = css({
  fontSize: fontSize.sm,
  color: colors.text,
})

const optionListStyle = css({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
})

const optionRowStyle = css({
  fontSize: fontSize.xs,
  color: colors.text,
})

const excludedRowStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  opacity: 0.5,
  textDecoration: "line-through",
})

const noteStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  color: colors.textMuted,
  lineHeight: 1.4,
})

const resultStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  padding: spacing.md,
  border: `0.125rem solid ${colors.accent}`,
  borderRadius: radius.md,
  background: colors.accentSoft,
})

const revealIn = keyframes({
  from: { opacity: 0, transform: "translate3d(0, 0.5rem, 0) scale(0.96)" },
  to: { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
})

// Each line starts a little after the one above it.
const revealLineStyle = (index: number) =>
  css({
    fontSize: fontSize.sm,
    fontWeight: 700,
    color: colors.text,
    opacity: 0,
    transform: "translateZ(0)",
    animation: `${revealIn} 450ms ease-out ${index * 350}ms forwards`,
    "@media (prefers-reduced-motion: reduce)": {
      animation: "none",
      opacity: 1,
    },
  })

const revealMarkStyle = css({
  color: colors.gold,
})

const errorStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.warning,
})

const blockedStyle = css({
  margin: 0,
  textAlign: "center",
  fontSize: fontSize.xs,
  color: colors.textMuted,
})

const confirmListStyle = css({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
})

const debugRowStyle = css({
  display: "flex",
  gap: spacing.sm,
  flexWrap: "wrap",
  "& > *": { flex: 1 },
})
