import { defineComponent, ref, computed, onMounted, onUnmounted, type PropType } from "vue"
import { css } from "@emotion/css"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"
import { ItemTile } from "@/components/meta/ItemTile"
import { ItemTooltip, TOOLTIP_WIDTH_PX } from "@/components/meta/ItemTooltip"
import { useInventory, type InventoryFilter, type InventorySort } from "@/composables/useInventory"
import { useGameState } from "@/composables/useGameState"

// ─── Constants ────────────────────────────────────────────────────────────────

const TOOLTIP_GAP = 8 // px — space from anchor edge and from viewport edges
const TOOLTIP_H_EST = 360 // px — generous height estimate for viewport clamping

const FILTER_OPTIONS: { value: InventoryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "weapon", label: "⚔ Weapon" },
  { value: "armor", label: "🛡 Armor" },
  { value: "jewelry", label: "💍 Jewelry" },
]

const SORT_OPTIONS: { value: InventorySort; label: string }[] = [
  { value: "power", label: "By Power" },
  { value: "level", label: "By Level" },
]

// Compute fixed pixel positions for one or two side-by-side tooltips.
const computePositions = (rect: DOMRect, dual: boolean) => {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const totalW = dual ? TOOLTIP_WIDTH_PX * 2 + TOOLTIP_GAP : TOOLTIP_WIDTH_PX

  let left = rect.right + TOOLTIP_GAP
  if (left + totalW > vw - TOOLTIP_GAP) {
    left = rect.left - totalW - TOOLTIP_GAP
  }
  left = Math.max(TOOLTIP_GAP, Math.min(left, vw - totalW - TOOLTIP_GAP))

  let top = rect.top
  if (top + TOOLTIP_H_EST > vh - TOOLTIP_GAP) {
    top = vh - TOOLTIP_H_EST - TOOLTIP_GAP
  }
  top = Math.max(TOOLTIP_GAP, top)

  return {
    equippedLeft: left,
    selectedLeft: dual ? left + TOOLTIP_WIDTH_PX + TOOLTIP_GAP : left,
    top,
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export const InventoryGrid = defineComponent({
  name: "InventoryGrid",
  props: {
    items: {
      type: Array as PropType<Item[]>,
      default: () => [],
    },
    selectedItemId: {
      type: String as unknown as PropType<ItemId | null>,
      default: null,
    },
    equipped: {
      type: Object as PropType<Partial<Record<EquipSlot, ItemId>>>,
      default: () => ({}),
    },
    emptyLabel: {
      type: String,
      default: "No items yet — slay enemies to earn loot.",
    },
    showControls: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    select: (_item: Item) => true,
    equipToggle: (_item: Item) => true,
  },
  setup(props, { emit }) {
    const inventory = useInventory()
    const game = useGameState()

    const rootRef = ref<HTMLElement | null>(null)
    const tooltipContainerRef = ref<HTMLElement | null>(null)
    const activeItemId = ref<ItemId | null>(null)
    const activeAnchorRect = ref<DOMRect | null>(null)

    const displayItems = computed<Item[]>(() =>
      props.showControls ? inventory.sortedItems.value : props.items
    )

    const activeItem = computed<Item | undefined>(() =>
      activeItemId.value
        ? displayItems.value.find((i) => i.id === activeItemId.value)
        : undefined
    )

    const isEquipped = (item: Item): boolean => props.equipped[item.slot] === item.id

    const equippedByOtherIds = computed<Set<ItemId>>(() => {
      const result = new Set<ItemId>()
      for (const [heroId, heroSlots] of Object.entries(game.state.heroEquipment)) {
        if (heroId === game.state.selectedHeroId) continue
        for (const id of Object.values(heroSlots)) {
          if (id) result.add(id)
        }
      }
      return result
    })

    // The item currently equipped in the same slot as the active item.
    // Only defined when the active item is NOT itself equipped (triggers comparison mode).
    const equippedPeer = computed<Item | undefined>(() => {
      const active = activeItem.value
      if (!active || isEquipped(active)) return undefined
      const equippedId = props.equipped[active.slot]
      if (!equippedId) return undefined
      return (game.state.inventory as Item[]).find((i) => i.id === equippedId)
    })

    const closeTooltip = () => {
      activeItemId.value = null
      activeAnchorRect.value = null
    }

    const handleTileActivate = (item: Item, rect: DOMRect) => {
      if (activeItemId.value === item.id) {
        closeTooltip()
      } else {
        activeItemId.value = item.id
        activeAnchorRect.value = rect
        emit("select", item)
      }
    }

    const handleEquipToggle = (item: Item) => {
      emit("equipToggle", item)
      closeTooltip()
    }

    // Close the tooltip when the user clicks outside both the grid and the tooltip panels.
    // Using mousedown (not click) so it fires before the tile's click handler.
    const handleDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (rootRef.value?.contains(target) || tooltipContainerRef.value?.contains(target)) return
      closeTooltip()
    }

    onMounted(() => document.addEventListener("mousedown", handleDocMouseDown))
    onUnmounted(() => document.removeEventListener("mousedown", handleDocMouseDown))

    return () => {
      const items = displayItems.value
      const active = activeItem.value
      const rect = activeAnchorRect.value
      const peer = equippedPeer.value
      const dual = !!(active && peer)
      const pos = active && rect ? computePositions(rect, dual) : null

      return (
        <div ref={rootRef} class={wrapperStyle}>
          {props.showControls && (
            <div class={controlsStyle}>
              <div class={filterRowStyle}>
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    class={filterBtnStyle(inventory.filter.value === opt.value)}
                    onClick={() => inventory.setFilter(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                class={sortSelectStyle}
                value={inventory.sort.value}
                onChange={(e) =>
                  inventory.setSort((e.target as HTMLSelectElement).value as InventorySort)
                }
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {items.length === 0 ? (
            <div class={emptyStyle}>{props.emptyLabel}</div>
          ) : (
            <div class={gridStyle}>
              {items.map((item) => (
                <ItemTile
                  key={item.id}
                  item={item}
                  selected={item.id === activeItemId.value}
                  equipped={isEquipped(item)}
                  equippedByOther={equippedByOtherIds.value.has(item.id)}
                  onActivate={handleTileActivate}
                />
              ))}
            </div>
          )}

          {active && rect && pos && (
            <div ref={tooltipContainerRef}>
              {dual && peer && (
                <ItemTooltip
                  item={peer}
                  left={pos.equippedLeft}
                  top={pos.top}
                  equipped={true}
                  showEquipAction={false}
                  label="EQUIPPED"
                />
              )}
              <ItemTooltip
                item={active}
                left={pos.selectedLeft}
                top={pos.top}
                equipped={isEquipped(active)}
                showEquipAction={true}
                label={dual ? "SELECTED" : undefined}
                compareWith={dual ? peer : undefined}
                onEquipToggle={handleEquipToggle}
              />
            </div>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const wrapperStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  width: "100%",
  position: "relative",
})

const controlsStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  flexWrap: "wrap",
})

const filterRowStyle = css({
  display: "flex",
  gap: spacing.xs,
  flex: 1,
  flexWrap: "wrap",
})

const filterBtnStyle = (active: boolean) =>
  css({
    padding: `${spacing.xs} ${spacing.sm}`,
    fontSize: fontSize.xs,
    fontWeight: active ? 700 : 500,
    color: active ? colors.accent : colors.textMuted,
    background: active ? `rgba(212, 165, 72, 0.18)` : `rgba(36, 25, 15, 0.7)`,
    border: `0.125rem solid ${active ? colors.accent : colors.border}`,
    borderRadius: radius.pill,
    cursor: "pointer",
    transition: `all ${transition.fast}`,
    letterSpacing: "0.04em",
    whiteSpace: "nowrap",
    "&:active": {
      transform: "scale(0.95)",
    },
  })

const sortSelectStyle = css({
  padding: `${spacing.xs} ${spacing.sm}`,
  fontSize: fontSize.xs,
  fontWeight: 600,
  color: colors.textMuted,
  background: `rgba(36, 25, 15, 0.8)`,
  border: `0.125rem solid ${colors.border}`,
  borderRadius: radius.md,
  cursor: "pointer",
  outline: "none",
  appearance: "none",
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath fill='%23a67a42' d='M0 0l5 6 5-6z'/%3E%3C/svg%3E")`,
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 0.5rem center",
  paddingRight: spacing.xl,
  minWidth: "6.25rem",
})

const gridStyle = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(5rem, 1fr))",
  gap: spacing.sm,
  width: "100%",
  alignContent: "start",
})

const emptyStyle = css({
  padding: spacing.xl,
  textAlign: "center",
  color: colors.textMuted,
  fontSize: fontSize.sm,
  border: `0.125rem dashed ${colors.border}`,
  borderRadius: radius.lg,
})
