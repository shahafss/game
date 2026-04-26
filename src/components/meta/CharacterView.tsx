import { defineComponent, ref } from "vue";
import { css } from "@emotion/css";
import { useGameState } from "@/composables/useGameState";
import { InventoryGrid } from "@/components/meta/InventoryGrid";
import { CharacterStatsPanel } from "@/components/meta/CharacterStatsPanel";
import { PaperDollView } from "@/components/meta/PaperDollView";
import type { Item, EquipSlot } from "@/types/item";
import type { ItemId } from "@/types/ids";
import { colors, fontSize, spacing } from "@/styles/tokens";

export const CharacterView = defineComponent({
  name: "CharacterView",
  setup() {
    const game = useGameState();
    const selectedItemId = ref<ItemId | null>(null);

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
      const { equipped } = game.state;

      return (
        <div class={containerStyle}>
          {/* ── Header ── */}
          <div class={headerStyle}>
            <h1 class={titleStyle}>Character</h1>
          </div>

          {/* ── Paper Doll ── */}
          <section class={sectionStyle}>
            <h3 class={sectionLabelStyle}>Equipment</h3>
            <PaperDollView />
          </section>

          {/* ── Stats Panel ── */}
          <CharacterStatsPanel />

          {/* ── Inventory Grid with filter / sort controls ── */}
          <section class={sectionStyle}>
            <h3 class={sectionLabelStyle}>Inventory</h3>
            <InventoryGrid
              selectedItemId={selectedItemId.value}
              equipped={equipped as Partial<Record<EquipSlot, ItemId>>}
              showControls={true}
              emptyLabel="No items yet — slay enemies and open chests to earn loot."
              onSelect={handleSelect}
              onEquipToggle={handleEquipToggle}
            />
          </section>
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

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
});

const sectionLabelStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
});
