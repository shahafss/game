import { computed, defineComponent, ref } from "vue"
import { css, cx, keyframes } from "@emotion/css"
import type { Item, Rarity } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { MAX_ITEM_LEVEL, RARITIES } from "@/types/item"
import {
  colors,
  fontSize,
  getGlowConfig,
  radius,
  shadow,
  spacing,
  rarityPalette,
  transition,
} from "@/styles/tokens"
import { Button } from "@/components/shared/Button"
import { CurrencyBar } from "@/components/meta/CurrencyBar"
import { InventoryGrid } from "@/components/meta/InventoryGrid"
import { ItemCard } from "@/components/meta/ItemCard"
import { useGameState } from "@/composables/useGameState"
import { useEquipWithTransfer } from "@/composables/useEquipWithTransfer"
import { useEnhancement } from "@/composables/useEnhancement"
import type { UpgradeErrorReason, UpgradeResult } from "@/composables/useEnhancement"
import { listItemBases } from "@/data/items.catalog"
import { TransferConfirmModal } from "@/components/meta/TransferConfirmModal"

type ResultFlavor = "success" | "failure-demoted" | "failure-held" | "error"

interface ResultBanner {
  id: number
  flavor: ResultFlavor
  title: string
  subtitle: string
}

export const EnhancementView = defineComponent({
  name: "EnhancementView",
  setup() {
    const gameState = useGameState()
    const enhancement = useEnhancement()
    const { requestEquip, pendingTransfer, confirmTransfer, cancelTransfer } =
      useEquipWithTransfer()

    const selectedItemId = ref<ItemId | null>(null)
    const resultBanner = ref<ResultBanner | null>(null)
    const rollingForItemId = ref<ItemId | null>(null)
    /**
     * Incremented on each successful upgrade so the burst wrapper is
     * remounted (restarting the CSS animation) even at the same level tier.
     */
    const successBurstKey = ref(0)
    /** The new item level after the latest successful upgrade (for burst color). */
    const successBurstLevel = ref(0)
    let bannerCounter = 0
    let bannerTimer: ReturnType<typeof setTimeout> | null = null

    const selectedItem = computed<Item | null>(() => {
      const id = selectedItemId.value
      if (id === null) return null
      return gameState.findItem(id) ?? null
    })

    const preview = computed(() => {
      const item = selectedItem.value
      if (!item) return null
      return enhancement.previewUpgrade(item.id)
    })

    const handleSelect = (item: Item): void => {
      selectedItemId.value = item.id
    }

    const showBanner = (banner: Omit<ResultBanner, "id">): void => {
      bannerCounter += 1
      resultBanner.value = { id: bannerCounter, ...banner }
      if (bannerTimer) clearTimeout(bannerTimer)
      bannerTimer = setTimeout(() => {
        resultBanner.value = null
        bannerTimer = null
      }, 2200)
    }

    const errorReasonCopy = (reason: UpgradeErrorReason): string => {
      switch (reason) {
        case "max-level":
          return "This item is already max level."
        case "insufficient-diamonds":
          return "Not enough diamonds."
        case "item-not-found":
          return "Item no longer exists."
        default:
          return "Something went wrong."
      }
    }

    const describeResult = (result: UpgradeResult, item: Item): void => {
      if (result.kind === "error") {
        showBanner({
          flavor: "error",
          title: "Cannot Upgrade",
          subtitle: errorReasonCopy(result.reason),
        })
        return
      }
      if (result.kind === "success") {
        showBanner({
          flavor: "success",
          title: "Upgrade Success!",
          subtitle: `${item.baseId} ascended to +${result.newLevel}.`,
        })
        return
      }
      if (result.leveledDown) {
        showBanner({
          flavor: "failure-demoted",
          title: "Upgrade Failed",
          subtitle: `Level dropped to +${result.newLevel}. Diamonds lost.`,
        })
        return
      }
      showBanner({
        flavor: "failure-held",
        title: "Upgrade Failed",
        subtitle: `Level held at +${result.newLevel}. Diamonds lost.`,
      })
    }

    const handleUpgrade = (): void => {
      const item = selectedItem.value
      if (!item) return
      rollingForItemId.value = item.id
      const result = enhancement.upgradeItem(item.id)
      describeResult(result, item)
      if (result.kind === "success") {
        successBurstKey.value += 1
        successBurstLevel.value = result.newLevel
      }
      setTimeout(() => {
        if (rollingForItemId.value === item.id) rollingForItemId.value = null
      }, 700)
    }

    const handleDismantle = (): void => {
      const item = selectedItem.value
      if (!item) return
      const result = enhancement.dismantleItem(item.id)
      if (result.kind === "error") {
        showBanner({
          flavor: "error",
          title: "Dismantle Failed",
          subtitle: errorReasonCopy(result.reason),
        })
        return
      }
      showBanner({
        flavor: "success",
        title: "Dismantled",
        subtitle: `Refunded ${result.refund.gold} gold, ${result.refund.diamonds} diamonds.`,
      })
      selectedItemId.value = null
    }

    const isSelectedEquipped = computed<boolean>(() => {
      const item = selectedItem.value
      if (!item) return false
      const heroEquipped = gameState.state.heroEquipment[gameState.state.selectedHeroId] ?? {}
      return heroEquipped[item.slot] === item.id
    })

    const toggleEquipFor = (item: Item): void => {
      const heroEquipped = gameState.state.heroEquipment[gameState.state.selectedHeroId] ?? {}
      const currentlyEquipped = heroEquipped[item.slot] === item.id
      if (currentlyEquipped) {
        gameState.unequipSlot(item.slot)
        showBanner({
          flavor: "failure-held",
          title: "Unequipped",
          subtitle: `${item.baseId} returned to inventory.`,
        })
      } else {
        const equipped = requestEquip(item.id)
        if (equipped) {
          showBanner({
            flavor: "success",
            title: "Equipped",
            subtitle: `${item.baseId} now in ${item.slot} slot.`,
          })
        }
      }
    }

    const handleToggleEquip = (): void => {
      const item = selectedItem.value
      if (!item) return
      toggleEquipFor(item)
    }

    const handleCardEquipToggle = (item: Item): void => {
      toggleEquipFor(item)
    }

    const grantDebugItem = (): void => {
      const bases = listItemBases()
      const base = bases[Math.floor(Math.random() * bases.length)]
      const rarity: Rarity = RARITIES[Math.floor(Math.random() * RARITIES.length)]
      const created = gameState.addNewItem({ baseId: base.baseId, rarity })
      selectedItemId.value = created.id
    }

    const grantDebugDiamonds = (): void => {
      gameState.addCurrency({ diamonds: 25 })
    }

    const grantDebugGold = (): void => {
      gameState.addCurrency({ gold: 500 })
    }

    return () => {
      const item = selectedItem.value
      const previewValue = preview.value
      const banner = resultBanner.value
      const itemIsRolling = item !== null && rollingForItemId.value === item.id
      const burstKey = successBurstKey.value
      const burstLevel = successBurstLevel.value

      return (
        <div class={rootStyle}>
          <header class={headerStyle}>
            <div class={titleBlockStyle}>
              <span class={eyebrowStyle}>Blacksmith</span>
              <h1 class={titleStyle}>Gear Enhancement</h1>
            </div>
            <CurrencyBar />
          </header>

          <section class={bodyStyle}>
            <div class={inventoryColumnStyle}>
              <div class={panelHeaderStyle}>
                <span>Inventory</span>
                <span class={mutedStyle}>{gameState.state.inventory.length} items</span>
              </div>
              <div class={inventoryScrollStyle}>
                <InventoryGrid
                  showControls={true}
                  selectedItemId={selectedItemId.value}
                  equipped={gameState.state.heroEquipment[gameState.state.selectedHeroId] ?? {}}
                  onSelect={handleSelect}
                  onEquipToggle={handleCardEquipToggle}
                />
              </div>
              {import.meta.env.DEV && (
                <div class={debugRowStyle}>
                  <Button variant="ghost" size="sm" onClick={grantDebugItem}>
                    + Random Item
                  </Button>
                  <Button variant="ghost" size="sm" onClick={grantDebugDiamonds}>
                    + 25 Diamonds
                  </Button>
                  <Button variant="ghost" size="sm" onClick={grantDebugGold}>
                    + 500 Gold
                  </Button>
                </div>
              )}
            </div>

            <aside class={anvilColumnStyle}>
              <div class={panelHeaderStyle}>
                <span>Anvil</span>
                {item && (
                  <span class={mutedStyle}>
                    Success: {Math.round((previewValue?.successChance ?? 0) * 100)}%
                  </span>
                )}
              </div>

              <div class={anvilSlotStyle(item?.rarity ?? null, itemIsRolling)}>
                {item ? (
                  <div key={burstKey} class={selectedWrapperStyle(burstKey > 0, burstLevel)}>
                    <ItemCard
                      item={item}
                      selected
                      compact={false}
                      equipped={isSelectedEquipped.value}
                    />
                  </div>
                ) : (
                  <div class={emptySlotStyle}>Select an item to enhance</div>
                )}
              </div>

              {item && previewValue && (
                <div class={previewStyle}>
                  <div class={previewRowStyle}>
                    <span>Current</span>
                    <strong>+{previewValue.currentLevel}</strong>
                  </div>
                  <div class={previewArrowStyle}>{item.level >= MAX_ITEM_LEVEL ? "MAX" : "→"}</div>
                  <div class={previewRowStyle}>
                    <span>Next</span>
                    <strong class={nextLevelStyle}>
                      {item.level >= MAX_ITEM_LEVEL ? "—" : `+${previewValue.nextLevel}`}
                    </strong>
                  </div>
                </div>
              )}

              {item && previewValue && item.level < MAX_ITEM_LEVEL && (
                <div class={costBlockStyle}>
                  <div class={costRowStyle}>
                    <span>Cost</span>
                    <strong class={diamondCostStyle}>{previewValue.diamondCost} diamonds</strong>
                  </div>
                  <div class={costRowStyle}>
                    <span>Success</span>
                    <strong class={successStyle(previewValue.successChance)}>
                      {Math.round(previewValue.successChance * 100)}%
                    </strong>
                  </div>
                  <div class={costRowStyle}>
                    <span>On failure</span>
                    <strong class={failStyle}>
                      {previewValue.demoteOnFailure ? "Level -1" : "No penalty"}
                    </strong>
                  </div>
                </div>
              )}

              <div class={actionsStyle}>
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={!item || previewValue?.canAttempt !== true}
                  onClick={handleUpgrade}
                >
                  {item && item.level >= MAX_ITEM_LEVEL ? "Max Level" : "Upgrade"}
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  disabled={!item}
                  onClick={handleToggleEquip}
                >
                  {isSelectedEquipped.value ? "Unequip" : "Equip"}
                </Button>
                <Button
                  variant="danger"
                  size="md"
                  fullWidth
                  disabled={!item}
                  onClick={handleDismantle}
                >
                  Dismantle
                </Button>
              </div>
            </aside>
          </section>

          {banner && (
            <div key={banner.id} class={cx(bannerBaseStyle, bannerFlavorStyle(banner.flavor))}>
              <div class={bannerTitleStyle}>{banner.title}</div>
              <div class={bannerSubtitleStyle}>{banner.subtitle}</div>
            </div>
          )}

          {pendingTransfer.value && (
            <TransferConfirmModal
              ownerId={pendingTransfer.value.ownerId}
              onConfirm={() => {
                const transferredItemId = pendingTransfer.value?.itemId
                confirmTransfer()
                const item = transferredItemId ? gameState.findItem(transferredItemId) : undefined
                if (item) {
                  showBanner({
                    flavor: "success",
                    title: "Transferred",
                    subtitle: `${item.baseId} moved to ${gameState.state.selectedHeroId}.`,
                  })
                }
              }}
              onCancel={cancelTransfer}
            />
          )}
        </div>
      )
    }
  },
})

const rootStyle = css({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  width: "100%",
  height: "100%",
  maxHeight: "100vh",
  overflow: "hidden",
  padding: spacing.lg,
  gap: spacing.lg,
  background: `radial-gradient(ellipse at top, ${colors.bgElevated} 0%, ${colors.bg} 70%)`,
})

const headerStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-end",
  gap: spacing.md,
  flexWrap: "wrap",
})

const titleBlockStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
})

const eyebrowStyle = css({
  fontSize: fontSize.xs,
  letterSpacing: "0.2em",
  textTransform: "uppercase",
  color: colors.textMuted,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xxl,
  fontWeight: 700,
  letterSpacing: "0.04em",
  fontFamily: `"Cinzel", "Trajan Pro", "Times New Roman", serif`,
  background: `linear-gradient(135deg, ${colors.gold}, ${colors.parchment})`,
  WebkitBackgroundClip: "text",
  WebkitTextFillColor: "transparent",
  backgroundClip: "text",
  textShadow: "0 0.125rem 0 rgba(0,0,0,0.35)",
})

const bodyStyle = css({
  flex: 1,
  display: "grid",
  gridTemplateColumns: "minmax(0, 2fr) minmax(17.5rem, 1fr)",
  gap: spacing.lg,
  minHeight: 0,
  "@media (max-width: 54rem)": {
    gridTemplateColumns: "1fr",
    gridTemplateRows: "1fr auto",
  },
})

const inventoryColumnStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  minHeight: 0,
  padding: spacing.md,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.lg,
  boxShadow: shadow.panel,
  backdropFilter: "blur(0.375rem)",
})

const anvilColumnStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  padding: spacing.md,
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

const mutedStyle = css({
  color: colors.textDim,
  fontWeight: 500,
  letterSpacing: "0.05em",
})

const inventoryScrollStyle = css({
  flex: 1,
  overflowY: "auto",
  paddingRight: spacing.xs,
  minHeight: 0,
  "&::-webkit-scrollbar": { width: "0.375rem" },
  "&::-webkit-scrollbar-thumb": {
    background: colors.border,
    borderRadius: radius.pill,
  },
})

const debugRowStyle = css({
  display: "flex",
  gap: spacing.sm,
  flexWrap: "wrap",
  paddingTop: spacing.sm,
  borderTop: `0.125rem dashed ${colors.border}`,
})

const pulseAnim = keyframes({
  "0%": { boxShadow: "0 0 0 0 rgba(242, 194, 75, 0.45)" },
  "70%": { boxShadow: "0 0 0 0.875rem rgba(242, 194, 75, 0)" },
  "100%": { boxShadow: "0 0 0 0 rgba(242, 194, 75, 0)" },
})

const anvilSlotStyle = (rarity: Rarity | null, rolling: boolean) => {
  const palette = rarity ? rarityPalette[rarity] : null
  const accent = palette?.fg ?? colors.border
  const glow = palette?.glow ?? "rgba(255,255,255,0.05)"
  return css({
    position: "relative",
    padding: spacing.md,
    borderRadius: radius.lg,
    border: `0.125rem dashed ${accent}88`,
    background: `linear-gradient(180deg, ${glow}, transparent)`,
    minHeight: "8.75rem",
    display: "flex",
    alignItems: "stretch",
    justifyContent: "stretch",
    transition: `border-color ${transition.base}, background ${transition.base}`,
    animation: rolling ? `${pulseAnim} 700ms ease-out` : undefined,
  })
}

const glowBurstAnim = (cssColor: string) =>
  keyframes({
    "0%": { boxShadow: `0 0 0 0 ${cssColor}` },
    "25%": { boxShadow: `0 0 1.75rem 0.625rem ${cssColor}` },
    "70%": { boxShadow: `0 0 0.875rem 0.25rem ${cssColor}` },
    "100%": { boxShadow: `0 0 0 0 ${cssColor}` },
  })

const selectedWrapperStyle = (burst: boolean, burstLevel: number) => {
  if (!burst) {
    return css({ flex: 1, display: "flex", "& > *": { flex: 1 } })
  }
  const glowCfg = getGlowConfig(burstLevel)
  return css({
    flex: 1,
    display: "flex",
    "& > *": { flex: 1 },
    animation: `${glowBurstAnim(glowCfg.cssColor)} 900ms ease-out forwards`,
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

const previewStyle = css({
  display: "grid",
  gridTemplateColumns: "1fr auto 1fr",
  alignItems: "center",
  gap: spacing.md,
  padding: spacing.md,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.md,
  background: "rgba(255,255,255,0.02)",
})

const previewRowStyle = css({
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

const previewArrowStyle = css({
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
  gap: spacing.xs,
  padding: spacing.sm,
  borderRadius: radius.md,
  background: "rgba(0, 0, 0, 0.25)",
})

const costRowStyle = css({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  fontSize: fontSize.sm,
  color: colors.textMuted,
})

const diamondCostStyle = css({
  color: colors.diamond,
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

const actionsStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  marginTop: "auto",
})

const bannerDropIn = keyframes({
  "0%": { transform: "translate(-50%, -30%) scale(0.85)", opacity: 0 },
  "40%": { transform: "translate(-50%, -50%) scale(1.05)", opacity: 1 },
  "70%": { transform: "translate(-50%, -50%) scale(0.98)", opacity: 1 },
  "100%": { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
})

const bannerBaseStyle = css({
  position: "absolute",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  padding: `${spacing.lg} ${spacing.xl}`,
  borderRadius: radius.xl,
  minWidth: "16.25rem",
  textAlign: "center",
  pointerEvents: "none",
  animation: `${bannerDropIn} 320ms cubic-bezier(0.22, 1, 0.36, 1)`,
  zIndex: 40,
  backdropFilter: "blur(0.625rem)",
})

const bannerTitleStyle = css({
  fontSize: fontSize.xl,
  fontWeight: 700,
  letterSpacing: "0.04em",
})

const bannerSubtitleStyle = css({
  fontSize: fontSize.sm,
  marginTop: spacing.xs,
  color: "rgba(255, 255, 255, 0.82)",
})

const bannerFlavorStyle = (flavor: ResultFlavor) => {
  switch (flavor) {
    case "success":
      return css({
        background: `linear-gradient(135deg, ${colors.success}, #2ea670)`,
        color: "#06210e",
        boxShadow: `0 1.125rem 2.5rem -0.625rem ${colors.success}88`,
      })
    case "failure-demoted":
      return css({
        background: `linear-gradient(135deg, ${colors.danger}, #b8213a)`,
        color: colors.text,
        boxShadow: `0 1.125rem 2.5rem -0.625rem ${colors.danger}88`,
      })
    case "failure-held":
      return css({
        background: `linear-gradient(135deg, ${colors.warning}, #b8740f)`,
        color: "#261708",
        boxShadow: `0 1.125rem 2.5rem -0.625rem ${colors.warning}88`,
      })
    case "error":
      return css({
        background: colors.bgElevated,
        color: colors.text,
        border: `0.125rem solid ${colors.borderStrong}`,
        boxShadow: shadow.floating,
      })
  }
}
