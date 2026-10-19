import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { getHeroConfig } from "@/data/heroes.config"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"

export const TransferConfirmModal = defineComponent({
  name: "TransferConfirmModal",
  props: {
    ownerId: { type: String, required: true },
  },
  emits: {
    confirm: () => true,
    cancel: () => true,
  },
  setup(props, { emit }) {
    const game = useGameState()
    const actions = usePlayerActions()

    return () => {
      const ownerConfig = getHeroConfig(props.ownerId)
      const targetConfig = getHeroConfig(game.state.selectedHeroId)
      const ownerName = ownerConfig?.name ?? props.ownerId
      const targetName = targetConfig?.name ?? game.state.selectedHeroId

      return (
        <div class={backdropStyle} onClick={() => emit("cancel")}>
          <div class={dialogStyle} onClick={(e) => e.stopPropagation()}>
            <p class={bodyStyle}>
              This item is currently equipped by <span class={heroNameStyle}>{ownerName}</span>.
              Transfer it to <span class={heroNameStyle}>{targetName}</span>?
            </p>

            <div class={actionsStyle}>
              <button type="button" class={cancelBtnStyle} onClick={() => emit("cancel")}>
                Cancel
              </button>
              <button
                type="button"
                class={confirmBtnStyle}
                disabled={actions.isPending("equipment")}
                data-pending={actions.isPending("equipment")}
                onClick={() => emit("confirm")}
              >
                Transfer
              </button>
            </div>
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ───────────────────────────────────────────────────────────────────

const backdropStyle = css({
  position: "fixed",
  inset: 0,
  background: "rgba(0, 0, 0, 0.75)",
  zIndex: zIndex.modal,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: spacing.lg,
})

const dialogStyle = css({
  width: "100%",
  maxWidth: "20rem",
  background: colors.bgElevated,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.xl,
  padding: spacing.xl,
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  boxShadow: "0 1rem 3rem rgba(0,0,0,0.7)",
})

const bodyStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  color: colors.textMuted,
  lineHeight: 1.55,
  textAlign: "center",
})

const heroNameStyle = css({
  fontWeight: 700,
  color: colors.accent,
})

const actionsStyle = css({
  display: "flex",
  gap: spacing.sm,
})

const baseBtnStyle = css({
  flex: 1,
  padding: `${spacing.sm} ${spacing.md}`,
  fontSize: fontSize.xs,
  fontWeight: 700,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `all ${transition.fast}`,
  border: "0.125rem solid transparent",
  "&:active": { transform: "scale(0.97)" },
})

const cancelBtnStyle = css(baseBtnStyle, {
  color: colors.textDim,
  background: "transparent",
  borderColor: colors.border,
  "&:hover": { color: colors.text, borderColor: colors.borderStrong },
})

const confirmBtnStyle = css(baseBtnStyle, {
  color: colors.stoneDark,
  background: `linear-gradient(135deg, ${colors.gold}, #a97728)`,
  borderColor: colors.gold,
  "&:hover": { filter: "brightness(1.1)" },
})
