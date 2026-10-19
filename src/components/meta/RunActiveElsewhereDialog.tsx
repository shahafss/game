import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { RUN_ACTIVE_TEXTS } from "@/data/playerMessages"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"

/**
 * The choice when a run this device started can't be resumed (feature 007, Story 5): Cancel, or
 * Abandon it and start the new run. A run on another device has the view-only notice instead
 * (FR-014b). It decides nothing itself; the parent runs the abandon.
 */
export const RunActiveElsewhereDialog = defineComponent({
  name: "RunActiveElsewhereDialog",
  props: {
    /** True while the abandon is on its way: both buttons wait. */
    busy: { type: Boolean, default: false },
    error: { type: String as () => string | null, default: null },
  },
  emits: ["cancel", "abandon"],
  setup(props, { emit }) {
    return () => (
      <div
        class={backdropStyle}
        data-testid="run-active-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="run-active-title"
        aria-describedby="run-active-text"
      >
        <div class={dialogStyle}>
          <h2 id="run-active-title" class={titleStyle}>
            {RUN_ACTIVE_TEXTS.title}
          </h2>
          <p id="run-active-text" class={textStyle} data-testid="run-active-text">
            {RUN_ACTIVE_TEXTS.thisDevice}
          </p>
          <p class={warningStyle} data-testid="run-active-warning">
            {RUN_ACTIVE_TEXTS.warning}
          </p>
          {props.error !== null && (
            <p class={errorStyle} role="alert" data-testid="run-active-error">
              {props.error}
            </p>
          )}
          <button
            type="button"
            class={secondaryButtonStyle}
            disabled={props.busy}
            onClick={() => emit("cancel")}
            data-testid="run-active-cancel"
          >
            {RUN_ACTIVE_TEXTS.cancelLabel}
          </button>
          <button
            type="button"
            class={primaryButtonStyle}
            disabled={props.busy}
            onClick={() => emit("abandon")}
            data-testid="run-active-abandon"
          >
            {RUN_ACTIVE_TEXTS.abandonLabel}
          </button>
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const backdropStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.modal,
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
  maxHeight: "100%",
  overflowY: "auto",
  padding: spacing.xl,
  boxSizing: "border-box",
  background: colors.bg,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.lg,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.lg,
  fontWeight: 900,
  color: colors.gold,
  textAlign: "center",
})

const textStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.parchment,
})

const warningStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.5,
  color: colors.warning,
})

const errorStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.warning,
  textAlign: "center",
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
  "&:disabled": { opacity: 0.6, cursor: "default" },
} as const

const primaryButtonStyle = css({
  ...buttonBase,
  color: colors.bg,
  background: colors.gold,
  border: `0.125rem solid ${colors.gold}`,
})

const secondaryButtonStyle = css({
  ...buttonBase,
  color: colors.parchment,
  background: "rgba(255, 255, 255, 0.06)",
  border: `0.125rem solid ${colors.borderStrong}`,
})
