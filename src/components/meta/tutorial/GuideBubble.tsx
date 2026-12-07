import { defineComponent } from "vue"
import type { PropType } from "vue"
import { css, keyframes } from "@emotion/css"
import spriteUrl from "@/assets/guide/guide-sprite.webp"
import { TypewriterText } from "@/components/meta/tutorial/TypewriterText"
import { GUIDE_NAME, GUIDE_SPRITE, TUTORIAL_LABELS, TUTORIAL_LETTERS_PER_SECOND } from "@/data/tutorial.config"
import { colors, fontSize, guideBubblePalette, radius, shadow, spacing } from "@/styles/tokens"
import type { TutorialLine } from "@/types/tutorial"

/**
 * The guide's picture and speech bubble (feature 044, contracts/tutorial-ui.md U4). It only shows the
 * line it is given; the overlay owns what happens next. Clicks on the bubble's buttons never reach the
 * overlay (they are not taps). Skip is not part of the bubble: it is the overlay's own button
 * (Revision 1, FR-047, contract U3a).
 */
export const GuideBubble = defineComponent({
  name: "GuideBubble",
  props: {
    line: { type: Object as PropType<TutorialLine>, required: true },
    revealAll: { type: Boolean, required: true },
    lineDone: { type: Boolean, required: true },
    readyDisabled: { type: Boolean, required: true },
  },
  emits: ["done", "ready"],
  setup(props, { emit }) {
    const onReady = (event: MouseEvent) => {
      event.stopPropagation()
      emit("ready")
    }

    /**
     * What a done line offers: the continue mark on a `tap` line, Ready on a `button` line, nothing
     * on a `start` line (START BATTLE) or a `tab` line (its tab button, FR-054).
     */
    const renderAction = () => {
      if (!props.lineDone) return null
      const wait = props.line.wait
      switch (wait) {
        case "tap":
          return (
            <span
              class={continueStyle}
              role="img"
              aria-label={TUTORIAL_LABELS.continueHint}
              data-testid="tutorial-continue"
            >
              ▼
            </span>
          )
        case "button":
          return (
            <button
              type="button"
              class={readyButtonStyle}
              disabled={props.readyDisabled}
              onClick={onReady}
              data-testid="tutorial-ready"
            >
              {TUTORIAL_LABELS.ready}
            </button>
          )
        case "start":
        case "tab":
          return null
        default: {
          const unhandled: never = wait
          return unhandled
        }
      }
    }

    return () => (
      <div class={guideStyle} data-testid="tutorial-guide">
        <div class={pictureBoxStyle}>
          <img
            class={pictureStyle}
            src={spriteUrl}
            alt={GUIDE_NAME}
            draggable={false}
            data-testid="tutorial-guide-picture"
          />
        </div>
        <div class={bubbleStyle}>
          <div class={nameStyle} data-testid="tutorial-guide-name">
            {GUIDE_NAME}
          </div>
          <TypewriterText
            text={props.line.text}
            data-line-id={props.line.id}
            lettersPerSecond={TUTORIAL_LETTERS_PER_SECOND}
            revealAll={props.revealAll}
            onDone={() => emit("done")}
          />
          {props.line.wait === "tap" || props.line.wait === "button" ? (
            <div
              class={props.line.wait === "tap" ? actionsTapStyle : actionsButtonStyle}
              data-testid="tutorial-actions"
            >
              {renderAction()}
            </div>
          ) : null}
        </div>
      </div>
    )
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const enterAnimation = keyframes({
  from: { opacity: 0, transform: "translate3d(0, 1rem, 0)" },
  to: { opacity: 1, transform: "translate3d(0, 0, 0)" },
})

const spriteAnimation = keyframes({
  from: { transform: "translate3d(0, 0, 0)" },
  to: { transform: "translate3d(-100%, 0, 0)" },
})

const markBobAnimation = keyframes({
  "0%, 100%": { transform: "translate3d(0, 0, 0)" },
  "50%": { transform: "translate3d(0, 0.25rem, 0)" },
})

const guideStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.md,
  width: "100%",
  boxSizing: "border-box",
  animation: `${enterAnimation} 300ms ease-out`,
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
})

// The frame box shows one frame of the strip; the strip is `frames` times as wide and steps through them.
const pictureBoxStyle = css({
  flex: "0 0 auto",
  width: "5.5rem",
  aspectRatio: `${GUIDE_SPRITE.frameWidth} / ${GUIDE_SPRITE.frameHeight}`,
  overflow: "hidden",
})

const pictureStyle = css({
  display: "block",
  width: `${GUIDE_SPRITE.frames * 100}%`,
  maxWidth: "none",
  height: "100%",
  userSelect: "none",
  pointerEvents: "none",
  willChange: "transform",
  animation: `${spriteAnimation} ${GUIDE_SPRITE.loopMs}ms steps(${GUIDE_SPRITE.frames}) infinite`,
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
})

const tailSize = "0.5rem"
const edgeWidth = "0.125rem"

const bubbleStyle = css({
  position: "relative",
  flex: "1 1 auto",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xs,
  padding: spacing.md,
  boxSizing: "border-box",
  background: guideBubblePalette.background,
  border: `${edgeWidth} solid ${guideBubblePalette.edge}`,
  borderRadius: radius.lg,
  boxShadow: shadow.panel,
  color: guideBubblePalette.text,
  fontSize: fontSize.md,
  lineHeight: 1.4,
  // The tail: a gold triangle behind, a parchment one in front shifted by the edge width.
  "&::before, &::after": {
    content: '""',
    position: "absolute",
    top: "50%",
    width: 0,
    height: 0,
    borderTop: `${tailSize} solid transparent`,
    borderBottom: `${tailSize} solid transparent`,
    transform: "translate3d(0, -50%, 0)",
    pointerEvents: "none",
  },
  "&::before": {
    left: `calc(-1 * (${tailSize} + ${edgeWidth}))`,
    borderRight: `${tailSize} solid ${guideBubblePalette.edge}`,
  },
  "&::after": {
    left: `calc(-1 * ${tailSize})`,
    borderRight: `${tailSize} solid ${guideBubblePalette.background}`,
  },
})

const nameStyle = css({
  color: guideBubblePalette.name,
  fontSize: fontSize.sm,
  fontWeight: 700,
})

// A fixed height per wait kind, so the block never changes height when a line finishes typing.
const actionsBase = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: spacing.sm,
  marginTop: spacing.xs,
} as const

const actionsTapStyle = css({ ...actionsBase, height: "1.5rem" })

const actionsButtonStyle = css({ ...actionsBase, height: "2.75rem" })

const continueStyle = css({
  marginRight: "auto",
  color: guideBubblePalette.mark,
  fontSize: fontSize.lg,
  lineHeight: 1,
  animation: `${markBobAnimation} 900ms ease-in-out infinite`,
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
})

const buttonBase = {
  minHeight: "2.75rem",
  padding: `0 ${spacing.lg}`,
  borderRadius: radius.md,
  fontSize: fontSize.md,
  cursor: "pointer",
  touchAction: "manipulation",
} as const

const readyButtonStyle = css({
  ...buttonBase,
  background: colors.accent,
  border: `0.0625rem solid ${colors.gold}`,
  color: colors.inkDeep,
  fontWeight: 700,
  "&:disabled": { opacity: 0.5, cursor: "default" },
})
