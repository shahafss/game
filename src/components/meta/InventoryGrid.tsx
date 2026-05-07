import {
  defineComponent,
  ref,
  shallowRef,
  computed,
  watchEffect,
  onMounted,
  onUnmounted,
  type PropType,
} from "vue"
import { css } from "@emotion/css"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"
import { ItemTile } from "@/components/meta/ItemTile"
import { ItemTooltip, TOOLTIP_WIDTH_PX } from "@/components/meta/ItemTooltip"
import { useInventory, type InventoryFilter, type InventorySort } from "@/composables/useInventory"
import { useGameState } from "@/composables/useGameState"

// Maximum visible height for the inventory scroll area (px)
const GRID_MAX_HEIGHT_PX = 312

// ─── Tooltip helpers ──────────────────────────────────────────────────────────

const TOOLTIP_GAP = 8
const TOOLTIP_H_EST = 360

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

    // ── Tooltip state ────────────────────────────────────────────────────────
    const rootRef = ref<HTMLElement | null>(null)
    const tooltipContainerRef = ref<HTMLElement | null>(null)
    const activeItemId = ref<ItemId | null>(null)
    const activeAnchorRect = ref<DOMRect | null>(null)

    // ── Derived item list ────────────────────────────────────────────────────
    const displayItems = computed<Item[]>(() =>
      props.showControls ? inventory.sortedItems.value : props.items
    )

    // Tracks the previous [sel, eq, eqOther] tuple per item so the render
    // function can count how many tiles actually receive changed props.
    // Only allocated and read in DEV mode.
    const prevTileProps = import.meta.env.DEV
      ? new Map<ItemId, [boolean, boolean, boolean]>()
      : null

    // ── Tooltip helpers ──────────────────────────────────────────────────────
    const activeItem = computed<Item | undefined>(() =>
      activeItemId.value
        ? displayItems.value.find((i) => i.id === activeItemId.value)
        : undefined,
    )

    const isEquipped = (item: Item): boolean => props.equipped[item.slot] === item.id

    // A plain computed here creates a new Set on every heroEquipment mutation —
    // including the selected hero's own equip actions, even though those cannot
    // change which items OTHER heroes have equipped. The new Set reference alone
    // marks InventoryGrid's render as stale and contributes to the render storm.
    //
    // Fix: watchEffect builds the candidate Set, then only writes to the
    // shallowRef when the SET CONTENTS actually differ. The shallowRef's value
    // stays reference-stable across selected-hero equip actions, so InventoryGrid
    // is not scheduled for an extra render from this dep alone.
    const equippedByOtherIds = shallowRef(new Set<ItemId>())
    watchEffect(() => {
      const next = new Set<ItemId>()
      for (const [heroId, heroSlots] of Object.entries(game.state.heroEquipment)) {
        if (heroId === game.state.selectedHeroId) continue
        for (const id of Object.values(heroSlots)) {
          if (id) next.add(id as ItemId)
        }
      }
      const cur = equippedByOtherIds.value
      const changed = next.size !== cur.size || [...next].some((id) => !cur.has(id))
      if (changed) equippedByOtherIds.value = next
    })

    const equippedPeer = computed<Item | undefined>(() => {
      const active = activeItem.value
      if (!active || isEquipped(active)) return undefined
      const equippedId = props.equipped[active.slot]
      if (!equippedId) return undefined
      return (game.state.inventory as Item[]).find((i) => i.id === equippedId)
    })

    // ── Event handlers ───────────────────────────────────────────────────────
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

    const handleDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        rootRef.value?.contains(target) ||
        tooltipContainerRef.value?.contains(target)
      ) return
      closeTooltip()
    }

    // ── Lifecycle ────────────────────────────────────────────────────────────
    onMounted(() => {
      document.addEventListener("mousedown", handleDocMouseDown)
    })

    onUnmounted(() => {
      document.removeEventListener("mousedown", handleDocMouseDown)
    })

    // ── Render ───────────────────────────────────────────────────────────────
    return () => {
      const devT = import.meta.env.DEV ? performance.now() : 0
      let changedTileCount = 0

      const items = displayItems.value
      const active = activeItem.value
      const rect = activeAnchorRect.value
      const peer = equippedPeer.value
      const dual = !!(active && peer)
      const pos = active && rect ? computePositions(rect, dual) : null

      const result = (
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
                  inventory.setSort(
                    (e.target as HTMLSelectElement).value as InventorySort,
                  )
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
            <div class={gridScrollContainerStyle}>
              <div class={gridStyle}>
                {items.map((item) => {
                  const sel = item.id === activeItemId.value
                  const eq = isEquipped(item)
                  const eqOther = equippedByOtherIds.value.has(item.id)

                  if (prevTileProps) {
                    const prev = prevTileProps.get(item.id)
                    if (!prev || prev[0] !== sel || prev[1] !== eq || prev[2] !== eqOther) {
                      changedTileCount++
                      prevTileProps.set(item.id, [sel, eq, eqOther])
                    }
                  }

                  return (
                    <ItemTile
                      key={item.id}
                      item={item}
                      selected={sel}
                      equipped={eq}
                      equippedByOther={eqOther}
                      onActivate={handleTileActivate}
                    />
                  )
                })}
              </div>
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

      if (import.meta.env.DEV) {
        const elapsed = performance.now() - devT
        console.log(
          `[InventoryGrid] render — ${elapsed.toFixed(2)}ms | ${items.length} items | ${changedTileCount} tiles changed`,
        )
        if (changedTileCount > 2) {
          console.warn(
            `[InventoryGrid] reactivity scope: ${changedTileCount} tiles received new props (expected ≤ 2 per equip)`,
          )
        }
      }

      return result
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

const gridScrollContainerStyle = css({
  maxHeight: `${GRID_MAX_HEIGHT_PX}px`,
  overflowY: "auto",
  position: "relative",
  // Rounded bottom to visually contain the grid within the panel.
  borderRadius: radius.md,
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
