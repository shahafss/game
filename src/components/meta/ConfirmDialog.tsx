import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

/**
 * A modal choice inside the layer that renders it (it fills its positioned parent). The parent
 * decides what each button means: `cancel`, `accept` and, only when `extraLabel` is passed, `extra`.
 * The default slot is extra content under the message (the delete flow's password field).
 */
export const ConfirmDialog = defineComponent({
  name: "ConfirmDialog",
  props: {
    message: { type: String, required: true },
    acceptLabel: { type: String, default: "Continue" },
    cancelLabel: { type: String, default: "Cancel" },
    extraLabel: { type: String, default: undefined },
    acceptDisabled: { type: Boolean, default: false },
    cancelDisabled: { type: Boolean, default: false },
  },
  emits: ["cancel", "accept", "extra"],
  setup(props, { emit, slots }) {
    return () => (
      <div class={backdropStyle} data-testid="confirm-dialog" role="alertdialog">
        <div class={dialogStyle}>
          <p class={messageStyle}>{props.message}</p>
          {slots.default?.()}
          <button
            type="button"
            class={secondaryButtonStyle}
            disabled={props.cancelDisabled}
            onClick={() => emit("cancel")}
            data-testid="confirm-cancel"
          >
            {props.cancelLabel}
          </button>
          {props.extraLabel !== undefined && (
            <button
              type="button"
              class={secondaryButtonStyle}
              onClick={() => emit("extra")}
              data-testid="confirm-upgrade-first"
            >
              {props.extraLabel}
            </button>
          )}
          <button
            type="button"
            class={primaryButtonStyle}
            disabled={props.acceptDisabled}
            onClick={() => emit("accept")}
            data-testid="confirm-accept"
          >
            {props.acceptLabel}
          </button>
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const backdropStyle = css({
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: spacing.lg,
  boxSizing: "border-box",
  background: "rgba(0, 0, 0, 0.7)",
  transform: "translateZ(0)",
})

const dialogStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  width: "100%",
  maxWidth: "26rem",
  padding: spacing.xl,
  boxSizing: "border-box",
  background: colors.bg,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
})

const messageStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.parchment,
})

const buttonBase = {
  width: "100%",
  minHeight: "3rem",
  padding: `${spacing.md} ${spacing.xl}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.98)" },
} as const

const primaryButtonStyle = css({
  ...buttonBase,
  color: colors.bg,
  background: colors.gold,
  border: `0.125rem solid ${colors.gold}`,
  "&:disabled": { opacity: 0.6, cursor: "default" },
})

const secondaryButtonStyle = css({
  ...buttonBase,
  "&:disabled": { opacity: 0.6, cursor: "default" },
  color: colors.parchment,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
})
