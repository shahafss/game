import { computed, defineComponent, ref, Teleport } from "vue"
import { css, keyframes } from "@emotion/css"
import type { Item, EquipSlot } from "@/types/item"
import { EQUIP_SLOTS } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { useGameState } from "@/composables/useGameState"
import { useEquipWithTransfer } from "@/composables/useEquipWithTransfer"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useInventory, computeItemPower } from "@/composables/useInventory"
import { useClassSetCount, useHeroAuraStep } from "@/composables/useCharacterStats"
import { TransferConfirmModal } from "@/components/meta/TransferConfirmModal"
import { ItemTile, ClassMatchBadge, matchLabelFor } from "@/components/meta/ItemTile"
import { clearFallbackFlag, swapToFallbackOnce } from "@/components/meta/itemImage"
import { ClassSetLine } from "@/components/meta/ClassSetLineRow"
import { itemIconUrl } from "@/assets/items"
import { itemArtKey } from "@/itemArt/art"
import { getItemBase, getItemClassHero } from "@/data/items.catalog"
import { HeroRigCanvas } from "@/components/meta/HeroRigCanvas"
import {
  colors,
  fontSize,
  AURA_STEPS,
  getAuraStep,
  getGlowStyle,
  radius,
  rarityPalette,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"

// ─── Hero stage themes ────────────────────────────────────────────────────────

interface HeroStageTheme {
  readonly accent: string
  readonly glowRgba: string
  readonly gradient: string
  readonly heroName: string
}

const HERO_STAGE_THEMES: Readonly<Record<string, HeroStageTheme>> = {
  warrior: {
    accent: "#d4842a",
    glowRgba: "rgba(212, 132, 42, 0.65)",
    gradient: "linear-gradient(180deg, #2e1505 0%, #5c2c0e 65%, #7a3d15 100%)",
    heroName: "Warrior",
  },
  mage: {
    accent: "#a560ff",
    glowRgba: "rgba(165, 96, 255, 0.65)",
    gradient: "linear-gradient(180deg, #150830 0%, #321268 65%, #4a1a8c 100%)",
    heroName: "Mage",
  },
  archer: {
    accent: "#4ec84e",
    glowRgba: "rgba(78, 200, 78, 0.65)",
    gradient: "linear-gradient(180deg, #051e06 0%, #0f4a14 65%, #18671d 100%)",
    heroName: "Archer",
  },
}

const DEFAULT_THEME: HeroStageTheme = HERO_STAGE_THEMES.warrior

// ─── Slot layout definitions ──────────────────────────────────────────────────

interface EquipSlotDef {
  readonly equipSlot: EquipSlot
  readonly label: string
  readonly icon: string
}

const LEFT_SLOTS: readonly EquipSlotDef[] = [
  { equipSlot: "weapon", label: "Weapon", icon: "⚔" },
  { equipSlot: "amulet", label: "Amulet", icon: "🔮" },
  { equipSlot: "gloves", label: "Gloves", icon: "🧤" },
]

const RIGHT_SLOTS: readonly EquipSlotDef[] = [
  { equipSlot: "armor", label: "Armor", icon: "🛡" },
  { equipSlot: "ring", label: "Ring", icon: "💍" },
  { equipSlot: "boots", label: "Boots", icon: "👢" },
]

/** Sits centred above the hero portrait, in the middle column. */
const HELMET_SLOT: EquipSlotDef = { equipSlot: "helmet", label: "Helmet", icon: "⛑" }

// ─── Sub-components ───────────────────────────────────────────────────────────

/** Filled: wraps ItemTile; Empty: dimmed placeholder. */
const EquipSlotCard = defineComponent({
  name: "EquipSlotCard",
  props: {
    equipSlot: { type: String as unknown as () => EquipSlot, required: true },
    label: { type: String, required: true },
    icon: { type: String, required: true },
    item: { type: Object as () => Item | undefined, default: undefined },
    classMatch: { type: Boolean, default: false },
  },
  emits: { open: () => true },
  setup(props, { emit }) {
    return () => {
      const { item, label, icon } = props

      return (
        <div class={slotCardStyle}>
          {item ? (
            <div class={filledClickAreaStyle} onClick={() => emit("open")}>
              <ItemTile item={item} equipped={true} classMatch={props.classMatch} />
            </div>
          ) : (
            <button
              type="button"
              class={emptySlotTileStyle}
              title={`Equip ${label}`}
              onClick={() => emit("open")}
            >
              <span class={emptySlotIconStyle}>{icon}</span>
            </button>
          )}
          <span class={slotNameStyle}>{label}</span>
        </div>
      )
    }
  },
})

/**
 * Height of the hero name banner. The hero's box ends above it: the composite's bottom inset is
 * this same value, so the whole hero and its weapon stay visible (feature 017 R17).
 */
export const HERO_NAME_BANNER_HEIGHT = "2rem"

// ─── Hero composite (aura + hero canvas) ─────────────────────────────────────

/** The CSS aura behind the hero canvas (feature 010); the canvas draws the animated hero. */
const HeroComposite = defineComponent({
  name: "HeroComposite",
  props: {
    heroId: { type: String, required: true },
    inventory: { type: Array as () => readonly Item[], required: true },
    equipped: {
      type: Object as () => Partial<Record<EquipSlot, ItemId>>,
      required: true,
    },
    /** Aura step 11-15 (feature 010); null shows no aura. */
    auraStep: { type: Number as unknown as () => number | null, default: null },
  },
  setup(props) {
    return () => {
      const { heroId, inventory, equipped, auraStep } = props
      const aura = getAuraStep(auraStep)

      return (
        <div
          class={compositeStyle}
          data-testid="hero-composite"
          style={{ paddingBottom: HERO_NAME_BANNER_HEIGHT }}
        >
          {/* Layer -1: hero aura, behind the hero */}
          {aura ? <div class={auraStyleFor(aura.step)} data-aura-step={aura.step} /> : null}

          {/* Layer 0: the animated hero with its gear and glow (feature 017) */}
          <HeroRigCanvas heroId={heroId} inventory={inventory} equipped={equipped} />
        </div>
      )
    }
  },
})

/** One precomputed class per aura step. Only `opacity` and `transform` animate. */
const AURA_CLASSES: Readonly<Record<number, string>> = Object.fromEntries(
  AURA_STEPS.map((aura) => {
    const pulse = keyframes({
      "0%, 100%": {
        opacity: aura.lobbyOpacityMin,
        transform: "translate3d(-50%, -50%, 0) scale(0.94)",
      },
      "50%": { opacity: aura.lobbyOpacityMax, transform: "translate3d(-50%, -50%, 0) scale(1)" },
    })
    return [
      aura.step,
      css({
        position: "absolute",
        top: "50%",
        left: "50%",
        width: `${aura.lobbySizePercent}%`,
        aspectRatio: "1 / 1",
        borderRadius: "50%",
        background: `radial-gradient(circle, ${aura.innerColor} 0%, ${aura.outerColor} 70%)`,
        pointerEvents: "none",
        opacity: aura.lobbyOpacityMin,
        transform: "translate3d(-50%, -50%, 0)",
        willChange: "transform, opacity",
        animation: `${pulse} ${aura.lobbyPulseSeconds}s ease-in-out infinite`,
      }),
    ]
  })
)

const auraStyleFor = (step: number): string => AURA_CLASSES[step] ?? ""

const compositeStyle = css({
  position: "relative",
  width: "100%",
  boxSizing: "border-box",
  flex: 1,
  display: "flex",
  // The canvas animates the hero itself (15 fps); the aura layer stays behind it
  minHeight: 0,
})

// ─────────────────────────────────────────────────────────────────────────────

/** Bottom sheet for picking a slot's item from inventory. */
const SlotPickerModal = defineComponent({
  name: "SlotPickerModal",
  props: {
    slot: { type: String as unknown as () => EquipSlot, required: true },
    equippedId: { type: String as unknown as () => ItemId | undefined, default: undefined },
    slotItems: { type: Array as () => Item[], required: true },
    /** The hero whose class marks the rows (feature 009). */
    heroId: { type: String, required: true },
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
      helmet: "Helmet",
      gloves: "Gloves",
      boots: "Boots",
      amulet: "Amulet",
      ring: "Ring",
    }

    // Item id -> picture URL, the same picture the inventory tile shows (feature 025)
    const iconUrls = computed(() => {
      const urls = new Map<string, string>()
      for (const item of props.slotItems) {
        urls.set(item.id, itemIconUrl(itemArtKey(item.baseId, item.rarity)))
      }
      return urls
    })

    // Item id -> badge label, only for the items that match the shown hero's class.
    const matchLabels = computed(() => {
      const labels = new Map<string, string>()
      for (const item of props.slotItems) {
        if (getItemClassHero(item.baseId) !== props.heroId) continue
        const label = matchLabelFor(item.baseId)
        if (label) labels.set(item.id, label)
      }
      return labels
    })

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
                  const isJewelrySlot = slot === "amulet" || slot === "ring"
                  const matchLabel = matchLabels.value.get(item.id)

                  return (
                    <div
                      key={item.id}
                      class={[
                        modalItemRowStyle(isEquipped, pal.glow),
                        !isJewelrySlot ? getGlowStyle(item.level) : "",
                      ].join(" ")}
                      onClick={() => (isEquipped ? emit("unequip") : emit("equip", item.id))}
                    >
                      <div
                        class={modalItemIconStyle(pal.bg, pal.glow, pal.fg, isEquipped)}
                        data-testid="picker-item-icon"
                      >
                        <img
                          src={iconUrls.value.get(item.id) ?? itemIconUrl("fallback")}
                          class={modalItemImageStyle}
                          alt=""
                          onLoad={clearFallbackFlag}
                          onError={swapToFallbackOnce}
                        />
                      </div>
                      <div class={modalItemInfoStyle}>
                        <span class={modalItemNameStyle}>
                          {getItemBase(item.baseId)?.displayName ?? item.baseId}
                        </span>
                        <span class={modalItemMetaStyle}>
                          <span class={rarityLabelStyle(pal.fg)}>{item.rarity}</span>
                          {item.level > 0 && <span class={levelBadgeStyle}>+{item.level}</span>}
                          <span class={powerLabelStyle}>⚡ {power.toFixed(0)}</span>
                          {matchLabel && <ClassMatchBadge label={matchLabel} inline={true} />}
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

// A hero without an equipment entry: one shared object, so the canvas props stay stable
const NO_EQUIPMENT: Readonly<Partial<Record<EquipSlot, ItemId>>> = Object.freeze({})

// ─── Main component ───────────────────────────────────────────────────────────

export const PaperDollView = defineComponent({
  name: "PaperDollView",
  setup() {
    const game = useGameState()
    const { itemsForSlot } = useInventory()
    const { requestEquip, pendingTransfer, confirmTransfer, cancelTransfer } =
      useEquipWithTransfer()
    const actions = usePlayerActions()
    const classSetCount = useClassSetCount()
    const heroAuraStep = useHeroAuraStep()

    const activeSlot = ref<EquipSlot | null>(null)

    const getEquippedItem = (slot: EquipSlot): Item | undefined => {
      const heroEquipped = game.state.heroEquipment[game.shownHeroId.value] ?? {}
      const id = heroEquipped[slot]
      if (!id) return undefined
      return (game.state.inventory as Item[]).find((i) => i.id === id)
    }

    // True when the item worn in the slot belongs to the shown hero's class.
    const matchingSlots = computed(() => {
      const slots = new Set<EquipSlot>()
      for (const slot of EQUIP_SLOTS) {
        const item = getEquippedItem(slot)
        if (item !== undefined && getItemClassHero(item.baseId) === game.shownHeroId.value) {
          slots.add(slot)
        }
      }
      return slots
    })
    const matchesShownHero = (slot: EquipSlot): boolean => matchingSlots.value.has(slot)

    const openSlotPicker = (slot: EquipSlot): void => {
      activeSlot.value = slot
    }

    // The change shows at once and the server confirms it; a refusal puts it back and the
    // equipment notice of the screen says why (feature 007).
    const handleEquip = (itemId: ItemId): void => {
      void requestEquip(itemId)
      activeSlot.value = null
    }

    const handleUnequip = (): void => {
      if (activeSlot.value) {
        void actions.unequip(game.state.selectedHeroId, activeSlot.value)
      }
      activeSlot.value = null
    }

    return () => {
      const shownHeroId = game.shownHeroId.value
      const heroEquipped = game.state.heroEquipment[shownHeroId] ?? NO_EQUIPMENT
      const theme = HERO_STAGE_THEMES[shownHeroId] ?? DEFAULT_THEME

      return (
        <div class={containerStyle}>
          {/* ── 3-column hero stage ── */}
          <div class={stageAreaStyle}>
            {/* Left column: Weapon, Amulet, Gloves */}
            <div class={slotColumnStyle} data-testid="slot-column-left">
              {LEFT_SLOTS.map(({ equipSlot, label, icon }) => (
                <EquipSlotCard
                  key={equipSlot}
                  equipSlot={equipSlot}
                  label={label}
                  icon={icon}
                  item={getEquippedItem(equipSlot)}
                  classMatch={matchesShownHero(equipSlot)}
                  onOpen={() => openSlotPicker(equipSlot)}
                />
              ))}
            </div>

            {/* Center: helmet slot above the layered hero composite + pedestal glow */}
            <div class={heroCenterStyle} data-testid="slot-column-center">
              <div class={helmetSlotStyle}>
                <EquipSlotCard
                  equipSlot={HELMET_SLOT.equipSlot}
                  label={HELMET_SLOT.label}
                  icon={HELMET_SLOT.icon}
                  item={getEquippedItem(HELMET_SLOT.equipSlot)}
                  classMatch={matchesShownHero(HELMET_SLOT.equipSlot)}
                  onOpen={() => openSlotPicker(HELMET_SLOT.equipSlot)}
                />
              </div>
              <div class={heroFrameStyle(theme.gradient, theme.accent)}>
                <HeroComposite
                  heroId={shownHeroId}
                  inventory={game.state.inventory}
                  equipped={heroEquipped}
                  auraStep={heroAuraStep.value}
                />
                <div
                  class={heroNameBannerStyle}
                  data-testid="hero-name-banner"
                  style={{ height: HERO_NAME_BANNER_HEIGHT }}
                >
                  <span class={heroNameTextStyle(theme.accent)}>{theme.heroName}</span>
                </div>
                <div class={heroFrameShineStyle(theme.accent)} />
              </div>
              <div class={pedestalGlowStyle(theme.glowRgba)} />
            </div>

            {/* Right column: Armor, Ring, Boots */}
            <div class={slotColumnStyle} data-testid="slot-column-right">
              {RIGHT_SLOTS.map(({ equipSlot, label, icon }) => (
                <EquipSlotCard
                  key={equipSlot}
                  equipSlot={equipSlot}
                  label={label}
                  icon={icon}
                  item={getEquippedItem(equipSlot)}
                  classMatch={matchesShownHero(equipSlot)}
                  onOpen={() => openSlotPicker(equipSlot)}
                />
              ))}
            </div>
          </div>

          <div data-testid="class-set-row">
            <ClassSetLine heroId={shownHeroId} count={classSetCount.value} />
          </div>

          {/* ── Slot picker modal ── */}
          {/* Teleported to <body>: NavigationShell's viewport is a stacking context that would
              paint the backdrop below the bottom tab bar (FR-009). */}
          {activeSlot.value && (
            <Teleport to="body">
              <SlotPickerModal
                slot={activeSlot.value}
                equippedId={heroEquipped[activeSlot.value]}
                slotItems={itemsForSlot(activeSlot.value)}
                heroId={shownHeroId}
                onEquip={handleEquip}
                onUnequip={handleUnequip}
                onClose={() => {
                  activeSlot.value = null
                }}
              />
            </Teleport>
          )}

          {pendingTransfer.value && (
            <TransferConfirmModal
              ownerId={pendingTransfer.value.ownerId}
              onConfirm={() => void confirmTransfer()}
              onCancel={cancelTransfer}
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
  gap: spacing.sm,
  position: "relative",
})

const stageAreaStyle = css({
  display: "grid",
  gridTemplateColumns: "4.875rem 1fr 4.875rem",
  gap: spacing.md,
  width: "100%",
  // Row height is driven by the heroFrame's minHeight/aspectRatio — no explicit minHeight needed
})

const slotColumnStyle = css({
  display: "flex",
  flexDirection: "column",
  justifyContent: "space-around",
  alignItems: "center",
})

const slotCardStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "0.185rem",
})

const filledClickAreaStyle = css({
  cursor: "pointer",
  borderRadius: radius.md,
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.92)" },
})

const emptySlotTileStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "4.5rem",
  height: "4.5rem",
  background: "rgba(20, 16, 10, 0.55)",
  border: `0.1rem dashed ${colors.border}`,
  borderRadius: radius.md,
  cursor: "pointer",
  transition: `all ${transition.fast}`,
  "&:hover": {
    borderColor: `${colors.accent}66`,
    background: "rgba(212, 165, 72, 0.05)",
  },
  "&:active": { transform: "scale(0.92)" },
})

const emptySlotIconStyle = css({
  fontSize: fontSize.xl,
  opacity: 0.22,
})

const slotNameStyle = css({
  fontSize: "0.55rem",
  fontWeight: 700,
  color: colors.textDim,
  textTransform: "uppercase",
  letterSpacing: "0.1em",
  textAlign: "center",
})

// ── Hero center ───────────────────────────────────────────────────────────────

const heroCenterStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 0,
  // Lets the grid column shrink below the frame's content width on a 390px screen
  minWidth: 0,
})

const helmetSlotStyle = css({
  paddingBottom: spacing.xs,
})

const heroFrameStyle = (gradient: string, accent: string) =>
  css({
    position: "relative",
    width: "100%",
    // Maintain portrait proportion; minHeight keeps the frame readable beside the side columns
    aspectRatio: "3 / 4",
    minHeight: "14rem",
    maxHeight: "20rem",
    background: gradient,
    border: `0.125rem solid ${accent}44`,
    borderRadius: radius.xl,
    // visible so the composite can float 0.25rem above the frame top without being clipped;
    // background gradient clips to border-radius regardless of overflow value
    overflow: "visible",
    boxShadow: `0 0 1.75rem ${accent}2a, 0 0.5rem 2rem rgba(0,0,0,0.5), inset 0 0 1.25rem rgba(0,0,0,0.35)`,
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    // Buffer so the hero starts 0.5rem below the frame top
    paddingTop: spacing.sm,
  })

const heroNameBannerStyle = css({
  position: "absolute",
  bottom: 0,
  left: 0,
  right: 0,
  boxSizing: "border-box",
  padding: `${spacing.xs} ${spacing.sm}`,
  background: "linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 100%)",
  display: "flex",
  justifyContent: "center",
  alignItems: "flex-end",
})

const heroNameTextStyle = (accent: string) =>
  css({
    fontSize: fontSize.xs,
    fontWeight: 900,
    color: accent,
    textTransform: "uppercase",
    letterSpacing: "0.18em",
    textShadow: `0 0 0.625rem ${accent}`,
  })

const heroFrameShineStyle = (accent: string) =>
  css({
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "30%",
    background: `linear-gradient(to bottom, ${accent}0a 0%, transparent 100%)`,
    pointerEvents: "none",
  })

const pedestalGlowStyle = (glowRgba: string) =>
  css({
    width: "75%",
    height: "0.625rem",
    background: `radial-gradient(ellipse at center, ${glowRgba} 0%, rgba(0,0,0,0) 72%)`,
    filter: "blur(0.1875rem)",
    flexShrink: 0,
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

const modalItemIconStyle = (bg: string, glow: string, fg: string, isEquipped: boolean) =>
  css({
    color: fg,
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

const modalItemImageStyle = css({
  width: "85%",
  height: "85%",
  objectFit: "contain",
  display: "block",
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
