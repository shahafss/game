import { computed, defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { useAuth } from "@/composables/useAuth"
import { useConnection } from "@/composables/useConnection"
import { refresh, useGameState } from "@/composables/useGameState"
import { connectionScreenTextFor } from "@/data/playerMessages"
import type { ConnectionScreenVariant } from "@/data/playerMessages"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"

/**
 * Stands in for the lobby until auth is ready, the player's state is loaded and the server can be
 * reached (feature 007, FR-016, research R9). The wording tells "device offline" from "server
 * unavailable"; "no server configured" and a refused automatic guest creation have their own text.
 */
export const ConnectionRequiredScreen = defineComponent({
  name: "ConnectionRequiredScreen",
  setup() {
    const auth = useAuth()
    const connection = useConnection()
    const game = useGameState()
    const retrying = ref(false)

    const variant = computed<ConnectionScreenVariant>(() => {
      if (!auth.available.value) return "disabled"
      if (!auth.ready.value) return "loading"
      if (auth.status.value === "none" && auth.lastError.value === "RATE_LIMITED") {
        return "guest-limit"
      }
      if (connection.status.value !== "online") return connection.status.value
      // The state load failed while the device is online (an internal error, a rate limit):
      // nothing fetches again by itself, so the player gets a Retry.
      if (game.loadFailed.value) return "server-unreachable"
      return "loading"
    })

    const handleRetry = async (): Promise<void> => {
      if (retrying.value) return
      retrying.value = true
      try {
        if (variant.value === "guest-limit") {
          await auth.continueAsGuest()
          return
        }
        await connection.retry()
        await refresh()
      } finally {
        retrying.value = false
      }
    }

    return () => {
      const text = connectionScreenTextFor(variant.value)
      const canRetry = variant.value !== "loading" && variant.value !== "disabled"
      return (
        <div class={overlayStyle} data-testid="connection-required" role="status">
          <div class={panelStyle}>
            <h1 class={titleStyle}>{text.title}</h1>
            {text.body !== "" && <p class={bodyStyle}>{text.body}</p>}
            {canRetry && (
              <button
                type="button"
                class={retryButtonStyle}
                disabled={retrying.value}
                onClick={() => void handleRetry()}
                data-testid="connection-retry"
              >
                {retrying.value ? "Trying…" : "Retry"}
              </button>
            )}
          </div>
        </div>
      )
    }
  },
})

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.welcome,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: spacing.lg,
  boxSizing: "border-box",
  background: colors.bg,
  transform: "translateZ(0)",
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.xl,
  width: "100%",
  maxWidth: "26rem",
  textAlign: "center",
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.gold,
  lineHeight: 1.3,
})

const bodyStyle = css({
  margin: 0,
  fontSize: fontSize.md,
  lineHeight: 1.5,
  color: colors.textMuted,
})

const retryButtonStyle = css({
  width: "100%",
  minHeight: "3rem",
  padding: `${spacing.md} ${spacing.xl}`,
  fontSize: fontSize.md,
  fontWeight: 800,
  color: colors.bg,
  background: colors.gold,
  border: `0.125rem solid ${colors.gold}`,
  borderRadius: radius.lg,
  cursor: "pointer",
  transition: `transform ${transition.fast}`,
  "&:active": { transform: "scale(0.98)" },
  "&:disabled": { opacity: 0.6, cursor: "default" },
})
