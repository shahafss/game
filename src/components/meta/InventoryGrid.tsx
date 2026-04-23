import { defineComponent, type PropType } from "vue";
import { css } from "@emotion/css";
import type { Item, EquipSlot } from "@/types/item";
import type { ItemId } from "@/types/ids";
import { colors, fontSize, spacing } from "@/styles/tokens";
import { ItemCard } from "@/components/meta/ItemCard";

export const InventoryGrid = defineComponent({
  name: "InventoryGrid",
  props: {
    items: {
      type: Array as PropType<Item[]>,
      required: true,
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
  },
  emits: {
    select: (_item: Item) => true,
    equipToggle: (_item: Item) => true,
  },
  setup(props, { emit }) {
    const isEquipped = (item: Item): boolean =>
      props.equipped[item.slot] === item.id;

    return () => {
      if (props.items.length === 0) {
        return <div class={emptyStyle}>{props.emptyLabel}</div>;
      }
      return (
        <div class={gridStyle}>
          {props.items.map((item) => (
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
      );
    };
  },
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
