import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { useRunSession } from "@/composables/useRunSession"
import { RECONNECTING_TEXT } from "@/data/playerMessages"
import { colors, fontSize, radius, shadow, spacing, zIndex } from "@/styles/tokens"

/**
 * Shown while a run waits for its connection (feature 007, Story 3). The run itself is paused by
 * RunScene (`cmd:connection-lost`); this only tells the player. It has no control on purpose:
 * the run continues by itself when the connection is back.
 */
export const ReconnectingOverlay = defineComponent({
  name: "ReconnectingOverlay",
  setup() {
    const { connectionLost } = useRunSession()

    return () =>
      connectionLost.value ? (
        <div class={overlayStyle} data-testid="reconnecting-overlay" role="status">
          <div class={panelStyle}>
            <h2 class={titleStyle}>{RECONNECTING_TEXT.title}</h2>
            <p class={bodyStyle}>{RECONNECTING_TEXT.body}</p>
          </div>
        </div>
      ) : null
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  // Above the pause overlay and the level-up modal, so nothing under it can be tapped.
  zIndex: zIndex.account,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(8, 4, 2, 0.8)",
  padding: spacing.lg,
  transform: "translateZ(0)",
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  width: "100%",
  maxWidth: "22rem",
  padding: spacing.xxl,
  textAlign: "center",
  background: colors.bgPanel,
  border: `0.125rem solid ${colors.borderStrong}`,
  borderRadius: radius.xl,
  boxShadow: shadow.floating,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.parchment,
})

const bodyStyle = css({
  margin: 0,
  fontSize: fontSize.sm,
  lineHeight: 1.4,
  color: colors.textMuted,
})
