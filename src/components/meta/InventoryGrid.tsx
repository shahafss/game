import {
  defineComponent,
  ref,
  shallowRef,
  computed,
  watchEffect,
  onMounted,
  onUnmounted,
  Teleport,
  type PropType,
} from "vue"
import { css, cx } from "@emotion/css"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"
import { ItemTile } from "@/components/meta/ItemTile"
import { MaterialTile } from "@/components/meta/MaterialTile"
import type { MaterialStack } from "@/types/material"
import { ItemTooltip, TOOLTIP_WIDTH_PX } from "@/components/meta/ItemTooltip"
import { useInventory, type InventorySort, type InventoryTab } from "@/composables/useInventory"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"
import { getItemClassHero } from "@/data/items.catalog"
import { isEnhanceable } from "@/data/itemOptions.rules"

// Maximum visible height for the inventory scroll area (px)
const GRID_MAX_HEIGHT_PX = 312

// ─── Tooltip helpers ──────────────────────────────────────────────────────────

const TOOLTIP_GAP = 8
const TOOLTIP_H_EST = 360

// The "found in a run that's still going" bubble beside a locked tile (FR-010a).
const LOCKED_BUBBLE_WIDTH_PX = 220
const LOCKED_BUBBLE_MS = 4000
// Estimated height of the message (two or three lines of small text plus padding).
const LOCKED_BUBBLE_HEIGHT_PX = 64

const TAB_OPTIONS: { value: InventoryTab; label: string; testId: string }[] = [
  { value: "gear", label: "Gear", testId: "inventory-tab-gear" },
  { value: "materials", label: "Materials", testId: "inventory-tab-materials" },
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
    /** Marks the items of the shown hero's class (Character screen only, feature 009). */
    showClassMatch: {
      type: Boolean,
      default: false,
    },
    /** Blacksmith Enhance mode: tiles that can't take a stone are dimmed (feature 011). */
    enhanceMode: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    select: (_item: Item) => true,
    equipToggle: (_item: Item) => true,
    /** A tap on a material tile (feature 012): the screen shows the material tooltip. */
    openMaterial: (_stack: MaterialStack) => true,
  },
  setup(props, { emit }) {
    const inventory = useInventory()
    const game = useGameState()
    const actions = usePlayerActions()

    // ── Tooltip state ────────────────────────────────────────────────────────
    const rootRef = ref<HTMLElement | null>(null)
    const tooltipContainerRef = ref<HTMLElement | null>(null)
    const activeItemId = ref<ItemId | null>(null)
    const activeAnchorRect = ref<DOMRect | null>(null)

    // ── Locked-tile message (FR-010a) ────────────────────────────────────────
    const lockedBubble = ref<{ left: number; top: number } | null>(null)
    let lockedBubbleTimer: ReturnType<typeof setTimeout> | null = null

    const closeLockedBubble = () => {
      if (lockedBubbleTimer !== null) clearTimeout(lockedBubbleTimer)
      lockedBubbleTimer = null
      if (lockedBubble.value !== null) lockedBubble.value = null
    }

    const showLockedBubble = (rect: DOMRect) => {
      const maxLeft = window.innerWidth - LOCKED_BUBBLE_WIDTH_PX - TOOLTIP_GAP
      const fitsBelow = rect.bottom + TOOLTIP_GAP + LOCKED_BUBBLE_HEIGHT_PX <= window.innerHeight
      const top = fitsBelow
        ? rect.bottom + TOOLTIP_GAP
        : Math.max(TOOLTIP_GAP, rect.top - TOOLTIP_GAP - LOCKED_BUBBLE_HEIGHT_PX)
      lockedBubble.value = {
        left: Math.max(TOOLTIP_GAP, Math.min(rect.left, maxLeft)),
        top,
      }
      if (lockedBubbleTimer !== null) clearTimeout(lockedBubbleTimer)
      lockedBubbleTimer = setTimeout(closeLockedBubble, LOCKED_BUBBLE_MS)
    }

    // ── Derived item list ────────────────────────────────────────────────────
    const displayItems = computed<Item[]>(() =>
      props.showControls ? inventory.sortedItems.value : props.items
    )

    // The ids of the items that match the shown hero's class; empty unless the marker is on.
    const classMatchIds = computed<ReadonlySet<ItemId>>(() => {
      const matching = new Set<ItemId>()
      if (!props.showClassMatch) return matching
      for (const item of displayItems.value) {
        if (getItemClassHero(item.baseId) === game.shownHeroId.value) matching.add(item.id)
      }
      return matching
    })

    // Tracks the previous [sel, eq, eqOther] tuple per item so the render
    // function can count how many tiles actually receive changed props.
    // Only allocated and read in DEV mode.
    const prevTileProps = import.meta.env.DEV
      ? new Map<ItemId, [boolean, boolean, boolean]>()
      : null

    // ── Tooltip helpers ──────────────────────────────────────────────────────
    const activeItem = computed<Item | undefined>(() =>
      activeItemId.value ? displayItems.value.find((i) => i.id === activeItemId.value) : undefined
    )

    const isEquipped = (item: Item): boolean => props.equipped[item.slot] === item.id

    // Equip and unequip (optimistic changes and server states alike) write only the changed slots
    // (heroEquipment[heroId][slot]), so the selected hero's own equip actions leave this effect's
    // slot dependencies alone (it skips the selected hero's slots below; only a hero's very first
    // equip adds its record). It still re-runs when another hero's slots or the selected hero
    // change, and a plain computed would then create a new Set even when the contents are
    // the same. A new Set reference alone marks InventoryGrid's render as stale and contributes
    // to the render storm.
    //
    // Fix: watchEffect builds the candidate Set, then only writes to the
    // shallowRef when the SET CONTENTS actually differ, so its value stays
    // reference-stable and InventoryGrid is not scheduled for an extra render from this dep alone.
    const equippedByOtherIds = shallowRef(new Set<ItemId>())
    watchEffect(() => {
      const next = new Set<ItemId>()
      for (const [heroId, heroSlots] of Object.entries(game.state.heroEquipment)) {
        if (heroId === game.shownHeroId.value) continue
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
      if (game.isItemLocked(item.id)) {
        // Nothing is selected or equipped; the tap only explains why.
        closeTooltip()
        showLockedBubble(rect)
        return
      }
      closeLockedBubble()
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

    const handleTabChange = (next: InventoryTab) => {
      if (inventory.tab.value === next) return
      closeTooltip()
      closeLockedBubble()
      inventory.setTab(next)
    }

    const handleDocMouseDown = (e: Event) => {
      closeLockedBubble()
      const target = e.target as Node
      if (rootRef.value?.contains(target) || tooltipContainerRef.value?.contains(target)) return
      closeTooltip()
    }

    // ── Lifecycle ────────────────────────────────────────────────────────────
    onMounted(() => {
      document.addEventListener("mousedown", handleDocMouseDown)
      document.addEventListener("touchstart", handleDocMouseDown, { passive: true })
    })

    onUnmounted(() => {
      document.removeEventListener("mousedown", handleDocMouseDown)
      document.removeEventListener("touchstart", handleDocMouseDown)
      closeLockedBubble()
    })

    // ── Render ───────────────────────────────────────────────────────────────
    return () => {
      const devT = import.meta.env.DEV ? performance.now() : 0
      // While an equipment request is in flight the tiles look disabled (FR-028). Taps are still
      // heard: a tap during the wait shows the "please wait" notice instead of doing nothing.
      const equipmentPending = actions.isPending("equipment")
      let changedTileCount = 0

      const showMaterials = props.showControls && inventory.tab.value === "materials"
      const stacks = inventory.materialStacks.value
      const items = displayItems.value
      const active = activeItem.value
      const rect = activeAnchorRect.value
      const peer = equippedPeer.value
      const dual = !!(active && peer)
      const pos = active && rect ? computePositions(rect, dual) : null

      const result = (
        <div
          ref={rootRef}
          class={wrapperStyle}
          data-component="inventory-grid"
          data-pending={equipmentPending}
        >
          {props.showControls && (
            <div class={controlsStyle}>
              <div class={filterRowStyle} role="group" aria-label="Inventory tabs">
                {TAB_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    class={filterBtnStyle(inventory.tab.value === opt.value)}
                    data-testid={opt.testId}
                    aria-pressed={inventory.tab.value === opt.value}
                    onClick={() => handleTabChange(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {!showMaterials && (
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
              )}
            </div>
          )}

          {showMaterials ? (
            stacks.length === 0 ? (
              <div class={emptyStyle} data-testid="inventory-materials-empty">
                No materials yet. Scrolls and stones drop in runs.
              </div>
            ) : (
              <div class={gridScrollContainerStyle} data-testid="inventory-materials">
                <div class={gridStyle}>
                  {stacks.map((stack) => (
                    <MaterialTile
                      key={stack.key}
                      stack={stack}
                      onOpen={() => emit("openMaterial", stack)}
                    />
                  ))}
                </div>
              </div>
            )
          ) : null}

          {showMaterials ? null : items.length === 0 ? (
            <div class={emptyStyle}>{props.emptyLabel}</div>
          ) : (
            <div
              class={cx(gridScrollContainerStyle, equipmentPending && pendingTilesStyle)}
              data-component="inventory-tiles"
              data-pending={equipmentPending}
              aria-disabled={equipmentPending}
            >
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
                      locked={game.isItemLocked(item.id)}
                      classMatch={classMatchIds.value.has(item.id)}
                      class={
                        props.enhanceMode && !isEnhanceable(item) ? notEnhanceableStyle : undefined
                      }
                      data-enhanceable={props.enhanceMode ? String(isEnhanceable(item)) : undefined}
                      onActivate={handleTileActivate}
                    />
                  )
                })}
              </div>
            </div>
          )}

          {/* The message and the tooltip are teleported to <body>: a parent panel with a backdrop
              filter (Blacksmith) or a z-index would trap them under the bottom tab bar. */}
          {lockedBubble.value && (
            <Teleport to="body">
              <div
                role="status"
                data-component="locked-item-message"
                class={lockedBubbleStyle}
                style={{ left: `${lockedBubble.value.left}px`, top: `${lockedBubble.value.top}px` }}
              >
                {playerMessageFor("ITEM_IN_RUN")}
              </div>
            </Teleport>
          )}

          {active && rect && pos && (
            <Teleport to="body">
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
            </Teleport>
          )}
        </div>
      )

      if (import.meta.env.DEV) {
        const elapsed = performance.now() - devT
        console.log(
          `[InventoryGrid] render — ${elapsed.toFixed(2)}ms | ${items.length} items | ${changedTileCount} tiles changed`
        )
        if (changedTileCount > 2) {
          console.warn(
            `[InventoryGrid] reactivity scope: ${changedTileCount} tiles received new props (expected ≤ 2 per equip)`
          )
        }
      }

      return result
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

// Only the tiles look disabled; the filter and sort controls stay usable.
// Jewelry can't take an enhancement stone: dim it but keep it tappable (the anvil says why).
// `!important` keeps the dim visible on a tile that sets its own opacity ("In Use", locked).
const notEnhanceableStyle = css({
  opacity: "0.4 !important",
})

const pendingTilesStyle = css({
  opacity: 0.55,
  cursor: "progress",
})

const lockedBubbleStyle = css({
  position: "fixed",
  zIndex: 60,
  width: `${LOCKED_BUBBLE_WIDTH_PX}px`,
  padding: `${spacing.xs} ${spacing.sm}`,
  fontSize: fontSize.xs,
  lineHeight: 1.4,
  color: colors.text,
  background: "rgba(24, 16, 9, 0.96)",
  border: `0.125rem solid ${colors.accent}`,
  borderRadius: radius.md,
  boxShadow: "0 0.25rem 1rem rgba(0, 0, 0, 0.5)",
  pointerEvents: "none",
  transform: "translateZ(0)",
})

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
    padding: `${spacing.xs} ${spacing.md}`,
    minHeight: "2.75rem",
    flex: 1,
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
