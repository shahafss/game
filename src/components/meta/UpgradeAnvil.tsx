import { computed, defineComponent, onUnmounted, ref, watch } from "vue"
import type { PropType } from "vue"
import { css, keyframes } from "@emotion/css"
import type { Item, Rarity } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { MAX_ITEM_LEVEL } from "@/types/item"
import {
  colors,
  fontSize,
  getAnvilFlashColor,
  radius,
  rarityPalette,
  shadow,
  spacing,
  transition,
} from "@/styles/tokens"
import { Button } from "@/components/shared/Button"
import { ConfirmDialog } from "@/components/meta/ConfirmDialog"
import { ItemCard } from "@/components/meta/ItemCard"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { useGameState } from "@/composables/useGameState"
import { useUpgrade } from "@/composables/useUpgrade"
import type { UpgradeResult } from "@/composables/useUpgrade"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { itemDisplayName } from "@/data/displayNames"
import { formatItemOption } from "@/data/itemOptions.config"
import { hasDropOptions, hasOptions } from "@/data/itemOptions.rules"
import { scrollRankLabel, scrollRankRarity } from "@/data/materials.rules"

export type UpgradeBannerFlavor = "success" | "failure-demoted" | "failure-held" | "error"

/** What the anvil asks the screen to announce (the screen draws and times the banner). */
export interface UpgradeBanner {
  flavor: UpgradeBannerFlavor
  title: string
  subtitle: string
}

// Thousands separators for the anvil's amounts (for example 1,750).
const formatAmount = (amount: number): string => amount.toLocaleString("en-US")

const ROLL_PULSE_MS = 700

/**
 * The Upgrade side of the Blacksmith (feature 010 behaviour, redesigned in feature 011): the
 * selected item, the target level, the cost, the odds, Upgrade and Dismantle. It has no Equip
 * button; equipping is done from the item tooltip (FR-018). Upgrades and dismantles are server
 * actions; the result reaches the screen as a `banner` event.
 */
export const UpgradeAnvil = defineComponent({
  name: "UpgradeAnvil",
  props: {
    item: { type: Object as PropType<Item | null>, default: null },
  },
  emits: {
    banner: (_banner: UpgradeBanner) => true,
    /** The selected item was dismantled and no longer exists. */
    dismantled: () => true,
  },
  setup(props, { emit }) {
    const gameState = useGameState()
    const upgrades = useUpgrade()
    const actions = usePlayerActions()

    const rollingForItemId = ref<ItemId | null>(null)
    /**
     * Incremented on each successful upgrade so the burst wrapper is
     * remounted (restarting the CSS animation) even at the same level tier.
     */
    const successBurstKey = ref(0)
    /** The new item level after the latest successful upgrade (for burst color). */
    const successBurstLevel = ref(0)
    let pulseTimer: ReturnType<typeof setTimeout> | null = null

    onUnmounted(() => {
      if (pulseTimer !== null) clearTimeout(pulseTimer)
    })

    // The player's state always has the current level and options.
    const currentItem = computed<Item | null>(() => {
      const item = props.item
      return item ? (gameState.findItem(item.id) ?? item) : null
    })

    const preview = computed(() => {
      const item = currentItem.value
      if (!item) return null
      return upgrades.previewUpgrade(item.id)
    })

    const isEquipped = computed<boolean>(() => {
      const item = currentItem.value
      if (!item) return false
      const heroEquipped = gameState.state.heroEquipment[gameState.shownHeroId.value] ?? {}
      return heroEquipped[item.slot] === item.id
    })

    /**
     * Feature 032 (FR-014, research R11): an error shows once. When its text is the notice the
     * action wrote for this scope, the notice is the display and no banner is emitted. An error
     * that wrote no notice (a local check) gets the banner, and an older notice goes first. A
     * late answer for an item that left the anvil shows nothing.
     */
    const showsErrorBanner = (message: string, itemId: ItemId): boolean => {
      if (props.item?.id !== itemId) {
        actions.clearNotice("upgrade")
        return false
      }
      if (message === actions.noticeFor("upgrade")) return false
      actions.clearNotice("upgrade")
      return true
    }

    const describeResult = (result: UpgradeResult, item: Item): void => {
      if (result.kind === "error") {
        if (showsErrorBanner(result.message, item.id)) {
          emit("banner", { flavor: "error", title: "Cannot Upgrade", subtitle: result.message })
        }
        return
      }
      if (result.kind === "success") {
        emit("banner", {
          flavor: "success",
          title: "Upgrade Success!",
          subtitle: `${itemDisplayName(item.baseId)} ascended to +${result.newLevel}.`,
        })
        return
      }
      if (result.leveledDown) {
        emit("banner", {
          flavor: "failure-demoted",
          title: "Upgrade Failed",
          subtitle: `Level dropped to +${result.newLevel}. Materials lost.`,
        })
        return
      }
      emit("banner", {
        flavor: "failure-held",
        title: "Upgrade Failed",
        subtitle: `Level held at +${result.newLevel}. Materials lost.`,
      })
    }

    const handleUpgrade = async (): Promise<void> => {
      const item = currentItem.value
      if (!item) return
      rollingForItemId.value = item.id
      const result = await upgrades.upgradeItem(item.id)
      describeResult(result, item)
      if (result.kind === "success") {
        successBurstKey.value += 1
        successBurstLevel.value = result.newLevel
      }
      if (pulseTimer !== null) clearTimeout(pulseTimer)
      pulseTimer = setTimeout(() => {
        if (rollingForItemId.value === item.id) rollingForItemId.value = null
        pulseTimer = null
      }, ROLL_PULSE_MS)
    }

    const confirmingDismantle = ref(false)

    // A confirmation belongs to the item it was opened for.
    watch(
      () => props.item?.id,
      () => {
        confirmingDismantle.value = false
        actions.clearNotice("upgrade")
      }
    )

    // An item with options asks first (they are lost); any other dismantles in one tap.
    const handleDismantleTap = (): void => {
      const item = currentItem.value
      if (!item) return
      if (hasOptions(item) || hasDropOptions(item)) confirmingDismantle.value = true
      else void handleDismantle()
    }

    const handleDismantleConfirmed = async (): Promise<void> => {
      confirmingDismantle.value = false
      await handleDismantle()
    }

    const handleDismantle = async (): Promise<void> => {
      const item = currentItem.value
      if (!item) return
      const result = await upgrades.dismantleItem(item.id)
      if (result.kind === "error") {
        if (showsErrorBanner(result.message, item.id)) {
          emit("banner", { flavor: "error", title: "Dismantle Failed", subtitle: result.message })
        }
        return
      }
      emit("banner", {
        flavor: "success",
        title: "Dismantled",
        subtitle: `Refunded ${result.refund.gold} gold, ${result.refund.diamonds} diamonds.`,
      })
      emit("dismantled")
    }

    return () => {
      const item = currentItem.value
      const previewValue = preview.value
      const itemIsLocked = item !== null && gameState.isItemLocked(item.id)
      const itemIsRolling = item !== null && rollingForItemId.value === item.id
      const burstKey = successBurstKey.value
      const burstLevel = successBurstLevel.value
      const atMax = item !== null && item.level >= MAX_ITEM_LEVEL

      return (
        <>
          <aside class={anvilStyle} data-testid="upgrade-anvil" data-tutorial-target="blacksmithAnvil">
            <div class={panelHeaderStyle}>
              <span>Anvil</span>
              {item && (
                <span class={mutedStyle} data-testid="anvil-header-status">
                  {atMax
                    ? "Max level"
                    : `Success: ${Math.round((previewValue?.successChance ?? 0) * 100)}%`}
                </span>
              )}
            </div>

            <div class={plinthStyle(item?.rarity ?? null, itemIsRolling)}>
              {item ? (
                <div
                  key={burstKey}
                  class={portraitStyle(burstKey > 0, burstLevel)}
                  data-burst-color={burstKey > 0 ? getAnvilFlashColor(burstLevel) : undefined}
                >
                  <ItemCard
                    item={item}
                    selected
                    compact={false}
                    staticGlow
                    equipped={isEquipped.value}
                  />
                </div>
              ) : (
                <div class={emptySlotStyle}>Select an item to upgrade</div>
              )}
            </div>

            {item && previewValue && (
              <div class={levelRowStyle}>
                <div class={levelCellStyle}>
                  <span>Current</span>
                  <strong>+{previewValue.currentLevel}</strong>
                </div>
                <div class={levelArrowStyle}>{atMax ? "MAX" : "→"}</div>
                <div class={levelCellStyle}>
                  <span>Next</span>
                  <strong class={nextLevelStyle}>
                    {atMax ? "—" : `+${previewValue.nextLevel}`}
                  </strong>
                </div>
              </div>
            )}

            {item && previewValue && !atMax && (
              <div class={costBlockStyle} data-testid="anvil-cost-block">
                <div class={chipRowStyle}>
                  <span class={chipStyle} data-testid="anvil-cost-gold">
                    <span class={chipLabelStyle}>Gold</span>
                    <strong class={goldCostStyle}>{formatAmount(previewValue.gold)}</strong>
                  </span>
                  {previewValue.diamonds > 0 && (
                    <span class={chipStyle} data-testid="anvil-cost-diamonds">
                      <span class={chipLabelStyle}>Diamonds</span>
                      <strong class={diamondCostStyle}>
                        {formatAmount(previewValue.diamonds)}
                      </strong>
                    </span>
                  )}
                  <span class={chipStyle} data-testid="anvil-cost-scrolls">
                    <strong class={scrollCostStyle(scrollRankRarity(previewValue.scrollMaterial))}>
                      {`${scrollRankLabel(previewValue.scrollMaterial)} scroll × ${formatAmount(previewValue.scrolls)}`}
                    </strong>
                  </span>
                </div>
                <div class={ownedStyle} data-testid="anvil-scroll-owned">
                  {`You have ${formatAmount(previewValue.ownedScrolls)}`}
                </div>
                <div class={oddsRowStyle}>
                  <strong
                    class={successStyle(previewValue.successChance)}
                    data-testid="anvil-success"
                  >
                    {`Success ${Math.round(previewValue.successChance * 100)}%`}
                  </strong>
                  <strong class={failStyle} data-testid="anvil-on-failure">
                    {previewValue.levelDropChance > 0
                      ? `On failure: ${Math.round(previewValue.levelDropChance * 100)}% chance of level −1`
                      : "On failure: level kept"}
                  </strong>
                </div>
                {previewValue.missingText !== "" && (
                  <div class={missingStyle} data-testid="anvil-missing">
                    {previewValue.missingText}
                  </div>
                )}
              </div>
            )}

            <PlayerActionNotice scope="upgrade" />

            <div class={actionsStyle}>
              <Button
                variant="primary"
                size="lg"
                fullWidth
                disabled={!item || itemIsLocked || previewValue?.canAttempt !== true}
                pending={actions.isPending("upgrade")}
                onClick={handleUpgrade}
                data-testid="upgrade-button"
              >
                {atMax ? "Max Level" : "Upgrade"}
              </Button>
              <Button
                variant="danger"
                size="md"
                fullWidth
                disabled={!item || itemIsLocked}
                pending={actions.isPending("upgrade")}
                onClick={handleDismantleTap}
                data-testid="dismantle-button"
              >
                Dismantle
              </Button>
            </div>
          </aside>
          {confirmingDismantle.value && item && (
            <ConfirmDialog
              message="Dismantle this item? Its options are lost."
              acceptLabel="Dismantle"
              onCancel={() => {
                confirmingDismantle.value = false
              }}
              onAccept={handleDismantleConfirmed}
            >
              {hasDropOptions(item) && (
                <ul class={confirmListStyle} data-testid="dismantle-confirm-drop-options">
                  {(item.dropOptions ?? []).map((option) => (
                    <li key={option.kind} class={confirmLineStyle}>
                      <span class={confirmMarkStyle}>◆</span> {formatItemOption(option)}
                    </li>
                  ))}
                </ul>
              )}
              {hasOptions(item) && (
                <ul class={confirmListStyle} data-testid="dismantle-confirm-options">
                  {(item.options ?? []).map((option) => (
                    <li key={option.kind} class={confirmLineStyle}>
                      <span class={confirmMarkStyle}>✧</span> {formatItemOption(option)}
                    </li>
                  ))}
                </ul>
              )}
            </ConfirmDialog>
          )}
        </>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

// A forged-iron panel: a dark iron gradient with a riveted-looking inset edge.
const anvilStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  padding: spacing.md,
  overflowY: "auto",
  background: `linear-gradient(180deg, ${colors.ironDark} 0%, ${colors.bgPanel} 55%)`,
  border: `0.125rem solid ${colors.iron}`,
  borderRadius: radius.lg,
  boxShadow: `${shadow.panel}, inset 0 0 0 0.25rem rgba(0, 0, 0, 0.35)`,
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

const mutedStyle = css({
  color: colors.textDim,
  fontWeight: 500,
  letterSpacing: "0.05em",
})

const pulseAnim = keyframes({
  "0%": { boxShadow: "0 0 0 0 rgba(242, 194, 75, 0.45)" },
  "70%": { boxShadow: "0 0 0 0.875rem rgba(242, 194, 75, 0)" },
  "100%": { boxShadow: "0 0 0 0 rgba(242, 194, 75, 0)" },
})

// The item stands on a stone plinth: a lighter slab under a rarity-tinted backdrop.
const plinthStyle = (rarity: Rarity | null, rolling: boolean) => {
  const palette = rarity ? rarityPalette[rarity] : null
  const accent = palette?.fg ?? colors.border
  const glow = palette?.glow ?? "rgba(255,255,255,0.05)"
  return css({
    position: "relative",
    display: "flex",
    alignItems: "stretch",
    justifyContent: "stretch",
    minHeight: "8.75rem",
    padding: spacing.md,
    paddingBottom: spacing.lg,
    borderRadius: radius.lg,
    border: `0.125rem solid ${accent}88`,
    borderBottom: `0.5rem solid ${colors.stone}`,
    background: `linear-gradient(180deg, ${glow}, ${colors.stoneDark})`,
    transform: "translateZ(0)",
    transition: `border-color ${transition.base}, background ${transition.base}`,
    animation: rolling ? `${pulseAnim} ${ROLL_PULSE_MS}ms ease-out` : undefined,
  })
}

const glowBurstAnim = (cssColor: string) =>
  keyframes({
    "0%": { boxShadow: `0 0 0 0 ${cssColor}` },
    "25%": { boxShadow: `0 0 1.75rem 0.625rem ${cssColor}` },
    "70%": { boxShadow: `0 0 0.875rem 0.25rem ${cssColor}` },
    "100%": { boxShadow: `0 0 0 0 ${cssColor}` },
  })

const portraitStyle = (burst: boolean, burstLevel: number) => {
  if (!burst) {
    return css({ flex: 1, display: "flex", "& > *": { flex: 1 } })
  }
  const flashColor = getAnvilFlashColor(burstLevel)
  return css({
    flex: 1,
    display: "flex",
    "& > *": { flex: 1 },
    animation: `${glowBurstAnim(flashColor)} 900ms ease-out forwards`,
  })
}

const emptySlotStyle = css({
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: colors.textMuted,
  fontSize: fontSize.sm,
  letterSpacing: "0.06em",
})

const levelRowStyle = css({
  display: "grid",
  gridTemplateColumns: "1fr auto 1fr",
  alignItems: "center",
  gap: spacing.md,
  padding: spacing.md,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.md,
  background: "rgba(0, 0, 0, 0.25)",
})

const levelCellStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xxs,
  fontSize: fontSize.xs,
  color: colors.textMuted,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  "& strong": {
    color: colors.text,
    fontSize: fontSize.xxl,
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
  },
})

const levelArrowStyle = css({
  fontSize: fontSize.xl,
  color: colors.gold,
  fontWeight: 700,
})

const nextLevelStyle = css({
  color: colors.gold,
})

const costBlockStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  padding: spacing.sm,
  borderRadius: radius.md,
  background: "rgba(0, 0, 0, 0.25)",
})

const chipRowStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: spacing.sm,
})

const chipStyle = css({
  display: "inline-flex",
  alignItems: "center",
  gap: spacing.xs,
  minHeight: "2rem",
  padding: `${spacing.xs} ${spacing.md}`,
  borderRadius: radius.pill,
  border: `0.125rem solid ${colors.borderStrong}`,
  background: colors.bgElevated,
  fontSize: fontSize.sm,
  fontVariantNumeric: "tabular-nums",
})

const chipLabelStyle = css({
  color: colors.textMuted,
  fontSize: fontSize.xs,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
})

const oddsRowStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  fontSize: fontSize.sm,
})

const goldCostStyle = css({
  color: colors.gold,
  fontWeight: 600,
})

const scrollCostStyle = (rarity: Rarity) =>
  css({
    color: rarityPalette[rarity].fg,
    fontWeight: 600,
  })

const ownedStyle = css({
  color: colors.textMuted,
  fontSize: fontSize.xs,
  fontVariantNumeric: "tabular-nums",
})

const diamondCostStyle = css({
  color: colors.diamond,
  fontWeight: 600,
})

const missingStyle = css({
  color: colors.danger,
  fontSize: fontSize.sm,
  fontWeight: 600,
})

const successStyle = (chance: number) =>
  css({
    color: chance >= 0.9 ? colors.success : chance >= 0.6 ? colors.warning : colors.danger,
    fontWeight: 700,
  })

const failStyle = css({
  color: colors.danger,
  fontWeight: 600,
})

const confirmListStyle = css({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
})

const confirmLineStyle = css({
  fontSize: fontSize.xs,
  color: colors.text,
})

const confirmMarkStyle = css({
  color: colors.gold,
})

const actionsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  marginTop: "auto",
})
