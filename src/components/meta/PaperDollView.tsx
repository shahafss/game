import { defineComponent, ref } from "vue"
import { css, cx } from "@emotion/css"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { useGameState } from "@/composables/useGameState"
import { useInventory, computeItemPower } from "@/composables/useInventory"
import {
  colors,
  fontSize,
  getGlowStyle,
  radius,
  rarityPalette,
  shadow,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"

// ─── Slot layout metadata ────────────────────────────────────────────────────

interface PaperSlot {
  slot: EquipSlot
  label: string
  icon: string
  /** Position as percentage within the silhouette container. */
  top: string
  left: string
}

/** Only wearable slots appear on the silhouette. Jewelry has its own row. */
const PAPER_SLOTS: PaperSlot[] = [
  { slot: "armor", label: "Armor", icon: "🛡", top: "28%", left: "calc(50% - 1.375rem)" },
  { slot: "weapon", label: "Weapon", icon: "⚔", top: "52%", left: "70%" },
]

const JEWELRY_SLOTS: PaperSlot[] = [
  { slot: "amulet", label: "Amulet", icon: "🔮", top: "0", left: "0" },
  { slot: "ring", label: "Ring", icon: "💍", top: "0", left: "0" },
]

// ─── Sub-components ──────────────────────────────────────────────────────────

/** Single interactive equipment slot button. */
const SlotButton = defineComponent({
  name: "SlotButton",
  props: {
    slot: { type: String as unknown as () => EquipSlot, required: true },
    label: { type: String, required: true },
    icon: { type: String, required: true },
    item: { type: Object as () => Item | undefined, default: undefined },
    /** When true the slot is a jewelry slot — glow is suppressed per M14 spec. */
    isJewelry: { type: Boolean, default: false },
  },
  emits: { click: () => true },
  setup(props, { emit }) {
    return () => {
      const { item, label, icon, isJewelry } = props
      const pal = item ? rarityPalette[item.rarity] : null
      const glowClass = !isJewelry && item && item.level > 0 ? getGlowStyle(item.level) : ""

      return (
        <button
          type="button"
          class={cx(slotBtnStyle(!!item, pal?.glow ?? null), glowClass)}
          title={label}
          onClick={() => emit("click")}
        >
          {item ? (
            <>
              <span class={slotItemIconStyle}>{icon}</span>
              {item.level > 0 && <span class={slotLevelBadgeStyle(pal!.fg)}>+{item.level}</span>}
            </>
          ) : (
            <span class={slotEmptyIconStyle}>{icon}</span>
          )}
          <span class={slotLabelStyle(!!item)}>{label}</span>
        </button>
      )
    }
  },
})

/** Slot picker modal overlay — shows all items for a given slot. */
const SlotPickerModal = defineComponent({
  name: "SlotPickerModal",
  props: {
    slot: { type: String as unknown as () => EquipSlot, required: true },
    equippedId: { type: String as unknown as () => ItemId | undefined, default: undefined },
    slotItems: { type: Array as () => Item[], required: true },
  },
  emits: {
    equip: (_id: ItemId) => true,
    unequip: () => true,
    close: () => true,
  },
  setup(props, { emit }) {
    const SLOT_LABELS: Record<EquipSlot, string> = {
      weapon: "Weapon",
      armor: "Armor",
      amulet: "Amulet",
      ring: "Ring",
    }

    return () => {
      const { slot, equippedId, slotItems } = props

      return (
        <div class={modalBackdropStyle} onClick={() => emit("close")}>
          <div class={modalSheetStyle} onClick={(e) => e.stopPropagation()}>
            <div class={modalHeaderStyle}>
              <span class={modalTitleStyle}>Select {SLOT_LABELS[slot]}</span>
              <button type="button" class={modalCloseStyle} onClick={() => emit("close")}>
                ✕
              </button>
            </div>

            {slotItems.length === 0 ? (
              <div class={modalEmptyStyle}>
                No {SLOT_LABELS[slot].toLowerCase()} items in inventory.
              </div>
            ) : (
              <div class={modalListStyle}>
                {slotItems.map((item) => {
                  const isEquipped = item.id === equippedId
                  const pal = rarityPalette[item.rarity]
                  const power = computeItemPower(item)

                  const isJewelrySlot = props.slot === "amulet" || props.slot === "ring"

                  return (
                    <div
                      key={item.id}
                      class={cx(
                        modalItemRowStyle(isEquipped, pal.glow),
                        !isJewelrySlot && item.level > 0 ? getGlowStyle(item.level) : ""
                      )}
                      onClick={() => (isEquipped ? emit("unequip") : emit("equip", item.id))}
                    >
                      <div class={modalItemIconStyle(pal.bg, pal.glow, isEquipped)}>⚙</div>
                      <div class={modalItemInfoStyle}>
                        <span class={modalItemNameStyle}>{item.baseId.replace(/_/g, " ")}</span>
                        <span class={modalItemMetaStyle}>
                          <span class={rarityLabelStyle(pal.fg)}>{item.rarity}</span>
                          {item.level > 0 && <span class={levelBadgeStyle}>+{item.level}</span>}
                          <span class={powerLabelStyle}>⚡ {power.toFixed(0)}</span>
                        </span>
                      </div>
                      <div class={modalItemActionStyle}>
                        {isEquipped ? (
                          <span class={equippedTagStyle}>Equipped ✓</span>
                        ) : (
                          <span class={equipActionStyle}>Equip →</span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {equippedId && (
              <button type="button" class={unequipBtnStyle} onClick={() => emit("unequip")}>
                Unequip
              </button>
            )}
          </div>
        </div>
      )
    }
  },
})

// ─── Main component ───────────────────────────────────────────────────────────

export const PaperDollView = defineComponent({
  name: "PaperDollView",
  setup() {
    const game = useGameState()
    const { itemsForSlot } = useInventory()

    const activeSlot = ref<EquipSlot | null>(null)

    const getEquippedItem = (slot: EquipSlot): Item | undefined => {
      const id = game.state.equipped[slot]
      if (!id) return undefined
      return (game.state.inventory as Item[]).find((i) => i.id === id)
    }

    const openSlotPicker = (slot: EquipSlot): void => {
      activeSlot.value = slot
    }

    const handleEquip = (itemId: ItemId): void => {
      game.equipItem(itemId)
      activeSlot.value = null
    }

    const handleUnequip = (): void => {
      if (activeSlot.value) {
        game.unequipSlot(activeSlot.value)
      }
      activeSlot.value = null
    }

    return () => {
      const { equipped } = game.state

      return (
        <div class={containerStyle}>
          {/* ── Silhouette + wearable slots ── */}
          <div class={dollContainerStyle}>
            <div class={silhouetteWrapStyle}>
              {/* SVG warrior silhouette */}
              <svg
                class={silhouetteSvgStyle}
                viewBox="0 0 100 200"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                {/* Head */}
                <circle
                  cx="50"
                  cy="20"
                  r="13"
                  fill="rgba(90,70,40,0.25)"
                  stroke="rgba(166,122,66,0.35)"
                  stroke-width="1.5"
                />
                {/* Neck */}
                <rect x="44" y="32" width="12" height="9" fill="rgba(90,70,40,0.2)" />
                {/* Torso */}
                <path
                  d="M28 41 L72 41 L76 98 L24 98 Z"
                  fill="rgba(90,70,40,0.22)"
                  stroke="rgba(166,122,66,0.3)"
                  stroke-width="1.5"
                />
                {/* Left arm */}
                <path
                  d="M28 44 L12 56 L10 92 L20 92 L21 60 L32 50 Z"
                  fill="rgba(90,70,40,0.2)"
                  stroke="rgba(166,122,66,0.25)"
                  stroke-width="1.2"
                />
                {/* Right arm */}
                <path
                  d="M72 44 L88 56 L90 92 L80 92 L79 60 L68 50 Z"
                  fill="rgba(90,70,40,0.2)"
                  stroke="rgba(166,122,66,0.25)"
                  stroke-width="1.2"
                />
                {/* Left leg */}
                <path
                  d="M30 98 L26 168 L40 168 L43 108 Z"
                  fill="rgba(90,70,40,0.2)"
                  stroke="rgba(166,122,66,0.25)"
                  stroke-width="1.2"
                />
                {/* Right leg */}
                <path
                  d="M70 98 L74 168 L60 168 L57 108 Z"
                  fill="rgba(90,70,40,0.2)"
                  stroke="rgba(166,122,66,0.25)"
                  stroke-width="1.2"
                />
                {/* Belt */}
                <rect
                  x="24"
                  y="90"
                  width="52"
                  height="8"
                  rx="2"
                  fill="rgba(100,70,30,0.3)"
                  stroke="rgba(166,122,66,0.3)"
                  stroke-width="1"
                />
              </svg>

              {/* Equipment slot overlays */}
              {PAPER_SLOTS.map(({ slot, label, icon, top, left }) => {
                const item = getEquippedItem(slot)
                return (
                  <div key={slot} class={slotOverlayStyle(top, left)}>
                    <SlotButton
                      slot={slot}
                      label={label}
                      icon={icon}
                      item={item}
                      onClick={() => openSlotPicker(slot)}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          {/* ── Jewelry row ── */}
          <div class={jewelryRowStyle}>
            <span class={jewelrySectionLabelStyle}>Jewelry</span>
            <div class={jewelrySlotsStyle}>
              {JEWELRY_SLOTS.map(({ slot, label, icon }) => {
                const item = getEquippedItem(slot)
                return (
                  <SlotButton
                    key={slot}
                    slot={slot}
                    label={label}
                    icon={icon}
                    item={item}
                    isJewelry={true}
                    onClick={() => openSlotPicker(slot)}
                  />
                )
              })}
            </div>
          </div>

          {/* ── Slot picker modal ── */}
          {activeSlot.value && (
            <SlotPickerModal
              slot={activeSlot.value}
              equippedId={equipped[activeSlot.value]}
              slotItems={itemsForSlot(activeSlot.value)}
              onEquip={handleEquip}
              onUnequip={handleUnequip}
              onClose={() => {
                activeSlot.value = null
              }}
            />
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.lg,
  position: "relative",
})

const dollContainerStyle = css({
  display: "flex",
  justifyContent: "center",
  width: "100%",
})

const silhouetteWrapStyle = css({
  position: "relative",
  width: "12.5rem",
  height: "12.5rem",
  flexShrink: 0,
})

const silhouetteSvgStyle = css({
  position: "absolute",
  top: 0,
  left: "50%",
  transform: "translateX(-50%)",
  width: "100%",
  height: "100%",
  pointerEvents: "none",
})

const slotOverlayStyle = (top: string, left: string) =>
  css({
    position: "absolute",
    top,
    left,
  })

const slotBtnStyle = (hasItem: boolean, glow: string | null) =>
  css({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: spacing.xxs,
    width: "2.75rem",
    height: "3.25rem",
    padding: spacing.xs,
    background: hasItem ? `rgba(36, 25, 15, 0.95)` : `rgba(20, 16, 10, 0.7)`,
    border: `0.1rem ${hasItem ? "solid" : "dashed"} ${glow ?? colors.border}`,
    borderRadius: radius.md,
    cursor: "pointer",
    boxShadow: glow && hasItem ? shadow.glow(glow) : "none",
    transition: `all ${transition.fast}`,
    "&:active": {
      transform: "scale(0.94)",
    },
  })

const slotItemIconStyle = css({
  fontSize: fontSize.lg,
  lineHeight: 1,
})

const slotEmptyIconStyle = css({
  fontSize: fontSize.lg,
  lineHeight: 1,
  opacity: 0.3,
})

const slotLabelStyle = (hasItem: boolean) =>
  css({
    fontSize: "0.5rem",
    fontWeight: 700,
    color: hasItem ? colors.textMuted : colors.textDim,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    lineHeight: 1,
    textAlign: "center",
  })

const slotLevelBadgeStyle = (fg: string) =>
  css({
    position: "absolute",
    top: "-0.25rem",
    right: "-0.25rem",
    fontSize: "0.5rem",
    fontWeight: 900,
    color: fg,
    background: colors.bgPanel,
    border: `0.125rem solid ${fg}`,
    borderRadius: radius.pill,
    padding: "0 0.185rem",
    lineHeight: "0.75rem",
  })

const jewelryRowStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: spacing.xs,
  width: "100%",
})

const jewelrySectionLabelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textDim,
  textTransform: "uppercase",
  letterSpacing: "0.15em",
})

const jewelrySlotsStyle = css({
  display: "flex",
  gap: spacing.md,
  justifyContent: "center",
})

// ─── Modal styles ─────────────────────────────────────────────────────────────

const modalBackdropStyle = css({
  position: "fixed",
  inset: 0,
  background: "rgba(0, 0, 0, 0.72)",
  zIndex: zIndex.modal,
  display: "flex",
  alignItems: "flex-end",
})

const modalSheetStyle = css({
  width: "100%",
  maxWidth: "30rem",
  margin: "0 auto",
  background: colors.bgElevated,
  borderTop: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: `${radius.xl} ${radius.xl} 0 0`,
  padding: spacing.lg,
  paddingBottom: `calc(${spacing.lg} + env(safe-area-inset-bottom, 0))`,
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  maxHeight: "70vh",
  overflowY: "auto",
  boxShadow: "0 -0.5rem 2.5rem rgba(0,0,0,0.6)",
})

const modalHeaderStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  paddingBottom: spacing.sm,
  borderBottom: `0.125rem solid ${colors.border}`,
})

const modalTitleStyle = css({
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.parchment,
  letterSpacing: "0.04em",
})

const modalCloseStyle = css({
  fontSize: fontSize.sm,
  color: colors.textDim,
  background: "transparent",
  border: "none",
  cursor: "pointer",
  padding: spacing.xs,
  borderRadius: radius.sm,
  "&:hover": { color: colors.text },
})

const modalEmptyStyle = css({
  padding: spacing.xl,
  textAlign: "center",
  color: colors.textDim,
  fontSize: fontSize.sm,
  fontStyle: "italic",
})

const modalListStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

const modalItemRowStyle = (isEquipped: boolean, glow: string) =>
  css({
    display: "flex",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    background: isEquipped ? `rgba(212, 165, 72, 0.1)` : `rgba(36, 25, 15, 0.8)`,
    border: `0.125rem solid ${isEquipped ? colors.accent : colors.border}`,
    borderRadius: radius.lg,
    cursor: "pointer",
    transition: `all ${transition.fast}`,
    boxShadow: isEquipped ? `0 0 0.625rem ${glow}` : "none",
    "&:active": { transform: "scale(0.98)" },
  })

const modalItemIconStyle = (bg: string, glow: string, isEquipped: boolean) =>
  css({
    width: "2.5rem",
    height: "2.5rem",
    borderRadius: radius.md,
    background: bg,
    border: `0.125rem solid ${isEquipped ? colors.accent : glow}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: fontSize.lg,
    flexShrink: 0,
  })

const modalItemInfoStyle = css({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  gap: "0.185rem",
})

const modalItemNameStyle = css({
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.text,
  textTransform: "capitalize",
})

const modalItemMetaStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xs,
})

const rarityLabelStyle = (fg: string) =>
  css({
    fontSize: "0.563rem",
    fontWeight: 900,
    color: fg,
    textTransform: "uppercase",
    letterSpacing: "0.1em",
  })

const levelBadgeStyle = css({
  fontSize: "0.625rem",
  fontWeight: 900,
  color: colors.gold,
  background: "rgba(242, 194, 75, 0.15)",
  border: `0.125rem solid rgba(242, 194, 75, 0.4)`,
  borderRadius: radius.pill,
  padding: `0 ${spacing.xs}`,
})

const powerLabelStyle = css({
  fontSize: "0.625rem",
  color: colors.textDim,
  fontWeight: 600,
})

const modalItemActionStyle = css({
  flexShrink: 0,
})

const equippedTagStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.accent,
})

const equipActionStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 600,
  color: colors.textMuted,
})

const unequipBtnStyle = css({
  width: "100%",
  padding: spacing.sm,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textDim,
  background: "transparent",
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.lg,
  cursor: "pointer",
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  transition: `all ${transition.fast}`,
  "&:hover": {
    color: colors.danger,
    borderColor: colors.danger,
  },
})
