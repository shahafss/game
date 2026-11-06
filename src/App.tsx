import { computed, defineComponent, onUnmounted, watch } from "vue"
import { css } from "@emotion/css"
import { colors, RUN_ELSEWHERE_OFFSET_VARIABLE, zIndex } from "@/styles/tokens"
import { Battlefield } from "@/components/game/Battlefield"
import { NavigationShell } from "@/components/meta/NavigationShell"
import { LevelUpModal } from "@/components/game/LevelUpModal"
import { RunResultModal } from "@/components/game/RunResultModal"
import { PauseOverlay } from "@/components/game/PauseOverlay"
import { ReconnectingOverlay } from "@/components/game/ReconnectingOverlay"
import { PerformanceOverlay } from "@/components/game/PerformanceOverlay"
import { useRunSession } from "@/composables/useRunSession"
import { installGameplaySync } from "@/composables/useGameplaySync"
import { installRunSync } from "@/composables/useRunSync"
import { installAuth, useAuth } from "@/composables/useAuth"
import { useAdmin } from "@/composables/useAdmin"
import { useGameState } from "@/composables/useGameState"
import { installLobbyRefresh } from "@/composables/useLobbyRefresh"
import { installConnection } from "@/composables/useConnection"
import { ConnectionRequiredScreen } from "@/components/meta/ConnectionRequiredScreen"
import { AccountView } from "@/components/meta/AccountView"
import { AdminView } from "@/components/meta/AdminView"
import { SessionEndedScreen } from "@/components/meta/SessionEndedScreen"
import { GuestReminder } from "@/components/meta/GuestReminder"
import { RunElsewhereNotice } from "@/components/meta/RunElsewhereNotice"
import { FreshStartNotice } from "@/components/meta/FreshStartNotice"
import { deleteLegacyHeroKey } from "@/composables/usePersistence"

const App = defineComponent({
  name: "App",
  setup() {
    // The loadout push to Phaser, and the one owner of every run request: the server grants,
    // nothing is granted locally (Constitution I/II, feature 007)
    const disposeGameplaySync = installGameplaySync()
    onUnmounted(disposeGameplaySync)
    const disposeRunSync = installRunSync()
    onUnmounted(disposeRunSync)
    const disposeConnection = installConnection()
    onUnmounted(disposeConnection)
    const disposeAuth = installAuth()
    onUnmounted(disposeAuth)
    // The lobby shows another device's changes when the page comes back (Story 1 AC 4, Story 5 AC 1)
    const disposeLobbyRefresh = installLobbyRefresh()
    onUnmounted(disposeLobbyRefresh)

    // Nothing reads the old hero key anymore (feature 007, FR-027)
    void deleteLegacyHeroKey()

    const { inRun, sessionEnded } = useRunSession()
    const { ready, status, available, endedReason, accountViewOpen, closeAccountView } = useAuth()
    const { adminViewOpen, closeAdminView } = useAdmin()
    const game = useGameState()

    // The gate (FR-016) stands in for the lobby until auth is ready and the player's state has
    // loaded. Every player has an account (FR-019): while the device has none, a guest is being
    // created, and the gate says so (or why it could not be). Once loaded, a lost connection no
    // longer hides the lobby: its actions are refused instead (FR-018).
    const gateShown = computed(() => {
      if (!available.value || !ready.value) return true
      if (status.value === "none") return true
      return !game.isReady.value
    })

    // The player's choice after an email session ended, or while a run waits for its session.
    // It is shown over the run too, and nothing is created automatically meanwhile (FR-019).
    const sessionEndedShown = computed(
      () =>
        available.value &&
        ready.value &&
        status.value === "none" &&
        (endedReason.value !== null || sessionEnded.value)
    )

    // The player's state lives on the server: fetch it once auth is ready and a session exists.
    // Later account changes fetch it from useAuth (FR-021).
    const stopWatchingAuthReady = watch(
      ready,
      (isAuthReady) => {
        if (isAuthReady && status.value !== "none") void game.refresh()
      },
      { immediate: true }
    )
    onUnmounted(stopWatchingAuthReady)

    // Starting a run closes the account view (FR-026) and the admin panel (feature 024)
    const stopWatchingRun = watch(inRun, (running) => {
      if (running) {
        closeAccountView()
        closeAdminView()
      }
    })
    onUnmounted(stopWatchingRun)

    return () => (
      <div class={rootStyle}>
        {/*
          The Battlefield (Phaser + HUD + Joystick) stays mounted at all
          times so the Phaser game instance is never destroyed between
          lobby visits. Visibility is toggled via CSS so Phaser keeps
          its animation loop running without re-init costs.
        */}
        <div class={battlefieldLayerStyle(inRun.value)}>
          <Battlefield />
        </div>

        {/*
          NavigationShell holds the 5-tab lobby. It is completely hidden
          (not just invisible) during a run so touch events cannot leak
          through to the lobby tabs while the player is fighting. It waits
          for the connection gate so the lobby never flashes before the state loads.
        */}
        {!inRun.value && !gateShown.value && (
          <div class={shellLayerStyle}>
            <NavigationShell />
          </div>
        )}

        {/* Connection gate — until auth is ready and the player's state has loaded */}
        {!inRun.value && gateShown.value && <ConnectionRequiredScreen />}

        {/* Account screen — a full-screen layer above the lobby, never inside NavigationShell */}
        {!inRun.value && accountViewOpen.value && <AccountView />}

        {/* Admin panel (feature 024) — a full-screen layer of its own; opening it closes the account view */}
        {!inRun.value && adminViewOpen.value && <AdminView />}

        {/* View-only banner while a run is on another device — above every lobby view, account screen included */}
        {!inRun.value && !gateShown.value && <RunElsewhereNotice />}

        {/* One-time fresh-start notice for a device with an old local save — above the lobby only */}
        {!inRun.value && !gateShown.value && <FreshStartNotice />}

        {/* Session-ended choice — above every other layer, also during a run */}
        {sessionEndedShown.value && <SessionEndedScreen />}

        {/* One-time guest reminder after the first victory — always mounted, to see the result */}
        <GuestReminder />

        {/* Level-up modal — always mounted, shows itself on run:levelup-offer */}
        <LevelUpModal />

        {/* Pause overlay — always mounted, shows itself on run:paused */}
        <PauseOverlay />

        {/* Reconnecting overlay — a run waits for its connection; no unpause control */}
        {inRun.value && <ReconnectingOverlay />}

        {/* Post-run summary — shows the result the run sync publishes, triggers lobby return */}
        <RunResultModal />

        {/* Dev-only overlay — mounted above all layers so the Stats toggle
            works whether the user is fighting, in the lobby, or in any tab. */}
        <PerformanceOverlay />
      </div>
    )
  },
})

export default App

// ─── Styles ──────────────────────────────────────────────────────────────────

const rootStyle = css({
  position: "fixed",
  inset: 0,
  color: colors.text,
  background: colors.bg,
  overflow: "hidden",
})

const battlefieldLayerStyle = (visible: boolean) =>
  css({
    position: "absolute",
    inset: 0,
    zIndex: zIndex.canvas,
    visibility: visible ? "visible" : "hidden",
    opacity: visible ? 1 : 0,
    pointerEvents: visible ? "auto" : "none",
    transition: "opacity 200ms ease-out",
  })

const shellLayerStyle = css({
  position: "absolute",
  inset: 0,
  // Pushed down by the run-elsewhere banner while it shows
  top: `var(${RUN_ELSEWHERE_OFFSET_VARIABLE}, 0px)`,
  zIndex: zIndex.hud,
})
