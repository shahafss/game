import { computed, defineComponent, onUnmounted, ref } from "vue"
import { css, cx, keyframes } from "@emotion/css"
import type { Item } from "@/types/item"
import type { ItemId } from "@/types/ids"
import type { MaterialStack } from "@/types/material"
import { RARITIES } from "@/types/item"
import { colors, fontSize, radius, shadow, spacing } from "@/styles/tokens"
import { Button } from "@/components/shared/Button"
import { InventoryGrid } from "@/components/meta/InventoryGrid"
import { useGameState } from "@/composables/useGameState"
import { useEquipWithTransfer } from "@/composables/useEquipWithTransfer"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useDevTools } from "@/composables/useDevTools"
import { listItemBases } from "@/data/items.catalog"
import { heroDisplayName, itemDisplayName, slotDisplayName } from "@/data/displayNames"
import { TransferConfirmModal } from "@/components/meta/TransferConfirmModal"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { MaterialTooltip } from "@/components/meta/MaterialTooltip"
import { EnhanceAnvil } from "@/components/meta/EnhanceAnvil"
import { UpgradeAnvil } from "@/components/meta/UpgradeAnvil"
import type { UpgradeBanner, UpgradeBannerFlavor } from "@/components/meta/UpgradeAnvil"

type BlacksmithMode = "upgrade" | "enhance"

interface ResultBanner extends UpgradeBanner {
  id: number
}

const BANNER_MS = 2200
// Below this width the layout is one column (the same break as the Home and Character screens).
const PHONE_MAX_WIDTH = "54rem"

export const BlacksmithView = defineComponent({
  name: "BlacksmithView",
  setup() {
    const gameState = useGameState()
    const devTools = useDevTools()
    const actions = usePlayerActions()
    const { requestEquip, pendingTransfer, confirmTransfer, cancelTransfer } =
      useEquipWithTransfer()

    const mode = ref<BlacksmithMode>("upgrade")
    const selectedItemId = ref<ItemId | null>(null)
    const resultBanner = ref<ResultBanner | null>(null)
    let bannerCounter = 0
    let bannerTimer: ReturnType<typeof setTimeout> | null = null

    // Feature 032 (research R11.3): the anvils' notices belong to the moment they were made.
    const clearAnvilNotices = (): void => {
      actions.clearNotice("upgrade")
      actions.clearNotice("enhancement")
    }

    onUnmounted(() => {
      if (bannerTimer) clearTimeout(bannerTimer)
      clearAnvilNotices()
    })

    const selectedItem = computed<Item | null>(() => {
      const id = selectedItemId.value
      if (id === null) return null
      return gameState.findItem(id) ?? null
    })

    const setMode = (next: BlacksmithMode): void => {
      if (mode.value === next) return
      mode.value = next
      // A banner worded for the other mode would mislead.
      resultBanner.value = null
      clearAnvilNotices()
    }

    // Tapping a tile selects it for the anvil; the grid opens the tooltip with Equip/Unequip.
    const handleSelect = (item: Item): void => {
      selectedItemId.value = item.id
    }

    // A material tap only opens its tooltip; it never becomes the anvil's item (FR-010).
    const openedMaterial = ref<MaterialStack | null>(null)
    const openMaterial = (stack: MaterialStack): void => {
      openedMaterial.value = stack
    }
    const closeMaterial = (): void => {
      openedMaterial.value = null
    }

    const showBanner = (banner: UpgradeBanner): void => {
      bannerCounter += 1
      resultBanner.value = { id: bannerCounter, ...banner }
      if (bannerTimer) clearTimeout(bannerTimer)
      bannerTimer = setTimeout(() => {
        resultBanner.value = null
        bannerTimer = null
      }, BANNER_MS)
    }

    // The tooltip's Equip/Unequip button (the transfer confirmation still applies).
    const toggleEquipFor = async (item: Item): Promise<void> => {
      const heroEquipped = gameState.state.heroEquipment[gameState.state.selectedHeroId] ?? {}
      const currentlyEquipped = heroEquipped[item.slot] === item.id
      if (currentlyEquipped) {
        const outcome = await actions.unequip(gameState.state.selectedHeroId, item.slot)
        if (outcome.ok) {
          showBanner({
            flavor: "failure-held",
            title: "Unequipped",
            subtitle: `${itemDisplayName(item.baseId)} returned to inventory.`,
          })
        }
      } else {
        const equipped = await requestEquip(item.id)
        if (equipped) {
          showBanner({
            flavor: "success",
            title: "Equipped",
            subtitle: `${itemDisplayName(item.baseId)} now in ${slotDisplayName(item.slot)} slot.`,
          })
        }
      }
    }

    const handleCardEquipToggle = (item: Item): void => {
      void toggleEquipFor(item)
    }

    // Developer grants (DEV only): the server writes them to the ledger with reason `dev`.
    const grantDebugItem = (): void => {
      const bases = listItemBases()
      const base = bases[Math.floor(Math.random() * bases.length)] // dev-only random
      const rarity = RARITIES[Math.floor(Math.random() * RARITIES.length)] // dev-only random
      void devTools.grant({ items: [{ baseId: base.baseId, rarity }] })
    }
    // One item of every catalog base, each with a random rarity, so any item can be tried by hand.
    const grantDebugAllGear = (): void => {
      const entries = listItemBases().map((base) => ({
        baseId: base.baseId,
        rarity: RARITIES[Math.floor(Math.random() * RARITIES.length)], // dev-only random
      }))
      void devTools.grant({ items: entries })
    }
    const grantDebugDiamonds = (): void => {
      void devTools.grant({ diamonds: 25 })
    }
    const grantDebugScrolls = (): void => {
      void devTools.grant({
        materials: {
          scroll_low: 5,
          scroll_medium: 5,
          scroll_high: 5,
          scroll_highest: 5,
          enhancement_stone: 2,
          purity_stone: 2,
        },
      })
    }
    const grantDebugGold = (): void => {
      void devTools.grant({ gold: 500 })
    }
    const grantDebugStones = (): void => {
      void devTools.grant({ materials: { enhancement_stone: 5 } })
    }
    const grantDebugPurityStones = (): void => {
      void devTools.grant({ materials: { purity_stone: 2 } })
    }

    return () => {
      const item = selectedItem.value
      const banner = resultBanner.value

      return (
        <div class={rootStyle}>
          <div class={scrollStyle} data-testid="blacksmith-scroll">
            <header class={headerStyle}>
              <div class={titleBlockStyle}>
                <span class={eyebrowStyle}>Blacksmith</span>
                <h1 class={titleStyle}>
                  {mode.value === "upgrade" ? "Gear Upgrade" : "Gear Enhancement"}
                </h1>
              </div>
            </header>

            <div
              class={modeSwitchStyle}
              role="tablist"
              aria-label="Blacksmith mode"
              data-testid="blacksmith-mode-switch"
              data-tutorial-target="blacksmithModes"
            >
              <button
                type="button"
                role="tab"
                class={modeButtonStyle(mode.value === "upgrade")}
                aria-selected={mode.value === "upgrade"}
                data-testid="mode-upgrade"
                onClick={() => setMode("upgrade")}
              >
                Upgrade
              </button>
              <button
                type="button"
                role="tab"
                class={modeButtonStyle(mode.value === "enhance")}
                aria-selected={mode.value === "enhance"}
                data-testid="mode-enhance"
                onClick={() => setMode("enhance")}
              >
                Enhance
              </button>
            </div>

            <section class={bodyStyle}>
              <div class={inventoryColumnStyle} data-tutorial-target="blacksmithInventory">
                <div class={panelHeaderStyle}>
                  <span>Inventory</span>
                  <span class={mutedStyle}>{gameState.state.inventory.length} items</span>
                </div>
                <div class={inventoryScrollStyle} data-testid="blacksmith-inventory-scroll">
                  <InventoryGrid
                    showControls={true}
                    selectedItemId={selectedItemId.value}
                    equipped={gameState.state.heroEquipment[gameState.shownHeroId.value] ?? {}}
                    enhanceMode={mode.value === "enhance"}
                    onSelect={handleSelect}
                    onEquipToggle={handleCardEquipToggle}
                    onOpenMaterial={openMaterial}
                  />
                </div>
                {import.meta.env.DEV && (
                  <div class={debugRowStyle}>
                    <Button variant="ghost" size="sm" onClick={grantDebugItem}>
                      + Random Item
                    </Button>
                    <Button variant="ghost" size="sm" onClick={grantDebugAllGear}>
                      + All gear
                    </Button>
                    <Button variant="ghost" size="sm" onClick={grantDebugDiamonds}>
                      + 25 Diamonds
                    </Button>
                    <Button variant="ghost" size="sm" onClick={grantDebugGold}>
                      + 500 Gold
                    </Button>
                    <Button variant="ghost" size="sm" onClick={grantDebugScrolls}>
                      + 5 Scrolls
                    </Button>
                    <Button variant="ghost" size="sm" onClick={grantDebugStones}>
                      + 5 Stones
                    </Button>
                    <Button variant="ghost" size="sm" onClick={grantDebugPurityStones}>
                      + 2 Purity
                    </Button>
                  </div>
                )}
              </div>

              {mode.value === "enhance" ? (
                <EnhanceAnvil item={item} />
              ) : (
                <UpgradeAnvil
                  item={item}
                  onBanner={showBanner}
                  onDismantled={() => {
                    selectedItemId.value = null
                  }}
                />
              )}
            </section>

            <div class={noticeWrapStyle} data-testid="blacksmith-notice">
              <PlayerActionNotice scope="equipment" />
            </div>
          </div>

          {banner && (
            <div key={banner.id} class={cx(bannerBaseStyle, bannerFlavorStyle(banner.flavor))}>
              <div class={bannerTitleStyle}>{banner.title}</div>
              <div class={bannerSubtitleStyle}>{banner.subtitle}</div>
            </div>
          )}

          {pendingTransfer.value && (
            <TransferConfirmModal
              ownerId={pendingTransfer.value.ownerId}
              onConfirm={async () => {
                const transferredItemId = pendingTransfer.value?.itemId
                const transferred = await confirmTransfer()
                const item = transferredItemId ? gameState.findItem(transferredItemId) : undefined
                if (transferred && item) {
                  showBanner({
                    flavor: "success",
                    title: "Transferred",
                    subtitle: `${itemDisplayName(item.baseId)} moved to ${heroDisplayName(gameState.state.selectedHeroId)}.`,
                  })
                }
              }}
              onCancel={cancelTransfer}
            />
          )}

          {openedMaterial.value && (
            <MaterialTooltip
              stack={openedMaterial.value}
              owned={gameState.state.materials[openedMaterial.value.material]}
              onClose={closeMaterial}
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
  background: `radial-gradient(ellipse at top, ${colors.bgElevated} 0%, ${colors.bg} 70%)`,
})

// Holds everything but the banner and the modals, so the banner stays centred on the visible
// screen. Not positioned: the anvils' confirm dialogs keep filling the root. On a phone this is
// the one scroll area, and the children's `order` puts the equipment notice between the mode
// switch and the body (feature 032, FR-001, FR-002).
const scrollStyle = css({
  display: "flex",
  flexDirection: "column",
  flex: 1,
  minHeight: 0,
  padding: spacing.lg,
  gap: spacing.lg,
  [`@media (max-width: ${PHONE_MAX_WIDTH})`]: {
    overflowY: "auto",
  },
})

// Wide: after the body, where the notice always was. Phone: next to the item tooltip's Equip
// button, as on the Character tab. An empty wrapper takes no space (nor a flex gap).
const noticeWrapStyle = css({
  order: 5,
  "&:empty": { display: "none" },
  [`@media (max-width: ${PHONE_MAX_WIDTH})`]: {
    order: 3,
  },
})

const headerStyle = css({
  order: 1,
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

const modeSwitchStyle = css({
  order: 2,
  display: "flex",
  gap: spacing.xs,
  padding: spacing.xs,
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.pill,
})

const modeButtonStyle = (active: boolean) =>
  css({
    flex: 1,
    minHeight: "2.75rem",
    border: "none",
    borderRadius: radius.pill,
    cursor: "pointer",
    fontSize: fontSize.sm,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: active ? colors.bg : colors.textMuted,
    background: active ? colors.accent : "transparent",
    transition: "background 150ms ease, color 150ms ease",
  })

const bodyStyle = css({
  order: 4,
  flex: 1,
  display: "grid",
  gridTemplateColumns: "minmax(0, 2fr) minmax(17.5rem, 1fr)",
  gap: spacing.lg,
  minHeight: 0,
  [`@media (max-width: ${PHONE_MAX_WIDTH})`]: {
    gridTemplateColumns: "1fr",
    // Both rows grow with their content: the page scrolls, not the tile box (feature 032).
    gridTemplateRows: "auto auto",
    flex: "none",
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
  // On a phone the panel is a plain list on the page background, as on the Character tab.
  [`@media (max-width: ${PHONE_MAX_WIDTH})`]: {
    padding: 0,
    border: "none",
    background: "transparent",
    boxShadow: "none",
    backdropFilter: "none",
  },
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
  [`@media (max-width: ${PHONE_MAX_WIDTH})`]: {
    flex: "none",
    overflowY: "visible",
    paddingRight: 0,
  },
})

const debugRowStyle = css({
  display: "flex",
  gap: spacing.sm,
  flexWrap: "wrap",
  paddingTop: spacing.sm,
  borderTop: `0.125rem dashed ${colors.border}`,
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

const bannerFlavorStyle = (flavor: UpgradeBannerFlavor) => {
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
