import { keyframes } from "@emotion/css"

// Feature 030 (research R5, R7): the level-up screen's motion. Timings are constants so the JS
// timers in LevelUpModal and the CSS animations agree. Every animation moves only `transform`
// (translate3d) and `opacity` (Principle V, FR-021); no script runs per frame.

/** One card's rise with a small overshoot. */
export const CARD_RISE_MS = 420
/** Delay between the cards' entries (FR-019). */
export const CARD_STAGGER_MS = 90
/** The title plate and the build strip fade in. */
export const HEADER_FADE_MS = 200
/** From the tap to the pick command (FR-020: at most 700 ms). */
export const PICK_ANIM_MS = 450
/** One chest pip's pop. */
export const PIP_POP_MS = 260
/** Delay between chest pips' pops. */
export const PIP_POP_STAGGER_MS = 160
/** The chest exit fade before `cmd:close-skill-chest` (FR-018). */
export const CHEST_EXIT_MS = 250
/** One light-band cycle on a Mega card (FR-014). */
export const MEGA_SWEEP_MS = 3200

/** The hover lift of a tappable card and its return ease over this long (FR-013, research R15). */
export const HOVER_LIFT_MS = 150
/** One turn of the gold glint around the title plate's frame (FR-026, research R14). */
export const TITLE_GLINT_MS = 4000

/** Entry delay of the card at `index` (0-based). */
export const entryDelayMs = (index: number): number => index * CARD_STAGGER_MS

/** Pop delay of the chest pip at `index`: it starts when the last of three cards has risen. */
export const pipPopDelayMs = (index: number): number =>
  2 * CARD_STAGGER_MS + CARD_RISE_MS + index * PIP_POP_STAGGER_MS

/** The rise's easing: a small overshoot, the bounce of FR-019. */
export const RISE_EASING = "cubic-bezier(0.34, 1.56, 0.64, 1)"

/** Rise with overshoot, from below. */
export const riseKeyframes = keyframes({
  from: { opacity: 0, transform: "translate3d(0, 1.5rem, 0) scale(0.96)" },
  to: { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
})

export const headerFadeKeyframes = keyframes({
  from: { opacity: 0, transform: "translate3d(0, -0.5rem, 0)" },
  to: { opacity: 1, transform: "translate3d(0, 0, 0)" },
})

/** The picked card lifts and grows a little. */
export const pickLiftKeyframes = keyframes({
  from: { transform: "translate3d(0, 0, 0) scale(1)" },
  to: { transform: "translate3d(0, -0.75rem, 0) scale(1.06)" },
})

/** The other cards sink and fade. */
export const dropKeyframes = keyframes({
  from: { opacity: 1, transform: "translate3d(0, 0, 0)" },
  to: { opacity: 0, transform: "translate3d(0, 1.5rem, 0)" },
})

/** The whole screen fades out (the last part of the pick, and the chest exit). */
export const screenFadeKeyframes = keyframes({
  from: { opacity: 1 },
  to: { opacity: 0 },
})

/** The offered pip blinks (offer screen). */
export const pipBlinkKeyframes = keyframes({
  "0%, 100%": { opacity: 1 },
  "50%": { opacity: 0.35 },
})

/** The gained pip pops (chest screen): scale up, then back. */
export const pipPopKeyframes = keyframes({
  "0%": { opacity: 0, transform: "translate3d(0, 0, 0) scale(0.4)" },
  "60%": { opacity: 1, transform: "translate3d(0, 0, 0) scale(1.35)" },
  "100%": { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
})

/** A light band crossing a Mega card. */
export const megaSweepKeyframes = keyframes({
  "0%": { transform: "translate3d(-120%, 0, 0)" },
  "45%, 100%": { transform: "translate3d(220%, 0, 0)" },
})

/** The title plate's glint layer turns once; only `transform` changes (FR-021). */
export const titleGlintKeyframes = keyframes({
  from: { transform: "translateZ(0) rotate(0turn)" },
  to: { transform: "translateZ(0) rotate(1turn)" },
})

/** The chest screen's exit fade. */
export const chestExitKeyframes = keyframes({
  from: { opacity: 1 },
  to: { opacity: 0 },
})

const reducedFadeKeyframes = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const reducedFadeOutKeyframes = keyframes({
  from: { opacity: 1 },
  to: { opacity: 0 },
})

/**
 * Shared style fragment (research R7): under reduced motion every animation becomes a 150 ms
 * opacity fade; the blink and the sweep are off. Spread it last in an element's style so it wins.
 * The JS timers keep their values, so the pick still resolves within 700 ms.
 */
export const reducedMotion = {
  "@media (prefers-reduced-motion: reduce)": {
    animationName: reducedFadeKeyframes,
    animationDuration: "150ms",
    animationDelay: "0ms",
    animationIterationCount: 1,
    animationTimingFunction: "linear",
  },
} as const

/**
 * The exit variant of `reducedMotion` (drop, screen fade, chest exit): a 150 ms fade 1 -> 0, so an
 * exit never fades in. `forwards` keeps the element hidden until its timer removes it.
 */
export const reducedMotionOut = {
  "@media (prefers-reduced-motion: reduce)": {
    animationName: reducedFadeOutKeyframes,
    animationDuration: "150ms",
    animationDelay: "0ms",
    animationIterationCount: 1,
    animationTimingFunction: "linear",
    animationFillMode: "forwards",
  },
} as const
