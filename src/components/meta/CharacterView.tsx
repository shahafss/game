import { defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { useEquipWithTransfer } from "@/composables/useEquipWithTransfer"
import { useCharacterStats } from "@/composables/useCharacterStats"
import { InventoryGrid } from "@/components/meta/InventoryGrid"
import { CharacterStatsPanel } from "@/components/meta/CharacterStatsPanel"
import { PaperDollView } from "@/components/meta/PaperDollView"
import { TransferConfirmModal } from "@/components/meta/TransferConfirmModal"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"

// ─── Summary stats bar ────────────────────────────────────────────────────────

const SummaryStatsBar = defineComponent({
  name: "SummaryStatsBar",
  setup() {
    const { stats } = useCharacterStats()

    return () => (
      <div class={summaryBarStyle}>
        <div class={summaryStatStyle}>
          <span class={summaryIconStyle}>⚔</span>
          <span class={summaryLabelStyle}>ATK</span>
          <span class={summaryValueStyle}>{stats.value.atk.toFixed(0)}</span>
        </div>
        <div class={summaryDividerStyle} />
        <div class={summaryStatStyle}>
          <span class={summaryIconStyle}>❤</span>
          <span class={summaryLabelStyle}>HP</span>
          <span class={summaryValueStyle}>{stats.value.hp.toFixed(0)}</span>
        </div>
      </div>
    )
  },
})

// ─── Main component ───────────────────────────────────────────────────────────

export const CharacterView = defineComponent({
  name: "CharacterView",
  setup() {
    const game = useGameState()
    const { requestEquip, pendingTransfer, confirmTransfer, cancelTransfer } = useEquipWithTransfer()
    const selectedItemId = ref<ItemId | null>(null)

    const handleSelect = (item: Item): void => {
      selectedItemId.value = selectedItemId.value === item.id ? null : item.id
    }

    const handleEquipToggle = (item: Item): void => {
      const heroEquipped = game.state.heroEquipment[game.state.selectedHeroId] ?? {}
      if (heroEquipped[item.slot] === item.id) {
        game.unequipSlot(item.slot)
      } else {
        requestEquip(item.id)
      }
      selectedItemId.value = null
    }

    return () => {
      const equipped = game.state.heroEquipment[game.state.selectedHeroId] ?? {}

      return (
        <div class={containerStyle}>
          {/* ── Hero Stage ── */}
          <PaperDollView />

          {/* ── ATK / HP summary ── */}
          <SummaryStatsBar />

          {/* ── Full stats ── */}
          <CharacterStatsPanel />

          {/* ── Inventory ── */}
          <section class={sectionStyle}>
            <h3 class={sectionLabelStyle}>My Equipment</h3>
            <InventoryGrid
              selectedItemId={selectedItemId.value}
              equipped={equipped as Partial<Record<EquipSlot, ItemId>>}
              showControls={true}
              emptyLabel="No items yet — slay enemies and open chests to earn loot."
              onSelect={handleSelect}
              onEquipToggle={handleEquipToggle}
            />
          </section>

          {pendingTransfer.value && (
            <TransferConfirmModal
              ownerId={pendingTransfer.value.ownerId}
              onConfirm={confirmTransfer}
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
  gap: spacing.lg,
  padding: `${spacing.lg} ${spacing.lg} calc(env(safe-area-inset-bottom, 0) + 5.625rem)`,
  overflowY: "auto",
  height: "100%",
  boxSizing: "border-box",
})

const sectionStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

const sectionLabelStyle = css({
  margin: 0,
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
})

// ── Summary bar ───────────────────────────────────────────────────────────────

const summaryBarStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 0,
  background: "linear-gradient(135deg, rgba(36,20,6,0.97) 0%, rgba(50,32,10,0.97) 100%)",
  border: `0.125rem solid rgba(212, 165, 72, 0.3)`,
  borderRadius: radius.lg,
  padding: `${spacing.sm} ${spacing.lg}`,
  boxShadow: "inset 0 0.125rem 0.5rem rgba(0,0,0,0.4), 0 0.125rem 0.75rem rgba(212,165,72,0.08)",
})

const summaryStatStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  flex: 1,
  justifyContent: "center",
})

const summaryIconStyle = css({
  fontSize: fontSize.md,
  lineHeight: 1,
})

const summaryLabelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: "rgba(212, 165, 72, 0.7)",
  textTransform: "uppercase",
  letterSpacing: "0.12em",
})

const summaryValueStyle = css({
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.gold,
  letterSpacing: "0.02em",
  fontVariantNumeric: "tabular-nums",
  textShadow: "0 0 0.75rem rgba(242, 194, 75, 0.4)",
})

const summaryDividerStyle = css({
  width: "0.0625rem",
  height: "2rem",
  background: "rgba(212, 165, 72, 0.2)",
  flexShrink: 0,
  margin: `0 ${spacing.md}`,
})
