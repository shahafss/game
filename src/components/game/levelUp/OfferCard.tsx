import { defineComponent } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { colors, radius, spacing } from "@/styles/tokens"
import type { PipState } from "@/components/game/levelUp/cardFace"
import type { CardFace } from "@/components/game/levelUp/cardFace"
import { cardIconSheetClass, cardIconStyle } from "@/components/game/levelUp/cardIcon"
import {
  CARD_RISE_MS,
  HOVER_LIFT_MS,
  MEGA_SWEEP_MS,
  PICK_ANIM_MS,
  PIP_POP_MS,
  RISE_EASING,
  dropKeyframes,
  entryDelayMs,
  megaSweepKeyframes,
  pickLiftKeyframes,
  pipBlinkKeyframes,
  pipPopDelayMs,
  pipPopKeyframes,
  reducedMotion,
  reducedMotionOut,
  riseKeyframes,
} from "@/components/game/levelUp/levelUpMotion"

/**
 * Feature 030 (FR-008 to FR-013): one level-up or chest card. The face comes from `cardFace`; this
 * component only draws it. `tappable` makes the root a `<button>` that emits `pick` (the whole card
 * is the tap target, no inner buttons); otherwise the root is a plain `<div>` (the chest screen).
 */
export const OfferCard = defineComponent({
  name: "OfferCard",
  props: {
    face: { type: Object as PropType<CardFace>, required: true },
    testId: { type: String, required: true },
    tappable: { type: Boolean, default: false },
    /** Position in the row (0-based); sets the entry stagger. */
    entryIndex: { type: Number, default: 0 },
    picked: { type: Boolean, default: false },
    dropped: { type: Boolean, default: false },
  },
  emits: ["pick"],
  setup(props, { emit }) {
    const renderPip = (state: PipState, index: number) => (
      <span
        key={index}
        class={state === "gained" ? pipPopStyle(props.entryIndex) : pipStyle(state)}
        data-testid="card-pip"
        data-state={state}
        data-pop-index={state === "gained" ? props.entryIndex : undefined}
        data-filled={state === "empty" ? "false" : "true"}
      />
    )

    const renderBody = () => {
      const face = props.face
      return (
        <>
          <div class={namePlateStyle(face.look)}>
            <span class={nameStyle} data-testid="card-name">
              {face.name}
            </span>
            {face.subLine !== null && (
              <span class={subLineStyle} data-testid="card-subline">
                {face.subLine}
              </span>
            )}
          </div>

          <div class={iconAreaStyle} data-testid="card-icon-area">
            {face.isNew && (
              <span class={newTagStyle} data-testid="card-new-tag">
                New
              </span>
            )}
            <div class={iconFrameStyle(face.look, face.frameColor)}>
              <div
                class={cardIconSheetClass}
                style={cardIconStyle(face.iconKey)}
                data-testid="card-icon"
                data-icon-key={face.iconKey}
              />
            </div>
            {face.pairs.map((pair, index) => (
              <span
                key={pair.iconKey}
                class={socketStyle(pair.owned, index)}
                role="img"
                aria-label={`Pairs with ${pair.name}`}
                data-testid="card-pairs-with"
                data-owned={pair.owned ? "true" : "false"}
              >
                <span
                  class={cardIconSheetClass}
                  style={cardIconStyle(pair.iconKey)}
                  data-icon-key={pair.iconKey}
                />
              </span>
            ))}
          </div>

          <p class={textStyle} data-testid="card-text">
            {face.text}
          </p>

          {face.megaNeeds !== null && (
            <span class={megaNeedsStyle} data-testid="card-mega-needs">
              <span class={lockMarkStyle} data-testid="card-lock-mark" aria-hidden="true" />
              Mega needs {face.megaNeeds}
            </span>
          )}

          {face.pips !== null && <div class={footerStyle}>{face.pips.map(renderPip)}</div>}
          {face.footer === "reward" && (
            <div class={footerStyle}>
              <span class={rewardFooterStyle} data-testid="card-reward-footer">
                Reward
              </span>
            </div>
          )}
        </>
      )
    }

    return () => {
      const pickState = props.picked ? "picked" : props.dropped ? "dropped" : undefined
      const sweep = props.face.look === "mega" ? "true" : undefined
      const rootClass = [
        cardStyle(props.tappable, props.face.look),
        motionStyle(props.entryIndex, pickState, props.face.look === "mega"),
      ]
      if (props.tappable) {
        return (
          <button
            type="button"
            class={rootClass}
            data-look={props.face.look}
            data-sweep={sweep}
            data-pick={pickState}
            data-testid={props.testId}
            onClick={() => emit("pick")}
          >
            {renderBody()}
          </button>
        )
      }
      return (
        <div
          class={rootClass}
          data-look={props.face.look}
          data-sweep={sweep}
          data-pick={pickState}
          data-testid={props.testId}
        >
          {renderBody()}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const LIFT_MS = 250
const DROP_MS = 300

/**
 * The card's animation: the entry rise (staggered by index), or after a tap the lift (picked) or
 * the drop (the others). One class per case, so the rules never fight over `animation`. The rise
 * uses `backwards` fill so the resting transform stays free for the hover lift.
 */
const motionStyles = new Map<string, string>()

const motionStyle = (
  entryIndex: number,
  pickState: "picked" | "dropped" | undefined,
  isMega: boolean
) => {
  const cacheKey = `${entryIndex}-${pickState ?? "rest"}-${isMega ? "mega" : "normal"}`
  const cached = motionStyles.get(cacheKey)
  if (cached !== undefined) return cached
  const created = createMotionStyle(entryIndex, pickState, isMega)
  motionStyles.set(cacheKey, created)
  return created
}

const createMotionStyle = (
  entryIndex: number,
  pickState: "picked" | "dropped" | undefined,
  isMega: boolean
) => {
  if (pickState === "picked") {
    return css({
      // "&&" raises the specificity so the ring wins over the Mega card's own inset line no matter
      // which class Emotion inserts first; only a Mega card keeps that inset line beside the ring
      "&&": {
        animation: `${pickLiftKeyframes} ${LIFT_MS}ms ease-out forwards`,
        boxShadow: isMega
          ? `0 0 0 0.1875rem ${colors.gold}, inset 0 0 0 0.125rem ${colors.inkDeep}`
          : `0 0 0 0.1875rem ${colors.gold}`,
        "@media (prefers-reduced-motion: reduce)": { animation: "none" },
      },
    })
  }
  if (pickState === "dropped") {
    return css({
      animation: `${dropKeyframes} ${Math.min(DROP_MS, PICK_ANIM_MS)}ms ease-in forwards`,
      ...reducedMotionOut,
    })
  }
  return css({
    animation: `${riseKeyframes} ${CARD_RISE_MS}ms ${RISE_EASING} ${entryDelayMs(entryIndex)}ms backwards`,
    ...reducedMotion,
  })
}

type CardLook = CardFace["look"]

const cardStyles = new Map<string, string>()

/** One class per (tappable, look), built once (Principle V). */
const cardStyle = (tappable: boolean, look: CardLook): string => {
  const cacheKey = `${tappable}-${look}`
  const cached = cardStyles.get(cacheKey)
  if (cached !== undefined) return cached
  const isMega = look === "mega"
  const created = css({
    position: "relative",
    boxSizing: "border-box",
    minHeight: "13rem",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.xs,
    padding: `0 ${spacing.xs} ${spacing.xs}`,
    margin: 0,
    font: "inherit",
    color: colors.text,
    textAlign: "center",
    background: colors.ironDark,
    border: `0.1875rem solid ${isMega ? colors.gold : colors.inkDeep}`,
    borderRadius: radius.md,
    overflow: "hidden",
    cursor: tappable ? "pointer" : "default",
    WebkitTapHighlightColor: "transparent",
    transform: "translate3d(0, 0, 0)",
    ...(isMega
      ? {
          boxShadow: `inset 0 0 0 0.125rem ${colors.inkDeep}`,
          // A light band crossing the card; it only moves with translate3d inside the clip
          "&::after": {
            content: '""',
            position: "absolute",
            top: 0,
            bottom: 0,
            left: 0,
            width: "45%",
            pointerEvents: "none",
            background: `linear-gradient(100deg, transparent 0%, ${colors.sweepLight} 50%, transparent 100%)`,
            transform: "translate3d(-120%, 0, 0)",
            animation: `${megaSweepKeyframes} ${MEGA_SWEEP_MS}ms ease-in-out infinite`,
            // The sweep is off under reduced motion (research R7)
            "@media (prefers-reduced-motion: reduce)": { animation: "none", display: "none" },
          },
        }
      : {}),
    ...(tappable
      ? {
          "@media (hover: hover)": {
            // On the card itself, so the lift and its return both ease (research R15)
            transition: `transform ${HOVER_LIFT_MS}ms ease-out`,
            "&:hover": { transform: "translate3d(0, -0.25rem, 0)" },
            "@media (prefers-reduced-motion: reduce)": { transition: "none" },
          },
        }
      : {}),
  })
  cardStyles.set(cacheKey, created)
  return created
}

const namePlateStyles = new Map<CardLook, string>()

/**
 * The name banner (feature 030 Revision 2, FR-008): dark bronze with gold text for a skill, gold for a
 * Mega, stone for a fallback reward. It spans the card's full width flush with the top (negative side
 * margins equal to the card's side padding); the card's rounded clip rounds its top corners.
 */
const namePlateStyle = (look: CardLook): string => {
  const cached = namePlateStyles.get(look)
  if (cached !== undefined) return cached
  const created = css({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    minHeight: "2.25rem",
    margin: `0 calc(-1 * ${spacing.xs})`,
    padding: `${spacing.xxs} ${spacing.xs}`,
    background: look === "mega" ? colors.gold : look === "fallback" ? colors.stone : colors.bronze,
    color: look === "mega" ? colors.inkDeep : look === "fallback" ? colors.parchment : colors.gold,
    borderBottom: `0.125rem solid ${colors.inkDeep}`,
    borderRadius: 0,
  })
  namePlateStyles.set(look, created)
  return created
}

const nameStyle = css({
  fontSize: "0.8125rem",
  fontWeight: 800,
  lineHeight: 1.15,
})

const subLineStyle = css({
  fontSize: "0.6875rem",
  fontWeight: 600,
  lineHeight: 1.2,
})

const iconAreaStyle = css({
  position: "relative",
  alignSelf: "center",
  margin: `${spacing.xs} 0`,
})

const iconFrameStyles = new Map<string, string>()

/** The icon frame: about 3.5 rem of icon, 4 rem on a Mega (the frame colour comes from the face). */
const iconFrameStyle = (look: CardLook, frameColor: string): string => {
  const cacheKey = `${look}-${frameColor}`
  const cached = iconFrameStyles.get(cacheKey)
  if (cached !== undefined) return cached
  const created = css({
    "--icon-size": look === "mega" ? "4rem" : "3.5rem",
    padding: spacing.xs,
    background: colors.inkDeep,
    border: `0.1875rem solid ${frameColor}`,
    borderRadius: radius.sm,
    lineHeight: 0,
  })
  iconFrameStyles.set(cacheKey, created)
  return created
}

const newTagStyle = css({
  // On the icon frame's top-left corner, mirroring the pair socket on the bottom-right; with the
  // name banner flush at the card's top it never covers the name (Revision 2, FR-010)
  position: "absolute",
  top: "-0.5rem",
  left: "-0.5rem",
  zIndex: 1,
  padding: `${spacing.xxs} ${spacing.xs}`,
  background: colors.danger,
  color: colors.parchment,
  border: `0.125rem solid ${colors.inkDeep}`,
  borderRadius: radius.sm,
  fontSize: "0.6875rem",
  fontWeight: 800,
  lineHeight: 1.1,
})

const socketStyles = new Map<string, string>()

/**
 * The pair socket: gold ring when the paired skill is owned, dimmed iron ring when not. The first
 * socket sits on the icon frame's bottom-right corner, a second one (Haste with a basic card) on
 * the bottom-left corner. At most two partners are supported (a third would need a new corner).
 */
const socketStyle = (owned: boolean, index: number): string => {
  const cacheKey = `${owned}-${index}`
  const cached = socketStyles.get(cacheKey)
  if (cached !== undefined) return cached
  const created = css({
    "--icon-size": "1.125rem",
    position: "absolute",
    ...(index === 0 ? { right: "-0.5rem" } : { left: "-0.5rem" }),
    bottom: "-0.5rem",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "1.75rem",
    height: "1.75rem",
    boxSizing: "border-box",
    background: colors.ironDeep,
    border: `0.125rem solid ${owned ? colors.gold : colors.iron}`,
    borderRadius: "50%",
    opacity: owned ? 1 : 0.75,
    filter: owned ? "none" : "grayscale(0.7)",
  })
  socketStyles.set(cacheKey, created)
  return created
}

const textStyle = css({
  flexGrow: 1,
  margin: 0,
  padding: `0 ${spacing.xxs}`,
  fontSize: "0.6875rem",
  lineHeight: 1.35,
  color: colors.text,
})

const megaNeedsStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: spacing.xs,
  fontSize: "0.6875rem",
  fontWeight: 700,
  lineHeight: 1.2,
  color: colors.gold,
})

/** A small padlock drawn with borders: a body and a shackle. */
const lockMarkStyle = css({
  position: "relative",
  flexShrink: 0,
  width: "0.5rem",
  height: "0.375rem",
  marginTop: "0.25rem",
  background: colors.gold,
  borderRadius: "0.0625rem",
  "&::before": {
    content: '""',
    position: "absolute",
    left: "0.0625rem",
    bottom: "100%",
    width: "0.25rem",
    height: "0.1875rem",
    border: `0.0625rem solid ${colors.gold}`,
    borderBottom: "none",
    borderRadius: "0.125rem 0.125rem 0 0",
  },
})

const footerStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "0.3125rem",
  padding: `${spacing.xs} 0`,
  background: colors.ironDeep,
  borderRadius: radius.sm,
})

const pipBase = (state: PipState) => ({
  width: "0.5625rem",
  height: "0.5625rem",
  boxSizing: "border-box" as const,
  border: `0.125rem solid ${state === "empty" ? colors.iron : colors.gold}`,
  background: state === "empty" ? colors.inkDeep : colors.gold,
  transform: "translate3d(0, 0, 0) rotate(45deg)",
})

const pipStyles = new Map<PipState, string>()

/** A diamond pip: a rotated square. The offered one blinks (opacity only). */
const pipStyle = (state: PipState): string => {
  const cached = pipStyles.get(state)
  if (cached !== undefined) return cached
  const created = css({
    ...pipBase(state),
    ...(state === "offered"
      ? {
          animation: `${pipBlinkKeyframes} 900ms ease-in-out infinite`,
          // The blink is off under reduced motion (research R7)
          "@media (prefers-reduced-motion: reduce)": { animation: "none" },
        }
      : {}),
  })
  pipStyles.set(state, created)
  return created
}

const pipPopStyles = new Map<number, string>()

/** The chest's gained pip: pops after the cards have risen, left to right (FR-017). */
const pipPopStyle = (entryIndex: number): string => {
  const cached = pipPopStyles.get(entryIndex)
  if (cached !== undefined) return cached
  const created = css({
    ...pipBase("gained"),
    // The diamond turn uses the `rotate` property so the pop keyframes (transform: scale) keep it
    transform: "translate3d(0, 0, 0)",
    rotate: "45deg",
    animation: `${pipPopKeyframes} ${PIP_POP_MS}ms ease-out ${pipPopDelayMs(entryIndex)}ms backwards`,
    // Reduced motion: a plain 150 ms fade instead of the pop (research R7)
    ...reducedMotion,
  })
  pipPopStyles.set(entryIndex, created)
  return created
}

const rewardFooterStyle = css({
  fontSize: "0.6875rem",
  fontWeight: 800,
  lineHeight: 1.2,
  color: colors.parchment,
})
