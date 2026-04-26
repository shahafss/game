import { defineComponent, ref } from "vue";
import { css } from "@emotion/css";
import { useGameState } from "@/composables/useGameState";
import { InventoryGrid } from "@/components/meta/InventoryGrid";
import { CharacterStatsPanel } from "@/components/meta/CharacterStatsPanel";
import type { Item, EquipSlot } from "@/types/item";
import type { ItemId } from "@/types/ids";
import { EQUIP_SLOTS } from "@/types/item";
import { rarityPalette } from "@/styles/tokens";
import { colors, fontSize, radius, shadow, spacing } from "@/styles/tokens";

const SLOT_ICONS: Record<EquipSlot, string> = {
  weapon: "⚔",
  armor: "🛡",
  amulet: "🔮",
  ring: "💍",
};

const SLOT_LABELS: Record<EquipSlot, string> = {
  weapon: "Weapon",
  armor: "Armor",
  amulet: "Amulet",
  ring: "Ring",
};

export const CharacterView = defineComponent({
  name: "CharacterView",
  setup() {
    const game = useGameState();
    const selectedItemId = ref<ItemId | null>(null);

    const findEquippedItem = (slot: EquipSlot): Item | undefined => {
      const id = game.state.equipped[slot];
      if (!id) return undefined;
      return game.state.inventory.find((item) => item.id === id);
    };

    const handleSelect = (item: Item): void => {
      selectedItemId.value = selectedItemId.value === item.id ? null : item.id;
    };

    const handleEquipToggle = (item: Item): void => {
      if (game.state.equipped[item.slot] === item.id) {
        game.unequipSlot(item.slot);
      } else {
        game.equipItem(item.id);
      }
      selectedItemId.value = null;
    };

    return () => {
      const { inventory, equipped } = game.state;

      return (
        <div class={containerStyle}>
          {/* ── Header ── */}
          <div class={headerStyle}>
            <h1 class={titleStyle}>Character</h1>
          </div>

          {/* ── Equipment Slots ── */}
          <div class={equipSectionStyle}>
            <h3 class={sectionLabelStyle}>Equipment</h3>

            <div class={slotsGridStyle}>
              {/* Silhouette center */}
              <div class={silhouetteWrapStyle}>
                {/* Equipment slots arranged around the silhouette */}
                {EQUIP_SLOTS.map((slot) => {
                  const item = findEquippedItem(slot);
                  return (
                    <EquipSlotCell
                      key={slot}
                      slot={slot}
                      item={item}
                      onUnequip={() => game.unequipSlot(slot)}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* ── Stats Panel ── */}
          <CharacterStatsPanel />

          {/* ── Inventory Grid ── */}
          <div class={inventorySectionStyle}>
            <h3 class={sectionLabelStyle}>Inventory</h3>
            <InventoryGrid
              items={inventory as Item[]}
              selectedItemId={selectedItemId.value}
              equipped={equipped as Partial<Record<EquipSlot, ItemId>>}
              emptyLabel="No items yet — slay enemies and open chests to earn loot."
              onSelect={handleSelect}
              onEquipToggle={handleEquipToggle}
            />
          </div>
        </div>
      );
    };
  },
});

// ─── EquipSlotCell sub-component ──────────────────────────────────────────────

const EquipSlotCell = defineComponent({
  name: "EquipSlotCell",
  props: {
    slot: {
      type: String as unknown as () => EquipSlot,
      required: true,
    },
    item: {
      type: Object as () => Item | undefined,
      default: undefined,
    },
  },
  emits: {
    unequip: () => true,
  },
  setup(props, { emit }) {
    return () => {
      const { slot, item } = props;
      const pal = item ? rarityPalette[item.rarity] : null;

      return (
        <div class={slotCellStyle(!!item, pal?.glow ?? null)}>
          <div class={slotHeaderStyle}>
            <span class={slotIconStyle}>{SLOT_ICONS[slot]}</span>
            <span class={slotLabelStyle}>{SLOT_LABELS[slot]}</span>
          </div>

          {item ? (
            <div class={itemPreviewStyle}>
              <span class={itemRarityStyle(pal!.fg)}>
                {item.rarity}
              </span>
              <span class={itemNameStyle}>
                {item.baseId.replace(/_/g, " ")}
              </span>
              {item.level > 0 && (
                <span class={itemLevelStyle}>+{item.level}</span>
              )}
              <button
                type="button"
                class={unequipBtnStyle}
                onClick={() => emit("unequip")}
                title="Unequip"
              >
                ✕
              </button>
            </div>
          ) : (
            <span class={emptySlotStyle}>Empty</span>
          )}
        </div>
      );
    };
  },
});

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  padding: `${spacing.lg} ${spacing.lg} calc(env(safe-area-inset-bottom, 0px) + 90px)`,
  overflowY: "auto",
  height: "100%",
  boxSizing: "border-box",
});

const headerStyle = css({
  paddingTop: spacing.xl,
});

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: `0 2px 12px rgba(212,165,72,0.3)`,
});

const sectionLabelStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
  marginBottom: spacing.sm,
});

const equipSectionStyle = css({
  display: "flex",
  flexDirection: "column",
});

const slotsGridStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
});

const silhouetteWrapStyle = css({
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: spacing.sm,
});

const slotCellStyle = (hasItem: boolean, glow: string | null) =>
  css({
    display: "flex",
    flexDirection: "column",
    gap: spacing.xxs,
    padding: spacing.md,
    background: hasItem
      ? `rgba(36, 25, 15, 0.9)`
      : `rgba(20, 16, 10, 0.5)`,
    border: `1px solid ${glow ? glow : colors.border}`,
    borderRadius: radius.lg,
    minHeight: "72px",
    boxShadow: glow ? `0 0 8px ${glow}` : "none",
    position: "relative",
  });

const slotHeaderStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xs,
});

const slotIconStyle = css({
  fontSize: fontSize.md,
});

const slotLabelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  textTransform: "uppercase",
  letterSpacing: "0.1em",
});

const itemPreviewStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xs,
  flexWrap: "wrap",
});

const itemRarityStyle = (fg: string) =>
  css({
    fontSize: "9px",
    fontWeight: 900,
    color: fg,
    textTransform: "uppercase",
    letterSpacing: "0.12em",
  });

const itemNameStyle = css({
  fontSize: fontSize.xs,
  color: colors.text,
  fontWeight: 600,
  textTransform: "capitalize",
  flex: 1,
});

const itemLevelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 900,
  color: colors.gold,
});

const unequipBtnStyle = css({
  marginLeft: "auto",
  fontSize: fontSize.xs,
  color: colors.textDim,
  cursor: "pointer",
  background: "transparent",
  border: "none",
  padding: `${spacing.xxs} ${spacing.xs}`,
  borderRadius: radius.sm,
  "&:hover": {
    color: colors.danger,
    background: `rgba(160,27,27,0.15)`,
  },
});

const emptySlotStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  fontStyle: "italic",
});

const inventorySectionStyle = css({
  display: "flex",
  flexDirection: "column",
});
