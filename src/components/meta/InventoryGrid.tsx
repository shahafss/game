import { defineComponent, type PropType } from "vue";
import { css } from "@emotion/css";
import type { Item, EquipSlot } from "@/types/item";
import type { ItemId } from "@/types/ids";
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens";
import { ItemCard } from "@/components/meta/ItemCard";
import { useInventory, type InventoryFilter, type InventorySort } from "@/composables/useInventory";

const FILTER_OPTIONS: { value: InventoryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "weapon", label: "⚔ Weapon" },
  { value: "armor", label: "🛡 Armor" },
  { value: "jewelry", label: "💍 Jewelry" },
];

const SORT_OPTIONS: { value: InventorySort; label: string }[] = [
  { value: "power", label: "By Power" },
  { value: "level", label: "By Level" },
];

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
    /** When true, renders filter/sort controls and sources items from useInventory. */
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
    const inventory = useInventory();

    const isEquipped = (item: Item): boolean =>
      props.equipped[item.slot] === item.id;

    return () => {
      const displayItems = props.showControls ? inventory.sortedItems.value : props.items;

      return (
        <div class={wrapperStyle}>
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

          {displayItems.length === 0 ? (
            <div class={emptyStyle}>{props.emptyLabel}</div>
          ) : (
            <div class={gridStyle}>
              {displayItems.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  selected={item.id === props.selectedItemId}
                  equipped={isEquipped(item)}
                  showEquipAction={true}
                  onSelect={(selected: Item) => emit("select", selected)}
                  onEquipToggle={(toggled: Item) => emit("equipToggle", toggled)}
                />
              ))}
            </div>
          )}
        </div>
      );
    };
  },
});

// ─── Styles ──────────────────────────────────────────────────────────────────

const wrapperStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  width: "100%",
});

const controlsStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  flexWrap: "wrap",
});

const filterRowStyle = css({
  display: "flex",
  gap: spacing.xs,
  flex: 1,
  flexWrap: "wrap",
});

const filterBtnStyle = (active: boolean) =>
  css({
    padding: `${spacing.xs} ${spacing.sm}`,
    fontSize: fontSize.xs,
    fontWeight: active ? 700 : 500,
    color: active ? colors.accent : colors.textMuted,
    background: active ? `rgba(212, 165, 72, 0.18)` : `rgba(36, 25, 15, 0.7)`,
    border: `1px solid ${active ? colors.accent : colors.border}`,
    borderRadius: radius.pill,
    cursor: "pointer",
    transition: `all ${transition.fast}`,
    letterSpacing: "0.04em",
    whiteSpace: "nowrap",
    "&:active": {
      transform: "scale(0.95)",
    },
  });

const sortSelectStyle = css({
  padding: `${spacing.xs} ${spacing.sm}`,
  fontSize: fontSize.xs,
  fontWeight: 600,
  color: colors.textMuted,
  background: `rgba(36, 25, 15, 0.8)`,
  border: `1px solid ${colors.border}`,
  borderRadius: radius.md,
  cursor: "pointer",
  outline: "none",
  appearance: "none",
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath fill='%23a67a42' d='M0 0l5 6 5-6z'/%3E%3C/svg%3E")`,
  backgroundRepeat: "no-repeat",
  backgroundPosition: "right 8px center",
  paddingRight: "24px",
  minWidth: "100px",
});

const gridStyle = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
  gap: spacing.md,
  width: "100%",
  alignContent: "start",
});

const emptyStyle = css({
  padding: spacing.xl,
  textAlign: "center",
  color: colors.textMuted,
  fontSize: fontSize.sm,
  border: `1px dashed ${colors.border}`,
  borderRadius: "12px",
});
