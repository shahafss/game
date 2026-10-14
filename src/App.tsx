import { defineComponent, onUnmounted, watch } from "vue"
import { css } from "@emotion/css"
import { colors, zIndex } from "@/styles/tokens"
import { Battlefield } from "@/components/game/Battlefield"
import { NavigationShell } from "@/components/meta/NavigationShell"
import { LevelUpModal } from "@/components/game/LevelUpModal"
import { RunResultModal } from "@/components/game/RunResultModal"
import { PauseOverlay } from "@/components/game/PauseOverlay"
import { PerformanceOverlay } from "@/components/game/PerformanceOverlay"
import { useRunSession } from "@/composables/useRunSession"
import { installGameplaySync } from "@/composables/useGameplaySync"
import { installSaveOnHide } from "@/composables/useGameState"
import { installAuth, useAuth } from "@/composables/useAuth"
import { AccountView } from "@/components/meta/AccountView"
import { WelcomeScreen } from "@/components/meta/WelcomeScreen"

const App = defineComponent({
  name: "App",
  setup() {
    // Single owner of every persistent write a run causes (Constitution I/II)
    const disposeGameplaySync = installGameplaySync()
    onUnmounted(disposeGameplaySync)
    const disposeSaveOnHide = installSaveOnHide()
    onUnmounted(disposeSaveOnHide)
    const disposeAuth = installAuth()
    onUnmounted(disposeAuth)

    const { inRun } = useRunSession()
    const { ready, welcomeSeen, accountViewOpen, closeAccountView } = useAuth()

    // Starting a run closes the account view (FR-026)
    const stopWatchingRun = watch(inRun, (running) => {
      if (running) closeAccountView()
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
          for the auth state so the lobby never flashes before the welcome screen.
        */}
        {!inRun.value && ready.value && (
          <div class={shellLayerStyle}>
            <NavigationShell />
          </div>
        )}

        {/* Account screen — a full-screen layer above the lobby, never inside NavigationShell */}
        {!inRun.value && accountViewOpen.value && <AccountView />}

        {/* First-launch welcome screen — above every other lobby layer */}
        {!inRun.value && ready.value && !welcomeSeen.value && <WelcomeScreen />}

        {/* Level-up modal — always mounted, shows itself on run:levelup-offer */}
        <LevelUpModal />

        {/* Pause overlay — always mounted, shows itself on run:paused */}
        <PauseOverlay />

        {/* Post-run summary — shows the result the gameplay sync publishes, triggers lobby return */}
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
  zIndex: zIndex.hud,
})
