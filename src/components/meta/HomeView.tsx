import { computed, defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { useRunSession } from "@/composables/useRunSession"
import { useBridge } from "@/composables/useBridge"
import { useGameState } from "@/composables/useGameState"
import { useAuth } from "@/composables/useAuth"
import type { StageId } from "@/types/ids"
import { resolveEquippedWeapon } from "@/composables/useEquippedWeapon"
import { HeroSelectCarousel } from "@/components/meta/HeroSelectCarousel"
import { StageCarousel } from "@/components/meta/StageCarousel"
import { ResumeRunModal } from "@/components/meta/ResumeRunModal"
import { AccountButton } from "@/components/meta/AccountButton"
import { colors, fontSize, radius, shadow, spacing, transition } from "@/styles/tokens"

export const HomeView = defineComponent({
  name: "HomeView",
  setup() {
    const stageManager = useStageManager()
    const runSession = useRunSession()
    const bridge = useBridge()
    const gameState = useGameState()
    const { ready, welcomeSeen } = useAuth()

    // The stage shown in the carousel, locked or not. START follows it (research R7).
    const viewedStageId = ref<StageId | null>(null)
    const canStart = computed(
      () => viewedStageId.value !== null && stageManager.isStageUnlocked(viewedStageId.value)
    )

    const handleViewedStageChange = (stageId: StageId): void => {
      if (viewedStageId.value === stageId) return
      viewedStageId.value = stageId
    }

    const handleStartBattle = (): void => {
      const stageId = viewedStageId.value
      if (!canStart.value || stageId === null) return
      const snap = gameState.snapshot()
      const equippedWeapon = resolveEquippedWeapon(snap.inventory, snap.equipped)
      runSession.startRun()
      bridge.emit("cmd:start-run", {
        stageId,
        difficulty: stageManager.selectedDifficulty.value,
        equippedWeapon,
      })
    }

    return () => {
      return (
        <div class={containerStyle} data-testid="home-root">
          {/* The resume offer waits for the welcome screen to be dismissed (research R13) */}
          {gameState.state.activeRun !== null && ready.value && welcomeSeen.value && (
            <ResumeRunModal />
          )}

          <AccountButton />

          <div class={heroSelectCarouselContainerStyle}>
            <HeroSelectCarousel />
          </div>
          <div class={stageCarouselContainerStyle}>
            <StageCarousel onViewedStageChange={handleViewedStageChange} />
          </div>
          <div class={startWrapStyle}>
            <button
              type="button"
              class={startBtnStyle(canStart.value)}
              disabled={!canStart.value}
              onClick={handleStartBattle}
              data-testid="start-battle"
            >
              <span class={startBtnIconStyle}>⚔</span>
              START BATTLE
            </button>
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  alignItems: "center",
  flexDirection: "column",
  justifyContent: "space-around",
  padding: `${spacing.xl} ${spacing.md} ${spacing.md}`,
  height: "100%",
  boxSizing: "border-box",
  overflow: "hidden",
  position: "relative",
})

const stageCarouselContainerStyle = css({
  width: "100%",
  maxWidth: "26rem",
})

const heroSelectCarouselContainerStyle = css({
  width: "100%",
})

const startWrapStyle = css({
  display: "flex",
  justifyContent: "center",
  width: "100%",
  paddingBottom: spacing.sm,
})

const startBtnStyle = (enabled: boolean) =>
  css({
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: `${spacing.md} ${spacing.xxl}`,
    background: enabled ? `linear-gradient(135deg, #8b4f10, ${colors.gold})` : `rgba(50,40,30,0.4)`,
    border: `0.125rem solid ${enabled ? colors.gold : colors.border}`,
    borderRadius: radius.xl,
    fontSize: fontSize.md,
    fontWeight: 900,
    letterSpacing: "0.15em",
    textTransform: "uppercase",
    color: enabled ? colors.stoneDark : colors.textDim,
    cursor: enabled ? "pointer" : "not-allowed",
    boxShadow: enabled ? shadow.glow("rgba(212,165,72,0.5)") : "none",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
    minWidth: "12.5rem",
    "&:hover:not(:disabled)": {
      transform: "translateY(-0.125rem)",
      boxShadow: shadow.glow("rgba(212,165,72,0.7)"),
    },
    "&:active:not(:disabled)": {
      transform: "translateY(0)",
    },
  })

const startBtnIconStyle = css({
  fontSize: fontSize.lg,
})
