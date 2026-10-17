import { computed, defineComponent, onUnmounted, ref, watch } from "vue"
import { css } from "@emotion/css"
import { useAuth } from "@/composables/useAuth"
import { createHealthProbeLoop } from "@/composables/useHealthProbeLoop"
import { useConnection } from "@/composables/useConnection"
import { refresh, useGameState } from "@/composables/useGameState"
import { connectionScreenTextFor } from "@/data/playerMessages"
import type { ConnectionScreenVariant } from "@/data/playerMessages"
import { colors, fontSize, radius, spacing, transition, zIndex } from "@/styles/tokens"

/**
 * Stands in for the lobby until auth is ready, the player's state is loaded and the server can be
 * reached (feature 007, FR-016, research R9). The wording tells "device offline" from "server
 * unavailable"; "no server configured" and a refused automatic guest creation have their own text.
 * With no account yet it covers the automatic guest creation (FR-019): Loading while it runs, and
 * Retry when it failed.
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
      if (auth.status.value === "none") {
        // No account yet: the guest is being created (FR-019), unless that failed.
        if (auth.lastError.value === "RATE_LIMITED") return "guest-limit"
        if (connection.status.value !== "online") return connection.status.value
        return auth.lastError.value === null ? "loading" : "server-unreachable"
      }
      if (connection.status.value !== "online") return connection.status.value
      // The state load failed while the device is online. After an internal error or a rate limit
      // nothing fetches again by itself, so the player gets a Retry; after no answer, a timeout or
      // a 502 to 504 the connection status says "server-unreachable" and the health probe runs.
      if (game.loadFailed.value) return "server-unreachable"
      return "loading"
    })

    // Creates the guest through `continueAsGuest()`, one at a time: the Retry button and the
    // reconnect watcher share this flight, and `auth.busy` covers the `online`-event path inside
    // `useAuth` (it calls the same `continueAsGuest`, which refuses a second concurrent run).
    const createGuest = async (): Promise<void> => {
      if (retrying.value || auth.busy.value !== null) return
      retrying.value = true
      try {
        await auth.continueAsGuest()
      } finally {
        retrying.value = false
      }
    }

    // Continues by itself once the server can be reached again: creates the guest, or reloads the
    // state. Shared by the reconnect watcher and the health probe, one flight at a time.
    const continueAfterReconnect = async (): Promise<void> => {
      if (auth.status.value === "none") {
        // Not for the guest-limit refusal (a retry now would be refused again), not while an ended
        // session waits on its own screen, and only once a creation has actually failed.
        const failure = auth.lastError.value
        if (failure === null || failure === "RATE_LIMITED") return
        if (auth.endedReason.value !== null) return
        await createGuest()
        return
      }
      if (!game.loadFailed.value || retrying.value) return
      retrying.value = true
      try {
        await refresh()
      } finally {
        retrying.value = false
      }
    }

    // The first load (or the automatic guest creation) failed while the device was offline or the
    // server was down: when the connection is back, try again by itself instead of waiting for a
    // tap on Retry.
    const stopWatchingConnection = watch(connection.status, (status, previousStatus) => {
      if (status !== "online" || previousStatus === "online") return
      void continueAfterReconnect()
    })

    // While the server is unreachable although the device is online, nothing else notices it
    // coming back: probe `/health` in the background, with a growing pause.
    // The probe only runs while the status is `server-unreachable`, so an answer always flips the
    // status to online and the reconnect watcher above always does the continuing.
    const healthProbe = createHealthProbeLoop({
      probe: async () => (await connection.retry()) === "online",
      onAnswered: () => undefined,
    })
    // Probe only after a reachability failure (the connection status says so), never after a 500
    // or a 429 (those wait for Retry), and not while the page is hidden.
    const pageVisible = ref(typeof document === "undefined" || document.visibilityState !== "hidden")
    const probeConditionsHold = (): boolean =>
      variant.value === "server-unreachable" && connection.status.value === "server-unreachable"
    const handleVisibilityChange = (): void => {
      pageVisible.value = document.visibilityState !== "hidden"
      // Back on the page: check at once instead of waiting out the grown pause. The loop keeps
      // its one-in-flight rule and its schedule; the watcher below would only start it a tick later.
      if (pageVisible.value && probeConditionsHold()) {
        healthProbe.start()
        healthProbe.probeNow()
      }
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange)
    }
    const shouldProbe = computed(() => probeConditionsHold() && pageVisible.value)
    const stopWatchingProbe = watch(
      shouldProbe,
      (probing) => {
        if (probing) healthProbe.start()
        else healthProbe.stop()
      },
      { immediate: true }
    )
    // A new outage starts with short pauses again.
    const stopWatchingOffline = watch(connection.status, (status) => {
      if (status === "offline") healthProbe.reset()
    })
    onUnmounted(() => {
      stopWatchingConnection()
      stopWatchingProbe()
      stopWatchingOffline()
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange)
      }
      healthProbe.stop()
    })

    const handleRetry = async (): Promise<void> => {
      if (auth.status.value === "none") {
        // No account: Retry runs the automatic guest creation again.
        await createGuest()
        return
      }
      if (retrying.value) return
      retrying.value = true
      try {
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
  zIndex: zIndex.gate,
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
