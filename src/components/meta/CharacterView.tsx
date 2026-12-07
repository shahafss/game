import { computed, defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { useEquipWithTransfer } from "@/composables/useEquipWithTransfer"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { useCharacterStats } from "@/composables/useCharacterStats"
import { InventoryGrid } from "@/components/meta/InventoryGrid"
import { CharacterStatsPanel } from "@/components/meta/CharacterStatsPanel"
import { PaperDollView } from "@/components/meta/PaperDollView"
import { MaterialTooltip } from "@/components/meta/MaterialTooltip"
import { TransferConfirmModal } from "@/components/meta/TransferConfirmModal"
import type { Item, EquipSlot } from "@/types/item"
import type { ItemId } from "@/types/ids"
import type { MaterialStack } from "@/types/material"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"

const EMPTY_EQUIPPED: Partial<Record<EquipSlot, ItemId>> = Object.freeze({})

// ─── Summary stats bar ────────────────────────────────────────────────────────

const SummaryStatsBar = defineComponent({
  name: "SummaryStatsBar",
  setup() {
    const { stats } = useCharacterStats()

    return () => (
      <div class={summaryBarStyle} data-tutorial-target="characterPower">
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
    const actions = usePlayerActions()
    const { requestEquip, pendingTransfer, confirmTransfer, cancelTransfer } =
      useEquipWithTransfer()
    const selectedItemId = ref<ItemId | null>(null)

    /**
     * Reference-stable view of the current hero's slot map. The shared
     * EMPTY_EQUIPPED frozen object substitutes for the missing record when
     * no equipment has been initialised — keeps the prop identity steady
     * across renders so InventoryGrid can shortcut Vue's vdom diff for
     * tiles that haven't actually changed.
     */
    const heroEquipped = computed<Partial<Record<EquipSlot, ItemId>>>(
      () => game.state.heroEquipment[game.shownHeroId.value] ?? EMPTY_EQUIPPED
    )

    const handleSelect = (item: Item): void => {
      selectedItemId.value = selectedItemId.value === item.id ? null : item.id
    }

    // The tapped material stack; its tooltip has only a Close button (feature 012 FR-011).
    const openedMaterial = ref<MaterialStack | null>(null)
    const openMaterial = (stack: MaterialStack): void => {
      openedMaterial.value = stack
    }
    const closeMaterial = (): void => {
      openedMaterial.value = null
    }

    const handleEquipToggle = (item: Item): void => {
      if (import.meta.env.DEV) console.time("EquipAction")
      // Both branches show their change at once by writing only heroEquipment[heroId][slot] — the
      // inventory array is never touched here, so Vue only re-renders tiles that read that
      // specific slot key. The server then confirms it, or the change is put back and the
      // equipment notice says why. InventoryGrid logs a warning if more than 2 tiles receive new
      // props, which would indicate a broader reactivity leak.
      if (heroEquipped.value[item.slot] === item.id) {
        void actions.unequip(game.state.selectedHeroId, item.slot)
      } else {
        void requestEquip(item.id)
      }
      selectedItemId.value = null
      if (import.meta.env.DEV) console.timeEnd("EquipAction")
    }

    return () => {
      const equipped = heroEquipped.value

      return (
        <div
          class={containerStyle}
          data-component="character-view"
          data-pending={actions.isPending("equipment")}
        >
          {/* ── Hero Stage ── */}
          <PaperDollView />

          {/* ── ATK / HP summary ── */}
          <SummaryStatsBar />

          {/* ── Full stats ── */}
          <CharacterStatsPanel />

          <PlayerActionNotice scope="equipment" />

          {/* ── Inventory ── */}
          <section class={sectionStyle} data-tutorial-target="characterInventory">
            <h3 class={sectionLabelStyle}>My Equipment</h3>
            <InventoryGrid
              selectedItemId={selectedItemId.value}
              equipped={equipped}
              showControls={true}
              emptyLabel="No items yet — slay enemies and open chests to earn loot."
              onSelect={handleSelect}
              onEquipToggle={handleEquipToggle}
              onOpenMaterial={openMaterial}
            />
          </section>

          {openedMaterial.value && (
            <MaterialTooltip
              stack={openedMaterial.value}
              owned={game.state.materials[openedMaterial.value.material]}
              onClose={closeMaterial}
            />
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
