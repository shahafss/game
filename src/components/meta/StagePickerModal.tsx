import { computed, defineComponent, onMounted, onUnmounted, ref, type PropType } from "vue"
import { css, keyframes } from "@emotion/css"
import { useGameState } from "@/composables/useGameState"
import { useStageManager } from "@/composables/useStageManager"
import { StageCarousel } from "@/components/meta/StageCarousel"
import type { StageCarouselHandle } from "@/components/meta/StageCarousel"
import type { StageId } from "@/types/ids"
import {
  colors,
  fontSize,
  radius,
  RUN_ELSEWHERE_OFFSET_VARIABLE,
  RUN_ELSEWHERE_TOP_INSET_VARIABLE,
  shadow,
  spacing,
  transition,
  zIndex,
} from "@/styles/tokens"

/**
 * The stage picker (feature 042, contract U3): a full-screen dialog over the lobby with the stage
 * browser. It only reports the choice (`select`) or the wish to leave (`close`); the lobby sends
 * the selection. It starts at the selected stage and never follows later changes of it.
 */
export const StagePickerModal = defineComponent({
  name: "StagePickerModal",
  props: {
    selectedStageId: {
      type: String as unknown as PropType<StageId>,
      required: true,
    },
  },
  emits: {
    select: (_stageId: StageId) => true,
    close: () => true,
  },
  setup(props, { emit }) {
    const game = useGameState()
    const stageManager = useStageManager()

    // The carousel starts at the stage the picker opened with; the prop is not read again.
    const initialStageId = props.selectedStageId
    const viewedStageId = ref<StageId>(initialStageId)
    const carouselRef = ref<StageCarouselHandle | null>(null)

    const canSelect = computed(
      () => stageManager.isStageUnlocked(viewedStageId.value) && !game.runElsewhere.value
    )

    const handleViewedStageChange = (stageId: StageId): void => {
      if (viewedStageId.value === stageId) return
      viewedStageId.value = stageId
    }

    const handleSelect = (): void => {
      if (!canSelect.value) return
      emit("select", viewedStageId.value)
    }

    const handleKeydown = (event: KeyboardEvent): void => {
      // ← / → move the carousel one stage each (feature 042 Revision 1, FR-007d); a held key
      // repeats, so it keeps stepping. With Cmd, Alt or Ctrl held the keys stay the browser's
      // (Cmd+← is Back).
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        if (event.metaKey || event.altKey || event.ctrlKey) return
        event.preventDefault()
        carouselRef.value?.step(event.key === "ArrowLeft" ? -1 : 1)
        return
      }
      if (event.key !== "Escape" || event.repeat) return
      event.preventDefault()
      emit("close")
    }

    onMounted(() => document.addEventListener("keydown", handleKeydown))
    onUnmounted(() => document.removeEventListener("keydown", handleKeydown))

    return () => (
      <div
        class={overlayStyle}
        role="dialog"
        aria-modal="true"
        aria-label="Choose a stage"
        data-testid="stage-picker"
      >
        <div class={headerStyle}>
          <h2 class={titleStyle}>Choose Stage</h2>
          <button
            type="button"
            class={closeBtnStyle}
            aria-label="Close"
            data-testid="stage-picker-close"
            onClick={() => emit("close")}
          >
            ✕
          </button>
        </div>

        <div class={bodyStyle}>
          <div class={carouselSlotStyle}>
            <StageCarousel
              ref={carouselRef}
              initialStageId={initialStageId}
              onViewedStageChange={handleViewedStageChange}
            />
          </div>
        </div>

        <div class={footerStyle}>
          <button
            type="button"
            class={selectBtnStyle(canSelect.value)}
            disabled={!canSelect.value}
            data-testid="stage-picker-select"
            onClick={handleSelect}
          >
            Select
          </button>
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const stagePickerFadeIn = keyframes({
  from: { opacity: 0, transform: "translate3d(0, 1rem, 0)" },
  to: { opacity: 1, transform: "translate3d(0, 0, 0)" },
})

const overlayStyle = css({
  position: "fixed",
  inset: 0,
  // Starts below the run-elsewhere banner while it shows, so the X button stays reachable
  top: `var(${RUN_ELSEWHERE_OFFSET_VARIABLE}, 0px)`,
  zIndex: zIndex.modal,
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  boxSizing: "border-box",
  // ResumeRunModal's overlay look, nearly opaque so the lobby behind does not show through.
  background: "rgba(8, 4, 2, 0.96)",
  backdropFilter: "blur(0.5rem)",
  // The banner takes over the top inset while it shows (it sets this variable)
  paddingTop: `calc(${spacing.md} + var(${RUN_ELSEWHERE_TOP_INSET_VARIABLE}, env(safe-area-inset-top, 0px)))`,
  paddingRight: `calc(${spacing.md} + env(safe-area-inset-right))`,
  paddingBottom: `calc(${spacing.md} + env(safe-area-inset-bottom))`,
  paddingLeft: `calc(${spacing.md} + env(safe-area-inset-left))`,
  animation: `${stagePickerFadeIn} ${transition.base} both`,
})

const headerStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: spacing.md,
  flexShrink: 0,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.gold,
  letterSpacing: "0.15em",
  textTransform: "uppercase",
})

const closeBtnStyle = css({
  minWidth: "2.75rem",
  minHeight: "2.75rem",
  width: "2.75rem",
  height: "2.75rem",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: radius.md,
  background: "rgba(36, 25, 15, 0.6)",
  border: `0.125rem solid ${colors.border}`,
  color: colors.parchment,
  fontSize: fontSize.lg,
  cursor: "pointer",
})

const bodyStyle = css({
  flex: "1 1 auto",
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  overflowY: "auto",
  overscrollBehavior: "contain",
  width: "100%",
  maxWidth: "26rem",
  alignSelf: "center",
})

// Centres the carousel in the body (feature 042 T020a). Auto margins, unlike justify-content,
// shrink to 0 when the card is taller than the body, so it still scrolls from its top.
const carouselSlotStyle = css({
  marginTop: "auto",
  marginBottom: "auto",
})

const footerStyle = css({
  flexShrink: 0,
  width: "100%",
  maxWidth: "26rem",
  alignSelf: "center",
})

const selectBtnStyle = (enabled: boolean) =>
  css({
    width: "100%",
    minHeight: "3rem",
    borderRadius: radius.xl,
    fontSize: fontSize.md,
    fontWeight: 900,
    letterSpacing: "0.15em",
    textTransform: "uppercase",
    background: enabled ? `linear-gradient(135deg, #8b4f10, ${colors.gold})` : `rgba(50,40,30,0.4)`,
    border: `0.125rem solid ${enabled ? colors.gold : colors.border}`,
    color: enabled ? colors.stoneDark : colors.textDim,
    cursor: enabled ? "pointer" : "not-allowed",
    boxShadow: enabled ? shadow.glow("rgba(212,165,72,0.5)") : "none",
  })
